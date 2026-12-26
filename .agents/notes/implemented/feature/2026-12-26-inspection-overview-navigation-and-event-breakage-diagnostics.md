# Agent Note: 检查概览当前文件跳转与事件爆裂根因关联诊断

Status: implemented

## Problem

来自用户的两项实际痛点反馈：

1. 查看错误（`cwtools.diagnostics.openInspectionOverview`、`cwtools://errors.csv`）时无法直接跳转到当前正在编辑的文件，也不能快速回到当前文件或只看当前文件诊断，每次都要在长列表里反复查找。
2. 当 `events/*.txt` 因漏写 `}`、多写 `}` 或未闭合双引号导致整份文件解析失败或事件块被吞并/提前截断时，启动/后台路径仅发一条原始 FParsec `CW001`，其他引用该文件中事件的地方只报「缺失事件（`CW240` / `CW222`）」，用户看不出具体是哪个事件文件的哪一行把事件搞炸了。

## Decision

### 1. 检查概览与错误导出跳转（`client/extension/inspectionOverview.ts`）

- 将 `cwtools.diagnostics.openInspectionOverview` 从一次性未命名文本缓冲改为可复用的只读虚拟文档 `cwtools-inspection://overview/CWTools-Inspection-Overview.md`（Markdown 语言模式，通过 `EventEmitter` 刷新内容）。
- 新增 `buildInspectionOverview(diagnostics, options)`（保留 `buildInspectionOverviewMarkdown` 向后兼容封装）：当存在活动源文件时，顶部渲染导航栏（`当前文件`、`[跳转到当前文件]`、`[仅看当前文件 / 查看全部文件]`、`[刷新]`），在 `## Summary / 摘要` 后立即置顶 `## Current File / 当前文件` 区块并记录 `currentFileLine`，打开或切换筛选时自动滚动到当前文件区块；无活动源文件时保持既有章节结构。
- 通过 `DocumentLinkProvider` 为检查概览内的所有文件标题、`(<line>:<col>)`、缩进展示的 `relatedInformation` 位置、快捷操作链接以及 `cwtools://errors.csv` 每行开头的 `<filepath>, <line>, <col>` 生成可点击跳转链接。
- 新增 `cwtools.diagnostics.openCurrentFileOverview` 与 `cwtools.diagnostics.jumpToCurrentFile` 命令（同步更新 `release/package.json`、`release/package.nls.json`、`release/package.nls.zh-cn.json`、`release/package.nls.zh.json`），并在 `cwtools-inspection` 编辑器标题栏挂载跳转按钮。
- `cwtools.diagnostics.revealLocation` 严格校验未知参数形状，并仅允许打开工作区目录内（复用 `isPathInsideOrEqual`）或当前已打开/已报告诊断的 `file:` 文档。
- 新增基于 `getLanguageClientDocumentSelector()` 的诊断 Hover 提供者：仅在鼠标悬停于 Error/Warning 诊断位置时渲染，去重并限制最多 5 条 `relatedInformation` 直达跳转链接（转义 Markdown 特殊字符、对命令 URI 内的括号编码），并在底部展示当前文件错误/警告计数及「查看当前文件全部错误」「在检查概览中定位当前文件」快捷链接（传入悬停文件 URI 以支持跨分屏精确定位）；`MarkdownString.isTrusted` 仅白名单放行上述 3 个诊断导航命令。

### 2. 事件文件结构根因定位与缺失事件关联（`src/Main/EventSyntaxDiagnostics.fs` + `src/Main/Program.fs`）

- 新增独立 F# 纯模块 `src/Main/EventSyntaxDiagnostics.fs` 并在 `src/Main/Main.fsproj` 注册：
  - 统一修复引号扫描中转义引号 `\"` 处理缺陷，并在文件末尾未闭合引号时报告 `{prefix}_UNCLOSED_STRING`；`splitTopLevelFragments` 在顶层多余 `}` 后复位 `brokenDepth` 以便后续顶层块继续恢复解析。
  - 在真实事件文件（`events/**/*.txt` 且排除 `inline_scripts/`）中单趟检测两类事件断链根因：
    - `CW001_EVENT_BLOCK_UNCLOSED`：外层事件未闭合吞并后续事件（含括号意外配平场景），结合缩进错位定位最可疑内层块并附 `relatedErrors`。
    - `CW001_EVENT_BLOCK_PREMATURE_CLOSE`：多余 `}` 提前闭合事件导致 `option`/`immediate`/`trigger` 等子句掉到顶层，并指出提前闭合行与疑似多余 `}` 行。
  - 提供 `analyzeParseFailure` 统一 `lint`、`prepareWorkspace` 与后台校验三条路径的解析失败诊断；在 `CKParser` 通过解析的事件文件上执行 `analyzeHealthyEventFileStructure`（后台校验先经 AST 快速预检再按需读取文本）。
  - 维护有界的损坏事件文件快照缓存 `brokenEventFiles`（随工作区发布清空，按事件 ID 与命名空间大小写不敏感索引），在三条路径通过 `annotateMissingEventDiagnostics` 为 `CW240`（`event` / `event.*`）和 `CW222` 追加单行根因后缀与可点击跳转的 `CWRelatedError`（直达损坏事件根因行与原事件声明行）。
- 同步在 `client/extension/diagnosticI18n.ts` 添加对应中英文规则与 `relatedInformation` 翻译（放在通用 `CW240` / `CW222` / `CW001` 规则之前，且维持单行主消息以免破坏 `firstLine` 匹配与 `ignoredKeys` 原文过滤），并在 `docs/diagnostic-codes.md` 补齐诊断说明。

## Alternatives considered

1. **改动 `submodules/cwtools/` 内核解析器与验证器来关联缺失事件**：否决。按仓库边界约束，将本次需求收敛在主仓库 `src/Main/` 与 `client/extension/` 内即可完整覆盖单文件、启动加载与后台全量校验，无需引入子模块分叉与双仓发布成本。
2. **新增独立 Webview 错误面板替代 `Inspection Overview`**：否决。复用只读虚拟文档与 `DocumentLinkProvider` 改动面小、天然兼容主题/搜索/复制，同时直接覆盖 `cwtools://errors.csv` 的点击跳转诉求。
3. **只靠行号或缩进强行猜缺失事件根因，而不检查硬特征键**：否决。在健康事件文件中 `country_event = { id = ... }` 是合法嵌套触发效果，必须要求出现 `title`/`desc`/`option`/`immediate` 等仅属于事件定义的硬特征键（或未闭合括号下的第 0 列事件头/命名空间）才能判定吞并，避免误报。

## Consequences

- 用户打开检查概览时直接定位到当前文件错误，并可在概览、`cwtools://errors.csv` 与当前源文件间一键往返跳转，或切换为仅看当前文件。
- 损坏事件文件在启动加载、后台全量校验和单文件编辑时都会产出一致且定位精准的 `CW001_*` 根因；其他文件里由此引发的「缺失事件」诊断直接显示损坏文件名、行号与摘要，并可通过「相关信息」一键跳转到出错行与事件声明行。
- 已知边界：当原版文件被 `errors.vanilla` 跳过时，不为其构建 `brokenEventFiles` 快照；`prepareWorkspace` 与后台按需读取文本受 `maxFileSize` 上限保护，超限文件回退为原始 `CW001`。
- 说明：因本次修改了 F# 服务端源码（`src/Main/`），若需通过预打包服务端二进制的 VS Code 集成测试（`test:cwt-game-lsp` 等）验证最新后端行为，须先重新执行打包发布脚本刷新 `release/bin/server/`。
