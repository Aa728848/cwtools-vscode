#load "../TestHelpers.fsx"
#load "DiagnosticInvalidation.fs"

open System
open CWTools.Main.DiagnosticInvalidation
open TestHelpers

let check = checkNamed
let acknowledge domain path state =
    match tryAdmit domain path state with
    | Some token -> complete true token state
    | None -> failwithf "Expected admission for %s" path

let targeted = empty |> invalidate Domain.NonLocalisation (Targeted(Set.ofList [ "b"; "a" ]))
check "targeted a" (isPending Domain.NonLocalisation "a" targeted)
check "targeted b" (isPending Domain.NonLocalisation "b" targeted)
check "targeted excludes c" (not (isPending Domain.NonLocalisation "c" targeted))
check "deterministic paths" (pendingPaths Domain.NonLocalisation [ "b"; "a"; "b" ] targeted = [ "a"; "b" ])

let globalState = empty |> invalidate Domain.NonLocalisation GlobalUnknown
check "global unknown" (isPending Domain.NonLocalisation "not-seen-before" globalState)
let globalAck = acknowledge Domain.NonLocalisation "one" globalState
check "exact per-file acknowledge" (not (isPending Domain.NonLocalisation "one" globalAck))
check "other globally pending" (isPending Domain.NonLocalisation "two" globalAck)

let coalesced =
    empty
    |> invalidate Domain.NonLocalisation (Targeted(Set.ofList [ "a"; "b" ]))
    |> invalidate Domain.NonLocalisation (Targeted(Set.ofList [ "b"; "c" ]))
check "coalescing" (pendingPaths Domain.NonLocalisation [ "c"; "b"; "a" ] coalesced = [ "a"; "b"; "c" ])
let promoted = coalesced |> invalidate Domain.NonLocalisation GlobalUnknown
check "promotion" (isPending Domain.NonLocalisation "unrelated" promoted)

// A targeted invalidation after GlobalUnknown advances the exact path beyond the global epoch.
let globalThenTargeted0 = empty |> invalidate Domain.NonLocalisation GlobalUnknown
let globalToken = tryAdmit Domain.NonLocalisation "x" globalThenTargeted0 |> Option.get
let globalThenTargeted1 = globalThenTargeted0 |> invalidate Domain.NonLocalisation (Targeted(Set.singleton "x"))
let targetedToken = tryAdmit Domain.NonLocalisation "x" globalThenTargeted1 |> Option.get
check "global-to-targeted advances epoch" (admissionEpoch targetedToken > admissionEpoch globalToken)
let globalThenTargeted2 = complete true globalToken globalThenTargeted1
check "global token stale after targeted" (isPending Domain.NonLocalisation "x" globalThenTargeted2)
let globalThenTargeted3 = complete true targetedToken globalThenTargeted2
check "targeted token completes latest" (not (isPending Domain.NonLocalisation "x" globalThenTargeted3))
check "unrelated remains globally pending" (isPending Domain.NonLocalisation "other" globalThenTargeted3)

check "loc domain" (domainForFile FileKind.Localisation = Domain.Localisation)
check "nonloc domain" (domainForFile FileKind.NonLocalisation = Domain.NonLocalisation)
let locOnly = empty |> invalidate Domain.Localisation GlobalUnknown
check "loc pending" (isPending Domain.Localisation "x.yml" locOnly)
check "loc does not dirty nonloc" (not (isPending Domain.NonLocalisation "x.txt" locOnly))
let nonLocOnly = empty |> invalidate Domain.NonLocalisation GlobalUnknown
check "nonloc does not dirty loc" (not (isPending Domain.Localisation "x.yml" nonLocOnly))

// Epochs and admission tokens are domain-scoped even for the same path.
let cross0 =
    empty
    |> invalidate Domain.Localisation (Targeted(Set.singleton "same"))
    |> invalidate Domain.NonLocalisation (Targeted(Set.singleton "same"))
let locToken = tryAdmit Domain.Localisation "same" cross0 |> Option.get
let nonLocToken = tryAdmit Domain.NonLocalisation "same" cross0 |> Option.get
check "token records loc domain" (admissionDomain locToken = Domain.Localisation)
check "token records nonloc domain" (admissionDomain nonLocToken = Domain.NonLocalisation)
let cross1 = cross0 |> invalidate Domain.Localisation (Targeted(Set.singleton "same"))
check "loc epoch advances independently" ((tryAdmit Domain.Localisation "same" cross1 |> Option.map admissionEpoch) > Some(admissionEpoch locToken))
check "nonloc epoch unchanged" ((tryAdmit Domain.NonLocalisation "same" cross1 |> Option.map admissionEpoch) = Some(admissionEpoch nonLocToken))
let cross2 = complete true locToken cross1
check "stale loc token rejected" (isPending Domain.Localisation "same" cross2)
let cross3 = complete true nonLocToken cross2
check "nonloc token completes own domain" (not (isPending Domain.NonLocalisation "same" cross3))
check "nonloc completion does not complete loc" (isPending Domain.Localisation "same" cross3)

let stale0 = empty |> invalidate Domain.NonLocalisation (Targeted(Set.singleton "x"))
let staleToken = tryAdmit Domain.NonLocalisation "x" stale0 |> Option.get
let stale1 = stale0 |> invalidate Domain.NonLocalisation (Targeted(Set.singleton "x"))
let stale2 = complete true staleToken stale1
check "stale admission rejected" (isPending Domain.NonLocalisation "x" stale2)
check "new admission epoch" ((tryAdmit Domain.NonLocalisation "x" stale2 |> Option.map admissionEpoch) > Some(admissionEpoch staleToken))

let deleted = targeted |> delete "a"
check "delete targeted" (not (isPending Domain.NonLocalisation "a" deleted))
let deletedGlobal = globalAck |> delete "one"
check "delete forgets global acknowledgement" (isPending Domain.NonLocalisation "one" deletedGlobal)

let failed0 = empty |> invalidate Domain.NonLocalisation (Targeted(Set.singleton "failed"))
let failedToken = tryAdmit Domain.NonLocalisation "failed" failed0 |> Option.get
let failed1 = complete false failedToken failed0
check "failure remains pending" (isPending Domain.NonLocalisation "failed" failed1)


// Effective freshness is domain-specific: rules/types do not stale localisation.
check "loc effective epoch ignores rules/types"
    (sameEffectiveModelEpoch Domain.Localisation 7L 1L 2L 9L 7L 99L 100L 9L)
check "loc effective epoch observes game"
    (not (sameEffectiveModelEpoch Domain.Localisation 7L 1L 2L 9L 8L 1L 2L 9L))
check "loc effective epoch observes localisation"
    (not (sameEffectiveModelEpoch Domain.Localisation 7L 1L 2L 9L 7L 1L 2L 10L))
check "nonloc effective epoch ignores localisation"
    (sameEffectiveModelEpoch Domain.NonLocalisation 7L 1L 2L 9L 7L 1L 2L 100L)
check "nonloc effective epoch observes rules/types"
    (not (sameEffectiveModelEpoch Domain.NonLocalisation 7L 1L 2L 9L 7L 1L 3L 9L))

// Each target must retain the exact token captured before its computation.
let crossTarget0 = empty |> invalidate Domain.NonLocalisation (Targeted(Set.ofList [ "source"; "target" ]))
let targetBeforeCompute = tryAdmit Domain.NonLocalisation "target" crossTarget0
let crossTarget1 = crossTarget0 |> invalidate Domain.NonLocalisation (Targeted(Set.singleton "target"))
let targetBeforePublish = tryAdmit Domain.NonLocalisation "target" crossTarget1
check "cross-target stale admission rejected" (not (sameAdmission targetBeforeCompute targetBeforePublish))

let background0 = empty |> invalidate Domain.NonLocalisation GlobalUnknown
let backgroundBeforeCompute = tryAdmit Domain.NonLocalisation "workspace-file" background0
let background1 = background0 |> invalidate Domain.NonLocalisation GlobalUnknown
check "background epoch change rejected"
    (not (sameAdmission backgroundBeforeCompute (tryAdmit Domain.NonLocalisation "workspace-file" background1)))

let localisation0 = empty |> invalidate Domain.Localisation (Targeted(Set.singleton "x.yml"))
let localisationBeforeCompute = tryAdmit Domain.Localisation "x.yml" localisation0
let localisation1 = localisation0 |> invalidate Domain.Localisation (Targeted(Set.singleton "x.yml"))
check "localisation newer invalidation rejected"
    (not (sameAdmission localisationBeforeCompute (tryAdmit Domain.Localisation "x.yml" localisation1)))

let knownUnion = knownPaths [ [ "closed-b"; "loaded-a" ]; [ "loaded-a"; "closed-a" ]; [ "state-c" ] ]
check "known resources union includes loaded closed and state paths"
    (knownUnion = [ "closed-a"; "closed-b"; "loaded-a"; "state-c" ])
let queueBatch, queueRemainder = boundedSnapshot 2 [ "d"; "b"; "a"; "c"; "a" ]
check "bounded queue snapshot deterministic" (queueBatch = [ "a"; "b" ])
check "bounded queue snapshot preserves remainder" (queueRemainder = [ "c"; "d" ])

let scalePaths = [ for i in 0 .. 5657 -> sprintf "path-%04d" i ]
let scaleState = empty |> invalidate Domain.NonLocalisation (Targeted(Set.ofList scalePaths))
let scalePending = pendingPaths Domain.NonLocalisation (List.rev scalePaths) scaleState
check "5658 no truncation" (scalePending.Length = 5658)
check "5658 deterministic first" (scalePending.Head = "path-0000")
check "5658 deterministic last" (List.last scalePending = "path-5657")

let drainTracker = Tracker()
drainTracker.Invalidate(Domain.NonLocalisation, GlobalUnknown)
let mutable remainingKnown = scalePaths
let mutable drained = 0
while not remainingKnown.IsEmpty do
    let batch = drainTracker.PendingPaths(Domain.NonLocalisation, scalePaths) |> List.truncate 73
    check "bounded production-style drain makes progress" (not batch.IsEmpty)
    for path in batch do
        let admission = drainTracker.TryAdmit(Domain.NonLocalisation, path) |> Option.get
        drainTracker.Complete(true, admission)
    drained <- drained + batch.Length
    remainingKnown <- drainTracker.PendingPaths(Domain.NonLocalisation, scalePaths)
check "5658 bounded drain complete" (drained = 5658)
check "5658 bounded drain leaves none" (drainTracker.PendingPaths(Domain.NonLocalisation, scalePaths).IsEmpty)
let drainedCounts = drainTracker.Counts(Domain.NonLocalisation)
check "5658 global drain compacts acknowledged overrides" (drainedCounts.AcknowledgedOverrides = 0)
check "5658 global drain retains no per-path history" (drainedCounts.RetainedEntries = 0)

// Repeated workspace churn must not retain completed targeted paths.
let churnTracker = Tracker()
for i in 0 .. 9999 do
    let path = sprintf "churn-%05d" i
    churnTracker.Invalidate(Domain.NonLocalisation, Targeted(Set.singleton path))
    let admission = churnTracker.TryAdmit(Domain.NonLocalisation, path) |> Option.get
    churnTracker.Complete(true, admission)
    if i % 997 = 0 then
        let current = churnTracker.Counts(Domain.NonLocalisation)
        check "10k churn stays compact during processing" (current.RetainedEntries = 0)
let churnCounts = churnTracker.Counts(Domain.NonLocalisation)
check "10k churn leaves no targeted history" (churnCounts.TargetedRequired = 0)
check "10k churn leaves no acknowledgement history" (churnCounts.AcknowledgedOverrides = 0)

// During a partial global drain, reconciliation bounds exceptions to current known paths.
let partialTracker = Tracker()
partialTracker.Invalidate(Domain.NonLocalisation, GlobalUnknown)
let oldKnown = [ for i in 0 .. 9999 -> sprintf "old-%05d" i ]
for path in oldKnown do
    let admission = partialTracker.TryAdmit(Domain.NonLocalisation, path) |> Option.get
    partialTracker.Complete(true, admission)
let replacementKnown = [ for i in 0 .. 36 -> sprintf "current-%02d" i ]
partialTracker.ReconcileKnownPaths(Domain.NonLocalisation, replacementKnown)
let partialCounts = partialTracker.Counts(Domain.NonLocalisation)
check "reconcile drops workspace-history acknowledgements" (partialCounts.AcknowledgedOverrides = 0)
check "retained entries bounded by current known targeted paths" (partialCounts.RetainedEntries <= replacementKnown.Length)
check "replacement paths remain globally pending" (partialTracker.PendingPaths(Domain.NonLocalisation, replacementKnown) = replacementKnown)

let tracker = Tracker()
tracker.Invalidate(Domain.NonLocalisation, Targeted(Set.singleton "thread-safe"))
let trackerToken = tracker.TryAdmit(Domain.NonLocalisation, "thread-safe") |> Option.get
tracker.Invalidate(Domain.NonLocalisation, Targeted(Set.singleton "thread-safe"))
tracker.Complete(true, trackerToken)
check "tracker rejects stale completion" (tracker.IsPending(Domain.NonLocalisation, "thread-safe"))
let currentTrackerToken = tracker.TryAdmit(Domain.NonLocalisation, "thread-safe") |> Option.get
tracker.Complete(true, currentTrackerToken)
check "tracker completes current admission" (not (tracker.IsPending(Domain.NonLocalisation, "thread-safe")))
tracker.Delete("thread-safe")
check "tracker delete removes targeted state" (not (tracker.IsPending(Domain.NonLocalisation, "thread-safe")))
tracker.Invalidate(Domain.NonLocalisation, Targeted(Set.singleton "thread-safe"))
check "delete and recreate admits a new targeted generation" (tracker.TryAdmit(Domain.NonLocalisation, "thread-safe").IsSome)
let recreatedToken = tracker.TryAdmit(Domain.NonLocalisation, "thread-safe") |> Option.get
tracker.Complete(true, recreatedToken)
check "recreated path completes normally" (not (tracker.IsPending(Domain.NonLocalisation, "thread-safe")))
check "delete recreate leaves no retained history" (tracker.Counts(Domain.NonLocalisation).RetainedEntries = 0)

// cwtools.ai.revalidateAll marks both domains globally and lets the bounded
// deferred drain work the epochs off. Reproduce that exact invalidation pair:
// every known path of each domain must become pending, so one call really does
// queue the whole workspace instead of a single touched file.
let revalidateAllTracker = Tracker()
let revalidateAllKnown = [ "a/common/x.txt"; "a/localisation/y.yml"; "a/common/z.txt" ]
revalidateAllTracker.Invalidate(Domain.NonLocalisation, GlobalUnknown)
revalidateAllTracker.Invalidate(Domain.Localisation, GlobalUnknown)
let revalidateAllSorted = List.sort revalidateAllKnown
check
    "revalidateAll queues every known non-localisation path"
    (revalidateAllTracker.PendingPaths(Domain.NonLocalisation, revalidateAllKnown) = revalidateAllSorted)
check
    "revalidateAll queues every known localisation path"
    (revalidateAllTracker.PendingPaths(Domain.Localisation, revalidateAllKnown) = revalidateAllSorted)
for path in revalidateAllKnown do
    match revalidateAllTracker.TryAdmit(Domain.NonLocalisation, path) with
    | Some admission -> revalidateAllTracker.Complete(true, admission)
    | None -> failwithf "Expected a revalidateAll admission for %s" path
check
    "the revalidateAll drain admits and completes every queued file"
    (List.forall (fun path -> not (revalidateAllTracker.IsPending(Domain.NonLocalisation, path))) revalidateAllKnown)

// Program.fs wiring: the freshness response must separate a file that was never
// validated from a superseded snapshot, and revalidateAll must stay a write
// command so callers cannot treat the global drain as a side-effect-free read.
let programSource = System.IO.File.ReadAllText(System.IO.Path.Combine(__SOURCE_DIRECTORY__, "Program.fs"))
let commandsSource = System.IO.File.ReadAllText(System.IO.Path.Combine(__SOURCE_DIRECTORY__, "..", "LSP", "Commands.fs"))

let freshStart = programSource.IndexOf("// - cwtools.ai.getDiagnosticsFresh -", StringComparison.Ordinal)
let freshEnd = programSource.IndexOf("// - cwtools.ai.getAllDiagnostics -", freshStart, StringComparison.Ordinal)
check "the getDiagnosticsFresh response block stays discoverable" (freshStart >= 0 && freshEnd > freshStart)
let freshBlock = programSource.Substring(freshStart, freshEnd - freshStart)

let occurrences (needle: string) (haystack: string) =
    let mutable index = haystack.IndexOf(needle, StringComparison.Ordinal)
    let mutable count = 0

    while index >= 0 do
        count <- count + 1
        index <- haystack.IndexOf(needle, index + needle.Length, StringComparison.Ordinal)

    count

/// The response literal is column-aligned, so the guards compare against a
/// whitespace-collapsed copy instead of the raw layout.
let normaliseWhitespace (text: string) =
    System.Text.RegularExpressions.Regex.Replace(text, @"\s+", " ")

check
    "a file without a diagnostic-state entry reports validated=false"
    (freshBlock.Contains("\"validated\", JsonValue.Boolean false", StringComparison.Ordinal))
check
    "both freshness branches publish the validated flag"
    (occurrences "\"validated\"" freshBlock = 2)
check
    "the validated branch reports validated=true"
    (occurrences "\"validated\", JsonValue.Boolean true" (normaliseWhitespace freshBlock) = 1)

check
    "revalidateAll has an executeCommand branch"
    (programSource.Contains("command = \"cwtools.ai.revalidateAll\"", StringComparison.Ordinal))
check
    "revalidateAll is registered as a write command"
    (commandsSource.Contains("writeCmd \"cwtools.ai.revalidateAll\"", StringComparison.Ordinal))
check
    "revalidateAll is never registered as a read command"
    (not (commandsSource.Contains("readCmd \"cwtools.ai.revalidateAll\"", StringComparison.Ordinal)))

// The pending tracker is filtered to non-localisation paths, so the localisation
// epoch revalidateAll marks globally has no per-file consumer. Its unit of work
// is the whole recomputation published by the delayedLocUpdate chain, and the
// flag is the only thing that schedules it — assert the wiring directly.
let revalidateAllStart =
    programSource.IndexOf("// - cwtools.ai.revalidateAll -", StringComparison.Ordinal)
let revalidateAllEnd =
    programSource.IndexOf("// - cwtools.ai.parseFragment -", revalidateAllStart, StringComparison.Ordinal)
check
    "the revalidateAll response block stays discoverable"
    (revalidateAllStart >= 0 && revalidateAllEnd > revalidateAllStart)
let revalidateAllBlock = programSource.Substring(revalidateAllStart, revalidateAllEnd - revalidateAllStart)
check
    "revalidateAll sets the delayed localisation flag so the localisation epoch has a consumer"
    (revalidateAllBlock.Contains("delayedLocUpdate <- true", StringComparison.Ordinal))

// An event fan-out marks its referrers dirty and then schedules them onto the
// background full-recomputation drain. Marking without scheduling is the defect this
// guards: the referrer stayed stale until a focus-time recomputation happened to
// cover it, so the problems panel lagged behind the file.
let ruleSchedulerStart =
    programSource.IndexOf("let scheduleDeferredRuleRevalidation files =", StringComparison.Ordinal)
let ruleSchedulerEnd =
    programSource.IndexOf("//-Lightweight bracket scanner -", ruleSchedulerStart, StringComparison.Ordinal)
check
    "the rule revalidation scheduler block stays discoverable"
    (ruleSchedulerStart >= 0 && ruleSchedulerEnd > ruleSchedulerStart)
let ruleSchedulerBlock = programSource.Substring(ruleSchedulerStart, ruleSchedulerEnd - ruleSchedulerStart)
check
    "marking an event referrer dirty schedules it instead of only marking it stale"
    (ruleSchedulerBlock.Contains("scheduleDeferredRuleRevalidationImpl queued", StringComparison.Ordinal))
check
    "event referrers are dirtied with the types/rules kinds, never with dynamicParameters"
    (ruleSchedulerBlock.Contains("markFilePendingGlobalRevalidation path", StringComparison.Ordinal)
     && not (ruleSchedulerBlock.Contains("markFilePendingDynamicRevalidation", StringComparison.Ordinal)))

let ruleDrainStart =
    programSource.IndexOf("let revalidateDeferredRuleFiles (files: string list) =", StringComparison.Ordinal)
let ruleDrainEnd =
    programSource.IndexOf("let refreshDynamicCallSitesForDefinition", ruleDrainStart, StringComparison.Ordinal)
check
    "the rule revalidation batch block stays discoverable"
    (ruleDrainStart >= 0 && ruleDrainEnd > ruleDrainStart)
let ruleDrainBlock = programSource.Substring(ruleDrainStart, ruleDrainEnd - ruleDrainStart)

// Regression: the dynamic drain republishes only the call-site expansion domain, so
// a rule-domain error such as CW240 "technology does not exist" survives a background
// recomputation untouched. The rule drain must therefore never filter results down to
// expansion errors, and must publish the complete rule diagnostic set instead.
check
    "the rule fan-out drain never applies the dynamic-parameter diagnostic filter"
    (not (ruleDrainBlock.Contains("isDynamicParameterError", StringComparison.Ordinal)))
check
    "the rule fan-out drain publishes the complete rule diagnostic set of the file"
    (ruleDrainBlock.Contains("DiagnosticMerge.mergeDeferredRuleDiagnostics", StringComparison.Ordinal))
check
    "the rule fan-out drain shares the dynamic drain debounce"
    (ruleDrainBlock.Contains("max 0 dynamicDeferDelayMs", StringComparison.Ordinal))
check
    "the rule fan-out drain shares the dynamic drain batch bound"
    (ruleDrainBlock.Contains("dynamicDeferMaxFiles", StringComparison.Ordinal))
check
    "the rule fan-out drain keeps its own single-flight flag"
    (occurrences "deferredRuleRevalidationInFlight <- true" programSource = 1)
check
    "the rule fan-out drain keeps its own bounded snapshot replenishment"
    (ruleDrainBlock.Contains("restockDeferredRulePaths ()", StringComparison.Ordinal))

// Every referrer-producing path must take the rule drain. Routing ordinary type
// definitions (technology and friends) to the dynamic drain is the defect this
// guards: their referrers report CW240, which the expansion-domain merge preserves
// verbatim, so the headline "technology does not exist" error would never clear in
// the background. Both fan-out fork points call the rule scheduler directly.
check
    "both fan-out fork points schedule the rule drain directly"
    (occurrences "scheduleDeferredRuleRevalidation revalidateFiles" programSource = 2)
check
    "no fan-out fork point still routes referrers to the dynamic drain"
    (not (programSource.Contains("scheduleDeferredDynamicRevalidation revalidateFiles", StringComparison.Ordinal)))
check
    "the removed route union leaves no symbol behind"
    (not (programSource.Contains("deferredRevalidationRouteForPath", StringComparison.Ordinal))
     && not (programSource.Contains("FullDiagnosticRevalidation", StringComparison.Ordinal))
     && not (programSource.Contains("DynamicExpansionRevalidation", StringComparison.Ordinal)))
check
    "the stale-only event marker has no remaining callers"
    (not (programSource.Contains("markDeferredRevalidationStale", StringComparison.Ordinal)))

// The rule drain publishes the rule domain, and CW274 expansion diagnostics satisfy
// isDeferredRuleDiagnostic, so it owns that domain too. The two consistency
// mechanisms the dynamic drain pairs with expansion-domain publication must come
// along: files carrying expansion diagnostics join the same bounded batch (otherwise
// two stable error groups requeue each other forever), and such a batch forces
// dynamic parameter data first (otherwise an unforced entity reports no expansion
// error and the drain would clear a real CW274).
check
    "the rule drain folds expansion-diagnostic carriers into the same batch"
    (ruleDrainBlock.Contains("planDeferredDynamicRevalidationBatch", StringComparison.Ordinal))
check
    "folded carriers are marked pending so their completion is accounted for"
    (ruleDrainBlock.Contains("markFilePendingGlobalRevalidation path", StringComparison.Ordinal))
check
    "the rule drain warms dynamic parameter data before validating"
    (ruleDrainBlock.Contains("warmRuleRevalidationBatch game queued", StringComparison.Ordinal))
check
    "the warm-up is gated on the batch actually carrying expansion diagnostics"
    (ruleDrainBlock.Contains("batchCarriesExpansionDiagnostics queued", StringComparison.Ordinal))
check
    "the warm-up helper forces the queued files"
    (programSource.Contains("game.ForceDynamicParameterDataForFiles batch", StringComparison.Ordinal))

// The drains skip collecting the known paths when this is false, so it must never hide work.
let shortcutTracker = Tracker()
let shortcutPaths = [ "a"; "b" ]
let pendingAgrees name =
    let mayHavePending = shortcutTracker.MayHavePending Domain.NonLocalisation
    let pending = shortcutTracker.PendingPaths(Domain.NonLocalisation, shortcutPaths)
    check name (mayHavePending || pending.IsEmpty)
check "a new tracker has nothing pending" (not (shortcutTracker.MayHavePending Domain.NonLocalisation))
for invalidation in [ GlobalUnknown; Targeted(Set.singleton "a"); GlobalUnknown ] do
    shortcutTracker.Invalidate(Domain.NonLocalisation, invalidation)
    check "an invalidation is reported" (shortcutTracker.MayHavePending Domain.NonLocalisation)
    check "the other domain is unaffected" (not (shortcutTracker.MayHavePending Domain.Localisation))
    for path in shortcutPaths do
        shortcutTracker.TryAdmit(Domain.NonLocalisation, path)
        |> Option.iter (fun admission -> shortcutTracker.Complete(true, admission))
        pendingAgrees "the shortcut never hides a pending path"
    check "a drained tracker has nothing pending" (not (shortcutTracker.MayHavePending Domain.NonLocalisation))

check
    "validation polls a revision-guarded check instead of comparing every document"
    (not (programSource.Contains("sameModelEpoch batchModelEpoch (modelEpochSnapshot ())", StringComparison.Ordinal)))
check
    "both drains publish under the loaded spelling of a path"
    (programSource.Split("restoreLoadedPaths game files").Length = 3)

// Regression: GlobalUnknown must be drained by the full rule drain so ordinary
// rule diagnostics (such as CW240 after adding a new entity/particle) are
// recomputed instead of being acknowledged away by the expansion-only drain.
let dynamicSchedulerStart =
    programSource.IndexOf("scheduleDeferredDynamicRevalidationImpl <-", StringComparison.Ordinal)
let dynamicSchedulerEnd =
    programSource.IndexOf("let batchCarriesExpansionDiagnostics", dynamicSchedulerStart, StringComparison.Ordinal)
check
    "the dynamic revalidation scheduler block stays discoverable"
    (dynamicSchedulerStart >= 0 && dynamicSchedulerEnd > dynamicSchedulerStart)
let dynamicSchedulerBlock =
    programSource.Substring(dynamicSchedulerStart, dynamicSchedulerEnd - dynamicSchedulerStart)
check
    "the dynamic drain never sweeps GlobalUnknown paths from the shared tracker"
    (not (dynamicSchedulerBlock.Contains("trackerPendingKnownPaths ()", StringComparison.Ordinal)))
check
    "no GlobalUnknown caller still wakes the dynamic-only drain"
    (not (programSource.Contains("scheduleDeferredDynamicRevalidation []", StringComparison.Ordinal)))
check
    "GlobalUnknown callers and ScriptedServices wake the full rule drain"
    (occurrences "scheduleDeferredGlobalRuleRevalidation ()" programSource >= 5)

printfn "DiagnosticInvalidation: all tests passed (%d scale paths)" scalePending.Length
