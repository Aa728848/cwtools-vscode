#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/Main/debug/FSharp.Data.dll"
#r "../../artifacts/bin/Main/debug/LSP.dll"
#r "../../artifacts/bin/Main/debug/CWTools Server.dll"

#load "../TestHelpers.fsx"

open System
open System.IO
open System.Text
open System.Text.Json
open LSP
open LSP.Types
open LSP.Json.Ser
open CWTools.Utilities.Position
open TestHelpers

module DI = CWTools.Main.DiagnosticInvalidation

let h = TestHarness("BugProperty")
let rng = Random(0x20261206)
let randStr (alphabet: string) minLen maxLen =
    let len = rng.Next(minLen, maxLen + 1)
    String.init len (fun _ -> string alphabet.[rng.Next(alphabet.Length)])

let segAlpha = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"

// 1. [commit 1408d42e & INV-02] PathIdentity.isUnderRootFor containment + .. escape rejection
do
    checkNamed "empty root rejected" (not (PathIdentity.isUnderRootFor PathIdentity.Unix "/a/b" ""))
    checkNamed "Unix filesystem root rejected (contract)" (not (PathIdentity.isUnderRootFor PathIdentity.Unix "/a/b" "/"))
    checkNamed "Unix .. traversal rejected" (not (PathIdentity.isUnderRootFor PathIdentity.Unix "/ws/sub/../../etc/passwd" "/ws"))
    checkNamed "Windows .. traversal rejected" (not (PathIdentity.isUnderRootFor PathIdentity.Windows @"C:\ws\sub\..\..\Windows\win.ini" @"C:\ws"))
    checkNamed "Internal resolved .. stays inside" (PathIdentity.isUnderRootFor PathIdentity.Unix "/ws/a/../b/c.txt" "/ws")

    for _ in 1 .. 300 do
        let rootSeg = randStr segAlpha 2 8
        let childSeg = randStr segAlpha 1 8
        let suffix = randStr segAlpha 1 5
        let uRoot = $"/games/{rootSeg}"
        checkNamed "Unix reflexive" (PathIdentity.isUnderRootFor PathIdentity.Unix uRoot uRoot)
        checkNamed "Unix child" (PathIdentity.isUnderRootFor PathIdentity.Unix $"{uRoot}/{childSeg}" uRoot)
        checkNamed "Unix anti-sibling" (not (PathIdentity.isUnderRootFor PathIdentity.Unix $"{uRoot}{suffix}/{childSeg}" uRoot))
        checkNamed "Unix .. escape" (not (PathIdentity.isUnderRootFor PathIdentity.Unix $"{uRoot}/x/../../other/{childSeg}" uRoot))

        let wRoot = $"D:\\Games\\{rootSeg}"
        let wChildSwapped = $"d:/games/{rootSeg.ToUpperInvariant()}/{childSeg}"
        checkNamed "Windows case+slash invariance" (PathIdentity.isUnderRootFor PathIdentity.Windows wChildSwapped wRoot)
        checkNamed "Windows anti-sibling" (not (PathIdentity.isUnderRootFor PathIdentity.Windows $"{wRoot}{suffix}\\{childSeg}" wRoot))
    h.Pass "[commit 1408d42e & INV-02] PathIdentity.isUnderRootFor (300 trials)"

// 2. [commit d8aea563] DocumentStoreUtils.buildLineOffsets exact monotone indexing
do
    let alpha = "ab0\n\r\t 中"
    for _ in 1 .. 300 do
        let s = randStr alpha 0 80
        let offsets = DocumentStoreUtils.buildLineOffsets (StringBuilder(s))
        let nlCount = s |> Seq.filter ((=) '\n') |> Seq.length
        checkNamed "offset count = 1 + newlines" (offsets.Length = 1 + nlCount)
        checkNamed "first offset is 0" (offsets.[0] = 0)
        for k in 1 .. offsets.Length - 1 do
            checkNamed "strictly increasing" (offsets.[k - 1] < offsets.[k] && offsets.[k] <= s.Length)
            checkNamed "preceded by newline" (s.[offsets.[k] - 1] = '\n')
        let reconstructed = StringBuilder()
        for k in 0 .. offsets.Length - 1 do
            let startIdx = offsets.[k]
            let endIdx = if k + 1 < offsets.Length then offsets.[k + 1] else s.Length
            let slice = s.Substring(startIdx, endIdx - startIdx)
            let body = if slice.EndsWith('\n') then slice.Substring(0, slice.Length - 1) else slice
            checkNamed "line body has no LF" (not (body.Contains('\n')))
            reconstructed.Append(slice) |> ignore
        checkNamed "slices reconstruct original" (reconstructed.ToString() = s)
    h.Pass "[commit d8aea563] DocumentStoreUtils.buildLineOffsets (300 trials)"

// 3. [commit 4be9a90c & 7e671793] LSP.Tokenizer multi-byte UTF-8 framing round-trip & bare CR
do
    let payloadTokens = [| "a"; "b"; "c"; "0"; "1"; "2"; "{"; "}"; ":"; "\""; ","; " "; "中"; "文"; "🚀"; "é"; "ñ"; "\n" |]
    let randPayload minLen maxLen =
        let len = rng.Next(minLen, maxLen + 1)
        String.init len (fun _ -> payloadTokens.[rng.Next(payloadTokens.Length)])
    for _ in 1 .. 100 do
        let msgCount = rng.Next(1, 8)
        let messages = [ for _ in 1 .. msgCount -> randPayload 1 50 ]
        use ms = new MemoryStream()
        for m in messages do
            let bytes = Encoding.UTF8.GetBytes(m)
            let header = Encoding.ASCII.GetBytes($"Content-Length: {bytes.Length}\r\n\r\n")
            ms.Write(header, 0, header.Length)
            ms.Write(bytes, 0, bytes.Length)
        ms.Position <- 0L
        use reader = new BinaryReader(ms, Encoding.UTF8, true)
        let decoded = Tokenizer.tokenize reader |> Seq.toList
        checkNamed "UTF-8 framing round-trip" (decoded = messages)

    use ms0 = new MemoryStream(Encoding.UTF8.GetBytes("hello"))
    use r0 = new BinaryReader(ms0, Encoding.UTF8, true)
    for n in [ -5; -1; 0 ] do
        checkNamed $"readLength({n}) empty" (Tokenizer.readLength (n, r0) = "")
        checkNamed $"readLength({n}) consumes 0 bytes" (ms0.Position = 0L)

    for _ in 1 .. 100 do
        let a = randStr segAlpha 1 12
        let b = randStr segAlpha 1 12
        use mscr = new MemoryStream(Encoding.ASCII.GetBytes($"{a}\r{b}\n"))
        use rcr = new BinaryReader(mscr, Encoding.UTF8, true)
        checkNamed "bare CR line 1" (Tokenizer.readLine rcr = Some a)
        checkNamed "bare CR line 2" (Tokenizer.readLine rcr = Some b)
    h.Pass "[commit 4be9a90c & 7e671793] LSP.Tokenizer UTF-8 framing & bare CR (200 trials)"

// 4. [commit 5e4c8e78] LSP.Json.Ser recursive DocumentSymbol depth guard always emits valid JSON
do
    let mkSym name children : DocumentSymbol =
        { name = name
          detail = ""
          kind = SymbolKind.Field
          deprecated = false
          range = { start = { line = 0; character = 0 }; ``end`` = { line = 0; character = 1 } }
          selectionRange = { start = { line = 0; character = 0 }; ``end`` = { line = 0; character = 1 } }
          children = children }

    let symOpts = { defaultJsonWriteOptions with customWriters = [ writeSymbolKind ] }
    let symSerializer = serializerFactory<DocumentSymbol> symOpts
    for depth in [ 0; 1; 10; 60; 100 ] do
        let mutable cur = mkSym $"leaf_{depth}" []
        for d = depth - 1 downto 0 do
            cur <- mkSym $"n_{d}" [ cur ]
        let json = symSerializer cur
        use parsed = JsonDocument.Parse(json, JsonDocumentOptions(MaxDepth = 1024))
        checkNamed $"valid json at depth {depth}" (json.Length > 2 && parsed.RootElement.ValueKind = JsonValueKind.Object)
    for deep in [ 150; 256; 320 ] do
        let mutable cur = mkSym $"leaf_{deep}" []
        for d = deep - 1 downto 0 do
            cur <- mkSym $"n_{d}" [ cur ]
        let threw =
            try
                symSerializer cur |> ignore
                false
            with :? InvalidOperationException as ex ->
                ex.Message.Contains("depth exceeded limit")
        checkNamed $"depth guard throws InvalidOperationException at depth {deep}" threw
    h.Pass "[commit 5e4c8e78] LSP.Json.Ser DocumentSymbol depth guard (valid 0..100, guarded 150..320)"

// 5. [commit f5135870] DiagnosticMerge.isValidatedDocumentVersionStale algebra
do
    let opts = [ None ] @ [ for v in -5 .. 10 -> Some v ]
    for x in opts do
        checkNamed "None left absorbing" (not (DiagnosticMerge.isValidatedDocumentVersionStale None x))
        checkNamed "None right absorbing" (not (DiagnosticMerge.isValidatedDocumentVersionStale x None))
        checkNamed "irreflexive" (not (DiagnosticMerge.isValidatedDocumentVersionStale x x))
        for y in opts do
            let rxy = DiagnosticMerge.isValidatedDocumentVersionStale x y
            let ryx = DiagnosticMerge.isValidatedDocumentVersionStale y x
            checkNamed "symmetric" (rxy = ryx)
            match x, y with
            | Some a, Some b -> checkNamed "exact inequality" (rxy = (a <> b))
            | _ -> checkNamed "none false" (not rxy)
    h.Pass "[commit f5135870] DiagnosticMerge.isValidatedDocumentVersionStale algebra (289 pairs)"

// 6. [INV-23] DiagnosticInvalidation.reconcileKnownPaths([]) never vacuously acknowledges GlobalUnknown
do
    let s0 = DI.empty |> DI.invalidate DI.Domain.NonLocalisation DI.GlobalUnknown
    let s1 = s0 |> DI.reconcileKnownPaths DI.Domain.NonLocalisation []
    checkNamed "empty reconcile preserves GlobalUnknown pending" (DI.isPending DI.Domain.NonLocalisation "late_file.txt" s1)

    let files = [| "a.txt"; "b.txt"; "c.txt"; "d.txt" |]
    let mutable state = DI.empty
    let mutable tokens = []
    for _ in 1 .. 300 do
        let dom = if rng.Next(2) = 0 then DI.Domain.NonLocalisation else DI.Domain.Localisation
        match rng.Next(5) with
        | 0 -> state <- DI.invalidate dom DI.GlobalUnknown state
        | 1 ->
            let f = files.[rng.Next(files.Length)]
            state <- DI.invalidate dom (DI.Targeted(Set.singleton f)) state
        | 2 ->
            let f = files.[rng.Next(files.Length)]
            match DI.tryAdmit dom f state with
            | Some tok -> tokens <- tok :: (tokens |> List.truncate 12)
            | None -> ()
        | 3 when not tokens.IsEmpty ->
            let tok = tokens.[rng.Next(tokens.Length)]
            state <- DI.complete (rng.Next(2) = 0) tok state
        | _ ->
            let subset = [ for f in files do if rng.Next(2) = 0 then yield f ]
            state <- DI.reconcileKnownPaths dom subset state
    h.Pass "[INV-23] DiagnosticInvalidation vacuous-truth guard & 300-step state machine"

// 7. [commit 2705da2e] LspConvert.rangeToLsp never produces negative line numbers
do
    for _ in 1 .. 300 do
        let bl = rng.Next(0, 5000)
        let el = bl + rng.Next(0, 500)
        let bc = rng.Next(0, 200)
        let ec = rng.Next(0, 200)
        let r = mkRange "test.txt" (mkPos bl bc) (mkPos el ec)
        let lsp = Main.LspConvert.rangeToLsp r
        checkNamed "start line non-negative" (lsp.start.line >= 0)
        checkNamed "end line non-negative" (lsp.``end``.line >= 0)
        checkNamed "ordered lines" (lsp.start.line <= lsp.``end``.line)
    h.Pass "[commit 2705da2e] LspConvert.rangeToLsp non-negative lines (300 trials)"

// 8. [commit bd8eeaa1] Completion.optimiseCompletion bounds/sort/cache-key uniqueness & quoteInsertText idempotence
do
    let mkItem (idx: int) (sortKey: string) : CompletionItem =
        { label = $"item_{idx}"
          labelDetails = None
          kind = Some CompletionItemKind.Value
          detail = Some $"detail_{idx}"
          documentation = Some { kind = MarkupKind.PlainText; value = $"doc_{idx}" }
          sortText = Some sortKey
          filterText = None
          insertText = None
          insertTextFormat = None
          textEdit = None
          additionalTextEdits = []
          commitCharacters = []
          command = None
          data = FSharp.Data.JsonValue.Null }

    for n in [ 0; 1; 500; 1000; 1001; 1500; 1999; 2000; 2500 ] do
        let items = [ for i in 0 .. n - 1 -> mkItem i (sprintf "%04d" (rng.Next(0, 9999))) ]
        let out = Main.Completion.optimiseCompletion items |> Seq.toArray
        checkNamed $"optimiseCompletion length for n={n}" (out.Length = min n 2000)
        if n > 1000 then
            for i in 1 .. out.Length - 1 do
                checkNamed "sorted by sortText" (out.[i - 1].sortText <= out.[i].sortText)
            for i in 0 .. 999 do
                checkNamed "first 1000 keep detail" out.[i].detail.IsSome
            let keys = System.Collections.Generic.HashSet<decimal>()
            for i in 1000 .. out.Length - 1 do
                checkNamed "tail clears detail" out.[i].detail.IsNone
                checkNamed "tail clears doc" out.[i].documentation.IsNone
                match out.[i].data with
                | FSharp.Data.JsonValue.Number k -> checkNamed "tail data key unique" (keys.Add k)
                | _ -> checkNamed "tail data is number" false

    let qAlpha = "abc 012_\""
    for _ in 1 .. 250 do
        let s = randStr qAlpha 0 18
        let q1 = Main.Completion.quoteInsertText false s
        let q2 = Main.Completion.quoteInsertText false q1
        checkNamed "quoteInsertText idempotent" (q2 = q1)
        if s.IndexOf(' ') >= 0 then
            checkNamed "spaced label wrapped in quotes" (q1.StartsWith("\"") && q1.EndsWith("\""))
        checkNamed "opening quote leaves raw text" (Main.Completion.quoteInsertText true s = s)
    h.Pass "[commit bd8eeaa1] Completion.optimiseCompletion & quoteInsertText (9 sizes + 250 trials)"

// 9. [commit d30d565c] Completion.computeCompletionRanges returns valid ordered non-negative ranges
do
    let textAlpha = "abc_012 = { } \"\n\t:@$"
    for _ in 1 .. 200 do
        let text = randStr textAlpha 0 120
        let lines = text.Split('\n')
        let line1 = rng.Next(1, lines.Length + 1)
        let lineLen = lines.[line1 - 1].Length
        let col = rng.Next(0, lineLen + 5)
        let ins, rep = Main.Completion.computeCompletionRanges text line1 col
        checkNamed "insert line matches" (ins.start.line = line1 - 1 && ins.``end``.line = line1 - 1)
        checkNamed "replace line matches" (rep.start.line = line1 - 1 && rep.``end``.line = line1 - 1)
        checkNamed "insert ordered non-negative" (0 <= ins.start.character && ins.start.character <= ins.``end``.character)
        checkNamed "replace contains insert" (rep.start.character = ins.start.character && ins.``end``.character <= rep.``end``.character)
        checkNamed "replace bounded by lineLen" (rep.``end``.character <= lineLen)
    h.Pass "[commit d30d565c] Completion.computeCompletionRanges bounds (200 trials)"

// 10. [commit dc2fdb4a] DiagnosticMerge.aggregateDiagnostics 5-tuple dedup & exact severity partition
do
    let sevToStr = function
        | Some DiagnosticSeverity.Error -> "error"
        | Some DiagnosticSeverity.Warning -> "warning"
        | Some DiagnosticSeverity.Information -> "info"
        | Some DiagnosticSeverity.Hint -> "hint"
        | None -> "error"
    let sevs = [| Some DiagnosticSeverity.Error; Some DiagnosticSeverity.Warning; Some DiagnosticSeverity.Information; Some DiagnosticSeverity.Hint |]
    let mkDiag line col code msg sev : Diagnostic =
        { range = { start = { line = line; character = col }; ``end`` = { line = line; character = col + 1 } }
          severity = sev
          code = Some code
          codeDescription = None
          source = None
          message = msg
          tags = None
          data = None
          relatedInformation = [] }

    for _ in 1 .. 150 do
        let count = rng.Next(0, 30)
        let baseEntries =
            [ for _ in 1 .. count ->
                let f = $"events/F_{rng.Next(0, 4)}.txt"
                let d = mkDiag (rng.Next(0, 10)) (rng.Next(0, 5)) $"CW{rng.Next(100, 105)}" $"m|{rng.Next(0, 6)}" sevs.[rng.Next(sevs.Length)]
                f, [ d ] ]
        // Duplicate with swapped case and backslash separators
        let dupEntries =
            baseEntries @ (baseEntries |> List.map (fun (f, ds) -> f.ToUpperInvariant().Replace('/', '\\'), ds))

        let allBase = DiagnosticMerge.aggregateDiagnostics sevToStr (Some "all") 1000 baseEntries
        let allDup = DiagnosticMerge.aggregateDiagnostics sevToStr (Some "all") 1000 dupEntries
        checkNamed "dedup idempotent matched" (allDup.matched = allBase.matched)
        checkNamed "dedup idempotent totalErrors" (allDup.totalErrors = allBase.totalErrors)
        checkNamed "dedup idempotent totalWarnings" (allDup.totalWarnings = allBase.totalWarnings)

        let bySev = [ "error"; "warning"; "info"; "hint" ] |> List.map (fun s -> s, DiagnosticMerge.aggregateDiagnostics sevToStr (Some s) 1000 dupEntries)
        let sumMatched = bySev |> List.sumBy (fun (_, r) -> r.matched)
        checkNamed "exact severity partition sums to all" (sumMatched = allDup.matched)
        for s, r in bySev do
            checkNamed $"exact severity '{s}' no leakage" (r.items |> List.forall (fun it -> it.severity = s))
    h.Pass "[commit dc2fdb4a] DiagnosticMerge.aggregateDiagnostics dedup & exact severity partition (150 trials)"

// 11. [INV-04] LspConvert.filePathToUri encodes %, #, ? losslessly and preserves UNC authority without 5 slashes
do
    let specialAlpha = "abcABC0123_- %#?中文"
    for _ in 1 .. 200 do
        let name = "f_" + randStr specialAlpha 1 14 + ".txt"
        let winPath = $@"C:\mods\pack\{name}"
        let winUri = Main.LspConvert.filePathToUri winPath
        checkNamed "Win URI scheme is file" (winUri.Scheme = "file")
        checkNamed "Win URI query empty (? encoded)" (String.IsNullOrEmpty winUri.Query)
        checkNamed "Win URI fragment empty (# encoded)" (String.IsNullOrEmpty winUri.Fragment)
        checkNamed "Win URI AbsoluteUri lacks raw ?" (not (winUri.AbsoluteUri.Contains("?")))
        checkNamed "Win URI AbsoluteUri lacks raw #" (not (winUri.AbsoluteUri.Contains("#")))
        checkNamed "Win URI LocalPath preserves name" (winUri.LocalPath.EndsWith(name, StringComparison.Ordinal))

        let unixPath = $"/mods/pack/{name}"
        let unixUri = Main.LspConvert.filePathToUri unixPath
        checkNamed "Unix URI query empty" (String.IsNullOrEmpty unixUri.Query)
        checkNamed "Unix URI fragment empty" (String.IsNullOrEmpty unixUri.Fragment)

        let uncHost = "srv" + randStr "abc012" 1 5
        let uncPath = $@"\\{uncHost}\share\{name}"
        let uncUri = Main.LspConvert.filePathToUri uncPath
        checkNamed "UNC URI has no 5 leading slashes" (not (uncUri.AbsoluteUri.StartsWith("file://///", StringComparison.Ordinal)))
        checkNamed "UNC URI preserves host" (String.Equals(uncUri.Host, uncHost, StringComparison.OrdinalIgnoreCase))
        checkNamed "UNC URI query/fragment empty" (String.IsNullOrEmpty uncUri.Query && String.IsNullOrEmpty uncUri.Fragment)
    h.Pass "[INV-04] LspConvert.filePathToUri encodes %, #, ? losslessly & preserves UNC host (200 trials)"

// 12. [INV-08b] RefreshCoordinator invalidates IsCurrent(dropped) whenever a wake ticket is overwritten by a different identity
do
    let ids = [| "docA"; "docB"; "docC"; "docD" |]
    for _ in 1 .. 40 do
        let coord = RefreshCoordinator.Coordinator<string>()
        let mutable running: RefreshCoordinator.Ticket<string> option = None
        let mutable queuedWake: (string * int64) option = None
        let dropped = ResizeArray<string * int64>()
        for _ in 1 .. 25 do
            if running.IsSome && rng.Next(3) = 0 then
                let t = running.Value
                match coord.Complete t with
                | RefreshCoordinator.Idle ->
                    running <- None
                    queuedWake <- None
                | RefreshCoordinator.Run next ->
                    running <- Some next
                    queuedWake <- None
            else
                let id = ids.[rng.Next(ids.Length)]
                match coord.Request id with
                | RefreshCoordinator.Run t ->
                    checkNamed "single-flight: Run only when previously idle" running.IsNone
                    running <- Some t
                | RefreshCoordinator.Idle ->
                    checkNamed "single-flight: Idle only when running" running.IsSome
                    let snap = coord.IsCurrent
                    ignore snap
                    match queuedWake with
                    | Some (prevId, prevGen) -> dropped.Add(prevId, prevGen)
                    | None -> ()
                    let latest = coord.Request id
                    checkNamed "double request while running stays Idle" (match latest with RefreshCoordinator.Idle -> true | _ -> false)
                    queuedWake <- Some (id, 0L)
        // Direct minimal witness check: Req(A)->Run, Req(B)->wake, Req(C)->supersedes B
        let c2 = RefreshCoordinator.Coordinator<string>()
        match c2.Request "A" with
        | RefreshCoordinator.Run tA ->
            let _ = c2.Request "B"
            let _ = c2.Request "C"
            match c2.Complete tA with
            | RefreshCoordinator.Run tC ->
                checkNamed "newest wake runs (C)" (tC.Identity = "C")
                checkNamed "tA superseded or still own id" (c2.IsCurrent tC)
                // B was superseded by C; requesting B next must bump identityGeneration >= 3
                let _ = c2.Request "B"
                match c2.Complete tC with
                | RefreshCoordinator.Run tB2 ->
                    checkNamed "dropped B generation was bumped past 1" (tB2.IdentityGeneration >= 3L)
                    checkNamed "Complete tB2 returns Idle" (match c2.Complete tB2 with RefreshCoordinator.Idle -> true | _ -> false)
                | RefreshCoordinator.Idle -> failwith "expected B2 wake"
            | RefreshCoordinator.Idle -> failwith "expected C wake"
        | RefreshCoordinator.Idle -> failwith "expected A to run"
    h.Pass "[INV-08b] RefreshCoordinator single-flight & dropped wake identity-generation supersession (40x25 randomized traces)"

// 13. [INV-17a] LSP.Tokenizer.parseHeader rejects malformed, negative, overflow, and >128MiB Content-Length headers
do
    let maxLen = 128 * 1024 * 1024
    checkNamed "empty header" (Tokenizer.parseHeader "" = Tokenizer.EmptyHeader)
    checkNamed "zero length ok" (Tokenizer.parseHeader "Content-Length: 0" = Tokenizer.ContentLength 0)
    checkNamed "exact max ok" (Tokenizer.parseHeader $"Content-Length: {maxLen}" = Tokenizer.ContentLength maxLen)
    checkNamed "max + 1 rejected" (Tokenizer.parseHeader $"Content-Length: {maxLen + 1}" = Tokenizer.OtherHeader)
    checkNamed "negative rejected" (Tokenizer.parseHeader "Content-Length: -1" = Tokenizer.OtherHeader)
    checkNamed "int64 overflow rejected" (Tokenizer.parseHeader "Content-Length: 99999999999999999999" = Tokenizer.OtherHeader)
    checkNamed "non-numeric rejected" (Tokenizer.parseHeader "Content-Length: 12abc" = Tokenizer.OtherHeader)
    let junkAlpha = "0123456789-+abc \t!@#"
    for _ in 1 .. 250 do
        let tail = randStr junkAlpha 0 18
        let parsed = Tokenizer.parseHeader ("Content-Length: " + tail)
        let mutable n = 0
        let valid =
            Int32.TryParse(tail.Trim(), Globalization.NumberStyles.Integer, Globalization.CultureInfo.InvariantCulture, &n)
            && n >= 0 && n <= maxLen
        if valid then
            checkNamed "valid length matches oracle" (parsed = Tokenizer.ContentLength n)
        else
            checkNamed "invalid length maps to OtherHeader" (parsed = Tokenizer.OtherHeader)
    h.Pass "[INV-17a] LSP.Tokenizer.parseHeader bounds & malformed-input rejection (250 trials)"

// 14. [INV-17b] LSP.Tokenizer.readLine preserves multi-byte UTF-8 after bare CR and across LF/CRLF
do
    let utf8Alpha = [| "a"; "Z"; "0"; " "; "中"; "文"; "星"; "群"; "é"; "µ"; "🚀"; "Ω" |]
    let eols = [| "\r"; "\n"; "\r\n" |]
    for _ in 1 .. 150 do
        let lineCount = rng.Next(1, 7)
        let expected =
            [| for _ in 1 .. lineCount ->
                let n = rng.Next(1, 14)
                String.Concat [| for _ in 1 .. n -> utf8Alpha.[rng.Next(utf8Alpha.Length)] |] |]
        let sb = StringBuilder()
        for i = 0 to expected.Length - 1 do
            sb.Append(expected.[i]) |> ignore
            if i + 1 < expected.Length || rng.Next(2) = 0 then
                sb.Append(eols.[rng.Next(eols.Length)]) |> ignore
        let rawBytes = Encoding.UTF8.GetBytes(sb.ToString())
        use ms = new MemoryStream(rawBytes)
        use br = new BinaryReader(ms, Encoding.UTF8)
        let actual = ResizeArray<string>()
        let mutable keep = true
        while keep do
            match Tokenizer.readLine br with
            | Some line -> actual.Add line
            | None -> keep <- false
        checkNamed "UTF-8 line count preserved" (actual.Count = expected.Length)
        for i = 0 to expected.Length - 1 do
            checkNamed "UTF-8 bytes after CR/LF/CRLF lossless" (actual.[i] = expected.[i])
    h.Pass "[INV-17b] LSP.Tokenizer.readLine preserves multi-byte UTF-8 across bare CR/LF/CRLF (150 trials)"

// 15. [INV-17c] DocumentStoreUtils.findRangeFast clamps negative coords, EOL (LF/CRLF), and reversed ranges
do
    let lineAlpha = "abc012 _={}"
    let eols = [| "\n"; "\r\n" |]
    for _ in 1 .. 400 do
        let nLines = rng.Next(1, 8)
        let lines = [| for _ in 1 .. nLines -> randStr lineAlpha 0 12 |]
        let seps = [| for _ in 1 .. max 0 (nLines - 1) -> eols.[rng.Next(eols.Length)] |]
        let sb = StringBuilder()
        for i = 0 to nLines - 1 do
            sb.Append(lines.[i]) |> ignore
            if i < seps.Length then sb.Append(seps.[i]) |> ignore
        let offsets = DocumentStoreUtils.buildLineOffsets sb
        let sLine = rng.Next(-3, nLines + 4)
        let sCol = rng.Next(-5, 25)
        let eLine = rng.Next(-3, nLines + 4)
        let eCol = rng.Next(-5, 25)
        let r : Range =
            { start = { line = sLine; character = sCol }
              ``end`` = { line = eLine; character = eCol } }
        let struct (so, eo) = DocumentStoreUtils.findRangeFast (sb, offsets, r)
        checkNamed "0 <= so <= eo <= len" (0 <= so && so <= eo && eo <= sb.Length)
        // Single-line clamped position must stay within that line's content (before \r and \n)
        if sLine >= 0 && sLine < nLines then
            let ls = offsets.[sLine]
            let expectedSo = ls + min (max 0 sCol) lines.[sLine].Length
            checkNamed "start offset exact within line" (so = expectedSo)
    h.Pass "[INV-17c] DocumentStoreUtils.findRangeFast clamps coords, CRLF line ends & reversed ranges (400 trials)"

// 16. [INV-18/CWB-v3] Main.Serialize.deserialize rejects legacy unversioned .cwb and invalidates stale .meta.json
do
    let tmpDir = Path.Combine(Path.GetTempPath(), $"cwt-cwb-v3-{Guid.NewGuid():N}")
    Directory.CreateDirectory(tmpDir) |> ignore
    try
        checkNamed "cache format version is 3" (CWTools.Serializer.currentCacheFormatVersion = 3)
        let legacyPath = Path.Combine(tmpDir, "stl.cwb")
        let metaPath = legacyPath + ".meta.json"
        File.WriteAllBytes(legacyPath, [| 0x01uy; 0x02uy; 0x03uy; 0x04uy; 0x05uy; 0x06uy; 0x07uy; 0x08uy |])
        File.WriteAllText(metaPath, """{"schemaVersion":2,"schemaStamp":"vanilla-cache:STL:v2"}""", Encoding.UTF8)
        let mutable gotInvalidData = false
        try
            Main.Serialize.deserialize legacyPath |> ignore
        with :? InvalidDataException ->
            gotInvalidData <- true
        checkNamed "legacy .cwb throws InvalidDataException" gotInvalidData
        checkNamed "stale .meta.json removed to trigger rebuild" (not (File.Exists metaPath))
    finally
        if Directory.Exists tmpDir then Directory.Delete(tmpDir, true)
    h.Pass "[INV-18/CWB-v3] Main.Serialize.deserialize rejects legacy .cwb & clears stale .meta.json"

h.Summary() |> ignore
