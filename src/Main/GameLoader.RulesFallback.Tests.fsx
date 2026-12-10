#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/Main/debug/CWTools Server.dll"
#r "../../artifacts/bin/Main/debug/LibGit2Sharp.dll"

#load "../TestHelpers.fsx"

open System
open System.IO
open System.IO.Compression
open LibGit2Sharp
open Main.Lang.GameLoader
open TestHelpers

let root = Path.Combine(Path.GetTempPath(), $"cwtools-rules-fallback-{Guid.NewGuid():N}")
let cache = Path.Combine(root, "cache")
let manual = Path.Combine(root, "manual")
let bundled = Path.Combine(root, "bundled")
let bundledZip = Path.Combine(root, "bundled.zip")
let gameCacheDirectory = Path.Combine(root, "game-cache")

let writeRule folder name =
    Directory.CreateDirectory(folder) |> ignore
    File.WriteAllText(Path.Combine(folder, name), "types = { }")

let markGitCheckout folder =
    Repository.Init(folder) |> ignore

let writeCachedRule name =
    writeRule cache name
    markGitCheckout cache

let assertSelection expected cachePath useManualRules manualRulesFolder bundledRulesPath preferBundledRules =
    let actualSource =
        getConfigSource cachePath useManualRules manualRulesFolder bundledRulesPath preferBundledRules
    let configs =
        getConfigFiles cachePath useManualRules manualRulesFolder bundledRulesPath preferBundledRules

    if actualSource <> expected then
        failwith $"Expected rules source '%s{expected}', got '%s{actualSource}'."

    if expected <> "missing" && configs.IsEmpty then
        failwith $"Rules source '%s{expected}' was selected without loading any rules."

try
    writeRule bundled "fallback.cwt"

    // Before the first successful checkout there is no cached remote source,
    // so startup uses the bundled fallback and can load immediately.
    let firstRunStartupPreference = shouldPreferBundledRulesAtStartup false (Some cache)
    if not firstRunStartupPreference then
        failwith "Automatic startup without a cached checkout should prefer bundled rules."
    assertSelection "bundled" (Some cache) false None (Some bundled) firstRunStartupPreference

    if shouldReloadWorkspaceAfterRulesUpdate true then
        failwith "A live game model should hot-swap updated rules instead of reloading the workspace."
    if not (shouldReloadWorkspaceAfterRulesUpdate false) then
        failwith "Missing game models must still trigger a full workspace load after rules arrive."

    Directory.CreateDirectory(cache) |> ignore
    File.WriteAllText(Path.Combine(cache, "failed-update.log"), "clone failed")
    markGitCheckout cache
    let logOnlyStartupPreference = shouldPreferBundledRulesAtStartup false (Some cache)
    if not logOnlyStartupPreference then
        failwith "Automatic startup with only cache logs should prefer bundled rules."
    assertSelection "bundled" (Some cache) false None (Some bundled) logOnlyStartupPreference

    Directory.Delete(cache, true)
    writeRule cache "partial.cwt"
    let nonCheckoutStartupPreference = shouldPreferBundledRulesAtStartup false (Some cache)
    if not nonCheckoutStartupPreference then
        failwith "Automatic startup with a non-checkout cache should prefer bundled rules."
    assertSelection "bundled" (Some cache) false None (Some bundled) nonCheckoutStartupPreference

    Directory.Delete(cache, true)
    writeCachedRule "cached.cwt"
    // A cached checkout is already local: prefer it at startup so the
    // background remote check does not force a second workspace reload just
    // to switch back to the same source.
    let startupPreference = shouldPreferBundledRulesAtStartup false (Some cache)
    if startupPreference then
        failwith "Automatic startup with a cached checkout should not prefer bundled rules."
    assertSelection "remote" (Some cache) false None (Some bundled) startupPreference

    let successfulUpdatePreference = shouldPreferBundledRulesAfterRemoteUpdate false true (Some cache)
    if successfulUpdatePreference then
        failwith "A successful remote update should select the remote cache."
    assertSelection "remote" (Some cache) false None (Some bundled) successfulUpdatePreference

    let failedUpdateWithCachePreference = shouldPreferBundledRulesAfterRemoteUpdate false false (Some cache)
    if failedUpdateWithCachePreference then
        failwith "A failed remote update should keep using a usable cached checkout instead of reloading bundled rules."
    assertSelection "remote" (Some cache) false None (Some bundled) failedUpdateWithCachePreference

    let failedUpdateWithoutCachePreference = shouldPreferBundledRulesAfterRemoteUpdate false false None
    if not failedUpdateWithoutCachePreference then
        failwith "A failed remote update without a cached checkout should retain the bundled fallback preference."
    assertSelection "bundled" None false None (Some bundled) failedUpdateWithoutCachePreference

    writeRule manual "manual.cwt"
    let manualStartupPreference = shouldPreferBundledRulesAtStartup true (Some cache)
    let manualFinalPreference = shouldPreferBundledRulesAfterRemoteUpdate true false (Some cache)
    if manualStartupPreference || manualFinalPreference then
        failwith "Manual mode must never prefer bundled rules."
    assertSelection "manual" (Some cache) true (Some manual) (Some bundled) manualStartupPreference

    ZipFile.CreateFromDirectory(bundled, bundledZip)
    Directory.Delete(bundled, true)
    Directory.Delete(cache, true)
    let zipStartupPreference = shouldPreferBundledRulesAtStartup false (Some cache)
    if not zipStartupPreference then
        failwith "Automatic startup without a cached checkout should prefer the bundled ZIP rules."
    assertSelection "bundled" (Some cache) false None (Some bundledZip) zipStartupPreference
    
    let zipConfigs =
        getConfigFiles (Some cache) false None (Some bundledZip) true
    if zipConfigs.IsEmpty then
        failwith "Bundled ZIP rules were selected without loading any rules."
    if zipConfigs |> List.exists (fun (path, _) -> not (File.Exists path)) then
        failwith "Bundled ZIP rules must be materialized to real files on disk."

    Directory.CreateDirectory(gameCacheDirectory) |> ignore
    let missingResources, missingFiles = getCachedFiles STL (Some gameCacheDirectory) false

    if not missingResources.IsEmpty || not missingFiles.IsEmpty then
        failwith "A missing vanilla cache should fall back to empty cached resources and files."
finally
    cleanupTempDir root

// Corrupt-cache recovery must recognize truncated CWB/CWV payloads without
// masking ordinary I/O or permission failures.
if not (isCorruptCacheException (InvalidDataException("truncated cache"))) then
    failwith "A truncated cache should be classified as corrupt."
if not (isCorruptCacheException (EndOfStreamException("truncated cache"))) then
    failwith "An end-of-stream cache failure should be classified as corrupt."
if isCorruptCacheException (Exception("access denied")) then
    failwith "An ordinary cache I/O failure must not trigger a rebuild."

// End-to-end shape of a truncated CWB: the real serializer throws a wrapped
// FsPicklerException, which the classifier must recognize as recoverable.
let corruptCache = Path.Combine(Path.GetTempPath(), $"cwtools-corrupt-{Guid.NewGuid():N}.cwb")
try
    File.WriteAllBytes(corruptCache, [| 0x43uy; 0x57uy; 0x42uy; 0x00uy; 3uy; 0uy; 0uy; 0uy; 1uy; 2uy |])
    let observed =
        try
            CWTools.Serializer.deserialize corruptCache |> ignore
            None
        with error ->
            Some error
    match observed with
    | Some error when isCorruptCacheException error -> ()
    | Some error -> failwith $"Truncated cache raised an unrecognized exception: {error.GetType().FullName}"
    | None -> failwith "A truncated cache must not deserialize successfully."
finally
    File.Delete corruptCache

// Recovery contract: rebuild exactly once, retry exactly once, propagate a
// second failure instead of entering a rebuild loop.
let mutable recoveryAttempts = 0
let mutable recoveryRebuilds = 0
let recovered =
    loadWithCacheRecovery
        (fun () -> recoveryRebuilds <- recoveryRebuilds + 1)
        (fun () ->
            recoveryAttempts <- recoveryAttempts + 1
            if recoveryAttempts = 1 then raise (InvalidDataException("truncated cache"))
            "recovered")
if recovered <> "recovered" then
    failwith "Cache recovery must return the retried load result."
if recoveryAttempts <> 2 || recoveryRebuilds <> 1 then
    failwith "Cache recovery must rebuild once and retry once."

recoveryAttempts <- 0
recoveryRebuilds <- 0
let retryFailure =
    try
        loadWithCacheRecovery
            (fun () -> recoveryRebuilds <- recoveryRebuilds + 1)
            (fun () ->
                recoveryAttempts <- recoveryAttempts + 1
                raise (InvalidDataException("still truncated")))
        |> ignore
        None
    with error ->
        Some error
match retryFailure with
| Some (:? InvalidDataException) -> ()
| Some error -> failwith $"Unexpected retry failure type: {error.GetType().FullName}"
| None -> failwith "A failing retry must propagate its exception."
if recoveryAttempts <> 2 || recoveryRebuilds <> 1 then
    failwith "A failing retry must not rebuild a second time."

printfn "GameLoader rules fallback regression tests passed"
