module Main.EventSyntaxDiagnostics

open System
open System.Collections.Generic
open System.IO
open System.Text.RegularExpressions
open FParsec
open CWTools.Common
open CWTools.Games
open CWTools.Parser
open CWTools.Utilities.Position

/// Error tuple shape consumed by Program.fs's publish pipeline:
/// (code, severity, fileName, message, range, keyLength, relatedErrors).
type DiagnosticTuple = string * Severity * string * string * range * int * (CWRelatedError list) option

type BrokenEventCause =
    { SourceFile: string
      CauseLine: int
      CauseCol: int
      CauseSummary: string }

type BrokenEventDeclaration =
    { EventId: string
      Line: int
      Col: int }

type BrokenEventFileSnapshot =
    { FilePath: string
      Namespaces: string list
      Declarations: BrokenEventDeclaration list
      Cause: BrokenEventCause }

type BrokenEventIndex =
    { ByEventId: Map<string, BrokenEventDeclaration * BrokenEventCause>
      ByNamespace: Map<string, BrokenEventCause> }

/// Known Stellaris top-level event keys (plus any `*_event` key).
let private knownEventBlockKeys =
    HashSet<string>(
        [ "event"
          "country_event"
          "observer_event"
          "pop_event"
          "pop_group_event"
          "pop_faction_event"
          "planet_event"
          "first_contact_event"
          "astral_rift_event"
          "bypass_event"
          "ship_event"
          "fleet_event"
          "system_event"
          "starbase_event"
          "espionage_operation_event"
          "leader_event"
          "situation_event"
          "agreement_event"
          "colony_event"
          "carrier_event"
          "cosmic_storm_event"
          "cosmic_storm_influence_field_event" ],
        StringComparer.OrdinalIgnoreCase
    )

/// Strong signature keys that belong strictly to event definitions and never
/// appear inside event-firing effect calls (see effects.cwt).
let nestedEventDefinitionKeys =
    HashSet<string>(
        [ "title"
          "desc"
          "option"
          "immediate"
          "after"
          "picture"
          "show_sound"
          "is_triggered_only"
          "hide_window"
          "diplomatic"
          "mean_time_to_happen"
          "pre_triggers"
          "abort_trigger"
          "abort_effect"
          "diplomatic_title"
          "event_window_type"
          "event_picture_background"
          "picture_event_data"
          "fire_only_once" ],
        StringComparer.OrdinalIgnoreCase
    )

/// Keys that are never valid at the top level of an `events/**/*.txt` file.
let topLevelForbiddenEventChildKeys =
    let s = HashSet<string>(nestedEventDefinitionKeys, StringComparer.OrdinalIgnoreCase)
    s.Add("trigger") |> ignore
    s

/// True for actual Paradox event script files under `events/`, excluding
/// `inline_scripts/` templates whose placeholders are expanded at call sites.
let isEventScriptFile (filePath: string) =
    if String.IsNullOrEmpty filePath then
        false
    else
        let normalized = filePath.Replace('\\', '/').ToLowerInvariant()
        normalized.EndsWith(".txt", StringComparison.Ordinal)
        && not (normalized.Contains("inline_scripts/", StringComparison.Ordinal))
        && (normalized.StartsWith("events/", StringComparison.Ordinal)
            || normalized.Contains("/events/", StringComparison.Ordinal))

let isEventBlockKey (key: string) =
    not (String.IsNullOrEmpty key)
    && (knownEventBlockKeys.Contains key
        || key.EndsWith("_event", StringComparison.OrdinalIgnoreCase))

let private isIdentChar (ch: char) =
    Char.IsLetterOrDigit ch || ch = '_' || ch = '.' || ch = ':' || ch = '-' || ch = '@'

let private visualIndent (line: string) =
    let mutable indent = 0
    let mutable i = 0
    while i < line.Length && (line.[i] = ' ' || line.[i] = '\t') do
        indent <- indent + (if line.[i] = '\t' then 4 else 1)
        i <- i + 1
    indent

let private firstNonWsIndex (line: string) =
    let mutable i = 0
    while i < line.Length && (line.[i] = ' ' || line.[i] = '\t') do
        i <- i + 1
    i

let private stripTrailingCr (line: string) =
    if line.Length > 0 && line.[line.Length - 1] = '\r' then
        line.Substring(0, line.Length - 1)
    else
        line

let private mkPointRange (filePath: string) (line1: int) (col0: int) =
    let safeLine = max 1 line1
    let safeCol = max 0 col0
    mkRange filePath (mkPos safeLine safeCol) (mkPos safeLine (safeCol + 1))

let private mkSpanRange (filePath: string) (line1: int) (col0: int) (len: int) =
    let safeLine = max 1 line1
    let safeCol = max 0 col0
    let safeLen = max 1 len
    mkRange filePath (mkPos safeLine safeCol) (mkPos safeLine (safeCol + safeLen))

/// Read an identifier or quoted value immediately after `=` on the same line,
/// skipping horizontal whitespace.
let private tryReadRhsToken (line: string) (afterEq: int) =
    let mutable i = afterEq
    while i < line.Length && (line.[i] = ' ' || line.[i] = '\t') do
        i <- i + 1
    if i >= line.Length then
        None
    elif line.[i] = '"' then
        let start = i + 1
        i <- start
        let mutable closed = false
        while i < line.Length && not closed do
            if line.[i] = '\\' && i + 1 < line.Length then
                i <- i + 2
            elif line.[i] = '"' then
                closed <- true
            else
                i <- i + 1
        if closed && i > start then
            Some(line.Substring(start, i - start), start)
        else
            None
    else
        let start = i
        while i < line.Length && isIdentChar line.[i] do
            i <- i + 1
        if i > start then
            Some(line.Substring(start, i - start), start)
        else
            None

/// Try to extract a simple `key = ...` assignment ending at or right before `col`
/// (typically the column of `{` or the start of an assignment on the current line).
let private tryReadPrecedingKey (line: string) (beforeBraceCol: int) =
    let mutable i = beforeBraceCol - 1
    while i >= 0 && (line.[i] = ' ' || line.[i] = '\t') do
        i <- i - 1
    if i < 0 || line.[i] <> '=' then
        None
    else
        i <- i - 1
        while i >= 0 && (line.[i] = ' ' || line.[i] = '\t') do
            i <- i - 1
        let endIdx = i + 1
        while i >= 0 && isIdentChar line.[i] do
            i <- i - 1
        let startIdx = i + 1
        if endIdx > startIdx then Some(line.Substring(startIdx, endIdx - startIdx)) else None

/// Scan an assignment `key = ...` starting at `col` if the token is immediately
/// followed by `=` (not `==`). Returns `(key, keyLen, rhsStartIndex)`.
let private tryReadAssignmentAt (line: string) (col: int) =
    if col >= line.Length || not (isIdentChar line.[col]) then
        None
    else
        let start = col
        let mutable i = col
        while i < line.Length && isIdentChar line.[i] do
            i <- i + 1
        let keyEnd = i
        while i < line.Length && (line.[i] = ' ' || line.[i] = '\t') do
            i <- i + 1
        if i < line.Length && line.[i] = '=' && (i + 1 >= line.Length || line.[i + 1] <> '=') then
            Some(line.Substring(start, keyEnd - start), keyEnd - start, i + 1)
        else
            None

type private BraceFrame =
    { Key: string option
      Line: int
      Col: int
      Indent: int
      Depth: int
      mutable EventId: string option
      mutable FirstIndentUnderflow: (string * int * int * int) option
      mutable FirstIndentOverflow: (string * int * int) option
      mutable IsSuspectedNestedEvent: bool
      mutable NestedEventReported: bool
      mutable NestedEventStartCol: int }

type private ClosedTopEvent =
    { Key: string
      mutable EventId: string option
      StartLine: int
      ClosedLine: int
      ClosedCol: int
      SuspectedExtraCloseLine: int option
      mutable PrematureReported: bool }

type private UnclosedOuterReport =
    { OuterFrame: BraceFrame
      FirstInnerKey: string
      mutable FirstInnerEventId: string option
      FirstInnerLine: int
      FirstInnerCol: int
      mutable SwallowedCount: int }

type private ScanOutput =
    { BraceIssues: DiagnosticTuple list
      EventIssues: DiagnosticTuple list }

let private displayNameForEvent (eventId: string option) (fallbackKey: string option) =
    match eventId with
    | Some id when not (String.IsNullOrWhiteSpace id) -> id
    | _ -> fallbackKey |> Option.defaultValue "event"

let private displayEventOrLine (eventId: string option) (fallbackKey: string option) (line1: int) =
    match eventId with
    | Some id when not (String.IsNullOrWhiteSpace id) -> sprintf "'%s' (line %d)" id line1
    | _ -> sprintf "'%s' (line %d)" (fallbackKey |> Option.defaultValue "event") line1

let private scanDocumentInternal (prefix: string) (text: string) (filePath: string) (includeRawBraceIssues: bool) (includeEventHeuristics: bool) : ScanOutput =
    let isEvent = includeEventHeuristics && isEventScriptFile filePath
    let lines = text.Split('\n')
    let stack = Stack<BraceFrame>()
    let braceIssues = ResizeArray<DiagnosticTuple>()
    let eventIssues = ResizeArray<DiagnosticTuple>()
    let mutable inString = false
    let mutable quoteLine = 1
    let mutable quoteCol = 0

    let mutable lastClosedTopEvent: ClosedTopEvent option = None
    let mutable currentUnclosedReport: UnclosedOuterReport option = None
    let unclosedReports = ResizeArray<UnclosedOuterReport>()
    let reportedOuterLines = HashSet<int>()
    let nestedEventCandidates = Stack<BraceFrame>()
    let mutable pendingOuterKey: (string * int) option = None

    let outerTopEventFrame () =
        let arr = stack.ToArray()
        if arr.Length = 0 then None
        else
            let bottom = arr.[arr.Length - 1]
            if bottom.Depth = 0 && (bottom.Key |> Option.exists isEventBlockKey) then
                Some bottom
            else
                None

    let ensureUnclosedReport (outer: BraceFrame) (innerKey: string) (innerEventId: string option) (innerLine: int) (innerCol: int) =
        if reportedOuterLines.Add outer.Line then
            let report =
                { OuterFrame = outer
                  FirstInnerKey = innerKey
                  FirstInnerEventId = innerEventId
                  FirstInnerLine = innerLine
                  FirstInnerCol = innerCol
                  SwallowedCount = 1 }
            currentUnclosedReport <- Some report
            unclosedReports.Add report
        else
            match currentUnclosedReport with
            | Some report when report.OuterFrame.Line = outer.Line ->
                report.SwallowedCount <- report.SwallowedCount + 1
            | _ -> ()

    let emitPrematureClose (closed: ClosedTopEvent) (orphanKey: string) (orphanLine: int) (orphanCol: int) (orphanKeyLen: int) =
        if not closed.PrematureReported then
            closed.PrematureReported <- true
            let eventLabel = displayNameForEvent closed.EventId (Some closed.Key)
            let extraHint =
                match closed.SuspectedExtraCloseLine with
                | Some extraLine when extraLine <> closed.ClosedLine ->
                    sprintf " (likely extra '}' around line %d)" extraLine
                | _ -> ""
            let msg =
                sprintf
                    "Top-level '%s' outside any event block; event '%s' (line %d) was closed prematurely at line %d%s"
                    orphanKey
                    eventLabel
                    closed.StartLine
                    closed.ClosedLine
                    extraHint
            let related = ResizeArray<CWRelatedError>()
            related.Add(
                { location = mkPointRange filePath closed.ClosedLine closed.ClosedCol
                  message = "Event closed prematurely here" })
            match closed.SuspectedExtraCloseLine with
            | Some extraLine when extraLine <> closed.ClosedLine ->
                related.Add(
                    { location = mkPointRange filePath extraLine 0
                      message = "Likely extra '}' here" })
            | _ -> ()
            related.Add(
                { location = mkPointRange filePath closed.StartLine 0
                  message = sprintf "Event '%s' started here" eventLabel })
            eventIssues.Add(
                $"{prefix}_EVENT_BLOCK_PREMATURE_CLOSE",
                Severity.Error,
                filePath,
                msg,
                mkSpanRange filePath orphanLine orphanCol orphanKeyLen,
                orphanKeyLen,
                Some(related |> Seq.toList))

    for lineIdx in 0 .. lines.Length - 1 do
        let line = stripTrailingCr lines.[lineIdx]
        let line1 = lineIdx + 1
        let lineIndent = visualIndent line
        let firstNonWs = firstNonWsIndex line
        let mutable col = 0
        pendingOuterKey <- None

        while col < line.Length do
            let ch = line.[col]

            if inString then
                if ch = '\\' && col + 1 < line.Length then
                    // Skip escaped character (e.g. `\"`) so it does not toggle quote state.
                    col <- col + 2
                elif ch = '"' then
                    inString <- false
                    col <- col + 1
                else
                    col <- col + 1
            else
                match ch with
                | '#' ->
                    col <- line.Length
                | '"' ->
                    inString <- true
                    quoteLine <- line1
                    quoteCol <- col
                    col <- col + 1
                | '{' ->
                    let frameKey =
                        tryReadPrecedingKey line col
                        |> Option.orElseWith (fun () -> pendingOuterKey |> Option.map fst)
                    let keyCol =
                        match pendingOuterKey with
                        | Some(_, kc) -> kc
                        | None -> col
                    let frame =
                        { Key = frameKey
                          Line = line1
                          Col = col
                          Indent = lineIndent
                          Depth = stack.Count
                          EventId = None
                          FirstIndentUnderflow = None
                          FirstIndentOverflow = None
                          IsSuspectedNestedEvent = false
                          NestedEventReported = false
                          NestedEventStartCol = keyCol }
                    if isEvent then
                        if frame.Depth >= 1 && (frameKey |> Option.exists isEventBlockKey) then
                            // Check zero-indent / column-0 event header while another brace is open.
                            let looksTopLevel = col = keyCol || keyCol = 0 || lineIndent = 0
                            if keyCol = 0 && outerTopEventFrame().IsSome then
                                frame.IsSuspectedNestedEvent <- true
                                let outer = outerTopEventFrame().Value
                                ensureUnclosedReport outer (frameKey |> Option.defaultValue "event") None line1 keyCol
                                frame.NestedEventReported <- true
                            elif looksTopLevel || frameKey |> Option.exists isEventBlockKey then
                                frame.IsSuspectedNestedEvent <- true
                            if frame.IsSuspectedNestedEvent then
                                nestedEventCandidates.Push frame
                        elif frame.Depth = 0 && (frameKey |> Option.exists isEventBlockKey) then
                            currentUnclosedReport <- None
                    stack.Push frame
                    pendingOuterKey <- None
                    col <- col + 1
                | '}' ->
                    if stack.Count = 0 then
                        if includeRawBraceIssues then
                            braceIssues.Add(
                                $"{prefix}_UNMATCHED_CLOSE_BRACE",
                                Severity.Error,
                                filePath,
                                "Unmatched '}' - no matching '{' found",
                                mkPointRange filePath line1 col,
                                1,
                                None)
                    else
                        let closedFrame = stack.Pop()
                        if isEvent then
                            let isSoleCloser = (col = firstNonWs)
                            if isSoleCloser && lineIndent < closedFrame.Indent then
                                match outerTopEventFrame () with
                                | Some outer when outer.FirstIndentUnderflow.IsNone ->
                                    outer.FirstIndentUnderflow <-
                                        Some(
                                            closedFrame.Key |> Option.defaultValue "{",
                                            closedFrame.Line,
                                            closedFrame.Col,
                                            line1)
                                | _ -> ()
                            elif isSoleCloser && lineIndent > closedFrame.Indent then
                                match outerTopEventFrame () with
                                | Some outer when outer.FirstIndentOverflow.IsNone ->
                                    outer.FirstIndentOverflow <-
                                        Some(
                                            closedFrame.Key |> Option.defaultValue "{",
                                            closedFrame.Line,
                                            line1)
                                | _ -> ()

                            if nestedEventCandidates.Count > 0 && Object.ReferenceEquals(nestedEventCandidates.Peek(), closedFrame) then
                                nestedEventCandidates.Pop() |> ignore

                            if closedFrame.Depth = 0 && (closedFrame.Key |> Option.exists isEventBlockKey) then
                                let extraLine =
                                    closedFrame.FirstIndentOverflow |> Option.map (fun (_, _, closeLine) -> closeLine)
                                lastClosedTopEvent <-
                                    Some
                                        { Key = closedFrame.Key |> Option.defaultValue "event"
                                          EventId = closedFrame.EventId
                                          StartLine = closedFrame.Line
                                          ClosedLine = line1
                                          ClosedCol = col
                                          SuspectedExtraCloseLine = extraLine
                                          PrematureReported = false }
                    col <- col + 1
                | _ when isEvent && isIdentChar ch && (col = 0 || not (isIdentChar line.[col - 1])) ->
                    match tryReadAssignmentAt line col with
                    | Some(key, keyLen, rhsStart) ->
                        if stack.Count = 0 then
                            // At top level of an event file, check for orphaned event child clauses.
                            if topLevelForbiddenEventChildKeys.Contains key then
                                match lastClosedTopEvent with
                                | Some closed -> emitPrematureClose closed key line1 col keyLen
                                | None -> ()
                            elif key.Equals("namespace", StringComparison.OrdinalIgnoreCase) then
                                lastClosedTopEvent <- None
                        else
                            let top = stack.Peek()
                            if key.Equals("id", StringComparison.OrdinalIgnoreCase) then
                                match tryReadRhsToken line rhsStart with
                                | Some(rhsVal, _) ->
                                    if top.EventId.IsNone && (top.Key |> Option.exists isEventBlockKey) then
                                        top.EventId <- Some rhsVal
                                        if top.NestedEventReported then
                                            match currentUnclosedReport with
                                            | Some r when r.FirstInnerLine = top.Line && r.FirstInnerEventId.IsNone ->
                                                r.FirstInnerEventId <- Some rhsVal
                                            | _ -> ()
                                | None -> ()
                            elif top.IsSuspectedNestedEvent && nestedEventDefinitionKeys.Contains key then
                                // Strong proof: a nested `*_event` block contains event-definition fields.
                                match outerTopEventFrame () with
                                | Some outer ->
                                    top.NestedEventReported <- true
                                    ensureUnclosedReport outer (top.Key |> Option.defaultValue "event") top.EventId top.Line top.NestedEventStartCol
                                    match currentUnclosedReport with
                                    | Some r when r.FirstInnerLine = top.Line && r.FirstInnerEventId.IsNone && top.EventId.IsSome ->
                                        r.FirstInnerEventId <- top.EventId
                                    | _ -> ()
                                | None -> ()

                            // Zero-indent `namespace = ...` inside an open event block is also a strong signal.
                            if col = 0 && key.Equals("namespace", StringComparison.OrdinalIgnoreCase) then
                                match outerTopEventFrame () with
                                | Some outer ->
                                    ensureUnclosedReport outer "namespace" None line1 col
                                | None -> ()

                        // Skip past key and `=`? Only advance past the key so `{` and `"` are visited normally.
                        pendingOuterKey <- Some(key, col)
                        col <- col + keyLen
                    | None ->
                        col <- col + 1
                | _ ->
                    col <- col + 1

    if inString && includeRawBraceIssues then
        braceIssues.Add(
            $"{prefix}_UNCLOSED_STRING",
            Severity.Error,
            filePath,
            sprintf "Unclosed string starting at line %d col %d; subsequent braces and blocks are swallowed" quoteLine quoteCol,
            mkPointRange filePath quoteLine quoteCol,
            1,
            None)

    let unclosedFrames = stack.ToArray()
    let remainingUnclosedCount = unclosedFrames.Length

    if includeRawBraceIssues then
        // `stack.ToArray()` is LIFO (innermost first), matching historical behavior.
        for frame in unclosedFrames do
            braceIssues.Add(
                $"{prefix}_MISSING_CLOSE_BRACE",
                Severity.Error,
                filePath,
                sprintf "Missing '}' for '{' opened at line %d col %d" frame.Line frame.Col,
                mkPointRange filePath frame.Line frame.Col,
                1,
                None)

    if isEvent then
        for report in unclosedReports do
            let outer = report.OuterFrame
            let outerLabel = displayNameForEvent outer.EventId outer.Key
            let innerLabel =
                match report.FirstInnerEventId with
                | Some id when not (String.IsNullOrWhiteSpace id) -> id
                | _ -> report.FirstInnerKey
            let swallowedSuffix =
                if report.SwallowedCount > 1 then
                    sprintf " (and %d more event(s))" (report.SwallowedCount - 1)
                else
                    ""
            let causeRange, causeSuffix =
                match outer.FirstIndentUnderflow with
                | Some(openKey, openLine, openCol, mismatchLine) ->
                    mkPointRange filePath openLine openCol,
                    sprintf "likely missing '}' for '%s' opened at line %d (first indentation mismatch at line %d)" openKey openLine mismatchLine
                | None ->
                    let missingCount = if remainingUnclosedCount > 0 then remainingUnclosedCount else 1
                    mkPointRange filePath report.FirstInnerLine report.FirstInnerCol,
                    sprintf "missing %d closing '}'" missingCount
            let msg =
                sprintf
                    "Event '%s' (line %d) is not closed before '%s' (line %d)%s; %s"
                    outerLabel
                    outer.Line
                    innerLabel
                    report.FirstInnerLine
                    swallowedSuffix
                    causeSuffix
            let related = ResizeArray<CWRelatedError>()
            related.Add(
                { location = mkPointRange filePath outer.Line outer.Col
                  message = sprintf "Outer unclosed event %s" (displayEventOrLine outer.EventId outer.Key outer.Line) })
            related.Add(
                { location = mkPointRange filePath report.FirstInnerLine report.FirstInnerCol
                  message = sprintf "Swallowed event '%s' starts here" innerLabel })
            match outer.FirstIndentUnderflow with
            | Some(_, _, _, mismatchLine) ->
                related.Add(
                    { location = mkPointRange filePath mismatchLine 0
                      message = sprintf "First indentation mismatch at line %d" mismatchLine })
            | None -> ()
            eventIssues.Add(
                $"{prefix}_EVENT_BLOCK_UNCLOSED",
                Severity.Error,
                filePath,
                msg,
                causeRange,
                1,
                Some(related |> Seq.toList))

    { BraceIssues = braceIssues |> Seq.toList
      EventIssues = eventIssues |> Seq.toList }

/// Drop-in replacement for Program.fs's `scanBraceIssuesWithPrefix`, now handling
/// escaped quotes (`\"`), reporting unclosed strings, and attaching event-block
/// root-cause diagnostics on `events/**/*.txt` files.
let scanBraceIssuesWithPrefix (prefix: string) (text: string) (filePath: string) : DiagnosticTuple list =
    let scanned = scanDocumentInternal prefix text filePath true (prefix.Equals("CW001", StringComparison.OrdinalIgnoreCase))
    // Place high-signal event root causes and unclosed strings ahead of generic
    // raw brace errors while keeping all precise brace locations.
    let unclosedStrings, otherBraces =
        scanned.BraceIssues |> List.partition (fun (code, _, _, _, _, _, _) -> code.EndsWith("_UNCLOSED_STRING", StringComparison.Ordinal))
    unclosedStrings @ scanned.EventIssues @ otherBraces

let scanBraceIssues (text: string) (filePath: string) : DiagnosticTuple list =
    scanBraceIssuesWithPrefix "CW001" text filePath

/// Lightweight structural check for event files that parsed cleanly via CKParser
/// (e.g. a missing `}` balanced by a stray `}` later in the file, or an extra `}`
/// closing an event early leaving orphaned clauses at top level).
let analyzeHealthyEventFileStructure (filePath: string) (text: string) : DiagnosticTuple list =
    if not (isEventScriptFile filePath) then
        []
    else
        (scanDocumentInternal "CW001" text filePath false true).EventIssues

/// Split a script into top-level line fragments, properly skipping `#` comments
/// and escaped quotes (`\"`). Resets `brokenDepth` after an unmatched top-level
/// `}` so following healthy blocks can still be recovered independently.
let splitTopLevelFragments (text: string) : (int * int * string) list =
    let lines = text.Split('\n')
    let fragments = ResizeArray<int * int * string>()
    let mutable depth = 0
    let mutable startLine = 0
    let mutable inString = false
    let mutable brokenDepth = false
    for lineIdx in 0 .. lines.Length - 1 do
        let line = lines.[lineIdx]
        let mutable col = 0
        while col < line.Length do
            let ch = line.[col]
            if inString then
                if ch = '\\' && col + 1 < line.Length then
                    col <- col + 2
                elif ch = '"' then
                    inString <- false
                    col <- col + 1
                else
                    col <- col + 1
            else
                match ch with
                | '#' -> col <- line.Length
                | '"' ->
                    inString <- true
                    col <- col + 1
                | '{' ->
                    depth <- depth + 1
                    col <- col + 1
                | '}' ->
                    if depth = 0 then brokenDepth <- true
                    else depth <- depth - 1
                    col <- col + 1
                | _ ->
                    col <- col + 1
        if depth = 0 && not inString then
            if not brokenDepth then
                let fragmentText = String.Join("\n", lines.[startLine .. lineIdx]).Trim()
                if fragmentText.Length > 0 then
                    fragments.Add(startLine + 1, lineIdx + 1, fragmentText)
                startLine <- lineIdx + 1
            else
                // Recover at the next line after a stray top-level `}`.
                brokenDepth <- false
                startLine <- lineIdx + 1
    if startLine < lines.Length then
        let fragmentText = String.Join("\n", lines.[startLine .. lines.Length - 1]).Trim()
        if fragmentText.Length > 0 then
            fragments.Add(startLine + 1, lines.Length, fragmentText)
    fragments |> Seq.toList

let scanRecoveryIssuesWithPrefix (prefix: string) (text: string) (filePath: string) : DiagnosticTuple list =
    let fragments = splitTopLevelFragments text
    let mutable parsedHealthy = 0
    let issues = ResizeArray<DiagnosticTuple>()
    for (startLine, endLine, fragmentText) in fragments do
        let hasFragBraceIssue =
            (scanDocumentInternal prefix fragmentText filePath true false).BraceIssues |> List.isEmpty |> not
        if not hasFragBraceIssue then
            match CKParser.parseString fragmentText filePath with
            | Success _ -> parsedHealthy <- parsedHealthy + 1
            | Failure(msg, p, _) ->
                let line = startLine + int p.Position.Line - 1
                let col = int p.Position.Column
                let pos = mkPointRange filePath line col
                issues.Add(
                    $"{prefix}_RECOVERY_SKIPPED_BLOCK",
                    Severity.Warning,
                    filePath,
                    sprintf "Skipped structurally invalid top-level block around lines %d-%d: %s" startLine endLine msg,
                    pos,
                    1,
                    None)
    if parsedHealthy > 0 then
        issues.Add(
            $"{prefix}_STRUCTURAL_RECOVERY",
            Severity.Information,
            filePath,
            sprintf "Parser recovery parsed %d healthy top-level block(s); rule diagnostics may be stale until the syntax error is fixed." parsedHealthy,
            mkPointRange filePath 1 0,
            1,
            None)
    issues |> Seq.toList

let scanRecoveryIssues (text: string) (filePath: string) : DiagnosticTuple list =
    scanRecoveryIssuesWithPrefix "CW001" text filePath

/// Unified parse-failure pipeline reused by single-file lint, startup workspace
/// loading, and background validation so diagnostics match across all paths.
let analyzeParseFailure (prefix: string) (filePath: string) (text: string) (fparsecMsg: string) (fparsecPos: FParsec.Position) : DiagnosticTuple list =
    let pos = mkPointRange filePath (int fparsecPos.Line) (int fparsecPos.Column)
    let parserDiag: DiagnosticTuple = (prefix, Severity.Error, filePath, fparsecMsg, pos, 0, None)
    let braceIssues = scanBraceIssuesWithPrefix prefix text filePath
    let recoveryIssues = scanRecoveryIssuesWithPrefix prefix text filePath
    parserDiag :: (braceIssues @ recoveryIssues)

// ---- Broken event snapshot & cross-file missing-event correlation ----------

let private causePriority (code: string) =
    if code.EndsWith("_UNCLOSED_STRING", StringComparison.Ordinal) then 1
    elif code.EndsWith("_EVENT_BLOCK_UNCLOSED", StringComparison.Ordinal) then 2
    elif code.EndsWith("_EVENT_BLOCK_PREMATURE_CLOSE", StringComparison.Ordinal) then 3
    elif code.EndsWith("_MISSING_CLOSE_BRACE", StringComparison.Ordinal) then 4
    elif code.EndsWith("_UNMATCHED_CLOSE_BRACE", StringComparison.Ordinal) then 5
    elif code.EndsWith("_RECOVERY_SKIPPED_BLOCK", StringComparison.Ordinal) then 6
    elif code.Equals("CW001", StringComparison.OrdinalIgnoreCase) then 7
    else 99

let private oneLine (text: string) =
    if String.IsNullOrEmpty text then ""
    else Regex.Replace(text.Trim(), @"\s+", " ")

let private pickPrimaryCause (filePath: string) (diagnostics: DiagnosticTuple list) (fallback: BrokenEventCause option) =
    let best =
        diagnostics
        |> List.filter (fun (code, _, _, _, _, _, _) -> code.StartsWith("CW001", StringComparison.OrdinalIgnoreCase))
        |> List.sortBy (fun (code, _, _, _, rng, _, _) -> causePriority code, int rng.StartLine, int rng.StartColumn)
        |> List.tryHead
    match best with
    | Some(_, _, _, msg, rng, _, _) ->
        Some
            { SourceFile = filePath
              CauseLine = max 1 (int rng.StartLine)
              CauseCol = max 0 (int rng.StartColumn)
              CauseSummary = oneLine msg }
    | None -> fallback

/// Extract declared `namespace`s and event `id`s from a broken event file with a
/// linear text scan (works even when CKParser cannot produce an AST).
let extractBrokenEventSnapshot (filePath: string) (text: string) (primaryCause: BrokenEventCause option) : BrokenEventFileSnapshot option =
    if not (isEventScriptFile filePath) then
        None
    else
        let cause =
            match primaryCause with
            | Some c -> Some c
            | None ->
                let scanned = scanBraceIssues text filePath
                pickPrimaryCause filePath scanned None
        match cause with
        | None -> None
        | Some resolvedCause ->
            let lines = text.Split('\n')
            let namespaces = ResizeArray<string>()
            let seenNamespaces = HashSet<string>(StringComparer.OrdinalIgnoreCase)
            let declarations = ResizeArray<BrokenEventDeclaration>()
            let seenEventIds = HashSet<string>(StringComparer.OrdinalIgnoreCase)
            let mutable inString = false
            let mutable depth = 0
            let mutable pendingKey: string option = None
            let frameIsEvent = Stack<bool>()
            let frameSawId = Stack<bool>()

            let currentFrameIsEvent () =
                frameIsEvent.Count > 0 && frameIsEvent.Peek()

            for lineIdx in 0 .. lines.Length - 1 do
                let line = stripTrailingCr lines.[lineIdx]
                let line1 = lineIdx + 1
                let mutable col = 0
                pendingKey <- None
                while col < line.Length do
                    let ch = line.[col]
                    if inString then
                        if ch = '\\' && col + 1 < line.Length then
                            col <- col + 2
                        elif ch = '"' then
                            inString <- false
                            col <- col + 1
                        else
                            col <- col + 1
                    else
                        match ch with
                        | '#' -> col <- line.Length
                        | '"' ->
                            inString <- true
                            col <- col + 1
                        | '{' ->
                            let key = tryReadPrecedingKey line col |> Option.orElse pendingKey
                            frameIsEvent.Push(key |> Option.exists isEventBlockKey)
                            frameSawId.Push(false)
                            depth <- depth + 1
                            pendingKey <- None
                            col <- col + 1
                        | '}' ->
                            if depth > 0 then
                                depth <- depth - 1
                                if frameIsEvent.Count > 0 then frameIsEvent.Pop() |> ignore
                                if frameSawId.Count > 0 then frameSawId.Pop() |> ignore
                            col <- col + 1
                        | _ when isIdentChar ch && (col = 0 || not (isIdentChar line.[col - 1])) ->
                            match tryReadAssignmentAt line col with
                            | Some(key, keyLen, rhsStart) ->
                                if key.Equals("namespace", StringComparison.OrdinalIgnoreCase) then
                                    match tryReadRhsToken line rhsStart with
                                    | Some(ns, _) when not (String.IsNullOrWhiteSpace ns) && seenNamespaces.Add ns ->
                                        namespaces.Add ns
                                    | _ -> ()
                                elif key.Equals("id", StringComparison.OrdinalIgnoreCase) then
                                    match tryReadRhsToken line rhsStart with
                                    | Some(eventId, idCol) when not (String.IsNullOrWhiteSpace eventId) ->
                                        let inEvent = currentFrameIsEvent ()
                                        let looksLikeEventId = eventId.Contains('.')
                                        if (inEvent || looksLikeEventId) && not (frameSawId.Count > 0 && frameSawId.Peek() && not looksLikeEventId) then
                                            if inEvent && frameSawId.Count > 0 && not (frameSawId.Peek()) then
                                                frameSawId.Pop() |> ignore
                                                frameSawId.Push(true)
                                            if looksLikeEventId && seenEventIds.Add eventId then
                                                declarations.Add(
                                                    { EventId = eventId
                                                      Line = line1
                                                      Col = idCol })
                                    | _ -> ()
                                pendingKey <- Some key
                                col <- col + keyLen
                            | None ->
                                col <- col + 1
                        | _ ->
                            col <- col + 1

            Some
                { FilePath = filePath
                  Namespaces = namespaces |> Seq.toList
                  Declarations = declarations |> Seq.toList
                  Cause = resolvedCause }

let buildBrokenEventSnapshotFromDiagnostics (filePath: string) (text: string) (diagnostics: DiagnosticTuple list) : BrokenEventFileSnapshot option =
    match pickPrimaryCause filePath diagnostics None with
    | None -> None
    | Some cause -> extractBrokenEventSnapshot filePath text (Some cause)

let buildBrokenEventIndex (snapshots: seq<BrokenEventFileSnapshot>) : BrokenEventIndex =
    let sorted =
        snapshots
        |> Seq.sortBy (fun s -> s.FilePath.Replace('\\', '/').ToLowerInvariant(), s.FilePath)
        |> Seq.toList
    let mutable byEventId = Map.empty<string, BrokenEventDeclaration * BrokenEventCause>
    let mutable byNamespace = Map.empty<string, BrokenEventCause>
    for snap in sorted do
        for decl in snap.Declarations do
            let key = decl.EventId.ToLowerInvariant()
            if not (byEventId.ContainsKey key) then
                byEventId <- byEventId |> Map.add key (decl, snap.Cause)
        for ns in snap.Namespaces do
            let key = ns.ToLowerInvariant()
            if not (byNamespace.ContainsKey key) then
                byNamespace <- byNamespace |> Map.add key snap.Cause
    { ByEventId = byEventId
      ByNamespace = byNamespace }

let private cw240EventPattern =
    Regex(@"^Expected value of type event(?:\.[A-Za-z0-9_.:-]+)?, got '([^']+)'(?:\s*\(did you mean '[^']+'\?\))?$", RegexOptions.Compiled)

let private cw222EventPattern =
    Regex(@"^The event id (\S+) is not defined$", RegexOptions.Compiled)

let private displayFileName (filePath: string) =
    let normalized = filePath.Replace('\\', '/')
    let idx = normalized.IndexOf("/events/", StringComparison.OrdinalIgnoreCase)
    if idx >= 0 then normalized.Substring(idx + 1)
    else
        let fileName = Path.GetFileName normalized
        if String.IsNullOrEmpty fileName then normalized else fileName

let private appendUniqueRelated (existing: CWRelatedError list option) (additions: CWRelatedError list) =
    let baseList = existing |> Option.defaultValue []
    let seen = HashSet<string>(StringComparer.Ordinal)
    let result = ResizeArray<CWRelatedError>()
    let addItem (item: CWRelatedError) =
        let key = sprintf "%s|%d|%d|%s" (item.location.FileName.Replace('\\', '/').ToLowerInvariant()) item.location.StartLine item.location.StartColumn item.message
        if seen.Add key then
            result.Add item
    for item in baseList do addItem item
    for item in additions do addItem item
    Some(result |> Seq.toList)

let private tryExtractMissingEventId (code: string) (message: string) =
    if code.Equals("CW240", StringComparison.OrdinalIgnoreCase) then
        let m = cw240EventPattern.Match message
        if m.Success then Some(m.Groups.[1].Value) else None
    elif code.Equals("CW222", StringComparison.OrdinalIgnoreCase) then
        let m = cw222EventPattern.Match message
        if m.Success then Some(m.Groups.[1].Value) else None
    else
        None

/// Enrich missing-event diagnostics (`CW240` for `event` / `event.*` and `CW222`)
/// with single-line root-cause suffixes and clickable `relatedInformation` pointing
/// directly at the broken event file's root-cause line and event declaration line.
let annotateMissingEventDiagnostics (index: BrokenEventIndex) (diagnostics: DiagnosticTuple list) : DiagnosticTuple list =
    if index.ByEventId.IsEmpty && index.ByNamespace.IsEmpty then
        diagnostics
    else
        diagnostics
        |> List.map (fun ((code, sev, file, msg, rng, keyLen, related) as item) ->
            match tryExtractMissingEventId code msg with
            | None -> item
            | Some eventId ->
                let eventKey = eventId.ToLowerInvariant()
                match index.ByEventId |> Map.tryFind eventKey with
                | Some(decl, cause) ->
                    let shortFile = displayFileName cause.SourceFile
                    let summary = oneLine cause.CauseSummary
                    let newMsg = sprintf "%s — event file '%s' broke at line %d: %s" msg shortFile cause.CauseLine summary
                    let additions =
                        [ { location = mkPointRange cause.SourceFile cause.CauseLine cause.CauseCol
                            message = sprintf "Event file error root cause: %s" summary }
                          { location = mkSpanRange cause.SourceFile decl.Line decl.Col decl.EventId.Length
                            message = sprintf "Event '%s' is declared here, but could not be loaded because this file failed to parse" decl.EventId } ]
                    (code, sev, file, newMsg, rng, keyLen, appendUniqueRelated related additions)
                | None ->
                    let dotIdx = eventId.IndexOf('.')
                    if dotIdx > 0 then
                        let ns = eventId.Substring(0, dotIdx)
                        match index.ByNamespace |> Map.tryFind (ns.ToLowerInvariant()) with
                        | Some cause ->
                            let shortFile = displayFileName cause.SourceFile
                            let summary = oneLine cause.CauseSummary
                            let newMsg = sprintf "%s — namespace '%s' event file '%s' broke at line %d: %s" msg ns shortFile cause.CauseLine summary
                            let additions =
                                [ { location = mkPointRange cause.SourceFile cause.CauseLine cause.CauseCol
                                    message = sprintf "Event file for namespace '%s' has a parse/structure error here: %s" ns summary } ]
                            (code, sev, file, newMsg, rng, keyLen, appendUniqueRelated related additions)
                        | None -> item
                    else
                        item)
