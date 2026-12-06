module DiagnosticMerge

open System
open LSP.Types

/// Replace only the diagnostics owned by a partial validation pass.
/// LSP publishDiagnostics replaces the complete list for a URI, so callers must
/// merge partial results with diagnostics produced by other passes first.
let replaceDomain
    (belongsToDomain: Diagnostic -> bool)
    (existing: Diagnostic list)
    (refreshed: Diagnostic list)
    =
    let preserved = existing |> List.filter (belongsToDomain >> not)
    let replacements = refreshed |> List.filter belongsToDomain
    preserved @ replacements

/// Parser, brace-scan, and structural-recovery diagnostics all use CW001 or a
/// CW001_* sub-code and are produced by the immediate per-file lint pass.
let isParserDiagnostic (diagnostic: Diagnostic) =
    diagnostic.code
    |> Option.exists (fun code -> code.StartsWith("CW001", StringComparison.OrdinalIgnoreCase))

let isDynamicExpansion (code: string option) (message: string) (relatedMessages: string seq) =
    let hasDynamicCode =
        code
        |> Option.exists (fun c -> c.StartsWith("CW274", StringComparison.OrdinalIgnoreCase))

    hasDynamicCode
    || message.Contains("results in an error", StringComparison.OrdinalIgnoreCase)
    || (relatedMessages |> Seq.exists (fun m -> m = "Related source"))

let isDynamicExpansionDiagnostic (diagnostic: Diagnostic) =
    isDynamicExpansion diagnostic.code diagnostic.message (diagnostic.relatedInformation |> Seq.map (fun r -> r.message))

/// CW codes whose diagnostics are produced by localisation validation. Keep
/// this list synchronized with LOCALISATION_CODES in client diagnosticI18n.ts.
let private localisationDiagnosticCodes =
    set
        [ "CW100"; "CW225"; "CW226"; "CW234"; "CW254"; "CW255"
          "CW256"; "CW257"; "CW258"; "CW259"; "CW260"; "CW266"
          "CW268"; "CW275" ]

let isLocalisationDiagnostic (diagnostic: Diagnostic) =
    diagnostic.code
    |> Option.exists (fun code ->
        let baseCode = code.Split('_').[0].ToUpperInvariant()
        localisationDiagnosticCodes.Contains baseCode)

/// Deferred dynamic revalidation currently recomputes rule and localisation
/// diagnostics, but not parser diagnostics. Diagnostics without a code are
/// conservatively left to their original producer.
let isDeferredValidationDiagnostic (diagnostic: Diagnostic) =
    diagnostic.code.IsSome && not (isParserDiagnostic diagnostic)

let mergeDeferredValidationDiagnostics existing refreshed =
    replaceDomain isDeferredValidationDiagnostic existing refreshed

/// A background full recomputation of a file (the event fan-out drain) owns every
/// rule diagnostic of that file, but not the two domains other producers own:
/// parser diagnostics come from the immediate per-file lint pass and localisation
/// diagnostics from the localisation domain, which never runs in this pass. Only
/// the remaining rule diagnostics may be replaced wholesale.
let isDeferredRuleDiagnostic (diagnostic: Diagnostic) =
    isDeferredValidationDiagnostic diagnostic
    && not (isLocalisationDiagnostic diagnostic)

let mergeDeferredRuleDiagnostics existing refreshed =
    replaceDomain isDeferredRuleDiagnostic existing refreshed

let mergeDeferredDefinitionDiagnostics existing refreshed =
    replaceDomain isDynamicExpansionDiagnostic existing refreshed

/// A deferred dynamic pass must include the files that currently carry
/// expansion diagnostics in the same bounded batch as the newly requested
/// files. Scheduling those diagnostic files after every pass lets two stable
/// groups of real errors continually requeue each other.
let planDeferredDynamicRevalidationBatch
    (normalisePath: string -> string)
    (maxFiles: int)
    (requestedFiles: string list)
    (diagnosticFiles: string list)
    =
    let capacity = max 0 maxFiles
    let distinctSorted files =
        files
        |> List.distinctBy normalisePath
        |> List.sortBy normalisePath

    let requested =
        requestedFiles
        |> distinctSorted
        |> List.truncate capacity
    let requestedKeys = requested |> List.map normalisePath |> Set.ofList
    let remainingCapacity = capacity - requested.Length
    let diagnosticCleanup =
        diagnosticFiles
        |> distinctSorted
        |> List.filter (normalisePath >> requestedKeys.Contains >> not)
        |> List.truncate remainingCapacity

    requested @ diagnosticCleanup


/// Document versions only supersede a diagnostic snapshot when both sides are
/// editor-backed. Disk revalidation and closed files intentionally have no
/// document version and must not be treated as stale for that reason alone.
let isValidatedDocumentVersionStale validatedVersion currentVersion =
    match validatedVersion, currentVersion with
    | Some validated, Some current -> validated <> current
    | _ -> false

/// A per-file lint of a dynamic definition sees the raw template, not every
/// parameterized call-site expansion. It owns direct/parser diagnostics and
/// must preserve the expansion diagnostics until deferred validation replaces
/// that complementary domain.
let mergeImmediateDefinitionDiagnostics existing refreshed =
    replaceDomain (isDynamicExpansionDiagnostic >> not) existing refreshed

type AggregatedDiagnosticItem =
    { file: string
      code: string
      message: string
      severity: string
      line: int
      column: int }

type AggregatedDiagnosticsResult =
    { totalErrors: int
      totalWarnings: int
      matched: int
      items: AggregatedDiagnosticItem list }

/// Deduplicates diagnostics across files using an injective 5-tuple key
/// `(normalisedLowerFile, line, col, code, message)` and applies exact severity
/// filtering (non-cumulative) with a bounded page `limit`.
let aggregateDiagnostics
    (severityToString: DiagnosticSeverity option -> string)
    (severityFilter: string option)
    (limit: int)
    (entries: seq<string * Diagnostic list>)
    : AggregatedDiagnosticsResult =
    let desired =
        severityFilter
        |> Option.bind (fun s ->
            let norm = s.ToLowerInvariant()
            if norm = "" || norm = "all" then None else Some norm)
    let severityOk sev =
        match desired with
        | None -> true
        | Some d -> sev = d
    let maxItems = max 0 limit
    let mutable totalErrors = 0
    let mutable totalWarnings = 0
    let mutable matched = 0
    let seen = System.Collections.Generic.HashSet<struct (string * int * int * string * string)>()
    let collected = ResizeArray<AggregatedDiagnosticItem>()

    for rawPath, diagnostics in entries do
        let filePath = rawPath.Replace('\\', '/')
        let fileKey = filePath.ToLowerInvariant()
        for d in diagnostics do
            let sev = severityToString d.severity
            let code = d.code |> Option.defaultValue ""
            let key = struct (fileKey, d.range.start.line, d.range.start.character, code, d.message)
            if seen.Add key then
                if sev = "error" then totalErrors <- totalErrors + 1
                elif sev = "warning" then totalWarnings <- totalWarnings + 1
                if severityOk sev then
                    matched <- matched + 1
                    if collected.Count < maxItems then
                        collected.Add(
                            { file = filePath
                              code = code
                              message = d.message
                              severity = sev
                              line = d.range.start.line
                              column = d.range.start.character })

    { totalErrors = totalErrors
      totalWarnings = totalWarnings
      matched = matched
      items = List.ofSeq collected }
