module Main.InlineScriptExpansion

open System
open System.Collections.Generic
open System.Text
open System.Text.RegularExpressions
open CWTools.Parser
open CWTools.Process
open CWTools.Games
open CWTools.Utilities.Position
open CWTools.Utilities.Utils

type InlineScriptExpansionResult =
    { Text: string
      ExpandedCount: int
      Warnings: string list }

type private InvocationSpan =
    { StartOffset: int
      EndOffset: int
      TemplatePath: string option
      Arguments: Map<string, string> }

[<Literal>]
let private MaxInlineScriptDepth = 16

[<Literal>]
let private MaxExpandedCalls = 5000

[<Literal>]
let private MaxExpandedTextChars = 2000000

let private placeholderPattern =
    Regex(@"\$([A-Za-z_][A-Za-z0-9_]*)(?:\|([^$]*))?\$", RegexOptions.Compiled)

let private inlineScriptKey = "inline_script"
let private scriptKey = "script"

/// Canonical lookup key for a template reference: lowercase POSIX relative path,
/// with the common/inline_scripts prefix and .txt suffix removed.
let normalizeTemplateId (path: string) =
    let normalized = path.Trim().Trim('"').Replace('\\', '/')
    let prefix = "common/inline_scripts/"
    let relative =
        if normalized.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) then
            normalized.Substring(prefix.Length)
        else normalized
    let withoutExtension =
        if relative.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) then
            relative.Substring(0, relative.Length - 4)
        else relative
    withoutExtension.Trim('/').ToLowerInvariant()

let private lineStartOffsets (text: string) =
    let starts = ResizeArray<int>()
    starts.Add 0
    for i = 0 to text.Length - 1 do
        if text.[i] = '\n' then starts.Add(i + 1)
    starts.ToArray()

let private offsetsOfRange (textLength: int) (starts: int array) (span: range) =
    let startLine = int span.StartLine
    let endLine = int span.EndLine
    if startLine < 1 || endLine < startLine || endLine > starts.Length then None
    else
        let startOffset = starts.[startLine - 1] + int span.StartColumn
        let endOffset = starts.[endLine - 1] + int span.EndColumn
        if startOffset >= 0 && endOffset >= startOffset && endOffset <= textLength then Some(startOffset, endOffset)
        else None

let private parseRoot (filePath: string) (text: string) =
    try
        match CKParser.parseString text filePath with
        | FParsec.CharParsers.Success(statements, _, _) ->
            Some(ProcessCore.processNodeBasic "root" (mkZeroFile filePath) statements)
        | _ -> None
    with _ -> None

let private isIdentChar (ch: char) =
    Char.IsLetterOrDigit ch || ch = '_' || ch = '.' || ch = '-'

let private skipWs (text: string) (start: int) =
    let mutable i = start
    while i < text.Length && (text.[i] = ' ' || text.[i] = '\t' || text.[i] = '\r' || text.[i] = '\n') do
        i <- i + 1
    i

let private skipWsAndComments (text: string) (start: int) =
    let mutable i = start
    let mutable keepGoing = true
    while keepGoing && i < text.Length do
        let ch = text.[i]
        if ch = ' ' || ch = '\t' || ch = '\r' || ch = '\n' then
            i <- i + 1
        elif ch = '#' then
            while i < text.Length && text.[i] <> '\n' do i <- i + 1
        else
            keepGoing <- false
    i

let private readQuotedEnd (text: string) (quoteStart: int) =
    let mutable i = quoteStart + 1
    let mutable closed = false
    while i < text.Length && not closed do
        if text.[i] = '\\' && i + 1 < text.Length then
            i <- i + 2
        elif text.[i] = '"' then
            closed <- true
            i <- i + 1
        else
            i <- i + 1
    i

let private parseFallbackBlockArgs (body: string) =
    let mutable templatePath: string option = None
    let mutable args = Map.empty<string, string>
    let mutable i = 0
    let mutable depth = 0
    while i < body.Length do
        let ch = body.[i]
        if ch = '#' then
            while i < body.Length && body.[i] <> '\n' do i <- i + 1
        elif ch = '"' then
            i <- readQuotedEnd body i
        elif ch = '{' then
            depth <- depth + 1
            i <- i + 1
        elif ch = '}' then
            depth <- max 0 (depth - 1)
            i <- i + 1
        elif depth = 0 && (Char.IsLetter ch || ch = '_') then
            let keyStart = i
            while i < body.Length && isIdentChar body.[i] do i <- i + 1
            let key = body.Substring(keyStart, i - keyStart)
            let eqPos = skipWs body i
            if eqPos < body.Length && body.[eqPos] = '=' && (eqPos + 1 >= body.Length || body.[eqPos + 1] <> '=') then
                let mutable valStart = eqPos + 1
                while valStart < body.Length && (body.[valStart] = ' ' || body.[valStart] = '\t') do
                    valStart <- valStart + 1
                if valStart < body.Length && body.[valStart] = '"' then
                    let valEnd = readQuotedEnd body valStart
                    let raw = body.Substring(valStart, valEnd - valStart)
                    let unquoted = if raw.Length >= 2 then raw.Substring(1, raw.Length - 2) else ""
                    if key.Equals(scriptKey, StringComparison.OrdinalIgnoreCase) then
                        if not (String.IsNullOrWhiteSpace unquoted) then templatePath <- Some unquoted
                    else
                        args <- args.Add(key.ToLowerInvariant(), unquoted)
                    i <- valEnd
                elif valStart < body.Length && body.[valStart] = '{' then
                    depth <- depth + 1
                    i <- valStart + 1
                elif valStart < body.Length && body.[valStart] = '@' && valStart + 1 < body.Length && body.[valStart + 1] = '[' then
                    let mutable exprEnd = valStart + 2
                    while exprEnd < body.Length && body.[exprEnd] <> ']' && body.[exprEnd] <> '\n' do
                        exprEnd <- exprEnd + 1
                    if exprEnd < body.Length && body.[exprEnd] = ']' then exprEnd <- exprEnd + 1
                    let raw = body.Substring(valStart, exprEnd - valStart).Trim()
                    if not (key.Equals(scriptKey, StringComparison.OrdinalIgnoreCase)) then
                        args <- args.Add(key.ToLowerInvariant(), raw)
                    i <- exprEnd
                else
                    let mutable valEnd = valStart
                    while valEnd < body.Length
                          && body.[valEnd] <> ' ' && body.[valEnd] <> '\t'
                          && body.[valEnd] <> '\r' && body.[valEnd] <> '\n'
                          && body.[valEnd] <> '#' && body.[valEnd] <> '}' do
                        valEnd <- valEnd + 1
                    let raw = body.Substring(valStart, valEnd - valStart).Trim()
                    if key.Equals(scriptKey, StringComparison.OrdinalIgnoreCase) then
                        if not (String.IsNullOrWhiteSpace raw) then templatePath <- Some raw
                    elif raw <> "" then
                        args <- args.Add(key.ToLowerInvariant(), raw)
                    else
                        args <- args.Add(key.ToLowerInvariant(), "")
                    i <- valEnd
            else
                i <- max (keyStart + 1) eqPos
        else
            i <- i + 1
    templatePath, args

/// Lightweight comment/quote/brace-aware fallback scanner used when CKParser
/// rejects a substituted template (for example `key = ""` expanded to an empty RHS).
let private collectInvocationSpansFallback (text: string) =
    let found = ResizeArray<InvocationSpan>()
    let mutable i = 0
    while i < text.Length do
        let ch = text.[i]
        if ch = '#' then
            while i < text.Length && text.[i] <> '\n' do i <- i + 1
        elif ch = '"' then
            i <- readQuotedEnd text i
        elif (ch = 'i' || ch = 'I')
             && i + inlineScriptKey.Length <= text.Length
             && text.Substring(i, inlineScriptKey.Length).Equals(inlineScriptKey, StringComparison.OrdinalIgnoreCase)
             && (i = 0 || not (isIdentChar text.[i - 1]))
             && (i + inlineScriptKey.Length >= text.Length || not (isIdentChar text.[i + inlineScriptKey.Length])) then
            let keyStart = i
            let eqPos = skipWsAndComments text (i + inlineScriptKey.Length)
            if eqPos < text.Length && text.[eqPos] = '=' && (eqPos + 1 >= text.Length || text.[eqPos + 1] <> '=') then
                let valStart = skipWsAndComments text (eqPos + 1)
                if valStart < text.Length && text.[valStart] = '{' then
                    let mutable j = valStart + 1
                    let mutable depth = 1
                    while j < text.Length && depth > 0 do
                        let cj = text.[j]
                        if cj = '#' then
                            while j < text.Length && text.[j] <> '\n' do j <- j + 1
                        elif cj = '"' then
                            j <- readQuotedEnd text j
                        elif cj = '{' then
                            depth <- depth + 1
                            j <- j + 1
                        elif cj = '}' then
                            depth <- depth - 1
                            j <- j + 1
                        else
                            j <- j + 1
                    if depth = 0 then
                        let body = text.Substring(valStart + 1, j - valStart - 2)
                        let templatePath, args = parseFallbackBlockArgs body
                        found.Add
                            { StartOffset = keyStart
                              EndOffset = j
                              TemplatePath = templatePath
                              Arguments = args }
                        i <- j
                    else
                        i <- valStart + 1
                elif valStart < text.Length && text.[valStart] = '"' then
                    let valEnd = readQuotedEnd text valStart
                    let raw = text.Substring(valStart, valEnd - valStart)
                    let unquoted = (if raw.Length >= 2 then raw.Substring(1, raw.Length - 2) else "").Trim()
                    found.Add
                        { StartOffset = keyStart
                          EndOffset = valEnd
                          TemplatePath = if String.IsNullOrWhiteSpace unquoted then None else Some unquoted
                          Arguments = Map.empty }
                    i <- valEnd
                else
                    let mutable valEnd = valStart
                    while valEnd < text.Length
                          && text.[valEnd] <> ' ' && text.[valEnd] <> '\t'
                          && text.[valEnd] <> '\r' && text.[valEnd] <> '\n'
                          && text.[valEnd] <> '#' && text.[valEnd] <> '}' do
                        valEnd <- valEnd + 1
                    if valEnd > valStart then
                        let raw = text.Substring(valStart, valEnd - valStart).Trim()
                        found.Add
                            { StartOffset = keyStart
                              EndOffset = valEnd
                              TemplatePath = if String.IsNullOrWhiteSpace raw then None else Some raw
                              Arguments = Map.empty }
                        i <- valEnd
                    else
                        i <- valStart + 1
            else
                i <- i + inlineScriptKey.Length
        else
            i <- i + 1
    found |> Seq.toList

let private collectInvocationSpans (text: string) (root: Node) =
    let starts = lineStartOffsets text
    let found = ResizeArray<InvocationSpan>()
    let addInvocation (position: range) (templatePath: string option) (arguments: Map<string, string>) =
        match offsetsOfRange text.Length starts position with
        | Some(startOffset, endOffset) when endOffset > startOffset ->
            found.Add
                { StartOffset = startOffset
                  EndOffset = endOffset
                  TemplatePath = templatePath
                  Arguments = arguments }
        | _ -> ()
    let scriptOfNode (node: Node) =
        let readPath (leaf: Leaf) = leaf.ValueText.Trim().Trim('"')
        node.Nodes
        |> Seq.tryFind (fun child -> child.Key.Equals(scriptKey, StringComparison.OrdinalIgnoreCase))
        |> Option.bind (fun child -> child.Values |> Seq.tryHead |> Option.map readPath)
        |> Option.orElseWith (fun () ->
            node.Values
            |> Seq.tryFind (fun leaf -> leaf.Key.Equals(scriptKey, StringComparison.OrdinalIgnoreCase))
            |> Option.map readPath)
        |> Option.bind (fun value -> if String.IsNullOrWhiteSpace value then None else Some value)
    let argumentsOfNode (node: Node) =
        node.Values
        |> Seq.choose (fun leaf ->
            if leaf.Key.Equals(scriptKey, StringComparison.OrdinalIgnoreCase) || String.IsNullOrWhiteSpace leaf.Key then None
            else Some(leaf.Key.ToLowerInvariant(), leaf.ValueText.Trim().Trim('"')))
        |> Map.ofSeq
    let rec visit (node: Node) =
        for child in node.All do
            match child with
            | NodeC childNode when childNode.Key.Equals(inlineScriptKey, StringComparison.OrdinalIgnoreCase) ->
                addInvocation childNode.Position (scriptOfNode childNode) (argumentsOfNode childNode)
                visit childNode
            | NodeC childNode -> visit childNode
            | LeafC leaf when leaf.Key.Equals(inlineScriptKey, StringComparison.OrdinalIgnoreCase) ->
                let value = leaf.ValueText.Trim().Trim('"')
                addInvocation leaf.Position (if String.IsNullOrWhiteSpace value then None else Some value) Map.empty
            | _ -> ()
    visit root
    found |> Seq.toList |> List.sortBy (fun item -> item.StartOffset)

let private substituteParameters (text: string) (arguments: Map<string, string>) =
    placeholderPattern.Replace(
        text,
        MatchEvaluator(fun m ->
            let name = m.Groups.[1].Value.ToLowerInvariant()
            match Map.tryFind name arguments with
            | Some value -> value
            | None ->
                let fallback = m.Groups.[2]
                if fallback.Success then fallback.Value else m.Value))

let private indentationAt (text: string) (offset: int) =
    let mutable lineStart = offset
    while lineStart > 0 && text.[lineStart - 1] <> '\n' do lineStart <- lineStart - 1
    let mutable index = lineStart
    while index < offset && (text.[index] = ' ' || text.[index] = '\t') do index <- index + 1
    if index = offset then text.Substring(lineStart, offset - lineStart) else ""

let private indentBody (indent: string) (body: string) =
    let trimmed = body.TrimStart([| '\r'; '\n' |]).TrimEnd([| '\r'; '\n' |])
    if trimmed = "" then ""
    else
        let lines = trimmed.Split('\n')
        for index = 1 to lines.Length - 1 do
            lines.[index] <- indent + lines.[index]
        String.Join("\n", lines)

let private lineNumberAt (text: string) (offset: int) =
    let mutable line = 1
    for index = 0 to min (offset - 1) (text.Length - 1) do
        if text.[index] = '\n' then line <- line + 1
    line

/// Expand every inline_script call in a file's source text with explicit limits.
/// Unresolved, recursive and over-limit calls are left as written and reported in Warnings.
let expandFileWithLimits
    (maxDepth: int)
    (maxCalls: int)
    (maxChars: int)
    (filePath: string)
    (fileText: string)
    (readTemplate: string -> string option)
    : InlineScriptExpansionResult =
    let source = fileText.Replace("\r\n", "\n").Replace("\r", "\n")
    let warnings = ResizeArray<string>()
    let mutable expandedCount = 0
    let addWarning (message: string) =
        if not (warnings.Contains message) then warnings.Add message
    let rec expandText (text: string) (arguments: Map<string, string>) (depth: int) (active: Set<string>) : string =
        let substituted = substituteParameters text arguments
        if not (substituted.Contains(inlineScriptKey, StringComparison.OrdinalIgnoreCase)) then substituted
        else
            let spans =
                match parseRoot filePath substituted with
                | Some root -> collectInvocationSpans substituted root
                | None ->
                    // Fallback scanner keeps multi-level expansion working when a substituted
                    // template contains partial syntax or empty RHS values (e.g. `foo = ""`).
                    let fallback = collectInvocationSpansFallback substituted
                    if fallback.IsEmpty && depth = 0 then
                        addWarning "无法解析当前文件，已原样显示。"
                    fallback
            if spans.IsEmpty then substituted
            else
                let builder = StringBuilder()
                let mutable cursor = 0
                for span in spans do
                    if span.StartOffset >= cursor && span.EndOffset <= substituted.Length && span.EndOffset > span.StartOffset then
                        builder.Append(substituted, cursor, span.StartOffset - cursor) |> ignore
                        let original = substituted.Substring(span.StartOffset, span.EndOffset - span.StartOffset)
                        let replacement =
                            match span.TemplatePath with
                            | None ->
                                addWarning(sprintf "第 %d 行的 inline_script 缺少 script 路径。" (lineNumberAt substituted span.StartOffset))
                                None
                            | Some rawPath ->
                                let templateId = normalizeTemplateId rawPath
                                if String.IsNullOrWhiteSpace templateId then
                                    addWarning(sprintf "第 %d 行的 inline_script 路径为空。" (lineNumberAt substituted span.StartOffset))
                                    None
                                elif depth >= maxDepth then
                                    addWarning(sprintf "inline_script '%s' 超过最大嵌套深度 %d。" templateId maxDepth)
                                    None
                                elif active.Contains templateId then
                                    addWarning(sprintf "inline_script '%s' 存在循环引用，已保留原调用。" templateId)
                                    None
                                elif expandedCount >= maxCalls then
                                    addWarning(sprintf "inline_script 展开超过 %d 次，已保留其余调用。" maxCalls)
                                    None
                                else
                                    match readTemplate templateId with
                                    | None ->
                                        addWarning(sprintf "未找到 inline_script 模板 '%s'。" templateId)
                                        None
                                    | Some template ->
                                        expandedCount <- expandedCount + 1
                                        let normalizedTemplate = template.Replace("\r\n", "\n").Replace("\r", "\n")
                                        let body = expandText normalizedTemplate span.Arguments (depth + 1) (active.Add templateId)
                                        Some(indentBody (indentationAt substituted span.StartOffset) body)
                        builder.Append(match replacement with Some value -> value | None -> original) |> ignore
                        cursor <- span.EndOffset
                builder.Append(substituted, cursor, substituted.Length - cursor) |> ignore
                builder.ToString()
    let expanded = expandText source Map.empty 0 Set.empty
    if expanded.Length > maxChars then
        addWarning(sprintf "inline_script 展开结果超过 %d 字符，已原样显示。" maxChars)
        { Text = source; ExpandedCount = expandedCount; Warnings = warnings |> Seq.toList }
    else
        { Text = expanded; ExpandedCount = expandedCount; Warnings = warnings |> Seq.toList }

/// Expand every inline_script call in a file's source text. The caller supplies
/// the template lookup (normalized id -> raw template text). Unresolved,
/// recursive and over-limit calls are left as written and reported in Warnings.
let expandFile (filePath: string) (fileText: string) (readTemplate: string -> string option) : InlineScriptExpansionResult =
    expandFileWithLimits MaxInlineScriptDepth MaxExpandedCalls MaxExpandedTextChars filePath fileText readTemplate


/// Builds the normalized template lookup from the loaded game entities. Workspace
/// and vanilla files already participate in this snapshot; the first definition wins.
/// 当提供 `tryReadOpenDocument` 时优先使用编辑器内未保存的文本，避免预览读到旧磁盘内容。
let templateLookupFromEntities
    (entities: seq<struct (Entity * 'T)>)
    (tryReadOpenDocument: (string -> string option) option)
    : string -> string option =
    let templates = Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    for struct (entity, _) in entities do
        let logical = entity.logicalpath.Replace('\\', '/')
        let marker = "common/inline_scripts/"
        let index = logical.IndexOf(marker, StringComparison.OrdinalIgnoreCase)
        if index >= 0 then
            let id = normalizeTemplateId (logical.Substring(index))
            if id <> "" && not (templates.ContainsKey id) then
                let openText = tryReadOpenDocument |> Option.bind (fun reader -> reader entity.filepath)
                match openText with
                | Some text -> templates.[id] <- text
                | None ->
                    try
                        if System.IO.File.Exists entity.filepath then
                            templates.[id] <- System.IO.File.ReadAllText(entity.filepath, System.Text.Encoding.UTF8)
                    with _ -> ()
    fun id ->
        match templates.TryGetValue id with
        | true, value -> Some value
        | _ -> None
