module Main.ConditionalBlockValidation

open System
open CWTools.Common
open CWTools.Games
open CWTools.Utilities.Position

/// CW291 - Stellaris scripted effect / trigger / value parameters can be gated
/// with conditional blocks (`[[PARAM] ... ]` / `[[!PARAM] ... ]`, documented in
/// vanilla `common/scripted_effects/99_advanced_documentation.txt`). The game's
/// macro expander does not nest them, so a block written inside another block is
/// not a legal second level.
///
/// The engine itself tolerates the shape: CommonValidation.applyBracketConditionals
/// and resolveInlineBracketConditionals both track bracket depth and resolve the
/// inner group against the outer one, so nothing reports the nesting.
///
/// Assigned CW291: docs/diagnostic-codes.md publishes CW001-CW290 and states a
/// published code never changes meaning.
let diagnosticCode = "CW291"

/// Invalid syntax rather than style: the inner group is evaluated inside the
/// outer group's text, so it cannot mean what the author wrote.
let diagnosticSeverity = Severity.Error

type ConditionalNestingFinding =
    { Code: string
      Severity: Severity
      Range: range
      Message: string
      KeyLength: int }

/// Conditional blocks only exist in PDX script text (`.txt`). Localisation YAML
/// uses `[[` for an escaped literal bracket and shader files use `[[` for a
/// preprocessor block, so both must stay out of this scan.
let private isScriptFile (filePath: string) =
    filePath.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)

let private mayContainConditionalBlocks (text: string) =
    text.Contains("[[", StringComparison.Ordinal)

/// Length of a `[[PARAM]` / `[[!PARAM]` opener starting at `start`, or 0 when the
/// brackets there are not a conditional opener. The opener token includes its own
/// closing bracket, so the scanner counts blocks instead of raw brackets.
let private openerLength (line: string) (start: int) =
    let length = line.Length
    let mutable i = start + 2

    let skipSpaces () =
        while i < length && (line.[i] = ' ' || line.[i] = '\t') do
            i <- i + 1

    skipSpaces ()

    if i < length && line.[i] = '!' then
        i <- i + 1
        skipSpaces ()

    let nameStart = i

    while i < length && (Char.IsLetterOrDigit line.[i] || line.[i] = '_') do
        i <- i + 1

    if i = nameStart then
        0
    else
        skipSpaces ()
        if i < length && line.[i] = ']' then i - start + 1 else 0

let findings (filePath: string) (text: string) : ConditionalNestingFinding list =
    if not (isScriptFile filePath) || not (mayContainConditionalBlocks text) then
        []
    else
        let results = ResizeArray<ConditionalNestingFinding>()
        let lines = text.Split('\n')
        let mutable depth = 0
        let mutable inString = false

        for lineIndex in 0 .. lines.Length - 1 do
            let line = lines.[lineIndex]
            let mutable column = 0

            while column < line.Length do
                let ch = line.[column]

                if ch = '#' && not inString then
                    // The parser strips end-of-line comments before expanding macros.
                    column <- line.Length
                elif ch = '\\' && inString then
                    // `\"` inside a quoted string is a literal quote (the parser's
                    // quotedCharSnippet / escapedChar), so it must not toggle the state.
                    column <- column + 2
                elif ch = '"' then
                    inString <- not inString
                    column <- column + 1
                elif ch = '[' && not inString && column + 1 < line.Length && line.[column + 1] = '[' then
                    let opener = openerLength line column

                    if opener = 0 then
                        column <- column + 1
                    else
                        if depth > 0 then
                            let openerText = line.Substring(column, opener)

                            results.Add(
                                { Code = diagnosticCode
                                  Severity = diagnosticSeverity
                                  Range =
                                    mkRange
                                        filePath
                                        (mkPos (lineIndex + 1) column)
                                        (mkPos (lineIndex + 1) (column + opener))
                                  Message =
                                    sprintf
                                        "Nested conditional parameter block '%s' - a [[PARAM] block cannot contain another [[PARAM] block"
                                        openerText
                                  KeyLength = 0 }
                            )

                        depth <- depth + 1
                        column <- column + opener
                elif ch = ']' && not inString then
                    if depth > 0 then depth <- depth - 1
                    column <- column + 1
                else
                    column <- column + 1

        results |> Seq.toList

/// Tuple shape consumed by Program.fs's publish pipeline:
/// (code, severity, fileName, message, range, keyLength, relatedErrors).
let toErrorTuple (finding: ConditionalNestingFinding) =
    ( finding.Code
      , finding.Severity
      , finding.Range.FileName
      , finding.Message
      , finding.Range
      , finding.KeyLength
      , (None: (CWRelatedError list) option) )

let diagnostics (filePath: string) (text: string) =
    findings filePath text |> List.map toErrorTuple
