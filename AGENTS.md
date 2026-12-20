# AGENTS.md

Standing operating orders for AI coding assistants in this repository. Keep changes scoped, preserve unrelated work, and load supporting docs only as needed:

- [README.md](README.md): product features and user workflows.
- [CONTRIBUTING.md](CONTRIBUTING.md): setup, verification matrix, coding expectations, and packaging/release.
- [ARCHITECTURE.md](ARCHITECTURE.md): runtime boundaries, locks, and data flows (read before broad runner or backend changes).
- [docs/cwt-rule-config.md](docs/cwt-rule-config.md): CWT rule authoring.

## Before Editing

1. Run `git status --short` and preserve unrelated working-tree changes.
2. Before non-trivial changes to an existing subsystem or feature, search `.agents/notes/implemented/` for the **Owning Note** to review past constraints, rationale, and rejected alternatives.
3. Use targeted searches instead of dumping the entire repository tree.

## Core Rules

- **Scope & reuse**: limit changes to the requested behavior; reuse existing helpers (`gameProfiles.ts`, `indexing/`, `pathScope.ts`, `fileExtensions.ts`, `webviewHtml.ts`, `webviewDom.ts`) instead of adding parallel abstractions. `pathScope.ts` holds pure path primitives; MCP/Node read-path policy (including symlink/junction realpath containment) lives in `cwtools-shared/src/safety/paths.ts` and `cwtools-node`.
- **Errors & bounds**: use `ErrorReporter` (not bare `console.error`) in Extension Host and MCP host code; bound caches that scale with workspace or vanilla size; sort filesystem-derived outputs deterministically; avoid unbounded concurrency.
- **Boundary safety**: treat files, JSON, Webview messages, tool arguments, LSP/MCP payloads, and process output as untrusted input—narrow with `unknown`, type guards, and discriminated unions rather than new `any` or unchecked assertions. Preserve async cancellation, timeouts, and disposal.
- **Localisation & versions**: never rewrite localisation `.yml` with a generic writer—use `write_localisation` to preserve encoding/BOM. Never duplicate version numbers in docs or comments (`package.json` and `release/package.json` are authoritative). Keep comments and changelogs concise (explain non-obvious constraints or user-visible behavior only).
- **One home per fact**: product behavior → `README.md`/docs; boundaries & data flows → `ARCHITECTURE.md`; standing AI rules → `AGENTS.md`; design rationale, trade-offs, and rejected alternatives → `.agents/notes/`. Link across tiers instead of duplicating.
- **Agent Notes**: record or update a Simplified Chinese note in `.agents/notes/` for every non-trivial change within the same change, following the 6-class taxonomy and Owning Note rules in [.agents/notes/README.md](.agents/notes/README.md) and [.agents/notes/implemented/AGENTS.md](.agents/notes/implemented/AGENTS.md).
- **Regression tests**: add or update a targeted test for observable behavior changes or bug fixes (test public behavior and failure paths).

## Internationalization And Docs

- Update English and Chinese together for user-visible commands, settings, diagnostics, UI (`release/package.nls*.json`, `client/extension/diagnosticI18n.ts`, `client/extension/panelI18n.ts`, `client/extension/shipDesign/messages.ts`), Webviews, and release-facing docs.
- `README.md`, `CONTRIBUTING.md`, `ARCHITECTURE.md`, `docs/cwt-rule-config.md`, and `docs/marketplace-readme.md` are single-source bilingual documents—never create `_EN`/`_ZH` copies. Run `npm run build:docs` after editing them (validates structure and regenerates `release/README.md`).

## Submodules

Commit and test inside a submodule before bumping the root pointer; never mix library, rules, and MCP changes in one undifferentiated commit. Before publishing standalone npm packages, prune stale `dist/` artifacts left by deleted sources, build and test downstream consumers (`dsh-cwtools`) before any irreversible `npm publish`, and publish in dependency order (`cwtools-shared` → `cwtools-node` → `cwtools-mcp` → `dsh-cwtools`):

- `submodules/cwtools/`: upstream F# library.
- `submodules/cwtools-stellaris-config/`: Stellaris CWT rules content.
- `submodules/cwtools-mcp/`: standalone MCP packages (`cwtools-shared`, `cwtools-node`, `cwtools-mcp`). Build `cwtools-node` (its `prebuild` also builds `cwtools-shared`) before compiling on a fresh checkout; the VSIX does not bundle the MCP server.
- `submodules/dsh-cwtool/`: standalone DeepSeek Harness native plugin (`dsh-cwtools`, depends on exact published `cwtools-shared` and `cwtools-node` versions).
- `submodules/stellaris-blender-pipeline/`: independent GPL Blender add-on fork plus the `pdxflow` CLI for Stellaris model/texture qualification, scripted material rebuild, native export, staging and headless CWTools preview-parser checks. It consumes `client/webview/pdxMeshParser.ts` but is not bundled into the extension or VSIX; run its Python/Blender tests inside that submodule, then bump the root pointer.

## Subsystem Constraints

- **Webviews (`client/webview/`)**: no `vscode`, `fs`, `path`, `require()`, or Node APIs; communicate via `postMessage`; use VS Code theme variables and `prefers-reduced-motion`; dispose renderers, GPU resources, workers, listeners, and loops; keep file I/O in the Host. Rollup concatenates shared stylesheets (`mapPreviewCommon.css`, `graphPreviewCommon.css`) into `solarSystemPreview.css`, `staticGalaxyPreview.css`, `eventChainPreview.css`, and `techTreePreview.css`—never overwrite those outputs with bare `Copy-Item`.
- **MCP and host tools (`submodules/cwtools-mcp/`, `client/extension/mcp/`)**: keep `cwtools-shared/src/tools/catalog.ts`, host capability filters, and shared dispatch synchronized. Preserve path containment, sorted multi-file locking, per-file exclusion, cancellation, and evidence prechecks. External Agents own planning, shell, memory, and general editing; do not recreate those as CWTools domain tools.
- **MCP (`submodules/cwtools-mcp/`)**: whitelisted domain writes are enabled by default; reject non-whitelisted writes. Add new semantic capabilities as read-only `cwtools.ai.*` LSP commands via `readCmd` in `src/LSP/Commands.fs` (`allCommands`) first. Never hand-edit generated detection files; update `cwtools-shared/src/tools/catalog.ts` with dispatch and contract tests. After changing `client/extension/workspaceGameDetection.ts`, run `npm run generate:mcp-detection` (or `check:mcp-detection`), then build and run `npm run test:contracts` inside `submodules/cwtools-mcp`.
- **F# & Shader (`src/`, `submodules/cwtools/`)**: reuse `PdxShaderFeatures`; preserve bracket-depth scanning, escaped-quote handling, supported caches, and Windows-only case-insensitive path comparison. Keep `vanillaCacheSchemaVersion` sourced from `CWTools.Serializer.currentCacheFormatVersion` (CWB/CWV v3 explicit 8-byte header) and preserve `StringComparer.Ordinal` when deserializing `ConcurrentDictionary<string, StringTokens>` on .NET 10. Do not mark `Position.maxLine`/`maxColumn`/`maxFileIndex` `[<Literal>]` (triggers `FS3190` in `Program.fs`). Stellaris incremental scripted-type refresh spans `src/Main/Program.fs` and `submodules/cwtools/`—compare against full refresh and keep commits separate.

## Optimization, Simplification, And Invariants

Distilled standing discipline for performance, cleanup, and hardening work (historical benchmarks and batch rationale live in [the performance, simplification, and CWB v3 Owning Note](.agents/notes/implemented/simplification/2026-12-07-moonshot-perf-simplify-pbt-invariants.md)):

- **Baseline & profile first**: measure wall time, cumulative GC allocation, peak RSS, and exact diagnostic counts on a representative mod (`CWToolsPerformanceCLI` / `tools/perf/`), and profile with `dotnet-trace --profile dotnet-sampled-thread-time` before editing; do not optimize blind.
- **Zero-drift batching**: apply optimizations in small, strictly semantics-equivalent batches; a speed or memory improvement with changed diagnostic counts or AST/`range` drift is a correctness regression.
- **Hot-path hygiene (F# / C#)**: hoist loop-invariant dictionaries and sorts, and prefer single-pass folds or target-type-scoped refreshes over repeated traversals. Avoid hot-path `Guid.NewGuid()` (use per-thread `FastInvalidId`), `seq` callbacks, `%A` reflection formatting, `Regex`, and culture-sensitive string ops (default to `StringComparison.Ordinal` / `StringComparer.Ordinal`). Use `.NET 10` `GetAlternateLookup<ReadOnlySpan<char>>()` to avoid temporary `Substring` allocations, keep fast-path parsers (e.g., `FastCKParser`) falling back to the authoritative parser (`FParsec`) on malformed or edge inputs for exact AST/`range`/error parity, and prefer reclaiming struct alignment padding (zero-cross-word bitfields) over growing hot value types.
- **Zero-feature-cut simplification**: never remove user-facing product surfaces (Webview editors, MCP tools) just to shrink LOC—delete dead files/shims and deduplicate shared helpers instead. After touching bundling or packaging scripts, verify the final packaged output (`.vsix` or tarball), not only source files.
- **Explicit invariants & property tests**: write down implicit invariants first and separate real counterexamples from intentional contracts (e.g., `PathIdentity.isUnderRootFor Unix _ "/"` → `false`, `pdxWriteCore.scanBlocks` skipping inline scalars, `PdxShaderPreprocessor` unsigned literals) before editing. For boundary, security, concurrency, or parser fixes, prefer adding zero-dependency deterministic property-based tests (`CWToolsTests/BugPropertyTests.fs`, `src/Main/BugProperty.Tests.fsx`, `client/test/unit/bugPropertyTests.test.ts`, `tools/rules-sync/optional-fields.test.ts`, `cwtools-mcp` `bugProperty*.contract.test.ts`).

## Verification

Run the narrowest check covering your change, then broaden by risk (full table in [CONTRIBUTING.md](CONTRIBUTING.md#verification-matrix)):

- Docs: `npm run build:docs` and `npm run check:release -- --skip-compile --skip-test`.
- TS / Webview / MCP host: `npm run compile`, `npm run typecheck:test`, targeted unit tests, then `npm run test:unit`.
- F# backend: `dotnet build src/LSP/`, `dotnet build src/Main/`, `npm run test:fsx` (8-worker bounded parallel runner); run `dotnet build`/`dotnet test` serially (`-m:1`) when sharing solution artifacts. For `submodules/cwtools/CWToolsTests/`, run `dotnet test -c Release -m:1 --nologo` and judge by the summary (`0 failed`, as Expecto `[E]` logs can still yield exit code `1`)—never substitute running `CWToolsTests.exe` directly (it can exit `0` despite failures).
- Integration / LSP contracts: `npm test`, `npm run test:shader-lsp`, `npm run test:cwt-lsp`, `npm run test:cwt-game-lsp` (these launch the packaged `release/bin/server/<rid>/CWTools Server`, so republish the server to exercise backend edits; Stellaris game model requires vanilla data or `stl.cwb`, otherwise degrades to generic game).
- Pre-release gate: `npm run verify`.

Report explicitly if a relevant check cannot run; never silently skip it.
