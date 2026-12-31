# Stellaris Language Serves

[English](#english) | [中文](#zh-cn) | [Contributing / 贡献指南](CONTRIBUTING.md) | [Architecture / 架构](ARCHITECTURE.md) | [CWT rules / CWT 规则](docs/cwt-rule-config.md) | [Diagnostic codes / 诊断码](docs/diagnostic-codes.md) | [AI instructions](AGENTS.md)

<a id="english"></a>

## English

Stellaris Language Serves is a VS Code extension for Paradox modding. It combines the CWTools language server with visual editors, vanilla comparison, Shader support, and Steam Workshop publishing.

[![Built with F#](https://img.shields.io/badge/backend-F%23%20%2F%20.NET%2010-blue.svg?style=flat-square)](https://dotnet.microsoft.com/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-brightgreen.svg?style=flat-square)]()

Core language features cover Stellaris, Hearts of Iron IV, Europa Universalis IV and V, Crusader Kings II and III, Imperator: Rome, Victoria II and 3, and custom CWT projects. Bundled rules and visual tools primarily target Stellaris.

### Feature overview

| Area | Capabilities |
| --- | --- |
| Script & localisation | Diagnostics, completion, hover (with Stellaris engine-cost and hardcoded-behaviour notes), go-to-definition, references, symbols, CodeLens, inlay hints, and aura tooltip localisation generation. |
| Visual editors | Interactive views for Stellaris GUI, global ship designs, 3D solar systems, static galaxies, entities, animations, particles, technology trees, event chains, weapon targeting weights, and ship top-icon DDS sheets. |
| Shader editing | Compile-unit-aware diagnostics, navigation, completion, formatting, rename, and semantic highlighting for `.shader` and `.fxh` files; 4.6.2 CWT-driven render-state and sampler field/value checks. |
| CWT rule authoring | Dedicated `cwt` language support (`CWT0xx`–`CWT9xx` diagnostics, context completion, cross-file navigation, validated hot-swap into the game model, and CWT-only mode without a game install). |
| Vanilla & Workshop | File/block vanilla diffing, selective block migration, and `.gitignore`/`.steamignore`-aware Steam Workshop uploading. |
| External agents & MCP | Paradox/CWTools semantic queries, project initialization, whitelisted writes, skills, and on-demand GUI visual evidence via standalone `cwtools-mcp` or the native DSH plugin. |

### Install

Install from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ForeverSkywalker.foreverskywalker-stellaris-cwtools) (updates automatically), or install a `.vsix` from [Releases](https://github.com/Aa728848/cwtools-vscode/releases) via `Extensions: Install from VSIX...`.

When prompted on first launch, select your vanilla game directory so CWTools can build its initial cache (CWB/CWV v3 caches carry an explicit header, so upgrades automatically invalidate and rebuild legacy caches on first launch). Packaged releases include the language-server binaries for Windows, macOS, and Linux; the .NET SDK is only needed for local development.

#### Remote-SSH and remote hosts

The extension is declared as a workspace extension, so Remote-SSH starts it on the remote host together with the language server. Install it in the SSH window with **Install in SSH: <host>**, then open the mod folder there.

- The VSIX packages x64 servers for Windows, macOS, and Linux. Windows and macOS ARM64 can use the x64 build under emulation or Rosetta where available; Linux ARM64 is not packaged. The installation health panel reports an unsupported host instead of silently launching an x64 server there.
- Game data must be readable from the remote host. A game installed on the local desktop is not visible to a Remote-SSH extension host; configure `stellarisLanguageServices.cache.<game>` in Remote settings to a path on the remote machine, or expose that directory through a mount. CWT-only rule workspaces do not need a game install.
- If a full-game mod workspace has no readable game data, CWTools hides game-data-dependent `CW999 Unknown type referenced` diagnostics instead of flooding the Problems panel with false rule errors. Configure the remote game folder to restore full validation; CWT-only rule workspaces still validate their rule types.
- Steam Workshop upload requires a running, signed-in Steam client on the remote host.

### Key workflows

#### Script editing & aura localisation

Open a supported mod folder as a VS Code workspace. Diagnostics and navigation activate once project and vanilla indexes finish loading.

- **Vanilla diff & migration**: run **Compare File with Vanilla**, **Compare Block with Vanilla**, **Migrate Block from Vanilla**, or **Migrate Changed Blocks from Vanilla** from the editor title bar or context menu.
- **Aura localisation**: place the cursor inside a `friendly_aura` or `hostile_aura` block in `common/component_templates/*.txt` and run **Generate Aura Localisation for This Block** (or **for All Auras in This File**) to produce paste-ready `.yml` tooltip lines in a read-only `cwtools://auraloc` preview buffer.
- **Inline script preview**: hovering an `inline_script` reference shows its template with the enclosing call's `$PARAM$` arguments substituted; placeholders without a supplied value stay as written. **Preview Inline Scripts Expanded (This File)** from the editor title opens a read-only copy of the whole file with every `inline_script` call expanded recursively.

#### Visual editors & Stellaris asset tools

Open a supported file and invoke the editor-title button or context menu:

- `.gui` — GUI canvas and property editor
- `common/global_ship_designs/*.txt` — **Ship Design Workbench**: 3D locator-based hull/section/weapon assembly, slot and required-core editing (click-to-place, drag-and-drop, Fill all), tier/origin-filtered component library, Host-owned drafts (applied only on **Save**), static stat readouts with provenance, and deterministic offline loadout generation
- `solar_system_initializers/*.txt` — 3D solar-system layout and orbit preview, using game reference scale by default with an optional readable-scale mode
- `map/setup_scenarios/*.txt` — static-galaxy preview with coordinate and explicit-hyperlane editing. **Borders** shows the ±500 X/Y guide. In Edit mode, Shift-click systems to add or remove them, then drag any selected system to move the group. With **Spray** active, hold or drag the left mouse button to paint continuously. Each drag or stroke undoes in one step.
- `.asset` / `.gfx` — entity, animation, material, and particle previews; the entity preview toolbar can hide the world coordinate axes
- Technology & event files — dependency graphs
- `common/component_templates/*.txt` — weapon targeting-weight analysis
- **Generate Ship Icon Sheet from Models** — renders normal and `_damaged` `ship_sizes_top.dds` sheets directly from resolved ship-set `.mesh` models (including nested `attach` parts, workspace `meshOverrides`, and section-template fields generated by `inline_script`) and prints ready-to-paste `spriteTypes` / `icon =` blocks to the `CWTools Ship Icons` output channel

Visual edits apply through VS Code workspace edits so undo and redo behave normally. Previews explicitly distinguish source-backed data from runtime estimates.

#### Upload to Steam Workshop

Open a workspace containing `descriptor.mod` and run **Upload Mod to Steam Workshop** (requires the Steam client running and signed in). The Steam Workshop view pre-fills metadata from `descriptor.mod` and existing Workshop items, stages a filtered copy honoring `.gitignore`, `.steamignore`, and `stellarisLanguageServices.workshop.extraIgnorePatterns`, and writes the new `remote_file_id` back on first upload. Set `stellarisLanguageServices.workshop.appIdOverride` for games without a built-in Steam App ID.

#### External agents via MCP

The extension no longer includes a built-in Agent, Provider pool, or inline AI completion. Use the separately published [`cwtools-mcp`](https://github.com/Aa728848/cwtools-mcp) server or the DSH native plugin:

- **Bridge or Standalone**: reuse the active VS Code CWTools host, or start an independent LSP with the same project detection and capability gates.
- **Project initialization**: `initialize_project` generates the V4 project profile and V7 SQLite knowledge pack without a chat command. This is the explicit opt-in: startup and file saves do not create project files, and incremental refresh starts only after a project has been initialized. Unsupported or ambiguous workspaces return `project_unsupported` without writing `.cwtools` or `CWTOOLS.md`.
- **Domain workflows**: semantic/rule/asset/Shader queries, whitelisted writes, Archetype extraction, and Paradox skills are shared across MCP and DSH. The npm MCP package bundles seven Stellaris authoring skills, including Interface editing, PDX Shader auditing, Particle asset editing, and Model asset editing, as on-demand resources available even in unsupported workspaces. Interface knowledge cites 4.6 source functions, vanilla GUI corpus evidence, and current parser/preview support; the Shader skill uses compile-unit, platform-variant, caller, reachability, and ABI-evidence queries instead of treating automatic inventory as proof of an engine entry. Particle workflows can query `.asset` definitions and `.gfx` `pdxparticle` aliases directly with `query_particle_asset`, even without an LSP. Model workflows can query `.asset`/`.gfx`/`.animsm` text and `.mesh`/`.anim` binary summaries with `query_model_asset`, then use CWT diagnostics and optional visual preview for validation.
- **IDE evidence**: an active editor host can return IDE context, open visual editors, and capture bounded GUI Before/After/Diff artifacts. The external Agent controls its own plan and verification loop.

```sh
codex mcp add cwtools -- npx -y cwtools-mcp --stdio
claude mcp add cwtools --scope user -- npx -y cwtools-mcp --stdio
```

### Architecture at a glance

![System architecture overview](docs/system-architecture.png)

- `client/extension/` — VS Code Extension Host, filesystem/LSP/MCP host boundaries
- `client/webview/` — browser-sandboxed panels and visual editors (`postMessage` only)
- `src/LSP/`, `src/Main/` — F# / .NET 10 language server
- `submodules/cwtools/`, `submodules/cwtools-stellaris-config/`, `submodules/cwtools-mcp/`, `submodules/dsh-cwtool/` — upstream library, Stellaris rules, standalone MCP packages, and native DSH plugin

See [ARCHITECTURE.md](ARCHITECTURE.md) for data flows, locking rules, and subsystem boundaries.

### Develop

Prerequisites: Node.js 20+, npm 10+, .NET 10 SDK, Git (with submodules), and VS Code 1.90+.

```bash
git clone --recurse-submodules https://github.com/Aa728848/cwtools-vscode.git
cd cwtools-vscode
npm install
(cd submodules/cwtools-mcp && npm ci && npm run build -w cwtools-node)
npm run compile
npm run test:unit
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full verification matrix, submodule workflows, CWT rule tooling, and VSIX packaging/release steps.

### License

Released under the [MIT License](LICENSE.md). Built on [CWTools](https://github.com/cwtools) and the Paradox modding community.

---

<a id="zh-cn"></a>

## 中文

Stellaris Language Serves 是一款面向 Paradox Mod 开发的 VS Code 扩展，整合了 CWTools 语言服务、可视化编辑器、原版对比、Shader 支持与 Steam 创意工坊上传。

[![Built with F#](https://img.shields.io/badge/backend-F%23%20%2F%20.NET%2010-blue.svg?style=flat-square)](https://dotnet.microsoft.com/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-brightgreen.svg?style=flat-square)]()

核心语言能力覆盖 Stellaris、Hearts of Iron IV、Europa Universalis IV / V、Crusader Kings II / III、Imperator: Rome、Victoria II / 3 及自定义 CWT 项目；内置规则与可视化工具主要围绕 Stellaris 开发。

### 功能概览

| 模块 | 核心能力 |
| --- | --- |
| 脚本与本地化 | 诊断、补全、悬停（含 Stellaris 反编译引擎开销与硬编码行为说明）、跳转、引用、符号、CodeLens、嵌入提示与光环 Tooltip 本地化生成。 |
| 可视化编辑器 | Stellaris GUI、全局舰船设计、3D 恒星系、静态银河、实体/动画/粒子、科技树、事件链、武器索敌权重分析与舰船顶部图标 DDS 表渲染。 |
| Shader 编辑 | 按真实编译单元提供 `.shader` / `.fxh` 诊断、跳转、补全、格式化、重命名与语义高亮；包含由 4.6.2 源码核验并通过 CWT 配置维护的渲染状态与 Sampler 字段/合法值检查。 |
| CWT 规则编写 | 独立的 `cwt` 语言支持（`CWT0xx`–`CWT9xx` 诊断、上下文补全、跨文件跳转、校验通过后安全热替换，以及无需游戏安装的 CWT-only 模式）。 |
| 原版对比与工坊 | 文件/代码块原版差异对比、按块或批量迁移，以及遵循 `.gitignore`/`.steamignore` 的 Steam 创意工坊上传。 |
| 外部 Agent 与 MCP | 通过独立 `cwtools-mcp` 或 DSH 原生插件提供 Paradox/CWTools 语义查询、项目初始化、受控写入、技能与按需 GUI 视觉证据。 |

### 安装

推荐从 [Visual Studio 市场](https://marketplace.visualstudio.com/items?itemName=ForeverSkywalker.foreverskywalker-stellaris-cwtools) 安装（自动更新），或从 [Releases](https://github.com/Aa728848/cwtools-vscode/releases) 下载 `.vsix` 后运行 `Extensions: Install from VSIX...` 手动安装。

首次启动时按提示选择原版游戏目录，CWTools 会据此建立初始缓存（CWB/CWV v3 缓存带有显式版本头，升级后首次启动会自动识别并平滑重建旧版缓存）。发布包已内置 Windows、macOS、Linux 三平台语言服务端；只有本地开发构建时才需要安装 .NET SDK。

#### Remote-SSH 与远程主机

扩展声明为工作区扩展，因此 Remote-SSH 会把它和语言服务端一起运行在远程主机上。请在 SSH 窗口中使用 **在 SSH 主机上安装扩展**，然后在远端打开 Mod 目录。

- VSIX 内置 Windows、macOS、Linux 的 x64 服务端。Windows/macOS ARM64 可在支持模拟或 Rosetta 时使用 x64 版本；Linux ARM64 尚未打包。安装健康检查会明确报告不支持的远程主机，不会静默启动无法执行的 x64 服务端。
- 游戏数据必须能被远程主机读取。本机桌面上的游戏目录对 Remote-SSH 扩展主机不可见；请在“远程”设置中把 `stellarisLanguageServices.cache.<game>` 指向远程机器上的路径，或通过挂载暴露该目录。纯 CWT 规则工作区不需要安装游戏。
- 完整游戏模式的 Mod 工作区若没有可读的游戏数据，CWTools 会隐藏依赖原版类型索引的 `CW999 Unknown type referenced` 诊断，避免把缺数据误报成规则错误；配置远端游戏目录后恢复完整校验。纯 CWT 规则工作区仍会校验规则类型。
- Steam 创意工坊上传要求远程主机上运行并登录 Steam 客户端。

### 常用工作流

#### 脚本编辑与光环本地化

将受支持的 Mod 目录作为工作区打开，待项目与原版索引加载完成后即可使用诊断与导航功能。

- **原版对比与迁移**：在编辑器标题栏或右键菜单运行 **与原版对比文件**、**与原版对比代码块**、**从原版迁移当前代码块** 或 **从原版迁移所有变更块**。
- **光环本地化**：在 `common/component_templates/*.txt` 的 `friendly_aura` 或 `hostile_aura` 块内运行 **生成光环本地化（光标所在块）**（或 **当前文件全部光环**），即可在只读 `cwtools://auraloc` 预览页获得可直接粘贴进 `.yml` 的本地化条目。
- **内联脚本预览**：悬停 `inline_script` 引用时，模板中的 `$PARAM$` 会按所在调用的参数替换后再显示；未提供值的占位符保持原样。编辑器标题栏的 **预览当前文件的 inline_script 展开结果** 按钮会打开只读整文件副本，递归展开其中的全部 `inline_script` 调用。

#### 可视化编辑器与 Stellaris 资产工具

打开对应文件后，通过编辑器标题栏按钮或右键菜单启动：

- `.gui` — GUI 画布与属性编辑器
- `common/global_ship_designs/*.txt` — **舰船设计工作台**：基于真实 locator 的 3D 船体/区段/武器组装、槽位与核心组件编辑（点击放置、拖放、填充全部）、按等级与来源筛选的组件库、Host 草稿机制（点击 **保存** 才写回文档）、带来源标注的静态数值面板，以及确定性离线配装生成
- `solar_system_initializers/*.txt` — 3D 恒星系布局与轨道预览，默认使用游戏基准比例，并可切换为可读比例
- `map/setup_scenarios/*.txt` — 静态银河预览与坐标、显式超空间航道编辑。**边界**显示 X、Y 轴 ±500 的参考框。在编辑模式下，按住 Shift 单击星系可加入或移出选区，拖动任一选中星系即可整组移动。开启**喷涂**后，按住或拖动鼠标左键可连续喷涂。每次拖动或喷涂都可一步撤销。
- `.asset` / `.gfx` — 实体、动画、材质与粒子预览；实体预览工具栏可隐藏世界坐标轴
- 科技与事件文件 — 依赖关系图
- `common/component_templates/*.txt` — 武器索敌权重分析
- **从模型生成舰船顶部图标表** — 从舰船组 `.mesh` 模型直接渲染正常态与 `_damaged` 态 `ship_sizes_top.dds` 精灵表（支持多层 `attach` 子实体、`meshOverrides` 覆盖与 section 模板 `inline_script` 生成字段），并在 `CWTools Ship Icons` 输出通道打印可直接粘贴的 `spriteTypes` / `icon =` 定义

所有可视化改动均通过 VS Code 工作区编辑应用，支持常规撤销与重做；预览会明确区分源码数据与运行时近似估算。

#### 上传到 Steam 创意工坊

打开含 `descriptor.mod` 的 Mod 工作区并运行 **上传 Mod 到 Steam 创意工坊**（需 Steam 客户端已运行并登录）。工坊视图会自动预填 `descriptor.mod` 与已有工坊条目信息，按 `.gitignore`、`.steamignore` 和 `stellarisLanguageServices.workshop.extraIgnorePatterns` 过滤暂存后上传，并在首次上传后回写 `remote_file_id`。未内置 Steam App ID 的游戏可通过 `stellarisLanguageServices.workshop.appIdOverride` 指定。

#### 连接外部 Agent

扩展已不再内置 Agent、Provider 号池或行内 AI 补全。请使用独立发布的 [`cwtools-mcp`](https://github.com/Aa728848/cwtools-mcp) 或 DSH 原生插件：

- **Bridge 或 Standalone**：复用当前 VS Code CWTools 宿主，或在同一套项目识别与能力门禁下启动独立 LSP。
- **项目初始化**：`initialize_project` 无需聊天命令即可生成 V4 项目画像和 V7 SQLite 知识库。它是显式启用点：启动和保存文件都不会自动创建项目文件，只有初始化后的项目才进行增量刷新。未识别或存在歧义的工作区返回 `project_unsupported`，不会写入 `.cwtools` 或 `CWTOOLS.md`。
- **领域工作流**：语义、规则、资产、Shader 查询、白名单写入、Archetype 提取和 Paradox 技能在 MCP 与 DSH 间共享。npm 版 MCP 包内置七项 Stellaris 编写技能（含 Interface 编辑、PDX Shader 审计、Particle 与 Model 资产编辑）并按需提供，在不支持 CWTools 的工作区也可读取。Interface 知识条目标注 4.6 源码函数、原版 GUI 语料与当前解析器/预览支持；Shader 技能以编译单元、平台变体、调用点、可达性与 ABI 证据查询为依据，不再把自动库存当作引擎入口证明。Particle 工作流可用 `query_particle_asset` 直接查询 `.asset` 定义与 `.gfx` `pdxparticle` 别名（不依赖 LSP）；Model 工作流可用 `query_model_asset` 查询 `.asset`/`.gfx`/`.animsm` 文本与 `.mesh`/`.anim` 二进制摘要，再以 CWT 诊断和可选视觉预览验收。
- **IDE 证据**：活跃编辑器宿主可提供 IDE 上下文、打开可视化编辑器并生成有界 GUI Before/After/Diff artifact；计划与核对回合由外部 Agent 自主管理。

```sh
codex mcp add cwtools -- npx -y cwtools-mcp --stdio
claude mcp add cwtools --scope user -- npx -y cwtools-mcp --stdio
```

### 架构速览

![System architecture overview](docs/system-architecture.png)

- `client/extension/` — VS Code Extension Host、文件系统/LSP/MCP 宿主边界
- `client/webview/` — 浏览器沙盒面板与可视化编辑器（仅经 `postMessage` 通信）
- `src/LSP/`、`src/Main/` — F# / .NET 10 语言服务端
- `submodules/cwtools/`、`submodules/cwtools-stellaris-config/`、`submodules/cwtools-mcp/`、`submodules/dsh-cwtool/` — 上游核心库、Stellaris 规则、独立 MCP 包与 DSH 原生插件

详细数据流、锁约束与子系统边界见 [ARCHITECTURE.md](ARCHITECTURE.md)。

### 参与开发

环境要求：Node.js 20+、npm 10+、.NET 10 SDK、支持 submodule 的 Git、VS Code 1.90+。

```bash
git clone --recurse-submodules https://github.com/Aa728848/cwtools-vscode.git
cd cwtools-vscode
npm install
(cd submodules/cwtools-mcp && npm ci && npm run build -w cwtools-node)
npm run compile
npm run test:unit
```

完整的验证矩阵、子模块流程、CWT 规则工具与 VSIX 打包发布说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

### 许可证

本项目采用 [MIT License](LICENSE.md)。基于 [CWTools](https://github.com/cwtools) 及 Paradox Mod 社区成果构建。
