# Architecture / 架构

[English](#english) | [中文](#zh-cn) | [Project overview / 项目介绍](README.md) | [Contributing / 贡献指南](CONTRIBUTING.md) | [CWT rules / CWT 规则](docs/cwt-rule-config.md) | [Diagnostic codes / 诊断码](docs/diagnostic-codes.md) | [AI instructions](AGENTS.md)

<a id="english"></a>

## English

This document maps the runtime boundaries, shared services, and architectural invariants of Stellaris Language Serves. Design rationale, trade-offs, and rejected alternatives live in `.agents/notes/implemented/` rather than here.

Version numbers are intentionally absent; root `package.json` and `release/package.json` are the sole sources of truth.

### Runtime overview

The extension spans three runtime boundaries plus five independent submodules:

```mermaid
flowchart LR
    USER["VS Code user"]
    HOST["Extension Host\nclient/extension"]
    WEB["Webview sandbox\nclient/webview"]
    LSP["CWTools server\nsrc/Main + src/LSP"]
    CW["CWTools library\nsubmodules/cwtools"]
    RULES["CWT rules\nsubmodules/cwtools-stellaris-config"]
    MCP["Standalone MCP server\nsubmodules/cwtools-mcp"]
    DSH["Native DSH plugin\nsubmodules/dsh-cwtool"]
    PIPE["Blender asset pipeline\nsubmodules/stellaris-blender-pipeline"]
    EXT["External MCP / DSH client"]

    USER --> HOST
    HOST <-->|"postMessage"| WEB
    HOST <-->|"LSP JSON-RPC over stdio"| LSP
    LSP --> CW
    LSP --> RULES
    EXT <-->|"MCP stdio or HTTP"| MCP
    EXT <-->|"native DSH runtime"| DSH
    MCP -->|"extension bridge or standalone LSP"| LSP
    DSH -->|"active HTTP /cwtools/* or standalone LSP"| LSP
    PIPE -.->|"headless reuse of preview parser"| WEB
```

- `submodules/stellaris-blender-pipeline/` — independent GPL fork of the Blender `io_pdx_mesh` add-on with the `pdxflow` deterministic asset CLI. It performs Stellaris DDS conversion/channel packing, `.gfx/.asset` inspection and staged generation, isolated Blender material rebuild/export, and headless checks through the actual webview `parsePdxMesh`/`parsePdxAnim` implementations. It is an external tool dependency only: it is not imported by extension code, bundled into a webview, or shipped in the VSIX.

The Extension Host is the trust boundary: it owns VS Code APIs, filesystem I/O, process startup, SecretStorage, commands, and Webview lifecycles. Webviews only render and emit intents. The F# server owns Paradox syntax, CWT rules, Shader compile-unit analysis, and game semantics.

### Extension Host

`client/extension/` runs inside the VS Code Extension Host process. Under Remote-SSH, that process, the language server, and every filesystem path it uses (workspace, game data, cache) live on the remote machine; the local desktop filesystem is outside this boundary.

| Area | Primary files / directories |
| --- | --- |
| Activation & commands | `client/extension/extension.ts` |
| Game profiles | `client/extension/gameProfiles.ts` |
| Workspace & mode detection | `workspaceGameDetection.ts`, `languageSelectors.ts` |
| Shared indexes | `client/extension/indexing/` |
| Path & filesystem helpers | `pathScope.ts`, `fileExtensions.ts`, `fsCaseInsensitive.ts` |
| Shared UI & i18n helpers | `webviewHtml.ts`, `diagnosticI18n.ts`, `panelI18n.ts`, `shipDesign/messages.ts` |
| Visual-editor hosts | `*Panel.ts`, `shipDesign/`, `staticGalaxyEditorProvider.ts` |
| Vanilla comparison & Workshop | `vanillaCompare.ts`, `workshopPanel.ts`, `workshopIgnore.ts` |
| MCP and IDE host services | `client/extension/mcp/`, `ideTools.ts`, `guiEvidence.ts` |

Host code validates all Webview messages and external payloads at the boundary before executing operations. `pathScope.ts` holds pure path primitives. Shared MCP/Node read-path policy lives in `cwtools-shared/src/safety/paths.ts` and `cwtools-node`, including nearest-existing-ancestor `realpathSync` rejection of symlink/junction escapes. Path containment checks must use those existing layers rather than ad-hoc prefix matching. `webviewHtml.ts` centralizes `crypto.randomBytes(16)` CSP nonces and HTML escaping for panel shells.

**Cross-layer path casing convention**:
- **F# server (`src/LSP/`, `src/Main/`)**: internal comparison/cache keys fold to uppercase (`ToUpperInvariant()`, see `PathIdentity.normalizePath`), matching upstream CWTools.
- **TypeScript client (`client/extension/`)**: internal index/lookup keys fold to lowercase (`toLowerCase()`, see `pathScope.ts`).
- User-facing display paths and OS filesystem API arguments always preserve original casing.

### Shared game profiles and indexes

`gameProfiles.ts` defines per-game capabilities (language IDs, folders, localisation formats, install hints, and feature flags). Game-varying features query the active profile instead of hardcoding Stellaris assumptions.

`client/extension/indexing/` provides incremental localisation and workspace-symbol indexes outside the F# semantic model, shared by UI previews and AI tools.

```mermaid
flowchart TD
    WATCH["Workspace changes"] --> INDEX["Shared index service"]
    PROFILE["Active game profile"] --> INDEX
    INDEX --> UI["Commands and previews"]
    INDEX --> AI["AI context and tools"]
    LSP["CWTools semantic model"] --> AI
```

Caches must stay bounded, filesystem-derived results must be sorted deterministically where order matters, and partial or stale index status must be surfaced honestly to callers.

### Webview sandbox

`client/webview/` is bundled by Rollup and executes in VS Code's browser sandbox (Steam Workshop uploader, GUI, global ship design, solar system, static galaxy, event chain, tech tree, targeting weight, entity, and particle views, plus `skyboxEnvWorker.ts` and shared `webviewDom.ts` helpers). Rollup also concatenates shared base stylesheets (`mapPreviewCommon.css` into `solarSystemPreview.css` and `staticGalaxyPreview.css`; `graphPreviewCommon.css` into `eventChainPreview.css` and `techTreePreview.css`); packaging must verify those outputs rather than overwriting them with raw single-file copies.

```mermaid
sequenceDiagram
    participant W as Webview
    participant H as Extension Host
    participant F as Workspace or LSP

    W->>H: typed postMessage intent
    H->>H: validate and narrow payload
    H->>F: read, query, or WorkspaceEdit
    F-->>H: result or diagnostic
    H-->>W: serializable response
```

Webview invariants:
- No `vscode`, `fs`, `path`, `require()`, or Node-only APIs.
- Use VS Code theme variables and respect `prefers-reduced-motion`.
- Dispose renderers, GPU resources, textures, workers, listeners, and animation loops on close.
- Source write-back stays in the Host via minimal `WorkspaceEdit`s to preserve native undo, dirty state, and watchers.

#### Global ship design workbench

`ShipDesignPanel` (`client/extension/shipDesignPanel.ts`, `client/extension/shipDesign/`, and `client/shared/shipDesignProtocol.ts`) keeps edits inside a Host-owned `ShipDesignDraftSession` and applies a single `WorkspaceEdit` only on **Save**. All mutation intents (`set-component`, `drop-component`, `set-required-component`, `fill-empty-slots`) are revalidated by the Host against live draft state, workspace containment, and compatibility rules; the Webview never supplies write paths.

The 3D scene reuses `entityModelRuntime.ts`, addresses meshes via Host-resolved Webview resource URIs with byte-bounded caching, and incrementally rebuilds changed locator subtrees using ancestry keys. Unsaved drafts register as virtual dirty documents under the same fail-closed guard that prevents disk-based Agent writes from clobbering dirty GUI editors. See [the Ship Design Workbench Agent Note](.agents/notes/implemented/feature/2026-11-20-global-ship-design-workbench.md).

### Language server

The F# / .NET 10 server splits into:
- `src/LSP/` — reusable LSP protocol, JSON-RPC framing (byte-level `Tokenizer.readLine` with a 128 MiB frame cap), clamped `DocumentStore`, and path normalization (`PathIdentity`).
- `src/Main/` — CWTools server executable, unified `GameLoader`, `RefreshCoordinator`, SQLite `ProjectKnowledge`, and feature handlers.
- `submodules/cwtools/` — shared `BaseGame` initialization, core parser (`FastCKParser` backtracking-free fast path with automatic `FParsec` fallback), lock-free chunked / 1024-shard `StringResourceManager` (using `.NET 10` `ReadOnlySpan<char>` alternate lookup), validator & single-pass fold engine (`RulesMemoize`, `InfoService`), parallel linear `LocalisationManager`, CWT meta-model, and Shader analysis.

**Source ranges and CWB/CWV v3 cache envelope**:
- `Position.range` occupies an exact **16 bytes** (`Unsafe.SizeOf<range>() = 16`) via zero-cross-word 128-bit bitfields (reclaiming former struct alignment padding: 22-bit `StartLine`, 21-bit `StartColumn`/`EndColumn`, 31-bit `FileIndex` with saturating clamps, 22-bit `Height`, 1-bit `IsSynthetic`). `Equals` and `GetHashCode` cover full `(codeLo, codeHi)`.
- `CWTools.Serializer.currentCacheFormatVersion` (`3`) is the single source of truth shared with `src/Main/Program.fs` (`vanillaCacheSchemaVersion`). Serialized `.cwb`/`.cwv` files start with an 8-byte header (`"CWB\0"` / `"CWV\0"` + uint32 LE version); legacy headerless or mismatched caches throw `InvalidDataException`, remove stale `.meta.json`, and rebuild automatically on startup. `ConcurrentDictionary<string, StringTokens>` deserialization explicitly restores `StringComparer.Ordinal`. Do not mark `Position.maxLine`, `Position.maxColumn`, or `Position.maxFileIndex` as `[<Literal>]`; that triggers FS3190 in `src/Main/Program.fs`. See [the performance, simplification, and CWB v3 Agent Note](.agents/notes/implemented/simplification/2026-12-07-moonshot-perf-simplify-pbt-invariants.md).

```mermaid
flowchart LR
    DOC["Document text or file change"] --> SERVER["src/Main"]
    SERVER --> LAYER["src/LSP"]
    SERVER --> MODEL["CWTools game model"]
    RULE["Active CWT rules"] --> MODEL
    MODEL --> FEATURES["Diagnostics, completion, hover, navigation, symbols"]
    FEATURES --> CLIENT["VS Code language client"]
```

**Concurrency and locking**:
- Read requests run concurrently while model mutations require exclusive access via `gameStateLock`.
- `gameStateLock` is writer-preferring: a parked waiting writer blocks all incoming readers. Because batch validation holds read locks for seconds, deferrable background writers must acquire via `tryEnterGameStateWriteLock` (bounded polling) and yield pending work to the next cycle on contention; write-lock hold times must stay bounded.
- `shouldCancel` callbacks run for every visited AST node, so they must stay cheap: compare documents through `DocumentStore.Revision` (`documentVersionsGuard`) instead of re-reading versions. Background drains only queue files that can publish, publish under the loaded spelling of a path, and stop after repeated failures rather than retrying in a busy loop.
- Refresh hooks replace the links and scripted definitions they generate; feeding `lookup.triggers` / `lookup.effects` back unfiltered accumulates one generation per refresh. Incremental scripted commits must finish with the same hook (`refreshConfigAfterVarDefHook`), or saved event target scopes disappear until the next full refresh. See [the refresh accumulation Agent Note](.agents/notes/implemented/bug-fix/2026-12-26-refresh-link-accumulation-and-drain-cpu-spikes.md).
- Incremental scripted-type refresh (currently implemented for Stellaris) must retain a guarded full-refresh fallback and match full-rebuild semantics. Changes span `src/Main/Program.fs` and `submodules/cwtools/`; commit each repository separately and compare incremental results against a full refresh.

### CWT document pipeline

`.cwt` files use the dedicated `cwt` language ID (`CWT0xx`–`CWT9xx` diagnostics; see [docs/diagnostic-codes.md](docs/diagnostic-codes.md)) and never enter `game.Complete` or `game.ValidateFile`.

Startup runs in one of two modes chosen by `determineServerStartMode` (`client/extension/languageSelectors.ts`) using evidence from `workspaceGameDetection.ts` (see [the workspace-detection Agent Note](.agents/notes/implemented/architecture/2026-11-10-evidence-based-workspace-detection.md)):
- **Full game mode**: workspace has game evidence; builds the game model while still routing `.cwt` files through the CWT pipeline.
- **CWT-only mode**: rules-only repository or standalone `.cwt` file; starts with `GameLanguage.CWT`, skips game guessing/vanilla cache/rules setup, and upgrades in place via `cwtools.reloadExtension` if game evidence appears.

Pipeline layers:
1. **Single-file meta-model** (`CWTools/Rules/CwtLanguage*.fs` + `src/Main/CwtLanguageFeatures.fs`): parses with `RulesParser.parseConfigWithMetadataDetailed`, validates root blocks/`##` directives/field expressions (`CWT0xx`–`CWT2xx`), and serves context completion.
2. **Project snapshot** (`CWTools/Rules/CwtProjectIndex.fs`): immutable, versioned overlay snapshot (open editors win over disk) producing deterministic cross-file symbols, navigation, and project diagnostics (`CWT301`, `CWT302`, `CWT401`). `## inject` paths are strictly containment-checked with symlink-cycle protection.
3. **Validated hot-swap** (`CWTools/Rules/CwtActivation.fs` + `src/Main/Program.fs`): atomically swaps validated manual-rules candidates into the game model under the write lock, bumping rules/model epochs. Invalid candidates (`CWT900`) or swap failures (`CWT901`) preserve the last-known-good model; `reloadrulesconfig` remains the manual fallback.

### Shader subsystem

`.shader` and `.fxh` share the compile-unit-aware `PdxShaderFeatures` surface in `submodules/cwtools/`. Includes, file precedence, platform conditions, and renderer contracts determine symbol meaning. `PdxShaderSemantics` compiles the declarative `config/shader/state_constraints.cwt` schema for both diagnostics and completion; field membership, enum members, scalar kinds, and literal regexes are maintained as CWT data rather than F# tables. Automatic ABI inventory rows are declaration records and never classify an Effect as an engine hardcoded entry.

Do not add a parallel TypeScript Shader parser; Agent tools and MCP must query the LSP commands backed by `PdxShaderFeatures`. Because engine executables invoke some Effects directly, renderer contracts and audited ABI evidence govern safe edits—absent text references never prove an Effect is unused.

### Host-side semantic services

The extension has no built-in Agent or Provider runtime. Shared CWTools semantics live in `cwtools-shared`; Node filesystem, project initialization, diagnostics, writes, and LSP lifecycle live in `cwtools-node`. The Extension Host supplies the same HostServices contract to the MCP Bridge, adding only real IDE capabilities.

`client/extension/mcp/` owns bearer-authenticated MCP and native RPC transports. `ideTools.ts` owns editor/visual-panel access, while `guiEvidence.ts` stores bounded fixed-frame PNG and pixel-diff artifacts. External Agents decide when to capture Before/After evidence and whether another correction is needed; no run loop is injected by the extension. Dirty GUI drafts remain fail-closed against disk writes.

Project knowledge watchers call the shared `initialize_project` implementation directly, but only for supported hosts that already have an explicit `.cwtools/project/profile.json`. Startup, file saves, and configuration changes never bootstrap project files; `initialize_project` is the per-project opt-in. Unsupported and ambiguous workspaces write no project files and are rejected by the shared entry point. V4 profiles and V7 SQLite manifests remain machine-readable artifacts, not chat-session state.

### Standalone MCP server and native bridge

`submodules/cwtools-mcp/` is maintained and published independently as three strictly one-way packages:
- `cwtools-shared` — transport-free contracts, the authoritative domain-tool catalog, generated detection, `createToolCallHandler`, write transaction guards (`WriteLockQueue` sorted locking, `CandidateTransaction` `stageRevision` TOCTOU checks, BOM/zero-byte rollback, multiset snapshot diffing, `INLINE_SCRIPT` traversal rejection, shared `toFileUri` encoding), and shared pure formulas (including `targetingWeights.ts`, also consumed directly by the Extension Host).
- `cwtools-node` — Node host services (realpath-contained filesystem, LSP process, revalidation, project detection; no MCP SDK dependency).
- `cwtools-mcp` — MCP transport wiring and root package re-exports (`export * from 'cwtools-node'`).

Both Bridge mode (connecting to an active VS Code Extension Host manifest) and Standalone mode (spawning its own LSP) enforce the same capability gate: unsupported or ambiguous workspaces expose no tools and spawn no LSP, while bundled skill resources remain available; CWT-only workspaces expose only CWT-capable tools. Whitelisted domain-write and initialization tools are enabled by default in MCP; non-whitelisted writes are rejected. DSH keeps every write explicitly opt-in. Tools requiring unavailable IDE capabilities are not disclosed.

The internal `cwtools.ai.getHostCapabilities` handshake verifies `{ protocolVersion, serverVersion, commands }` before model load; incompatible hosts fail explicitly with `backend_incompatible`. For non-MCP consumers, the extension also exposes bearer-authenticated `/cwtools/healthz` and `/cwtools/rpc` forwarding only allowlisted semantic commands, navigation/document LSP methods, and explicitly named IDE operations.

Never hand-edit generated workspace-detection files; update `cwtools-shared/src/tools/catalog.ts` with its dispatch implementation and run `npm run generate:mcp-detection` when detection changes.

### Build and release flow

```mermaid
flowchart TD
    TS["TypeScript compile"] --> WV["Rollup Webview bundles"]
    FSHARP["Publish self-contained F# servers"] --> PACKAGE["release staging"]
    WV --> PACKAGE
    RULES["Package Stellaris CWT rules"] --> PACKAGE
    DOCS["Generate Marketplace README"] --> PACKAGE
    PACKAGE --> VSIX["VSIX"]
    VSIX -->|"tag push"| MARKET["VS Code Marketplace"]
    VSIX -->|"tag push"| RELEASE["GitHub Release"]
```

`npm run compile` builds Extension Host code and Webview bundles (including concatenated preview CSS). `package.ps1` publishes self-contained `win-x64`, `linux-x64`, and `osx-x64` servers sequentially, verifies all four Rollup-concatenated CSS files exist and are non-empty, packages Stellaris rules, merges staged runtime dependencies into `release/` without recursive directory deletes (protecting junctions/symlinks), and builds the universal VSIX. Pushing a matching `v<version>` tag triggers `.github/workflows/release.yml` to build, verify, publish to the VS Code Marketplace via GitHub OIDC Trusted Publishing, and create/update the GitHub Release.

### Design constraints at a glance

| Constraint | Reason |
| --- | --- |
| Webviews never access Node.js or the filesystem | Preserves browser sandbox and a single trusted I/O boundary. |
| Every model-visible tool passes through policy | Keeps permissions, effects, locks, and audit events uniform. |
| Semantic capabilities originate in the LSP | Prevents Extension Host, AI, and MCP from drifting into separate parsers. |
| Shared outputs and caches stay deterministic and bounded | Keeps large mods responsive and tests reproducible. |
| Untrusted inputs are validated at every boundary | Prevents malformed messages or files from becoming trusted state. |
| Submodule commits stay independent | Preserves ownership, history, and separate release cycles. |
| User-facing English and Chinese stay in sync | Keeps both supported documentation and UI surfaces accurate. |

---

<a id="zh-cn"></a>

## 中文

本文说明 Stellaris Language Serves 的运行边界、共享服务与架构不变量。具体设计动机、权衡与被否决的备选方案归档在 `.agents/notes/implemented/`，不在此重复。

文档不重复维护版本号；根 `package.json` 与 `release/package.json` 是唯一来源。

### 运行时概览

扩展横跨三个运行边界与五个独立子模块：

```mermaid
flowchart LR
    USER["VS Code 用户"]
    HOST["Extension Host\nclient/extension"]
    WEB["Webview 沙盒\nclient/webview"]
    LSP["CWTools 服务端\nsrc/Main + src/LSP"]
    CW["CWTools 库\nsubmodules/cwtools"]
    RULES["CWT 规则\nsubmodules/cwtools-stellaris-config"]
    MCP["独立 MCP 服务\nsubmodules/cwtools-mcp"]
    DSH["DSH 原生插件\nsubmodules/dsh-cwtool"]
    PIPE["Blender 资产流水线\nsubmodules/stellaris-blender-pipeline"]
    EXT["外部 MCP / DSH 客户端"]

    USER --> HOST
    HOST <-->|"postMessage"| WEB
    HOST <-->|"基于 stdio 的 LSP JSON-RPC"| LSP
    LSP --> CW
    LSP --> RULES
    EXT <-->|"MCP stdio 或 HTTP"| MCP
    EXT <-->|"DSH 原生运行时"| DSH
    MCP -->|"扩展桥接或独立 LSP"| LSP
    DSH -->|"活跃 HTTP /cwtools/* 或独立 LSP"| LSP
    PIPE -.->|"无界面复用预览解析器"| WEB
```

- `submodules/stellaris-blender-pipeline/`：独立的 GPL `io_pdx_mesh` Blender 插件分叉及确定性 `pdxflow` 资产 CLI，负责 Stellaris DDS 转换/通道打包、`.gfx/.asset` 盘点与暂存生成、隔离 Blender 材质重建/导出，并通过真实的 webview `parsePdxMesh`/`parsePdxAnim` 实现做无界面验收。它只是外部工具依赖：扩展代码不导入它，不进入任何 webview bundle，也不随 VSIX 发布。

Extension Host 是信任边界：统一负责 VS Code API、文件 I/O、进程启动、SecretStorage、命令与 Webview 生命周期。Webview 仅负责渲染与交互意图提交。F# 服务端负责 Paradox 语法、CWT 规则、Shader 编译单元分析与游戏语义。

### Extension Host

`client/extension/` 运行在 VS Code Extension Host 进程中。使用 Remote-SSH 时，该进程、语言服务端及其使用的所有文件系统路径（工作区、游戏数据、缓存）都位于远程机器上；本机桌面文件系统不属于此边界。

| 模块 | 主要文件 / 目录 |
| --- | --- |
| 激活与命令 | `client/extension/extension.ts` |
| 游戏 Profile | `client/extension/gameProfiles.ts` |
| 工作区与模式探测 | `workspaceGameDetection.ts`、`languageSelectors.ts` |
| 共享索引 | `client/extension/indexing/` |
| 路径与文件系统 helper | `pathScope.ts`、`fileExtensions.ts`、`fsCaseInsensitive.ts` |
| 共享 UI 与双语文案 helper | `webviewHtml.ts`、`diagnosticI18n.ts`、`panelI18n.ts`、`shipDesign/messages.ts` |
| 可视化编辑器宿主 | `*Panel.ts`、`shipDesign/`、`staticGalaxyEditorProvider.ts` |
| 原版对比与创意工坊 | `vanillaCompare.ts`、`workshopPanel.ts`、`workshopIgnore.ts` |
| MCP 与 IDE 宿主服务 | `client/extension/mcp/`、`ideTools.ts`、`guiEvidence.ts` |

宿主代码在边界处校验所有 Webview 消息与外部 payload 后再执行操作。`pathScope.ts` 仅存放纯路径原语；MCP/Node 读取策略位于 `cwtools-shared/src/safety/paths.ts` 与 `cwtools-node`（含最近存在祖先 `realpathSync` 的 symlink/junction 逃逸拒止）。路径包含判断统一使用这些现有分层，不要手写前缀比对。`webviewHtml.ts` 统一提供面板壳层的 `crypto.randomBytes(16)` CSP nonce 与 HTML 转义。

**跨层路径大小写约定**：
- **F# 服务端（`src/LSP/`、`src/Main/`）**：内部比较与缓存键统一折叠为大写（`ToUpperInvariant()`，见 `PathIdentity.normalizePath`），遵循上游 CWTools 约定。
- **TypeScript 客户端（`client/extension/`）**：内部索引与查找键统一折叠为小写（`toLowerCase()`，见 `pathScope.ts`）。
- 展示路径与传给操作系统 API 的路径始终保留原始大小写。

### 共享游戏 Profile 与索引

`gameProfiles.ts` 描述各游戏的差异（language ID、目录、本地化格式、安装提示与功能开关）。随游戏变化的功能必须查询当前 Profile，不硬编码 Stellaris 假设。

`client/extension/indexing/` 提供 F# 语义模型之外的增量本地化与工作区符号索引，由 UI 预览与 AI 工具共享。

```mermaid
flowchart TD
    WATCH["工作区变化"] --> INDEX["共享索引服务"]
    PROFILE["当前游戏 Profile"] --> INDEX
    INDEX --> UI["命令与预览"]
    INDEX --> AI["AI 上下文与工具"]
    LSP["CWTools 语义模型"] --> AI
```

缓存必须有容量上限；依赖顺序的文件系统派生结果必须确定性排序；索引处于 partial 或 stale 状态时必须如实透传给调用方。

### Webview 沙盒

`client/webview/` 由 Rollup 打包，运行在 VS Code 浏览器沙盒中（Steam 创意工坊、GUI、全局舰船设计、恒星系、静态银河、事件链、科技树、索敌权重、实体与粒子视图，另含 `skyboxEnvWorker.ts` 与共享 `webviewDom.ts` 辅助模块）。Rollup 同时负责拼接共享基础样式表（`mapPreviewCommon.css` 拼入 `solarSystemPreview.css` 与 `staticGalaxyPreview.css`；`graphPreviewCommon.css` 拼入 `eventChainPreview.css` 与 `techTreePreview.css`）；打包阶段只校验产物存在且非空，禁止用原始单文件拷贝覆盖。

```mermaid
sequenceDiagram
    participant W as Webview
    participant H as Extension Host
    participant F as 工作区或 LSP

    W->>H: 类型化 postMessage 意图
    H->>H: 校验并收窄 payload
    H->>F: 读取、查询或 WorkspaceEdit
    F-->>H: 结果或诊断
    H-->>W: 可序列化响应
```

Webview 约束：
- 禁止导入 `vscode`、`fs`、`path`，禁止 `require()` 或调用 Node 专用 API。
- 使用 VS Code 主题变量并支持 `prefers-reduced-motion`。
- 关闭面板时正确释放渲染器、GPU 对象、贴图、worker、监听器与动画循环。
- 源码写回由宿主通过最小 `WorkspaceEdit` 完成，以保持原生撤销、dirty 状态与文件监听正常。

#### 全局舰船设计工作台

`ShipDesignPanel`（`client/extension/shipDesignPanel.ts`、`client/extension/shipDesign/` 与 `client/shared/shipDesignProtocol.ts`）将所有编辑限制在宿主侧 `ShipDesignDraftSession` 草稿中，仅在点击 **保存** 时以单次 `WorkspaceEdit` 写回文档。所有修改意图（`set-component`、`drop-component`、`set-required-component`、`fill-empty-slots`）均由宿主按实时草稿状态、工作区边界与兼容性规则复验；Webview 不提供写入路径。

3D 场景复用 `entityModelRuntime.ts`，通过宿主解析的 Webview 资源 URI 搭配字节上限缓存加载网格，并按祖先组合键仅增量重建变更节点子树。未保存草稿注册为虚拟脏文档，与 GUI 编辑器共用 fail-closed 保护，阻止 Agent 写磁盘覆盖草稿。详见 [全局舰船设计工作台 Agent Note](.agents/notes/implemented/feature/2026-11-20-global-ship-design-workbench.md)。

### 语言服务

F# / .NET 10 服务端分为三层：
- `src/LSP/` — 可复用的 LSP 协议、JSON-RPC 编解码（字节级 `Tokenizer.readLine` 与 128 MiB 帧上限）、带边界钳位的 `DocumentStore` 与路径规范化（`PathIdentity`）。
- `src/Main/` — CWTools 服务端入口、统一 `GameLoader`、`RefreshCoordinator`、SQLite `ProjectKnowledge` 与功能处理器。
- `submodules/cwtools/` — `BaseGame` 共享初始化、核心解析器（`FastCKParser` 零回溯快路径 + `FParsec` 自动回退）、无锁分块与 1024 分片锁 `StringResourceManager`（基于 `.NET 10` `ReadOnlySpan<char>` 查表）、校验与单趟折叠引擎（`RulesMemoize`、`InfoService`）、并行线性 `LocalisationManager`、CWT 元模型与 Shader 分析。

**源码定位与 CWB/CWV v3 缓存信封**：
- `Position.range` 复用原结构体对齐空隙，严格保持 **16 字节**（`Unsafe.SizeOf<range>() = 16`），采用零跨字 128-bit 位域布局（`StartLine` 22b、`StartColumn`/`EndColumn` 各 21b、`FileIndex` 31b 饱和截断、`Height` 22b、`IsSynthetic` 1b）；`Equals` 与 `GetHashCode` 覆盖完整 `(codeLo, codeHi)`。
- `CWTools.Serializer.currentCacheFormatVersion`（`3`）是唯一事实来源，由 `src/Main/Program.fs`（`vanillaCacheSchemaVersion`）直接引用。`.cwb`/`.cwv` 文件带 8 字节显式头（`"CWB\0"` / `"CWV\0"` + uint32 LE 版本号）；旧版无头或错版缓存抛 `InvalidDataException`，自动清理 `.meta.json` 并在启动时平滑重建。`ConcurrentDictionary<string, StringTokens>` 反序列化显式恢复 `StringComparer.Ordinal`。不要把 `Position.maxLine`、`Position.maxColumn` 或 `Position.maxFileIndex` 标记为 `[<Literal>]`，否则会在 `src/Main/Program.fs` 触发 FS3190。详见 [性能优化、精简与 CWB v3 Agent Note](.agents/notes/implemented/simplification/2026-12-07-moonshot-perf-simplify-pbt-invariants.md)。

```mermaid
flowchart LR
    DOC["文档文本或文件变化"] --> SERVER["src/Main"]
    SERVER --> LAYER["src/LSP"]
    SERVER --> MODEL["CWTools 游戏模型"]
    RULE["当前 CWT 规则"] --> MODEL
    MODEL --> FEATURES["诊断、补全、悬停、跳转、符号"]
    FEATURES --> CLIENT["VS Code 语言客户端"]
```

**并发与锁约束**：
- 只读请求可并发执行，模型变更需通过 `gameStateLock` 独占协调。
- `gameStateLock` 为写者优先锁：一旦有写者挂起等待，后续所有读者都会阻塞。因批量校验会连续持读锁数秒，可延迟后台写任务必须使用 `tryEnterGameStateWriteLock`（有界轮询），争用时保留待处理状态留待下周期；进入写锁后的持有时间必须有界。
- `shouldCancel` 回调会在每个 AST 节点上执行，必须足够廉价：文档是否变化通过 `DocumentStore.Revision`（`documentVersionsGuard`）判断，不要逐个重读版本。后台 drain 只排入可能发布诊断的文件，按实际加载的路径写法发布，连续失败后停止而不是空转重试。
- 刷新钩子必须替换自己生成的链接与 scripted 定义；把 `lookup.triggers` / `lookup.effects` 不加过滤地传回去，会让每次刷新多累积一代。scripted 增量提交必须以同一个钩子（`refreshConfigAfterVarDefHook`）收尾，否则已保存事件目标的作用域会缺失到下一次全量刷新。详见[刷新累积 Agent Note](.agents/notes/implemented/bug-fix/2026-12-26-refresh-link-accumulation-and-drain-cpu-spikes.md)。
- scripted type 增量刷新（当前仅 Stellaris 实现）必须保留受保护的全量刷新兜底，并与全量重建结果一致。改动横跨 `src/Main/Program.fs` 与 `submodules/cwtools/`，两个仓库须分别提交，并用全量刷新对照增量结果。

### CWT 文档管线

`.cwt` 文件属于独立的 `cwt` 语言（诊断码 `CWT0xx`–`CWT9xx`，见 [docs/diagnostic-codes.md](docs/diagnostic-codes.md)），不进入 `game.Complete` 或 `game.ValidateFile`。

启动模式由 `determineServerStartMode`（`client/extension/languageSelectors.ts`）结合 `workspaceGameDetection.ts` 的工作区证据决定（见 [工作区识别 Agent Note](.agents/notes/implemented/architecture/2026-11-10-evidence-based-workspace-detection.md)）：
- **Full game mode**：工作区有游戏证据时构建游戏模型，`.cwt` 文件仍走独立 CWT 管线。
- **CWT-only mode**：纯规则仓库或单独打开 `.cwt` 时以 `GameLanguage.CWT` 启动，跳过游戏猜测、原版缓存与规则源装配；若后续出现游戏证据则通过 `cwtools.reloadExtension` 原地重启升级。

管线三层：
1. **单文件元模型**（`CWTools/Rules/CwtLanguage*.fs` + `src/Main/CwtLanguageFeatures.fs`）：使用 `RulesParser.parseConfigWithMetadataDetailed` 解析，输出结构/表达式诊断（`CWT0xx`–`CWT2xx`）与上下文补全。
2. **跨文件项目快照**（`CWTools/Rules/CwtProjectIndex.fs`）：基于不可变、版本化 overlay 快照（未保存文档优先于磁盘）生成确定性符号索引、跳转与项目诊断（`CWT301`、`CWT302`、`CWT401`）；`## inject` 路径执行严格包含性校验与符号链接环保护。
3. **候选规则热替换**（`CWTools/Rules/CwtActivation.fs` + `src/Main/Program.fs`）：仅对当前配置的手动规则目录中校验通过的候选在写锁下原子替换并递增规则/模型 epoch；无效候选（`CWT900`）或替换失败（`CWT901`）保留 last-known-good 模型，`reloadrulesconfig` 保留为手动兜底。

### Shader 子系统

`.shader` 与 `.fxh` 共用 `submodules/cwtools/` 中编译单元感知的 `PdxShaderFeatures` 能力层；Include、文件优先级、平台条件与 renderer contract 共同决定符号语义。`PdxShaderSemantics` 编译声明式的 `config/shader/state_constraints.cwt` schema，供诊断与补全共用；字段成员、枚举值、标量种类与字面量正则均作为 CWT 数据维护，而不是写在 F# 表里。ABI 自动库存条目只是声明记录，绝不能被分级为引擎硬编码入口。

不要在 TypeScript 中实现平行 Shader 解析器；Agent 与 MCP 应调用 `PdxShaderFeatures` 支撑的 LSP 命令。部分 Effect 由游戏可执行程序直接调用，安全修改依赖 renderer contract 与已审核 ABI 证据——缺少脚本文本引用不代表 Effect 未使用。

### 宿主侧语义服务

扩展不再包含内置 Agent 或 Provider 运行时。共享 CWTools 语义位于 `cwtools-shared`；Node 文件系统、项目初始化、诊断、写入和 LSP 生命周期位于 `cwtools-node`。Extension Host 通过同一 HostServices 合同驱动 MCP Bridge，并只追加真实存在的 IDE 能力。

`client/extension/mcp/` 负责带 bearer 认证的 MCP 与原生 RPC 传输；`ideTools.ts` 负责编辑器和可视化面板访问，`guiEvidence.ts` 保存有界固定帧 PNG 与像素 Diff artifact。是否采集 Before/After、是否需要再次修正均由外部 Agent 决定，扩展不再注入运行回合。对未保存 GUI 草稿的磁盘写入仍保持 fail-closed。

项目知识 watcher 直接调用共享 `initialize_project`，但只对已有显式 `.cwtools/project/profile.json` 的受支持项目生效。启动、保存文件与配置变更都不会自动创建项目文件；`initialize_project` 是每个项目的显式启用点。未识别与存在歧义的工作区不写任何项目文件，并由共享入口直接拒绝。V4 画像与 V7 SQLite 清单仍是机器可读产物，不再是聊天会话状态。

### 独立 MCP 服务与原生桥接

`submodules/cwtools-mcp/` 独立维护与发布，包含严格单向依赖的三个包：
- `cwtools-shared` — 传输无关契约、权威领域工具目录、生成的探测代码、`createToolCallHandler`、写事务守卫（`WriteLockQueue` 排序锁、`CandidateTransaction` `stageRevision` TOCTOU 检查、BOM/0 字节回滚、多重集快照比对、`INLINE_SCRIPT` 路径穿越拦截、统一 `toFileUri` 编码）以及共享纯计算公式（如 `targetingWeights.ts`，Extension Host 亦直接消费）。
- `cwtools-node` — Node 宿主服务（带 realpath 包含校验的文件系统、LSP 进程、复验、项目探测，不依赖 MCP SDK）。
- `cwtools-mcp` — MCP 传输层接线与包根重导出（`export * from 'cwtools-node'`）。

Bridge 模式（复用已运行的 VS Code 扩展清单）与 Standalone 模式（自启 LSP）执行统一能力门禁：非支持或歧义工作区不暴露工具且不启动 LSP，但内置技能资源仍可读取；CWT-only 仅暴露 CWT 能力工具。白名单领域写入与初始化工具在 MCP 默认启用，非白名单写入一律拒绝；DSH 的每项写入仍需显式授权。需要不存在 IDE 能力的工具不予披露。

内部握手 `cwtools.ai.getHostCapabilities` 在游戏模型加载前校验 `{ protocolVersion, serverVersion, commands }`；不兼容宿主明确返回 `backend_incompatible`。面向非 MCP 消费者，扩展另在清单旁提供 bearer 认证的 `/cwtools/healthz` 与 `/cwtools/rpc`，仅转发白名单语义命令、导航/文档 LSP 方法及明确点名的 IDE 操作。

不要手改生成的工作区探测文件；工具目录 `cwtools-shared/src/tools/catalog.ts` 必须与 dispatcher 同步修改，探测变化时运行 `npm run generate:mcp-detection`。

### 构建与发布流程

```mermaid
flowchart TD
    TS["TypeScript 编译"] --> WV["Rollup 打包 Webview"]
    FSHARP["发布自包含 F# 服务端"] --> PACKAGE["release staging"]
    WV --> PACKAGE
    RULES["打包 Stellaris CWT 规则"] --> PACKAGE
    DOCS["生成 Marketplace README"] --> PACKAGE
    PACKAGE --> VSIX["VSIX"]
    VSIX -->|"推送标签"| MARKET["VS Code 市场"]
    VSIX -->|"推送标签"| RELEASE["GitHub Release"]
```

`npm run compile` 构建 Extension Host 与 Webview bundle（含拼接后的预览 CSS）；`package.ps1` 串行发布 `win-x64`、`linux-x64`、`osx-x64` 自包含服务端、校验 4 份 Rollup 拼接 CSS 存在且非空、打包 Stellaris 规则、以原地合并（不递归删除目录，避免跟随 junction/symlink）方式暂存运行时依赖到 `release/` 并输出通用 VSIX。推送与两份清单版本一致的 `v<version>` 标签会触发 `.github/workflows/release.yml`，自动完成构建、校验、通过 GitHub OIDC Trusted Publishing 发布到 VS Code 市场以及创建/更新 GitHub Release。

### 关键约束速查

| 约束 | 原因 |
| --- | --- |
| Webview 不访问 Node.js 或文件系统 | 保持浏览器沙盒与单一可信 I/O 边界。 |
| 模型可见工具全部经过策略引擎 | 统一权限、副作用、锁与审计事件。 |
| 语义能力先进入 LSP | 防止 Extension Host、AI 与 MCP 演化出多套解析器。 |
| 共享输出与缓存确定且有界 | 保证大型 Mod 响应速度与测试可复现。 |
| 在边界校验所有不可信输入 | 防止畸形消息或文件变成可信状态。 |
| 子模块提交保持独立 | 保留所有权、历史与独立发布周期。 |
| 用户可见英文与中文同步维护 | 保证双语文档与 UI 始终一致。 |
