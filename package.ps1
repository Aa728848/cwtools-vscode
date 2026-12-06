#Requires -Version 5.1
<#
.SYNOPSIS
    CWTools VSCode Extension Package and Publish Automation Script.
.DESCRIPTION
    Compiles .NET LSP server (win/linux/osx), compiles typescript client and webviews,
    copies static resources, packs vsix, and optionally installs the extension locally.
.PARAMETER Version
    Specifies a new version (e.g. 2.2.3) to update in both root package.json and release/package.json.
.PARAMETER Install
    Force installs the newly generated VSIX package to the local VSCode instance,
    then removes conflicting legacy or upstream CWTools extensions if installed.
.PARAMETER SkipServer
    Skips the F# .NET server compilation step to save time.
.PARAMETER SkipClient
    Skips TypeScript and Webview Rollup compilation, CSS copy, and bundled rules packaging.
.PARAMETER IncludeMcp
    Opt-in: builds the MCP server from submodules/cwtools-mcp and bundles it into
    the VSIX at bin/mcp. By default the VSIX ships without the MCP server, which is
    installed standalone (npx -y cwtools-mcp) from its own repository.
.PARAMETER Publish
    Fallback local release path: commits pending version changes, tags v<version>,
    pushes to origin, and creates a GitHub Release via gh CLI. Standard releases
    are published automatically by .github/workflows/release.yml on tag push.
.PARAMETER SkipDocs
    Skips bilingual documentation validation and release/README.md generation.
.EXAMPLE
    .\package.ps1 -Install
.EXAMPLE
    .\package.ps1 -Version 2.2.3 -Install
.EXAMPLE
    .\package.ps1 -SkipServer -Install
#>

[CmdletBinding()]
param (
    [string]$Version,
    [switch]$Install,
    [switch]$SkipServer,
    [switch]$SkipClient,
    [switch]$IncludeMcp,
    [switch]$Publish,
    [switch]$SkipDocs
)

$StartTime = Get-Date

# Build outputs are merged in place. This script never recursively deletes a
# directory: junctions and symlinks can point outside the intended staging tree.

Write-Host ""
Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host "         CWTools VSCode Extension Build Tool           " -ForegroundColor Cyan
Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Update Version in package.json
if ($Version) {
    Write-Host "[*] Updating version to $Version ..." -ForegroundColor Yellow
    $PackageJsonPath = Join-Path $PSScriptRoot "package.json"
    $ReleasePackageJsonPath = Join-Path $PSScriptRoot "release/package.json"
    foreach ($file in @($PackageJsonPath, $ReleasePackageJsonPath)) {
        if (Test-Path $file) {
            node -e 'const fs = require(''fs''); const file = process.argv[1]; const pkg = JSON.parse(fs.readFileSync(file, ''utf8'')); pkg.version = process.argv[2]; fs.writeFileSync(file, JSON.stringify(pkg, null, 4) + ''\n'', ''utf8'');' $file $Version
        }
    }
    Write-Host "[OK] Successfully updated package.json and release/package.json to $Version" -ForegroundColor Green
    Write-Host "[!] Remember to log the updates in release/CHANGELOG.md!" -ForegroundColor Yellow
}

# 2. Compile F# Server (win-x64, linux-x64, osx-x64)
if (-not $SkipServer) {
    Write-Host "[1/6] Compiling F# server (3 platforms, sequentially)..." -ForegroundColor Yellow
    # Stamp the product version into the server assembly. Root/release package.json
    # are the only version sources; the capability handshake reports whatever the
    # assembly carries, so without this the server would announce 1.0.0.0.
    $ProductVersion = (& node -e "process.stdout.write(require('./release/package.json').version)").Trim()
    if ($LASTEXITCODE -ne 0 -or -not $ProductVersion) {
        Write-Error "Failed to read the product version from release/package.json"
        exit 1
    }
    Write-Host ">>> Server assembly version: $ProductVersion" -ForegroundColor Cyan
    
    # win-x64 (ReadyToRun optimization)
    Write-Host ">>> Publishing win-x64 (ReadyToRun=true)..." -ForegroundColor Cyan
    dotnet publish src/Main/Main.fsproj -c Release -r win-x64 --self-contained true /p:PublishReadyToRun=true /p:UseLocalCwtools=False /p:Version=$ProductVersion -o release/bin/server/win-x64
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to publish win-x64 server!"
        exit $LASTEXITCODE
    }
    Write-Host "[OK] win-x64 server published successfully." -ForegroundColor Green

    # linux-x64
    Write-Host ">>> Publishing linux-x64..." -ForegroundColor Cyan
    dotnet publish src/Main/Main.fsproj -c Release -r linux-x64 --self-contained true /p:PublishReadyToRun=false /p:UseLocalCwtools=False /p:Version=$ProductVersion -o release/bin/server/linux-x64
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to publish linux-x64 server!"
        exit $LASTEXITCODE
    }
    Write-Host "[OK] linux-x64 server published successfully." -ForegroundColor Green

    # osx-x64
    Write-Host ">>> Publishing osx-x64..." -ForegroundColor Cyan
    dotnet publish src/Main/Main.fsproj -c Release -r osx-x64 --self-contained true /p:PublishReadyToRun=false /p:UseLocalCwtools=False /p:Version=$ProductVersion -o release/bin/server/osx-x64
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to publish osx-x64 server!"
        exit $LASTEXITCODE
    }
    Write-Host "[OK] osx-x64 server published successfully." -ForegroundColor Green
} else {
    Write-Host "[1/6] (SKIPPED) Skip F# server compilation." -ForegroundColor Gray
}

# 3. Compile Client TypeScript
if (-not $SkipClient) {
    Write-Host "[2/6] Compiling client TypeScript extension host..." -ForegroundColor Yellow
    $WebviewOutDir = Join-Path $PSScriptRoot "release/bin/client/webview"
    # Webview outputs are merged by Rollup; no recursive cleanup is performed.
    New-Item -ItemType Directory -Path $WebviewOutDir -Force | Out-Null
    npx tsc -p .config/tsconfig.extension.json
    if ($LASTEXITCODE -ne 0) {
        Write-Error "TypeScript compilation failed!"
        exit $LASTEXITCODE
    }
    Write-Host "[OK] Client TypeScript compiled successfully." -ForegroundColor Green
} else {
    Write-Host "[2/6] (SKIPPED) Skip client TypeScript compilation." -ForegroundColor Gray
}

# 4. Bundle Webviews, Copy CSS Assets, and Package Bundled Stellaris Rules
if (-not $SkipClient) {
    Write-Host "[3/6] Bundling Webview scripts (Rollup)..." -ForegroundColor Yellow
    npx rollup -c
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Rollup bundling failed!"
        exit $LASTEXITCODE
    }
    Write-Host "[OK] Webview bundling completed successfully." -ForegroundColor Green

    Write-Host "[4/6] Verifying bundled webview CSS and packaging bundled rules..." -ForegroundColor Yellow
    $DestCssDir = Join-Path $PSScriptRoot "release/bin/client/webview"
    # Rollup concatenates shared base stylesheets (mapPreviewCommon.css / graphPreviewCommon.css)
    # into these outputs; never overwrite them with a bare source Copy-Item.
    foreach ($cssFile in @("solarSystemPreview.css", "staticGalaxyPreview.css", "eventChainPreview.css", "techTreePreview.css")) {
        $cssPath = Join-Path $DestCssDir $cssFile
        if (-not (Test-Path $cssPath) -or (Get-Item $cssPath).Length -eq 0) {
            Write-Error "Expected Rollup-bundled webview CSS not found or empty: $cssPath"
            exit 1
        }
    }
    $RulesSourceDir = Join-Path $PSScriptRoot "submodules/cwtools-stellaris-config/config"
    $RulesRepoDir = Split-Path $RulesSourceDir -Parent
    $RulesDestZip = Join-Path $PSScriptRoot "release/rules/stellaris-rules.zip"
    $RulesVersionPath = [System.IO.Path]::ChangeExtension($RulesDestZip, ".version.json")
    if (-not (Test-Path $RulesSourceDir)) {
        Write-Error "Bundled Stellaris rules source not found: $RulesSourceDir"
        exit 1
    }
    $RulesCommit = (& git -C $RulesRepoDir rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $RulesCommit) {
        Write-Error "Failed to read bundled Stellaris rules commit from: $RulesRepoDir"
        exit 1
    }
    $RulesCommittedAtUnixSeconds = (& git -C $RulesRepoDir show -s --format=%ct HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $RulesCommittedAtUnixSeconds -notmatch '^\d+$') {
        Write-Error "Failed to read bundled Stellaris rules commit timestamp from: $RulesRepoDir"
        exit 1
    }
    $RulesDestDir = Split-Path $RulesDestZip -Parent
    if (-not (Test-Path $RulesDestDir)) {
        New-Item -ItemType Directory -Path $RulesDestDir -Force | Out-Null
    }
    # Replace previous rules ZIP and metadata files individually (no recursive directory deletion).
    $LegacyDir = Join-Path $PSScriptRoot "release/rules/stellaris"
    if (Test-Path $RulesDestZip) { Remove-Item -LiteralPath $RulesDestZip -Force }
    if (Test-Path $RulesVersionPath) { Remove-Item -LiteralPath $RulesVersionPath -Force }
    Compress-Archive -Path (Join-Path $RulesSourceDir "*") -DestinationPath $RulesDestZip -CompressionLevel Optimal
    $RulesVersion = [ordered]@{
        schemaVersion = 1
        commit = $RulesCommit
        committedAtUnixSeconds = [long]$RulesCommittedAtUnixSeconds
    } | ConvertTo-Json
    [System.IO.File]::WriteAllText($RulesVersionPath, $RulesVersion, [System.Text.UTF8Encoding]::new($false))
    Write-Host "[OK] Bundled Stellaris rules compressed to ZIP successfully." -ForegroundColor Green
    Write-Host "[OK] Static CSS assets copied successfully." -ForegroundColor Green
} else {
    Write-Host "[3/6 & 4/6] (SKIPPED) Skip Webview compilation and asset copying." -ForegroundColor Gray
}

# 4b. Stage native runtime dependencies into release/node_modules.
# steamworks.js is an N-API package shipping prebuilt .node binaries and Steam
# redistributables (dist/win64, dist/linux64, dist/osx). It cannot be bundled;
# the Extension Host requires it at runtime, and Node resolves it from the
# release/node_modules tree that vsce packages into the VSIX.
Write-Host "[*] Staging native runtime dependencies (release/node_modules/steamworks.js)..." -ForegroundColor Yellow
$SteamworksSource = Join-Path $PSScriptRoot "node_modules/steamworks.js"
$SteamworksDest = Join-Path $PSScriptRoot "release/node_modules/steamworks.js"
if (-not (Test-Path $SteamworksSource)) {
    Write-Error "steamworks.js not found at $SteamworksSource. Run 'npm install' at the repository root before packaging."
    exit 1
}
New-Item -ItemType Directory -Path $SteamworksDest -Force | Out-Null
# Copy children individually so an already-staged destination is merged in place
# rather than nesting a second steamworks.js directory inside it.
Get-ChildItem -LiteralPath $SteamworksSource -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $SteamworksDest -Recurse -Force
}
if (-not (Test-Path (Join-Path $SteamworksDest "dist/win64/steamworksjs.win32-x64-msvc.node"))) {
    Write-Error "steamworks.js staged without its win64 native binary: $SteamworksDest"
    exit 1
}
Write-Host "[OK] steamworks.js staged into release/node_modules (native binaries included)." -ForegroundColor Green

# steamworks.js declares "@types/node": "*" as a (type-only) production dependency,
# and `vsce package` validates the release tree with `npm list --production` before
# packing, which fails with ELSPROBLEMS when it is absent. Stage it (and its own
# dependency) from the root tree so that check passes; release/.vscodeignore then
# keeps these type-only packages out of the shipped VSIX.
$ReleaseTypeOnlyDeps = @("@types/node", "undici-types")
foreach ($TypeDep in $ReleaseTypeOnlyDeps) {
    $TypeDepSource = Join-Path $PSScriptRoot "node_modules/$TypeDep"
    if (-not (Test-Path $TypeDepSource)) {
        Write-Error "$TypeDep not found at $TypeDepSource. It is required by steamworks.js for the vsce dependency check. Run 'npm install' at the repository root before packaging."
        exit 1
    }
    $TypeDepDest = Join-Path $PSScriptRoot "release/node_modules/$TypeDep"
    New-Item -ItemType Directory -Path $TypeDepDest -Force | Out-Null
    Get-ChildItem -LiteralPath $TypeDepSource -Force | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $TypeDepDest -Recurse -Force
    }
}
Write-Host "[OK] Staged steamworks.js type-only dependency closure (@types/node, undici-types) for the vsce dependency check." -ForegroundColor Green

# `ignore` is a pure-JS runtime dependency of the Workshop upload filtering
# (workshopIgnore.ts). It has no native binaries, but it must be present in the
# release tree at runtime because the Extension Host resolves it from
# release/node_modules exactly like steamworks.js does.
$IgnoreSource = Join-Path $PSScriptRoot "node_modules/ignore"
if (-not (Test-Path $IgnoreSource)) {
    Write-Error "ignore not found at $IgnoreSource. It is required by Steam Workshop upload filtering. Run npm install at the repository root before packaging."
    exit 1
}
$IgnoreDest = Join-Path $PSScriptRoot "release/node_modules/ignore"
New-Item -ItemType Directory -Path $IgnoreDest -Force | Out-Null
Get-ChildItem -LiteralPath $IgnoreSource -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $IgnoreDest -Recurse -Force
}
Write-Host "[OK] Staged ignore (Workshop upload file filtering) into release/node_modules." -ForegroundColor Green

# cwtools-shared is a real runtime dependency: the Extension Host imports the
# targeting-weight formula and the shared tool contracts from it. It is resolved
# from the cwtools-mcp submodule, so its built output must be staged into
# release/node_modules exactly like the other runtime dependencies — a
# `file:` symlink would not survive VSIX packaging.
Write-Host "[*] Staging cwtools-shared runtime dependency (release/node_modules/cwtools-shared)..." -ForegroundColor Yellow
$SharedSource = Join-Path $PSScriptRoot "submodules/cwtools-mcp/packages/cwtools-shared"
if (-not (Test-Path (Join-Path $SharedSource "dist/index.js"))) {
    Write-Host ">>> Building cwtools-shared (no dist found)..." -ForegroundColor Cyan
    $SharedWorkspace = Join-Path $PSScriptRoot "submodules/cwtools-mcp"
    Push-Location $SharedWorkspace
    npm run build -w cwtools-shared
    $SharedBuildExit = $LASTEXITCODE
    Pop-Location
    if ($SharedBuildExit -ne 0 -or -not (Test-Path (Join-Path $SharedSource "dist/index.js"))) {
        Write-Error "Failed to build cwtools-shared at $SharedSource. Run 'npm run build -w cwtools-shared' inside submodules/cwtools-mcp before packaging."
        exit 1
    }
}
$SharedDest = Join-Path $PSScriptRoot "release/node_modules/cwtools-shared"
New-Item -ItemType Directory -Path $SharedDest -Force | Out-Null
# Merge the named staging entries into the destination in place, exactly like the
# steamworks.js / ignore staging above. A previously staged tree is merged over,
# never deleted recursively: the repository forbids recursive deletes because a
# junction or symlink inside the target would be followed and destroy the real
# directory on the other side.
foreach ($SharedEntry in @("dist", "package.json", "README.md")) {
    $SharedEntryPath = Join-Path $SharedSource $SharedEntry
    if (Test-Path $SharedEntryPath) {
        Copy-Item -LiteralPath $SharedEntryPath -Destination $SharedDest -Recurse -Force
    }
}
# Drop stale build output from an earlier staging run by naming each leftover
# file individually (a stale module could otherwise shadow a removed one).
if (Test-Path (Join-Path $SharedDest "dist")) {
    $SharedStagedFiles = Get-ChildItem -LiteralPath (Join-Path $SharedDest "dist") -Recurse -File
    foreach ($SharedStagedFile in $SharedStagedFiles) {
        $SharedRelative = $SharedStagedFile.FullName.Substring((Join-Path $SharedDest "dist").Length).TrimStart('\', '/')
        $SharedSourceFile = Join-Path (Join-Path $SharedSource "dist") $SharedRelative
        if (-not (Test-Path $SharedSourceFile)) {
            Remove-Item -LiteralPath $SharedStagedFile.FullName -Force
        }
    }
}
if (-not (Test-Path (Join-Path $SharedDest "dist/index.js"))) {
    Write-Error "cwtools-shared staged without its built entry point: $SharedDest"
    exit 1
}
Write-Host "[OK] Staged cwtools-shared (shared tool contracts and targeting weights) into release/node_modules." -ForegroundColor Green

# The MCP bridge uses the same Node host services as Standalone and DSH.
$NodeSource = Join-Path $PSScriptRoot "submodules/cwtools-mcp/packages/cwtools-node"
if (-not (Test-Path (Join-Path $NodeSource "dist/index.js"))) {
    Push-Location (Join-Path $PSScriptRoot "submodules/cwtools-mcp")
    npm run build -w cwtools-node
    $NodeBuildExit = $LASTEXITCODE
    Pop-Location
    if ($NodeBuildExit -ne 0 -or -not (Test-Path (Join-Path $NodeSource "dist/index.js"))) {
        Write-Error "Failed to build cwtools-node at $NodeSource"
        exit 1
    }
}
$NodeDest = Join-Path $PSScriptRoot "release/node_modules/cwtools-node"
New-Item -ItemType Directory -Path $NodeDest -Force | Out-Null
foreach ($NodeEntry in @("dist", "package.json", "README.md")) {
    $NodeEntryPath = Join-Path $NodeSource $NodeEntry
    if (Test-Path $NodeEntryPath) {
        Copy-Item -LiteralPath $NodeEntryPath -Destination $NodeDest -Recurse -Force
    }
}
if (-not (Test-Path (Join-Path $NodeDest "dist/index.js"))) {
    Write-Error "cwtools-node staged without its built entry point: $NodeDest"
    exit 1
}

# 5. (Opt-in) Build and bundle the MCP server (shipped inside the extension at bin/mcp)
# The MCP server moved to the submodules/cwtools-mcp repository and is installed
# standalone (npx -y cwtools-mcp); the VSIX no longer carries it by default.
if ($IncludeMcp) {
    Write-Host "[5/6] Building and bundling MCP server from submodule (bin/mcp)..." -ForegroundColor Yellow
    $McpSubmodule = Join-Path $PSScriptRoot "submodules/cwtools-mcp"
    if (-not (Test-Path (Join-Path $McpSubmodule "packages/cwtools-mcp"))) {
        Write-Error "cwtools-mcp submodule not found at $McpSubmodule. Run: git submodule update --init"
        exit 1
    }
    Push-Location $McpSubmodule
    npm run build -w cwtools-mcp
    $McpBuildExit = $LASTEXITCODE
    Pop-Location
    if ($McpBuildExit -ne 0) {
        Write-Error "MCP TypeScript build failed!"
        exit $McpBuildExit
    }
    $McpOut = Join-Path $PSScriptRoot "release/bin/mcp/cwtools-mcp.cjs"
    $McpOutDir = Split-Path $McpOut -Parent
    if (-not (Test-Path $McpOutDir)) {
        New-Item -ItemType Directory -Path $McpOutDir -Force | Out-Null
    }
    # --external:steamworks.js keeps the N-API package (and its prebuilt .node
    # binaries under dist/) out of the bundle; it is loaded at runtime instead.
    npx esbuild submodules/cwtools-mcp/packages/cwtools-mcp/dist/cli.js --bundle --platform=node --format=cjs --target=node18 --external:steamworks.js --outfile=$McpOut
    if ($LASTEXITCODE -ne 0) {
        Write-Error "MCP bundling failed!"
        exit $LASTEXITCODE
    }
    Write-Host "[OK] MCP server bundled to release/bin/mcp/cwtools-mcp.cjs" -ForegroundColor Green
} else {
    Write-Host "[5/6] (SKIPPED) MCP server is not bundled by default (use -IncludeMcp to opt in)." -ForegroundColor Gray
}

# 6. Package VSIX Universal Bundle
Write-Host "[6/6] Packaging universal VSIX bundle..." -ForegroundColor Yellow
if (-not $SkipDocs) {
    $GithubDocsBuilder = Join-Path $PSScriptRoot "tools/build-github-docs.js"
    Write-Host ">>> Checking single-source bilingual docs..." -ForegroundColor Cyan
    node $GithubDocsBuilder
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to check single-source bilingual documentation!"
        exit $LASTEXITCODE
    }
    $ReadmeBuilder = Join-Path $PSScriptRoot "tools/build-release-readme.js"
    Write-Host ">>> Building release README from root README.md..." -ForegroundColor Cyan
    node $ReadmeBuilder
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to build release README from root README.md!"
        exit $LASTEXITCODE
    }
} else {
    Write-Host ">>> Skipping documentation checks and release README generation." -ForegroundColor Gray
}
Push-Location release
npx @vscode/vsce package
$VsceExitCode = $LASTEXITCODE
Pop-Location

if ($VsceExitCode -ne 0) {
    Write-Error "VSCE packaging failed!"
    exit $VsceExitCode
}

$VsixFile = Get-ChildItem -Path (Join-Path $PSScriptRoot "release") -Filter *.vsix | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($VsixFile) {
    $SizeMB = [Math]::Round($VsixFile.Length / 1MB, 2)
    Write-Host ""
    Write-Host "=======================================================" -ForegroundColor Green
    Write-Host "                  BUILD SUCCESSFUL                      " -ForegroundColor Green
    Write-Host "   VSIX Path: $($VsixFile.FullName)" -ForegroundColor Green
    Write-Host "   File Size: $SizeMB MB" -ForegroundColor Green
    Write-Host "=======================================================" -ForegroundColor Green
    Write-Host ""
} else {
    Write-Warning "Could not find any generated VSIX file!"
}

# 7. Local Installation
if ($Install) {
    if ($VsixFile) {
        Write-Host "[*] Executing local installation (code --install-extension)..." -ForegroundColor Yellow
        code --install-extension $VsixFile.FullName --force
        if ($LASTEXITCODE -eq 0) {
            # The upstream extension starts the same F# language server and must not
            # remain installed alongside this fork. VSIX manifests cannot declare
            # conflicting extensions, so enforce the replacement in this install flow.
            $ConflictingExtensionIds = @(
                "foreverskywalker.eddy-stellaris-cwt",
                "ForeverSkywalker.eddy-stellaris-cwt",
                "Eddy.eddy-stellaris-cwt",
                "tboby.cwtools-vscode"
            )
            $InstalledExtensions = @(code --list-extensions 2>$null)
            if ($LASTEXITCODE -eq 0) {
                foreach ($ConflictingExtensionId in $ConflictingExtensionIds) {
                    if ($InstalledExtensions -notcontains $ConflictingExtensionId) { continue }
                    Write-Host "[*] Removing conflicting extension: $ConflictingExtensionId ..." -ForegroundColor Yellow
                    code --uninstall-extension $ConflictingExtensionId
                    if ($LASTEXITCODE -eq 0) {
                        Write-Host "[OK] Conflicting CWTools extension was uninstalled: $ConflictingExtensionId" -ForegroundColor Green
                    } else {
                        Write-Warning "Could not uninstall $ConflictingExtensionId automatically. Run: code --uninstall-extension $ConflictingExtensionId"
                    }
                }
            } elseif ($LASTEXITCODE -ne 0) {
                Write-Warning "Could not inspect installed extensions; skipped the CWTools conflict check."
            }

            Write-Host ""
            Write-Host "[OK] Extension installed and upgraded successfully!" -ForegroundColor Green
            Write-Host "[OK] Tip: Execute [Developer: Reload Window] in VSCode to apply updates!" -ForegroundColor Green
            Write-Host ""
        } else {
            Write-Warning "Installation command returned a non-zero code. Make sure 'code' CLI is in your PATH."
        }
    } else {
        Write-Error "No VSIX bundle found to install!"
    }
}

# 8. GitHub Release Publishing (local fallback when CI is unavailable)
if ($Publish) {
    if ($VsixFile) {
        Write-Host "[*] Executing GitHub Release publishing via gh CLI..." -ForegroundColor Yellow
        $PkgJson = Get-Content -Path (Join-Path $PSScriptRoot "release/package.json") -Raw | ConvertFrom-Json
        $CurrentVer = $PkgJson.version
        $TagName = "v$CurrentVer"
        Write-Host ">>> Target release tag: $TagName" -ForegroundColor Cyan
        
        $GitStatus = & git status --short
        if ($GitStatus) {
            Write-Host ">>> Committing version bump & changelog..." -ForegroundColor Cyan
            git commit -am "Bump version to $CurrentVer and add changelog"
        }
        
        Write-Host ">>> Tagging and pushing $TagName to GitHub..." -ForegroundColor Cyan
        git tag $TagName 2>$null
        git push origin main
        git push origin $TagName
        
        Write-Host ">>> Creating GitHub Release on Aa728848/cwtools-vscode..." -ForegroundColor Cyan
        gh release create $TagName $VsixFile.FullName --repo Aa728848/cwtools-vscode --title $TagName --generate-notes
        if ($LASTEXITCODE -eq 0) {
            Write-Host "[OK] GitHub Release $TagName published successfully!" -ForegroundColor Green
        } else {
            Write-Warning "GitHub Release publishing returned non-zero exit code."
        }
    } else {
        Write-Error "No VSIX bundle found to publish!"
    }
}

$EndTime = Get-Date
$Duration = $EndTime - $StartTime
Write-Host "[OK] Build finished. Total duration: $($Duration.Minutes)m $($Duration.Seconds)s." -ForegroundColor Cyan
