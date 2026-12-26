#r "../../artifacts/bin/Main/debug/CWTools Server.dll"
#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/Main/debug/Languages.dll"
#r "../../artifacts/bin/Main/debug/LSP.dll"

#load "../TestHelpers.fsx"

open System
open CWTools.Common
open CWTools.Utilities.Position
open Main.EventSyntaxDiagnostics
open TestHelpers

let harness = TestHarness("EventSyntaxDiagnostics")

let eventPath = "mod/events/my_events.txt"
let inlineEventPath = "mod/common/inline_scripts/events/template.txt"

let codeOf (code, _, _, _, _, _, _) = code
let msgOf (_, _, _, msg, _, _, _) = msg
let lineOf (_, _, _, _, (rng: range), _, _) = int rng.StartLine
let relatedOf (_, _, _, _, _, _, rel) = rel |> Option.defaultValue []

// --- 1. Path classification ------------------------------------------------

harness.Check "events/*.txt is recognized" (isEventScriptFile eventPath)
harness.Check "relative events/*.txt is recognized" (isEventScriptFile "events/story.txt")
harness.Check "Windows backslash events path is recognized" (isEventScriptFile @"C:\mod\events\sub\story.txt")
harness.Check "inline_scripts/events/*.txt is excluded" (not (isEventScriptFile inlineEventPath))
harness.Check "common/*.txt is excluded" (not (isEventScriptFile "mod/common/decisions/foo.txt"))

// --- 2. Escaped quotes & unclosed string -----------------------------------

let escapedQuoteSample =
    String.Join("\n", [|
        "namespace = my_mod"
        "country_event = {"
        "    id = my_mod.1"
        "    title = \"hello \\\"world\\\" { }\""
        "    option = { name = ok }"
        "}"
    |])

harness.Check "escaped quotes do not break brace scan" (scanBraceIssues escapedQuoteSample eventPath |> List.isEmpty)
harness.Check "escaped quotes healthy structure stays empty" (analyzeHealthyEventFileStructure eventPath escapedQuoteSample |> List.isEmpty)

let unclosedStringSample =
    String.Join("\n", [|
        "namespace = my_mod"
        "country_event = {"
        "    id = my_mod.1"
        "    title = \"oops"
        "}"
    |])

let unclosedIssues = scanBraceIssues unclosedStringSample eventPath
harness.Check "unclosed string is reported" (unclosedIssues |> List.exists (fun e -> codeOf e = "CW001_UNCLOSED_STRING"))
let unclosedDiag = unclosedIssues |> List.find (fun e -> codeOf e = "CW001_UNCLOSED_STRING")
harness.Equal "unclosed string points to opening quote line" 4 (lineOf unclosedDiag)

// --- 3. Unclosed event block swallowing subsequent event -------------------

let missingCloseBraceSample =
    String.Join("\n", [|
        "namespace = my_mod"
        ""
        "country_event = {"
        "    id = my_mod.1"
        "    title = my_mod.1.name"
        "    immediate = {"
        "        if = {"
        "            limit = { always = yes }"
        "            set_country_flag = a"
        "    }"
        "}"
        ""
        "country_event = {"
        "    id = my_mod.2"
        "    title = my_mod.2.name"
        "    option = { name = ok }"
        "}"
    |])

let swallowedIssues = scanBraceIssues missingCloseBraceSample eventPath
harness.Check "missing brace emits CW001_EVENT_BLOCK_UNCLOSED" (swallowedIssues |> List.exists (fun e -> codeOf e = "CW001_EVENT_BLOCK_UNCLOSED"))
let unclosedEventDiag = swallowedIssues |> List.find (fun e -> codeOf e = "CW001_EVENT_BLOCK_UNCLOSED")
harness.Check "message names outer and swallowed event" ((msgOf unclosedEventDiag).Contains "my_mod.1" && (msgOf unclosedEventDiag).Contains "my_mod.2")
harness.Check "message mentions indentation mismatch" ((msgOf unclosedEventDiag).Contains "indentation mismatch")
harness.Equal "points to likely missing brace opener line" 7 (lineOf unclosedEventDiag)
harness.Check "related errors include outer and swallowed event" ((relatedOf unclosedEventDiag).Length >= 2)

// Balanced overall braces, but an inner event definition got swallowed by a stray trailing `}`.
let balancedSwallowSample =
    String.Join("\n", [|
        "namespace = my_mod"
        "country_event = {"
        "    id = my_mod.1"
        "    title = my_mod.1.name"
        "    country_event = {"
        "        id = my_mod.2"
        "        title = my_mod.2.name"
        "        option = { name = ok }"
        "    }"
        "}"
    |])

let balancedSwallowIssues = analyzeHealthyEventFileStructure eventPath balancedSwallowSample
harness.Check "balanced swallowed event is detected" (balancedSwallowIssues |> List.exists (fun e -> codeOf e = "CW001_EVENT_BLOCK_UNCLOSED"))
let balancedSwallowDiag = balancedSwallowIssues |> List.find (fun e -> codeOf e = "CW001_EVENT_BLOCK_UNCLOSED")
harness.Check "balanced swallow names both events" ((msgOf balancedSwallowDiag).Contains "my_mod.1" && (msgOf balancedSwallowDiag).Contains "my_mod.2")

// --- 4. Premature close by extra `}` ---------------------------------------

let prematureCloseSample =
    String.Join("\n", [|
        "namespace = my_mod"
        "country_event = {"
        "    id = my_mod.10"
        "    title = my_mod.10.name"
        "    immediate = {"
        "        set_country_flag = x"
        "        }"
        "    }"
        "    option = {"
        "        name = ok"
        "    }"
        "}"
    |])

let prematureIssues = scanBraceIssues prematureCloseSample eventPath
harness.Check "premature close emits CW001_EVENT_BLOCK_PREMATURE_CLOSE" (prematureIssues |> List.exists (fun e -> codeOf e = "CW001_EVENT_BLOCK_PREMATURE_CLOSE"))
let prematureDiag = prematureIssues |> List.find (fun e -> codeOf e = "CW001_EVENT_BLOCK_PREMATURE_CLOSE")
harness.Check "premature close names orphan clause and event" ((msgOf prematureDiag).Contains "option" && (msgOf prematureDiag).Contains "my_mod.10")
harness.Equal "premature close reports orphan line" 9 (lineOf prematureDiag)
harness.Check "premature close includes related locations" ((relatedOf prematureDiag).Length >= 2)

// --- 5. Healthy event files produce zero false positives -------------------

let healthyEventSample =
    String.Join("\n", [|
        "@delay = 10"
        "namespace = my_mod"
        "# country_event = { title = commented_out }"
        "country_event = {"
        "    id = my_mod.1"
        "    title = my_mod.1.name"
        "    desc = my_mod.1.desc"
        "    inline_script = my_script"
        "    immediate = {"
        "        country_event = {"
        "            id = my_mod.2"
        "            days = @delay"
        "            scopes = { from = prev }"
        "        }"
        "    }"
        "    option = { name = ok }"
        "}"
        "country_event = {"
        "    id = my_mod.2"
        "    hide_window = yes"
        "    is_triggered_only = yes"
        "}"
    |])

harness.Check "healthy event file has no brace issues" (scanBraceIssues healthyEventSample eventPath |> List.isEmpty)
harness.Check "healthy event file has no structure issues" (analyzeHealthyEventFileStructure eventPath healthyEventSample |> List.isEmpty)
harness.Check "inline_scripts event template is ignored" (analyzeHealthyEventFileStructure inlineEventPath balancedSwallowSample |> List.isEmpty)

// --- 6. splitTopLevelFragments recovers after unmatched `}` ----------------

let afterStrayBrace =
    String.Join("\n", [|
        "}"
        "country_event = {"
        "    id = my_mod.99"
        "}"
    |])

let fragments = splitTopLevelFragments afterStrayBrace
harness.Check "splitTopLevelFragments recovers block after stray }" (fragments |> List.exists (fun (_, _, txt) -> txt.Contains "my_mod.99"))

// --- 7. Broken event snapshot & missing-event correlation ------------------

let snapOpt = buildBrokenEventSnapshotFromDiagnostics eventPath missingCloseBraceSample swallowedIssues
harness.Check "broken event snapshot extracted" snapOpt.IsSome
let snap = snapOpt.Value
harness.Check "snapshot captures namespace" (snap.Namespaces |> List.contains "my_mod")
harness.Check "snapshot captures declared event ids" (
    snap.Declarations |> List.exists (fun d -> d.EventId = "my_mod.1")
    && snap.Declarations |> List.exists (fun d -> d.EventId = "my_mod.2")
)

let index = buildBrokenEventIndex [ snap ]
let dummyRange = mkRange "mod/common/on_actions/00_on.txt" (mkPos 10 4) (mkPos 10 12)
let sampleDiagnostics: DiagnosticTuple list =
    [ ("CW240", Severity.Error, "mod/common/on_actions/00_on.txt", "Expected value of type event.country, got 'my_mod.2'", dummyRange, 8, None)
      ("CW222", Severity.Warning, "mod/common/on_actions/00_on.txt", "The event id my_mod.999 is not defined", dummyRange, 10, None)
      ("CW240", Severity.Error, "mod/common/on_actions/00_on.txt", "Expected value of type technology, got 'tech_missing'", dummyRange, 12, None) ]

let annotated = annotateMissingEventDiagnostics index sampleDiagnostics
harness.Equal "annotated count matches" 3 annotated.Length
let cw240Event = annotated.[0]
let cw222Ns = annotated.[1]
let cw240Tech = annotated.[2]
harness.Check "CW240 exact event id gets root cause suffix" ((msgOf cw240Event).Contains "broke at line" && (msgOf cw240Event).Contains "my_events.txt")
harness.Equal "CW240 exact event id gets 2 related locations" 2 (relatedOf cw240Event).Length
harness.Check "CW222 namespace fallback gets root cause suffix" ((msgOf cw222Ns).Contains "namespace 'my_mod'" && (msgOf cw222Ns).Contains "broke at line")
harness.Equal "CW222 namespace fallback gets 1 related location" 1 (relatedOf cw222Ns).Length
harness.Equal "non-event diagnostic is untouched" "Expected value of type technology, got 'tech_missing'" (msgOf cw240Tech)
harness.Check "non-event diagnostic has no related errors" ((relatedOf cw240Tech).IsEmpty)

// Empty index fast path
let untouched = annotateMissingEventDiagnostics { ByEventId = Map.empty; ByNamespace = Map.empty } sampleDiagnostics
harness.Equal "empty index returns identical diagnostics" sampleDiagnostics untouched

// --- 8. Deterministic property-style fuzz checks ---------------------------

let rng = Random(20261226)
let alphabet = [| "{"; "}"; "\""; "\\\""; "#c\n"; "country_event = {\n"; "id = a.1\n"; "title = t\n"; "option = { }\n"; "\n" |]
let mutable fuzzOk = true
for _ in 1 .. 100 do
    let len = rng.Next(1, 20)
    let text = String.concat "" [ for _ in 1 .. len -> alphabet.[rng.Next(alphabet.Length)] ]
    try
        scanBraceIssues text eventPath |> ignore
        analyzeHealthyEventFileStructure eventPath text |> ignore
        splitTopLevelFragments text |> ignore
    with _ ->
        fuzzOk <- false
harness.Check "deterministic fuzz inputs never throw" fuzzOk

// Balanced nested blocks with escaped quotes never report raw brace errors.
let mutable balancedPropOk = true
for depth in 1 .. 6 do
    let opens = String.concat "" [ for i in 1 .. depth -> sprintf "k%d = {\n" i ]
    let body = "    txt = \"a \\\" { } b\"\n"
    let closes = String.concat "" [ for _ in 1 .. depth -> "}\n" ]
    let text = opens + body + closes
    if not (scanBraceIssues text "mod/common/test.txt" |> List.isEmpty) then
        balancedPropOk <- false
harness.Check "balanced nested blocks with escaped quotes produce zero brace errors" balancedPropOk

harness.Summary() |> ignore
