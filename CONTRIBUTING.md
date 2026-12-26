# Contributing / 贡献指南

[English](#english) | [中文](#zh-cn) | [Project overview / 项目介绍](README.md) | [Architecture / 架构](ARCHITECTURE.md) | [CWT rules / CWT 规则](docs/cwt-rule-config.md) | [Diagnostic codes / 诊断码](docs/diagnostic-codes.md) | [AI instructions](AGENTS.md)

<a id="english"></a>

## English

This guide covers local setup, verification, coding expectations, CWT rules tooling, and VSIX packaging/release. For module ownership and data flows, see [ARCHITECTURE.md](ARCHITECTURE.md).

### Setup

Install the prerequisites:

| Tool | Requirement |
| --- | --- |
| Node.js / npm | Node.js 20+ and npm 10+ |
| .NET SDK | .NET 10 (`global.json` pins SDK and roll-forward policy) |
| VS Code | 1.90+ |
| Git | Current version with submodule support |
| PowerShell | Windows PowerShell 5.1+ (for `package.ps1`) |

Clone with submodules, install dependencies, and build `cwtools-node` (which also builds `cwtools-shared`) before compiling on a fresh checkout:

```bash
git clone --recurse-submodules https://github.com/Aa728848/cwtools-vscode.git
cd cwtools-vscode
npm install
(cd submodules/cwtools-mcp && npm ci && npm run build -w cwtools-node)
```

If cloned without submodules, run `git submodule update --init --recursive`. Missing `submodules/cwtools` breaks the F# build; missing `submodules/cwtools-stellaris-config/config` breaks packaging; missing `submodules/cwtools-mcp/packages/cwtools-node/dist` or `submodules/cwtools-mcp/packages/cwtools-shared/dist` breaks TypeScript compilation.

To build against an external local CWTools checkout, create an untracked `src/Main/cwtools.local.props`:

```xml
<Project>
  <PropertyGroup>
    <UseLocalCwtools Condition="'$(UseLocalCwtools)' == ''">True</UseLocalCwtools>
    <CwtoolsPath>../../../cwtools/cwtools/cwtools.fsproj</CwtoolsPath>
  </PropertyGroup>
</Project>
```

### Run and debug

1. Open the repository root in VS Code and press `F5` (`Run and Debug: Start Debugging`).
2. Open a test mod workspace in the Extension Development Host window.
3. For Webview debugging, open the panel and run `Developer: Open Webview Developer Tools`.

### Verification matrix

Run the narrowest useful check first, then broaden when crossing subsystem boundaries:

| Scope | Minimum check |
| --- | --- |
| Extension Host or Webview TS | `npm run compile`, `npm run typecheck:test`, targeted unit tests, then `npm run test:unit` for broader coverage |
| MCP, DSH, or host tools | Shared/Node/MCP contract tests, DSH Host/Client tests, then `npm run test:unit` |
| Docs | `npm run build:docs` and `npm run check:release -- --skip-compile --skip-test` |
| F# LSP / server | `dotnet build src/LSP/` and/or `dotnet build src/Main/` (use `-m:1` serially when building sibling projects), plus `npm run test:fsx` (8-worker bounded parallel runner); inside `submodules/cwtools/`, run `dotnet test CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo` (judge by summary `0 failed`; do not substitute running `CWToolsTests.exe` directly) and `CWToolsCSTests/` |
| Integration / Shader / CWT LSP | `npm test`, `npm run test:shader-lsp`, `npm run test:cwt-lsp`, `npm run test:cwt-game-lsp` (launches packaged `release/bin/server/<rid>/CWTools Server`; republish server binaries to test backend edits; the Stellaris game model requires vanilla data or `stl.cwb`, otherwise it degrades to generic) |
| CWT rules sync | `npm run test:rules-sync` plus the relevant `rules:stellaris:*` command |
| Domain tools / workspace detection | Update `cwtools-shared/src/tools/catalog.ts` with dispatch, run `npm run generate:mcp-detection` when detection changes, then `npm run build && npm run test:contracts` inside `submodules/cwtools-mcp` |
| Broad pre-release gate | `npm run verify` |

Use `npm run check:mcp-detection` for a read-only workspace-detection drift check. After changing one of the three bundled Stellaris skills, run `npm run sync:mcp-skills` and commit the generated MCP snapshot; `npm run check:mcp-skills` verifies that snapshot in CI or pre-release checks. Tool catalog consistency is covered by shared contract tests. Zero-dependency deterministic property-based tests run as part of `CWToolsTests` (`BugPropertyTests.fs`), `npm run test:fsx` (`src/Main/BugProperty.Tests.fsx`), `npm run test:unit` (`bugPropertyTests.test.ts`, `optional-fields.test.ts`), and `cwtools-mcp` `test:contracts`. Report explicitly if a relevant check cannot run; never silently skip it.

### Repository boundaries and submodules

| Path | Ownership |
| --- | --- |
| `client/extension/` | Extension Host, filesystem I/O, commands, LSP client, MCP/IDE host services (`client/extension/mcp/`) |
| `client/webview/` | Browser-sandboxed panels and visual editors |
| `src/LSP/`, `src/Main/` | F#/.NET LSP layer and server executable |
| `submodules/cwtools/` | Upstream CWTools parser, validation, game model, and Shader semantics |
| `submodules/cwtools-stellaris-config/` | Stellaris CWT rule data |
| `submodules/cwtools-mcp/` | Separately released MCP server packages (`cwtools-shared`, `cwtools-node`, `cwtools-mcp`); the MCP server is not bundled into the VSIX |
| `submodules/dsh-cwtool/` | Separately released DeepSeek Harness native plugin (`dsh-cwtools`) that depends on exact published `cwtools-shared` and `cwtools-node` versions |
| `submodules/stellaris-blender-pipeline/` | Independent GPL Blender add-on fork and `pdxflow` asset-automation CLI; reuses the CWTools preview mesh/animation parser, but is not part of the extension build or VSIX |

Each submodule has independent history and release cadence: commit and test inside the submodule first, then update the root pointer. Keep library code, rules data, and MCP releases in separate commits. Before publishing standalone npm packages, prune stale `dist/` artifacts left by deleted sources, build and test downstream consumers (`dsh-cwtools`) before any irreversible `npm publish`, and publish in dependency order (`cwtools-shared` → `cwtools-node` → `cwtools-mcp` → `dsh-cwtools`).

### Coding expectations

- Keep patches scoped and preserve unrelated working-tree changes.
- Reuse shared helpers (`gameProfiles.ts`, `indexing/`, `pathScope.ts`, `fileExtensions.ts`, `webviewHtml.ts`, `webviewDom.ts`) before introducing new abstractions. `pathScope.ts` holds pure path primitives; MCP/Node read-path policy (including symlink/junction realpath containment) lives in `cwtools-shared/src/safety/paths.ts` and `cwtools-node`.
- Treat file contents, JSON, Webview messages, tool arguments, LSP/MCP payloads, and process output as untrusted input; validate and narrow at the boundary using `unknown`, type guards, and discriminated unions rather than new `any` or unchecked assertions.
- Preserve cancellation, timeouts, and disposal in async code; report errors with actionable context via `ErrorReporter` (not bare `console.error`) in Extension Host and MCP host code.
- Keep filesystem-derived outputs deterministic, bound caches and concurrency, and add focused regression tests for observable behavior changes and failure paths.
- Keep comments and changelog entries concise: explain non-obvious constraints or user-visible behavior only.
- For performance, simplification, or hardening work—including boundary, security, concurrency, or parser fixes—read [Optimization, Simplification, And Invariants](docs/optimization-and-invariants.md) before editing.

Domain constraints:
- **Webviews (`client/webview/`)**: no `vscode`/`fs`/`path`/`require()`, communicate only via `postMessage`, use VS Code theme variables, support `prefers-reduced-motion`, dispose renderers/GPU/listeners/loops, and keep file I/O in the Host. Never overwrite Rollup-concatenated preview CSS outputs (`solarSystemPreview.css`, `staticGalaxyPreview.css`, `eventChainPreview.css`, `techTreePreview.css`) with bare `Copy-Item` or single-file copies.
- **MCP and host tools**: keep `cwtools-shared/src/tools/catalog.ts`, host capability filtering, and shared dispatch synchronized. Preserve path containment, sorted multi-file locking, per-file exclusion, cancellation, and evidence prechecks. External Agents own planning, shell, memory, and general editing; do not recreate those as CWTools domain tools. Whitelisted domain writes are enabled by default; reject non-whitelisted writes. Add new semantic capabilities as read-only `cwtools.ai.*` LSP commands via `readCmd` in `src/LSP/Commands.fs` (`allCommands`) first.
- **F# & Shader (`src/`, `submodules/cwtools/`)**: reuse `PdxShaderFeatures`; preserve bracket-depth scanning, escaped-quote handling, supported caches, and case-insensitive path comparison only on Windows; compare Stellaris incremental refresh results against full refreshes. Follow the cache-format, locking, and `Position` invariants in [ARCHITECTURE.md](ARCHITECTURE.md#language-server).
- **Localisation & docs**: update English and Chinese together for user-visible commands, settings, diagnostics, UI (`release/package.nls*.json`, `client/extension/diagnosticI18n.ts`, `client/extension/panelI18n.ts`, `client/extension/shipDesign/messages.ts`), Webviews, and release-facing docs. Never rewrite `.yml` localisation files with a generic text writer—use `write_localisation` to preserve encoding/BOM. Never duplicate version numbers outside root `package.json` and `release/package.json`. `README.md`, `CONTRIBUTING.md`, `ARCHITECTURE.md`, `docs/cwt-rule-config.md`, and `docs/marketplace-readme.md` are single-source bilingual documents: never create `_EN`/`_ZH` copies. After editing them, run `npm run build:docs` (validates structure and regenerates `release/README.md`).
- **Agent Notes**: record or update a Simplified Chinese decision note in `.agents/notes/` for every non-trivial change (see [.agents/notes/README.md](.agents/notes/README.md)).

### CWT rule work

Read [docs/cwt-rule-config.md](docs/cwt-rule-config.md) and [tools/rules-sync/README.md](tools/rules-sync/README.md) before modifying Stellaris rules. Main commands:

```bash
npm run rules:stellaris:scan
npm run rules:stellaris:check
npm run rules:stellaris:update
npm run rules:stellaris:report
npm run rules:stellaris:contracts
npm run rules:stellaris:optional-fields
npm run rules:stellaris:gui
npm run rules:stellaris:stale-fields
```

Pass `--no-shader-abi` to `report` when you need a read-only report that leaves `config/shader/` untouched.

### Package a VSIX

From the repository root in Windows PowerShell (on a fresh checkout, run `npm ci` inside `release/` first so `vsce` finds the runtime dependency closure):

```bash
npm run pack          # Build all 3 self-contained servers and create the universal VSIX
npm run pack:install  # Package and install into local VS Code
npm run pack:quick    # Reuse existing server binaries and reinstall (not for fresh checkouts)
```

Output: `release/foreverskywalker-stellaris-cwtools-<version>.vsix`. See [.agents/workflows/package.md](.agents/workflows/package.md) for manual step-by-step commands.

### Publish a release

Pushing a `v<version>` tag triggers `.github/workflows/release.yml`, which builds the universal VSIX on Windows via `package.ps1`, runs `npm run check:release`, publishes to the VS Code Marketplace, uploads the VSIX artifact, and creates/updates the GitHub Release from `release/CHANGELOG.md`. Tag and both `package.json` versions must match.

Marketplace publishing uses [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing) over GitHub OIDC (no PAT stored in this repository). One-time publisher policy: in [Visual Studio Marketplace Management](https://marketplace.visualstudio.com/manage) → publisher `ForeverSkywalker` → **Trusted Publishing**, add owner `Aa728848`, repository `cwtools-vscode`, workflow `release.yml`, and empty environment.

To re-run without moving a tag, dispatch the workflow manually from GitHub Actions with the existing tag; uncheck **Publish to the VS Code Marketplace** to refresh only the VSIX and GitHub Release.

### Pull request checklist

- Scoped change; unrelated work preserved.
- User-visible English and Chinese text updated together.
- Focused regression tests added/updated; relevant verification checks pass.
- Untrusted inputs validated; async cancellation/timeout/disposal preserved.
- Submodule commits separated from root pointer updates; Agent Note added or updated.
- PR description states what changed, why, and which checks ran.

---

<a id="zh-cn"></a>

## 中文

本文说明本地环境搭建、验证方式、编码规范、CWT 规则工具及 VSIX 打包发布流程。模块职责与数据流详见 [ARCHITECTURE.md](ARCHITECTURE.md)。

### 环境准备

| 工具 | 要求 |
| --- | --- |
| Node.js / npm | Node.js 20+、npm 10+ |
| .NET SDK | .NET 10（`global.json` 指定具体版本与滚动策略） |
| VS Code | 1.90+ |
| Git | 支持 submodule 的当前版本 |
| PowerShell | Windows PowerShell 5.1+（用于 `package.ps1`） |

连同子模块一起克隆，并在全新检出首次编译前构建 `cwtools-node`（其预构建步骤会同时构建 `cwtools-shared`）：

```bash
git clone --recurse-submodules https://github.com/Aa728848/cwtools-vscode.git
cd cwtools-vscode
npm install
(cd submodules/cwtools-mcp && npm ci && npm run build -w cwtools-node)
```

若克隆时未拉取子模块，运行 `git submodule update --init --recursive`。缺少 `submodules/cwtools` 会导致 F# 构建失败；缺少 `submodules/cwtools-stellaris-config/config` 会导致打包失败；缺少 `submodules/cwtools-mcp/packages/cwtools-node/dist` 或 `submodules/cwtools-mcp/packages/cwtools-shared/dist` 会导致 TypeScript 编译失败。

如需链接另一份本地 CWTools 源码，创建不提交的 `src/Main/cwtools.local.props`：

```xml
<Project>
  <PropertyGroup>
    <UseLocalCwtools Condition="'$(UseLocalCwtools)' == ''">True</UseLocalCwtools>
    <CwtoolsPath>../../../cwtools/cwtools/cwtools.fsproj</CwtoolsPath>
  </PropertyGroup>
</Project>
```

### 运行与调试

1. 在 VS Code 中打开仓库根目录，按 `F5`（`Run and Debug: Start Debugging`）。
2. 在弹出的 Extension Development Host 窗口中打开测试 Mod 工作区。
3. 调试 Webview 时，先打开对应面板，再运行 `Developer: Open Webview Developer Tools`。

### 验证矩阵

优先运行覆盖本次改动的最小检查，跨边界修改时再扩大验证范围：

| 修改范围 | 最小有效检查 |
| --- | --- |
| Extension Host 或 Webview TS | `npm run compile`、`npm run typecheck:test`、相关单元测试，随后运行 `npm run test:unit` 扩大验证范围 |
| MCP、DSH 或宿主工具 | 共享/Node/MCP 契约测试、DSH Host/Client 测试，随后 `npm run test:unit` |
| 文档 | `npm run build:docs` 与 `npm run check:release -- --skip-compile --skip-test` |
| F# LSP / 服务端 | `dotnet build src/LSP/` 与/或 `dotnet build src/Main/`（共享产物时用 `-m:1` 串行），以及 `npm run test:fsx`（8-worker 有界并发）；`submodules/cwtools/` 内运行 `dotnet test CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`（以摘要 `0 failed` 为准，勿直跑 `CWToolsTests.exe` 替代）与 `CWToolsCSTests/` |
| 集成 / Shader / CWT LSP | `npm test`、`npm run test:shader-lsp`、`npm run test:cwt-lsp`、`npm run test:cwt-game-lsp`（拉起预打包的 `release/bin/server/<rid>/CWTools Server`，验证 F# 后端改动前需先重新发布服务端；Stellaris 游戏模型需要原版数据或 `stl.cwb`，否则降级为通用游戏） |
| CWT 规则同步 | `npm run test:rules-sync` 及对应的 `rules:stellaris:*` 命令 |
| 领域工具 / 工作区探测 | 同步修改 `cwtools-shared/src/tools/catalog.ts` 与 dispatcher；探测变化时运行 `npm run generate:mcp-detection`，随后在 `submodules/cwtools-mcp` 内执行 `npm run build && npm run test:contracts` |
| 发布前全量门禁 | `npm run verify` |

工作区探测的只读漂移检查可使用 `npm run check:mcp-detection`。修改三项内置 Stellaris 技能之一后，运行 `npm run sync:mcp-skills` 并提交生成的 MCP 快照；`npm run check:mcp-skills` 可在 CI 或发布前核对漂移。工具目录一致性由共享契约测试覆盖。零依赖确定性属性测试随 `CWToolsTests`（`BugPropertyTests.fs`）、`npm run test:fsx`（`src/Main/BugProperty.Tests.fsx`）、`npm run test:unit`（`bugPropertyTests.test.ts`、`optional-fields.test.ts`）与 `cwtools-mcp` `test:contracts` 一起运行。若相关检查无法运行，必须明确报告，绝不静默跳过。

### 仓库边界与子模块

| 路径 | 职责 |
| --- | --- |
| `client/extension/` | Extension Host、文件 I/O、命令、LSP 客户端、MCP/IDE 宿主服务（`client/extension/mcp/`） |
| `client/webview/` | 浏览器沙盒面板与可视化编辑器 |
| `src/LSP/`、`src/Main/` | F#/.NET 协议层与语言服务端程序 |
| `submodules/cwtools/` | 上游 CWTools 解析、校验、游戏模型与 Shader 语义 |
| `submodules/cwtools-stellaris-config/` | Stellaris CWT 规则数据 |
| `submodules/cwtools-mcp/` | 独立发布的 MCP 服务包（`cwtools-shared`、`cwtools-node`、`cwtools-mcp`）；MCP 服务端不打包进 VSIX |
| `submodules/dsh-cwtool/` | 独立发布的 DeepSeek Harness 原生插件（`dsh-cwtools`），依赖已发布的精确 `cwtools-shared` 与 `cwtools-node` 版本 |
| `submodules/stellaris-blender-pipeline/` | 独立的 GPL Blender 插件分叉与 `pdxflow` 资产自动化 CLI；复用 CWTools 预览网格/动画解析器，但不属于扩展构建或 VSIX |

五个子模块拥有独立历史与发布周期：先在子模块内测试并提交，再更新根仓库指针；库代码、规则数据、MCP、DSH 发布与 Blender 资产工具不要混在同一个提交中。发布独立 npm 包前，先清理因源码删除而残留的 `dist/` 产物，在任何不可逆的 `npm publish` 之前构建并测试下游消费者（`dsh-cwtools`），再按依赖顺序发布：`cwtools-shared` → `cwtools-node` → `cwtools-mcp` → `dsh-cwtools`。首次拉取后，该 Python/Blender 子模块的环境、测试和 CLI 用法见其 `docs/pipeline.md`。

### 编码要求

- 保持改动聚焦，不覆盖无关工作区更改。
- 优先复用共享 helper（`gameProfiles.ts`、`indexing/`、`pathScope.ts`、`fileExtensions.ts`、`webviewHtml.ts`、`webviewDom.ts`），避免重复造轮子。`pathScope.ts` 只提供纯路径原语；MCP/Node 的读取路径策略（含 symlink/junction realpath 包含校验）位于 `cwtools-shared/src/safety/paths.ts` 与 `cwtools-node`。
- 将文件内容、JSON、Webview 消息、工具参数、LSP/MCP payload 与进程输出视为不可信输入；在边界用 `unknown`、类型守卫和可辨识联合收窄，避免新增 `any` 或无校验断言。
- 保留异步代码的取消、超时与释放逻辑；Extension Host 与 MCP 宿主代码通过 `ErrorReporter` 上报带上下文的错误，不使用裸 `console.error`。
- 文件系统派生输出保持确定排序，缓存与并发保持有界，为可观察行为变更和失败路径补充针对性回归测试。
- 注释与更新日志保持精炼，只说明不显然的约束或用户可见行为。
- 性能、精简或加固类工作（包括边界、安全、并发或解析器修复），动笔前阅读[优化、精简与不变量](docs/optimization-and-invariants.md)。

领域约束：
- **Webview（`client/webview/`）**：禁止 `vscode`/`fs`/`path`/`require()`，仅通过 `postMessage` 通信；使用 VS Code 主题变量并支持 `prefers-reduced-motion`；关闭时释放渲染器/GPU/监听器/动画循环；文件访问留在宿主。不要用裸 `Copy-Item` 或单文件拷贝覆盖 Rollup 拼接的预览 CSS 产物（`solarSystemPreview.css`、`staticGalaxyPreview.css`、`eventChainPreview.css`、`techTreePreview.css`）。
- **MCP 与宿主工具**：同步维护 `cwtools-shared/src/tools/catalog.ts`、宿主能力过滤和共享 dispatcher；保留路径包含、多文件排序锁、单文件排他、取消与证据预检。计划、Shell、记忆和通用编辑由外部 Agent 负责，不要将其重新实现为 CWTools 领域工具。白名单领域写入默认启用，非白名单写入一律拒绝。新增语义能力时，先在 `src/LSP/Commands.fs`（`allCommands`）中通过 `readCmd` 注册只读 `cwtools.ai.*` LSP 命令。
- **F# 与 Shader（`src/`、`submodules/cwtools/`）**：复用 `PdxShaderFeatures`；保留按括号深度扫描、转义引号处理、受支持缓存，以及仅 Windows 不区分大小写路径比较；用全量刷新对照 Stellaris 增量刷新结果。缓存格式、锁与 `Position` 不变量见 [ARCHITECTURE.md](ARCHITECTURE.md#language-server)。
- **本地化与文档**：用户可见的命令、设置、诊断、UI（`release/package.nls*.json`、`client/extension/diagnosticI18n.ts`、`client/extension/panelI18n.ts`、`client/extension/shipDesign/messages.ts`）、Webview 与发布说明均须同步英文和中文。本地化 `.yml` 必须通过 `write_localisation` 写入以保留编码/BOM。不要在根 `package.json` 与 `release/package.json` 之外重复写版本号。`README.md`、`CONTRIBUTING.md`、`ARCHITECTURE.md`、`docs/cwt-rule-config.md` 与 `docs/marketplace-readme.md` 是单源双语文档，不得创建 `_EN`/`_ZH` 副本；编辑后运行 `npm run build:docs`（校验结构并重新生成 `release/README.md`）。
- **Agent Notes**：每次非平凡变更均需在 `.agents/notes/` 中记录或原地更新简体中文决策笔记（见 [.agents/notes/README.md](.agents/notes/README.md)）。

### CWT 规则维护

修改规则前请阅读 [docs/cwt-rule-config.md](docs/cwt-rule-config.md) 与 [tools/rules-sync/README.md](tools/rules-sync/README.md)。常用命令：

```bash
npm run rules:stellaris:scan
npm run rules:stellaris:check
npm run rules:stellaris:update
npm run rules:stellaris:report
npm run rules:stellaris:contracts
npm run rules:stellaris:optional-fields
npm run rules:stellaris:gui
npm run rules:stellaris:stale-fields
```

需要完全只读的报告（不修改 `config/shader/`）时，给 `report` 传入 `--no-shader-abi`。

### 打包 VSIX

在仓库根目录通过 Windows PowerShell 运行（全新检出请先在 `release/` 执行 `npm ci`，以满足 `vsce` 的运行时依赖闭包校验）：

```bash
npm run pack          # 构建三平台自包含服务端并打包通用 VSIX
npm run pack:install  # 打包并安装到本地 VS Code
npm run pack:quick    # 复用已有服务端二进制快速重装（不适用于全新检出）
```

产物路径：`release/foreverskywalker-stellaris-cwtools-<version>.vsix`。手动分步命令见 [.agents/workflows/package.md](.agents/workflows/package.md)。

### 发布版本

推送 `v<version>` 标签会触发 `.github/workflows/release.yml`：在 Windows 上通过 `package.ps1` 构建通用 VSIX、执行 `npm run check:release`、发布到 VS Code 市场、上传 VSIX 产物，并以 `release/CHANGELOG.md` 对应章节创建或更新 GitHub Release。标签必须与两份 `package.json` 中的版本一致。

市场发布采用基于 GitHub OIDC 的 [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing)（不在仓库保存 PAT）。发布者属主一次性配置：在 [发布者管理页面](https://marketplace.visualstudio.com/manage) → `ForeverSkywalker` → **Trusted Publishing**，添加仓库属主 `Aa728848`、仓库 `cwtools-vscode`、workflow `release.yml`、environment 留空。

如需在不移动标签的情况下重试，在 GitHub Actions 页面手动触发该工作流并填写已有标签；取消勾选 **Publish to the VS Code Marketplace** 可仅重建 VSIX 并刷新 GitHub Release。

### Pull request 检查清单

- 改动范围明确，无关工作未受影响。
- 用户可见英文与中文同步更新。
- 已补充/更新回归测试并通过相关验证。
- 边界输入已校验，异步取消/超时/释放行为完整。
- 子模块提交与根指针更新分开，已记录或更新 Agent Note。
- PR 描述写明改了什么、为什么改，以及运行过哪些检查。
