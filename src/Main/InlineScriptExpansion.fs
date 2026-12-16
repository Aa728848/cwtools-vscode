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

/// Expand every inline_script call in a file's source text. The caller supplies
/// the template lookup (normalized id -> raw template text). Unresolved,
/// recursive and over-limit calls are left as written and reported in Warnings.
let expandFile (filePath: string) (fileText: string) (readTemplate: string -> string option) : InlineScriptExpansionResult =
    let source = fileText.Replace("\r\n", "\n").Replace("\r", "\n")
    let warnings = ResizeArray<string>()
    let mutable expandedCount = 0
    let addWarning (message: string) =
        if not (warnings.Contains message) then warnings.Add message
    let rec expandText (text: string) (arguments: Map<string, string>) (depth: int) (active: Set<string>) : string =
        let substituted = substituteParameters text arguments
        if not (substituted.Contains(inlineScriptKey, StringComparison.OrdinalIgnoreCase)) then substituted
        else
            match parseRoot filePath substituted with
            | None ->
                if depth = 0 then addWarning "无法解析当前文件，已原样显示。"
                substituted
            | Some root ->
                let spans = collectInvocationSpans substituted root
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
                                    elif depth >= MaxInlineScriptDepth then
                                        addWarning(sprintf "inline_script '%s' 超过最大嵌套深度 %d。" templateId MaxInlineScriptDepth)
                                        None
                                    elif active.Contains templateId then
                                        addWarning(sprintf "inline_script '%s' 存在循环引用，已保留原调用。" templateId)
                                        None
                                    elif expandedCount >= MaxExpandedCalls then
                                        addWarning(sprintf "inline_script 展开超过 %d 次，已保留其余调用。" MaxExpandedCalls)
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
    if expanded.Length > MaxExpandedTextChars then
        addWarning(sprintf "inline_script 展开结果超过 %d 字符，已原样显示。" MaxExpandedTextChars)
        { Text = source; ExpandedCount = expandedCount; Warnings = warnings |> Seq.toList }
    else
        { Text = expanded; ExpandedCount = expandedCount; Warnings = warnings |> Seq.toList }


/// Builds the normalized template lookup from the loaded game entities. Workspace
/// and vanilla files already participate in this snapshot; the first definition wins.
let templateLookupFromEntities (entities: seq<struct (Entity * 'T)>) : string -> string option =
    let templates = Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    for struct (entity, _) in entities do
        let logical = entity.logicalpath.Replace('\\', '/')
        let marker = "common/inline_scripts/"
        let index = logical.IndexOf(marker, StringComparison.OrdinalIgnoreCase)
        if index >= 0 then
            let id = normalizeTemplateId (logical.Substring(index))
            if id <> "" && not (templates.ContainsKey id) then
                try
                    if System.IO.File.Exists entity.filepath then
                        templates.[id] <- System.IO.File.ReadAllText entity.filepath
                with _ -> ()
    fun id ->
        match templates.TryGetValue id with
        | true, value -> Some value
        | _ -> None
