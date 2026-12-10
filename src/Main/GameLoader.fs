/// Game model factory, CWT rule file loading, and vanilla cache resolution for
/// all supported Paradox games and custom CWT profiles.
module Main.Lang.GameLoader

open LSP.Types
open System
open CWTools.Games
open CWTools.Common
open System.IO
open CWTools.Games.Files
open Main.Serialize
open CWTools.Utilities.Utils
open System.Text.Json
open LibGit2Sharp

// Store vanilla scripted variables path for hover (set after game load)
let mutable stlVanillaScriptedVarsPath: string option = None
let mutable stlGameVersion: string option = None

let tryReadStellarisGameVersion (vanillaPath: string) =
    let launcherSettings = System.IO.Path.Combine(vanillaPath, "launcher-settings.json")

    if not (System.IO.File.Exists launcherSettings) then
        None
    else
        try
            use document = JsonDocument.Parse(System.IO.File.ReadAllText launcherSettings)
            let mutable rawVersion = Unchecked.defaultof<JsonElement>

            if
                document.RootElement.TryGetProperty("rawVersion", &rawVersion)
                && rawVersion.ValueKind = JsonValueKind.String
            then
                rawVersion.GetString()
                |> Option.ofObj
                |> Option.map (fun value -> value.Trim().TrimStart('v', 'V'))
                |> Option.filter (String.IsNullOrWhiteSpace >> not)
            else
                None
        with ex ->
            logWarning (sprintf "GameLoader: failed to read Stellaris version from %s: %s" launcherSettings ex.Message)
            None

let rec getAllFolders dirs =
    if Seq.isEmpty dirs then
        Seq.empty
    else
        seq {
            yield!
                dirs
                |> Seq.collect (fun s ->
                    try
                        Directory.EnumerateDirectories s
                    with _ ->
                        Seq.empty)

            yield!
                dirs
                |> Seq.collect (fun s ->
                    try
                        Directory.EnumerateDirectories s
                    with _ ->
                        Seq.empty)
                |> getAllFolders
        }

let getAllFoldersUnion dirs =
    seq {
        yield! dirs
        yield! getAllFolders dirs
    }

let private getRuleFilesFromFolder folder =
    if Directory.Exists folder then
        (getAllFoldersUnion ([ folder ] |> Seq.ofList))
        |> Seq.collect (fun s ->
            try
                Directory.EnumerateFiles s
            with _ ->
                Seq.empty)
        |> List.ofSeq
        |> List.filter (fun f -> Path.GetExtension f = ".cwt" || Path.GetExtension f = ".log")
    else
        []

let private isCwtRuleFile (file: string) =
    String.Equals(Path.GetExtension file, ".cwt", StringComparison.OrdinalIgnoreCase)

let private hasCwtRuleFiles folder =
    getRuleFilesFromFolder folder |> List.exists isCwtRuleFile

let private hasValidGitCheckout folder =
    try
        Repository.IsValid folder
    with _ ->
        false

let hasUsableRemoteRulesCache cachePath =
    match cachePath with
    | Some path -> Directory.Exists path && hasValidGitCheckout path && hasCwtRuleFiles path
    | None -> false

let private extractBundledRulesZip (zipPath: string) : string option =
    try
        let stamp = File.GetLastWriteTimeUtc(zipPath).Ticks
        let size = FileInfo(zipPath).Length
        let key = sprintf "%s-%x-%x" (Path.GetFileNameWithoutExtension zipPath) stamp size
        let target = Path.Combine(Path.GetTempPath(), "cwtools-bundled-rules", key)
        if Directory.Exists target then
            Some target
        else
            let staging = target + ".tmp-" + Guid.NewGuid().ToString("N")
            Directory.CreateDirectory(staging) |> ignore
            System.IO.Compression.ZipFile.ExtractToDirectory(zipPath, staging)
            try
                Directory.Move(staging, target)
            with _ ->
                // Another process materialized the same package first.
                try Directory.Delete(staging, true) with _ -> ()
            Some target
    with e ->
        logInfo $"Failed to extract bundled rules ZIP %s{zipPath}: %A{e}"
        None

let bundledRulesAvailable bundledRulesFolder =
    match bundledRulesFolder with
    | Some (path: string) when path.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) ->
        extractBundledRulesZip path
        |> Option.exists hasCwtRuleFiles
    | Some path -> hasCwtRuleFiles path
    | None -> false

let private readConfigFiles configFiles =
    configFiles |> List.map (fun f -> f, File.ReadAllText(f))

let private resolveConfigFiles cachePath useManualRules manualRulesFolder bundledRulesFolder preferBundledRules =
    let manualConfigFiles =
        match useManualRules, manualRulesFolder with
        | true, Some rf when Directory.Exists rf -> getRuleFilesFromFolder rf
        | _ -> []

    let cachedConfigFiles =
        match cachePath, useManualRules with
        | Some path, false when hasUsableRemoteRulesCache cachePath -> getRuleFilesFromFolder path
        | _ -> []

    let bundledConfigFiles : (string * string) list =
        match bundledRulesFolder, useManualRules with
        | Some (path: string), false when path.EndsWith(".zip", System.StringComparison.OrdinalIgnoreCase) ->
            extractBundledRulesZip path
            |> Option.map (fun dir -> readConfigFiles (getRuleFilesFromFolder dir))
            |> Option.defaultValue []
        | Some path, false -> readConfigFiles (getRuleFilesFromFolder path)
        | _ -> []

    let useBundledFallback =
        preferBundledRules
        && not useManualRules
        && bundledConfigFiles.Length > 0

    if manualConfigFiles.Length > 0 then readConfigFiles manualConfigFiles, "manual"
    elif useManualRules then [], "missing"
    elif useBundledFallback then bundledConfigFiles, "bundled"
    elif cachedConfigFiles.Length > 0 then readConfigFiles cachedConfigFiles, "remote"
    else [], "missing"

let getConfigFiles cachePath useManualRules manualRulesFolder bundledRulesFolder preferBundledRules =
    resolveConfigFiles cachePath useManualRules manualRulesFolder bundledRulesFolder preferBundledRules
    |> fst

let getConfigSource cachePath useManualRules manualRulesFolder bundledRulesFolder preferBundledRules =
    resolveConfigFiles cachePath useManualRules manualRulesFolder bundledRulesFolder preferBundledRules
    |> snd

/// Automatic mode starts with the newest immediately available local source:
/// a cached remote checkout is already usable synchronously, so it is preferred
/// over the bundled fallback. The bundle becomes the startup source only before
/// the first successful checkout; otherwise every startup would load bundled
/// rules, wait for the background remote check, and then reload the workspace
/// to switch back to the same cached checkout.
let shouldPreferBundledRulesAtStartup useManualRules cachePath =
    not useManualRules && not (hasUsableRemoteRulesCache cachePath)

/// Once the remote check completes, keep a usable cached checkout when the
/// network update failed (it was already loaded and remains valid); only fall
/// back to the bundle when there is no cached checkout to keep using. A
/// successful check always selects the remote cache.
let shouldPreferBundledRulesAfterRemoteUpdate useManualRules remoteUpdateSucceeded cachePath =
    not useManualRules
    && not remoteUpdateSucceeded
    && not (hasUsableRemoteRulesCache cachePath)
/// Updated rule files can be applied to an existing game model in place. A
/// full workspace load is needed only when startup has no live model yet.
let shouldReloadWorkspaceAfterRulesUpdate hasLiveGameModel =
    not hasLiveGameModel

let getFolderList (filename: string, filetext: string) =
    if Path.GetFileName filename = "folders.cwt" then
        Some(filetext.Split([| "\r\n"; "\r"; "\n" |], StringSplitOptions.RemoveEmptyEntries ||| StringSplitOptions.TrimEntries))
    else
        None

type ServerSettings =
    { cachePath: string option
      bundledRulesPath: string option
      preferBundledRules: bool
      useManualRules: bool
      manualRulesFolder: string option
      isVanillaFolder: bool
      path: string
      workspaceFolders: WorkspaceFolder list
      dontLoadPatterns: string array
      validateVanilla: bool
      languages: CWTools.Common.Lang array
      experimental: bool
      debug_mode: bool
      maxFileSize: int
      stlVanillaPath: string option }

type GameLanguage =
    | STL
    | HOI4
    | EU4
    | CK2
    | IR
    | VIC2
    | CK3
    | VIC3
    | EU5
    | CWT
    | Custom

let private gameCacheFile (cp: string) (fileName: string) =
    let parent = System.IO.Directory.GetParent(cp)
    let dir = if parent <> null then parent.FullName else cp + "/.."
    System.IO.Path.Combine(dir, fileName)

/// A cache file that cannot be decoded is treated as a cache miss, not as a
/// reason to keep validating with an empty vanilla model. FsPickler wraps the
/// low-level stream error, so inspect the inner exception chain.
let rec isCorruptCacheException (error: exn) =
    match error with
    | null -> false
    | :? InvalidDataException -> true
    | :? EndOfStreamException -> true
    | :? System.Runtime.Serialization.SerializationException -> true
    | :? MBrace.FsPickler.FsPicklerException -> isCorruptCacheException error.InnerException
    | _ -> false

/// Retry a vanilla load once after rebuilding a cache that failed to decode.
/// A second failure propagates: the retry must never loop or rebuild again.
let loadWithCacheRecovery (rebuild: unit -> unit) (load: unit -> 'T) =
    try
        load ()
    with error when isCorruptCacheException error ->
        rebuild ()
        load ()

let private loadCacheIfPresent cacheFile =
    if System.IO.File.Exists cacheFile then
        deserialize cacheFile
    else
        logInfo $"Cache file not found at %s{cacheFile}; continuing without vanilla cache"
        ([], [])

/// True when Stellaris vanilla data is available (a valid game install path or
/// the serialized `stl.cwb` cache). Without it the STL game model is empty, so
/// the server degrades to the generic game instead (see Program.fs).
let hasStellarisVanillaData (serverSettings: ServerSettings) =
    match serverSettings.stlVanillaPath with
    | Some vp when System.IO.Directory.Exists vp -> true
    | _ ->
        match serverSettings.cachePath with
        | Some cp -> System.IO.File.Exists(gameCacheFile cp "stl.cwb")
        | None -> false

let getCachedFiles (game: GameLanguage) cachePath isVanillaFolder =
    let timer = System.Diagnostics.Stopwatch()
    timer.Start()

    let cached, cachedFiles =
        match (game, cachePath, isVanillaFolder) with
        | _, _, true ->
            logInfo "Vanilla folder, so not loading cache"
            ([], [])
        | STL, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "stl.cwb")
        | EU4, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "eu4.cwb")
        | EU5, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "eu5.cwb")
        | HOI4, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "hoi4.cwb")
        | CK2, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "ck2.cwb")
        | IR, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "ir.cwb")
        | VIC2, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "vic2.cwb")
        | VIC3, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "vic3.cwb")
        | CK3, Some cp, _ -> loadCacheIfPresent (gameCacheFile cp "ck3.cwb")
        | _ -> ([], [])

    logInfo $"Parse cache time: %i{timer.ElapsedMilliseconds}ms, cached resources: %d{List.length cached}, cached files: %d{List.length cachedFiles}"
    timer.Restart()
    cached, cachedFiles


let getRootDirectories (serverSettings: ServerSettings) =
    let rawdirs =
        match serverSettings.workspaceFolders with
        | [] ->
            [ { WorkspaceDirectory.name = Path.GetFileName serverSettings.path
                path = serverSettings.path } ]
        | ws ->
            ws
            |> List.map (fun wd ->
                { WorkspaceDirectory.name = wd.name
                  path = wd.uri.LocalPath })
    let rawdirs = rawdirs |> Array.ofList
    rawdirs
    |> Array.map (fun directory -> directory.name, directory.path)
    |> Array.toList
    |> PdxShaderProject.configureLoadOrderRoots
    Array.concat
        [ rawdirs |> Array.map WD;
            rawdirs |> Array.collect (CWTools.Serializer.addDLCs "dlc");
            rawdirs |> Array.collect (CWTools.Serializer.addDLCs "integrated_dlc") ]


let private buildGameSetupSettings (cachedGame: GameLanguage option) (vanillaPath: string option) (serverSettings: ServerSettings) =
    let cached, cachedFiles =
        match cachedGame with
        | Some game -> getCachedFiles game serverSettings.cachePath serverSettings.isVanillaFolder
        | None -> [], []

    let configs =
        getConfigFiles
            serverSettings.cachePath
            serverSettings.useManualRules
            serverSettings.manualRulesFolder
            serverSettings.bundledRulesPath
            serverSettings.preferBundledRules

    let settings : CWTools.Games.GameSetupSettings<_> =
        { rootDirectories = getRootDirectories serverSettings
          scriptFolders = configs |> List.tryPick getFolderList
          excludeGlobPatterns = Some serverSettings.dontLoadPatterns
          embedded = FromConfig(cachedFiles, cached)
          validation =
            { validateVanilla = serverSettings.validateVanilla
              langs = serverSettings.languages
              experimental = serverSettings.experimental }
          rules =
            Some
                { ruleFiles = configs
                  validateRules = true
                  debugRulesOnly = false
                  debugMode = serverSettings.debug_mode }
          modFilter = None
          debugSettings = DebugSettings.Default
          maxFileSize = Some serverSettings.maxFileSize
          vanillaPath = vanillaPath }

    settings, configs

let loadEU4 (serverSettings: ServerSettings) =
    CWTools.Games.EU4.EU4Game(fst (buildGameSetupSettings (Some EU4) None serverSettings))

let loadHOI4 serverSettings =
    CWTools.Games.HOI4.HOI4Game(fst (buildGameSetupSettings (Some HOI4) None serverSettings))

let loadCK2 serverSettings =
    CWTools.Games.CK2.CK2Game(fst (buildGameSetupSettings (Some CK2) None serverSettings))

let loadIR serverSettings =
    CWTools.Games.IR.IRGame(fst (buildGameSetupSettings (Some IR) None serverSettings))

let loadVIC2 serverSettings =
    CWTools.Games.VIC2.VIC2Game(fst (buildGameSetupSettings (Some VIC2) None serverSettings))

let reloadStellarisShaderRuleCatalogs (configs: (string * string) list) =
    // Reset first so missing, malformed, or version-mismatched replacement
    // evidence fails closed instead of retaining data from the previous rules.
    CWTools.Games.PdxShaderRuntime.resetShaderAbiCatalog ()
    CWTools.Games.PdxShaderRuntime.resetShaderAbiAudit ()
    CWTools.Games.PdxShaderRuntime.resetSpriteRendererContracts ()

    configs
    |> List.tryPick (fun (path, _) ->
        let normalized = path.Replace('\\', '/')
        let marker = normalized.LastIndexOf("/config/", StringComparison.Ordinal)
        if marker >= 0 then Some(normalized.Substring(0, marker + "/config".Length)) else None)
    |> Option.iter (fun configDir ->
        let catalogPath = System.IO.Path.Combine(configDir, "shader", "abi-catalog.json")
        if System.IO.File.Exists catalogPath then
            CWTools.Games.PdxShaderRuntime.loadShaderAbiCatalog stlGameVersion catalogPath

        let abiAuditPath = System.IO.Path.Combine(configDir, "shader", "abi-audit.json")
        if System.IO.File.Exists abiAuditPath then
            CWTools.Games.PdxShaderRuntime.loadShaderAbiAudit stlGameVersion abiAuditPath

        let rendererContractsPath = System.IO.Path.Combine(configDir, "shader", "renderer-contracts.json")
        if System.IO.File.Exists rendererContractsPath then
            CWTools.Games.PdxShaderRuntime.loadSpriteRendererContracts stlGameVersion rendererContractsPath)

let loadSTL serverSettings =
    stlGameVersion <- None
    let stlsettings, configs = buildGameSetupSettings (Some STL) serverSettings.stlVanillaPath serverSettings
    let game = new CWTools.Games.Stellaris.STLGame(stlsettings)

    // Set vanilla scripted variables path for hover and load vanilla FX shader sources
    match serverSettings.stlVanillaPath with
    | Some vp ->
        stlVanillaScriptedVarsPath <- Some(System.IO.Path.Combine(vp, "common", "scripted_variables"))
        stlGameVersion <- tryReadStellarisGameVersion vp
        CWTools.Games.PdxShaderFeatures.loadVanillaFxSources vp
    | None -> ()

    // launcher-settings.json supplies the active game version; missing/mismatched
    // replacement evidence fails closed inside the shared reload helper.
    reloadStellarisShaderRuleCatalogs configs

    game

let loadCK3 serverSettings =
    CWTools.Games.CK3.CK3Game(fst (buildGameSetupSettings (Some CK3) None serverSettings))

let loadVIC3 serverSettings =
    CWTools.Games.VIC3.VIC3Game(fst (buildGameSetupSettings (Some VIC3) None serverSettings))

let loadEU5 serverSettings =
    CWTools.Games.EU5.EU5Game(fst (buildGameSetupSettings (Some EU5) None serverSettings))

let loadCustom serverSettings =
    CWTools.Games.Custom.CustomGame(fst (buildGameSetupSettings None None serverSettings), "custom")

let (|TrySuccess|TryFailure|) tryResult =
    match tryResult with
    | true, value -> TrySuccess value
    | _ -> TryFailure

/// Language-name -> Lang parser and default language set per game. The parsed
/// set must always be derived for the game that actually loads: CWTools parses
/// zero localisation keys when the Lang tags do not match the loaded game
/// (e.g. Stellaris configuration with the generic-game fallback).
let langConfigMap =
    [ GameLanguage.STL,  (fun (s: string) -> match STLLang.TryParse<STLLang> s with TrySuccess v -> Lang.STL v | _ -> Lang.STL STLLang.English), (fun () -> [| Lang.STL STLLang.English |])
      GameLanguage.EU4,  (fun s -> match EU4Lang.TryParse<EU4Lang> s with TrySuccess v -> Lang.EU4 v | _ -> Lang.EU4 EU4Lang.English), (fun () -> [| Lang.EU4 EU4Lang.English |])
      GameLanguage.HOI4, (fun s -> match HOI4Lang.TryParse<HOI4Lang> s with TrySuccess v -> Lang.HOI4 v | _ -> Lang.HOI4 HOI4Lang.English), (fun () -> [| Lang.HOI4 HOI4Lang.English |])
      GameLanguage.CK2,  (fun s -> match CK2Lang.TryParse<CK2Lang> s with TrySuccess v -> Lang.CK2 v | _ -> Lang.CK2 CK2Lang.English), (fun () -> [| Lang.CK2 CK2Lang.English |])
      GameLanguage.IR,   (fun s -> match IRLang.TryParse<IRLang> s with TrySuccess v -> Lang.IR v | _ -> Lang.IR IRLang.English), (fun () -> [| Lang.IR IRLang.English |])
      GameLanguage.VIC2, (fun s -> match VIC2Lang.TryParse<VIC2Lang> s with TrySuccess v -> Lang.VIC2 v | _ -> Lang.VIC2 VIC2Lang.English), (fun () -> [| Lang.VIC2 VIC2Lang.English |])
      GameLanguage.CK3,  (fun s -> match CK3Lang.TryParse<CK3Lang> s with TrySuccess v -> Lang.CK3 v | _ -> Lang.CK3 CK3Lang.English), (fun () -> [| Lang.CK3 CK3Lang.English |])
      GameLanguage.VIC3, (fun s -> match VIC3Lang.TryParse<VIC3Lang> s with TrySuccess v -> Lang.VIC3 v | _ -> Lang.VIC3 VIC3Lang.English), (fun () -> [| Lang.VIC3 VIC3Lang.English |])
      GameLanguage.EU5,  (fun s -> match EU5Lang.TryParse<EU5Lang> s with TrySuccess v -> Lang.EU5 v | _ -> Lang.EU5 EU5Lang.English), (fun () -> [| Lang.EU5 EU5Lang.English |])
      GameLanguage.Custom, (fun s -> match CustomLang.TryParse<CustomLang> s with TrySuccess v -> Lang.Custom v | _ -> Lang.Custom CustomLang.English), (fun () -> [| Lang.Custom CustomLang.English |]) ]

/// Derive the parsed Lang set for a game from raw config language names.
/// An empty set means "no explicit preference" and falls back to the game's
/// default language; with an empty (or mismatched) Lang set the game parses
/// zero localisation keys, breaking localisation hovers.
let parseLanguagesForGame game (raw: string array) =
    match langConfigMap |> List.tryFind (fun (g, _, _) -> g = game) with
    | Some (_, parse, defaultFn) ->
        if Array.isEmpty raw then defaultFn () else raw |> Array.map parse
    | None -> [| Lang.Custom CustomLang.English |]
