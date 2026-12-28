namespace LSP

open System
open LSP.Log
open System.IO
open System.Collections.Generic
open System.Text
open Types

module private DocumentStoreHelper =
    let getTextAtPosition (fileText: string) (line: int) (character: int) : string =
        if String.IsNullOrEmpty fileText || line < 0 || character < 0 then String.Empty
        else
            let mutable currentLine = 0
            let mutable currentLineText = ReadOnlySpan<char>.Empty
            let mutable enumerator = fileText.AsSpan().EnumerateLines()
            let mutable found = false
            while not found && enumerator.MoveNext() do
                if currentLine = line then
                    currentLineText <- enumerator.Current
                    found <- true
                else
                    currentLine <- currentLine + 1

            if currentLineText.IsEmpty then String.Empty
            else
                let mutable start = 0
                let mutable ``end`` = 0
                let mutable matched = false
                let excluded = [| '='; ' '; '{'; '}'; '\t'; '"' |]
                let adjustedPosition = Math.Min(character, currentLineText.Length - 1)

                let mutable breakDown = false
                let mutable offset = adjustedPosition
                while offset >= 0 && not breakDown do
                    if Array.contains currentLineText.[offset] excluded then
                        breakDown <- true
                    else
                        start <- offset
                        matched <- true
                        offset <- offset - 1

                let mutable breakUp = false
                offset <- adjustedPosition
                while offset < currentLineText.Length && not breakUp do
                    if Array.contains currentLineText.[offset] excluded then
                        breakUp <- true
                    else
                        ``end`` <- offset
                        matched <- true
                        offset <- offset + 1

                // 光标在第 0 列且为单字符词（如 `x = 1`）时必须返回长度 1 而非空串
                let length = if not matched then 0 else ``end`` - start + 1
                currentLineText.Slice(start, length).ToString()


type private Version =
    { syncRoot: obj
      text: StringBuilder
      mutable version: int
      //Cache StringBuilder.ToString() results to avoid repeated allocation of strings on the hot path
      mutable cachedText: string
      mutable cachedVersion: int
      // Line offset cache: lineOffsets.[i] = index of first char on line i.
      // Rebuilt eagerly on Open/Replace; marked dirty and rebuilt lazily after Patch.
      mutable lineOffsets: int[] | null
      mutable lineOffsetsDirty: bool }

module DocumentStoreUtils =
    /// Build a sorted array of char offsets for the start of each line.
    /// lineOffsets.[0] = 0 always; lineOffsets.[i] = offset of first char on line i.
    let buildLineOffsets (text: StringBuilder) : int[] =
        // Pre-scan to count newlines so we can allocate exactly once
        let textLen = text.Length
        let mutable nlCount = 0
        let mutable i = 0
        while i < textLen do
            if text[i] = '\n' then nlCount <- nlCount + 1
            i <- i + 1
        let offsets = Array.zeroCreate (nlCount + 1)
        offsets[0] <- 0
        let mutable lineIdx = 0
        i <- 0
        while i < textLen do
            if text[i] = '\n' && lineIdx < nlCount then
                lineIdx <- lineIdx + 1
                offsets[lineIdx] <- i + 1
            i <- i + 1
        offsets

    /// O(1) range-to-offset conversion via direct index lookup into the pre-built
    /// `lineOffsets` array, clamping negative lines/columns to 0, out-of-range columns
    /// to the end of the target line (never spilling across `\n`), and reversed ranges.
    let findRangeFast (text: StringBuilder, lineOffsets: int[], range: Range) : struct (int * int) =
        let posToOffset (line: int) (col: int) =
            if line < 0 then
                0
            elif line >= lineOffsets.Length then
                text.Length
            else
                let ls = lineOffsets.[line]
                let lineEnd =
                    if line + 1 < lineOffsets.Length then
                        let beforeLf = lineOffsets.[line + 1] - 1
                        if beforeLf > ls && text.[beforeLf - 1] = '\r' then beforeLf - 1 else beforeLf
                    else
                        text.Length
                let safeCol = max 0 col
                min (ls + safeCol) lineEnd

        let startOffset = posToOffset range.start.line range.start.character
        let endOffset   = max startOffset (posToOffset range.``end``.line range.``end``.character)
        struct (startOffset, endOffset)

open DocumentStoreUtils

[<Sealed>]
type DocumentStore() =
    /// All open documents, organized by absolute path
    let activeDocuments = System.Collections.Concurrent.ConcurrentDictionary<string, Version>()

    let mutable revision = 0L
    let advanceRevision () = System.Threading.Interlocked.Increment(&revision) |> ignore

    /// Get or create a text cache (the same version only creates a string once)
    let getCachedText (v: Version) =
        if v.cachedVersion = v.version then
            v.cachedText
        else
            let text = v.text.ToString()
            v.cachedText <- text
            v.cachedVersion <- v.version
            text

    /// Get line-offset cache, rebuilding if dirty.
    let getLineOffsets (v: Version) =
        if v.lineOffsetsDirty || v.lineOffsets = null then
            let offsets = buildLineOffsets v.text
            v.lineOffsets <- offsets
            v.lineOffsetsDirty <- false
            offsets
        else
            v.lineOffsets

    /// Replace a section of an open file
    let patch (existing: Version, doc: VersionedTextDocumentIdentifier, range: Range, text: string) : unit =
        // Use cached offsets for fast lookup; mark dirty after mutation.
        let offsets = getLineOffsets existing
        let struct (startOffset, endOffset) = findRangeFast (existing.text, offsets, range)
        existing.text.Remove(startOffset, endOffset - startOffset) |> ignore
        existing.text.Insert(startOffset, text) |> ignore
        existing.version <- doc.version
        // Invalidate cache - next patch/query will rebuild
        existing.lineOffsetsDirty <- true

    /// Replace the entire contents of an open file
    let replace (existing: Version, doc: VersionedTextDocumentIdentifier, text: string) : unit =
        existing.text.Clear() |> ignore
        existing.text.Append(text) |> ignore
        existing.version <- doc.version
        // Full replace: rebuild offsets eagerly (avoids lazy-rebuild on next call)
        existing.lineOffsets <- buildLineOffsets existing.text
        existing.lineOffsetsDirty <- false

    /// Advances after every change to an open document or to the set of open documents.
    /// Versions read after observing a revision stay valid while the revision is unchanged.
    member _.Revision = System.Threading.Volatile.Read(&revision)

    member this.Open(doc: DidOpenTextDocumentParams) : unit =
        let file = FileInfo(doc.textDocument.uri.LocalPath)
        let text = StringBuilder(doc.textDocument.text)
        let offsets = buildLineOffsets text

        let version =
            { syncRoot = obj()
              text = text
              version = doc.textDocument.version
              cachedText = doc.textDocument.text
              cachedVersion = doc.textDocument.version
              lineOffsets = offsets
              lineOffsetsDirty = false }

        activeDocuments[PathIdentity.normalize file.FullName] <- version
        advanceRevision ()

    member this.Change(doc: DidChangeTextDocumentParams) : unit =
        let file = FileInfo(doc.textDocument.uri.LocalPath)
        let key = PathIdentity.normalize file.FullName
        let found, existing = activeDocuments.TryGetValue(key)
        if found then
            lock existing.syncRoot (fun () ->
                let stillCurrent =
                    match activeDocuments.TryGetValue(key) with
                    | true, current -> Object.ReferenceEquals(current, existing)
                    | _ -> false

                if stillCurrent then
                    if doc.textDocument.version <= existing.version then
                        let oldVersion = existing.version
                        let newVersion = doc.textDocument.version
                        dprintfn $"Change %d{newVersion} to doc %s{file.Name} is earlier than existing version %d{oldVersion}"
                    else
                        for change in doc.contentChanges do
                            match change.range with
                            | Some range -> patch (existing, doc.textDocument, range, change.text)
                            | None -> replace (existing, doc.textDocument, change.text))

            advanceRevision ()

    /// Get text based on a file path string (avoids creating a FileInfo object)
    member this.GetTextByPath(filePath: string) : string option =
        let found, value = activeDocuments.TryGetValue(PathIdentity.normalize filePath)
        if found then
            lock value.syncRoot (fun () -> Some(getCachedText value))
        else
            None

    member this.GetText(file: FileInfo) : string option =
        this.GetTextByPath(file.FullName)

    member this.GetVersion(file: FileInfo) : int option =
        let found, value = activeDocuments.TryGetValue(PathIdentity.normalize file.FullName)
        if found then lock value.syncRoot (fun () -> Some(value.version)) else None

    /// Get the version number based on the file path string
    member this.GetVersionByPath(filePath: string) : int option =
        let found, value = activeDocuments.TryGetValue(PathIdentity.normalize filePath)
        if found then lock value.syncRoot (fun () -> Some(value.version)) else None

    member this.Get(file: FileInfo) : option<string * int> =
        let found, value = activeDocuments.TryGetValue(PathIdentity.normalize file.FullName)
        if found then
            lock value.syncRoot (fun () -> Some(getCachedText value, value.version))
        else
            None

    member this.Close(doc: DidCloseTextDocumentParams) : unit =
        let file = FileInfo(doc.textDocument.uri.LocalPath)
        activeDocuments.TryRemove(PathIdentity.normalize file.FullName) |> ignore
        advanceRevision ()

    member this.OpenFiles() : FileInfo list =
        [ for file in activeDocuments.Keys do
              yield FileInfo(file) ]
    
    /// Clean up orphan documents that do not exist to prevent memory leaks
    member this.CleanupOrphanedDocuments(existingFiles: Set<string>) : unit =
        let existingIdentities = existingFiles |> Seq.map PathIdentity.normalize |> Set.ofSeq
        let orphanedFiles =
            activeDocuments.Keys
            |> Seq.filter (fun filePath -> not (existingIdentities.Contains filePath))
            |> Seq.toList

        for filePath in orphanedFiles do
            activeDocuments.TryRemove(filePath) |> ignore

        if orphanedFiles.Length > 0 then
            advanceRevision ()
            dprintfn $"Cleaned up %i{orphanedFiles.Length} orphaned documents"

    member this.GetTextAtPosition(fileUri: Uri, position: Position) : string =
        match this.GetTextByPath(FileInfo(fileUri.LocalPath).FullName) with
        | Some(text) -> DocumentStoreHelper.getTextAtPosition text position.line position.character
        | None -> String.Empty
