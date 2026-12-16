# Agent Note: inline_script 整文件展开预览

Status: implemented

## Problem

悬停只能查看一条 `inline_script` 引用的模板。用户需要点一次按钮就查看整个文件在 inline_script 展开后的样子：包括调用点参数替换、嵌套 inline_script 的递归展开，以及多处调用的完整结果。原文件必须保持只读，不能被预览修改。

## Decision

新增纯函数模块 `src/Main/InlineScriptExpansion.fs`：用 `CKParser` 解析当前文档、遍历 AST 找出 `inline_script = path` 与 `inline_script = { script = path ARG = value }` 的精确源码范围，按范围替换并保留原缩进。模板按 `common/inline_scripts` 相对路径解析，`$PARAM$`（含默认值）按当前调用的 `Map` 替换，嵌套调用用递归展开并继承外层实参；缺失模板、循环引用及过深的调用留在原文并返回警告。展开有深度 16、5000 次调用和 2M 字符输出上限。

新增只读 LSP 命令 `cwtools.inlineScript.getExpandedFile`（`src/LSP/Commands.fs` 的 `readCmd`），由 UI 命令 `cwtools.inlineScript.previewExpandedFile` 调用及 `src/Main/Program.fs` 的分发：通过 `IGameVisitor` 的 `AllEntities()` 建立模板表，展开 `docs` 中当前缓冲区文本，然后发 `createVirtualFile` 通知，在 `cwtools://inline-expanded` 只读虚拟文档中显示展开结果；返回 `{ ok, count, warnings }`。`client/extension/inlineScriptPreview.ts` 注册命令并调用它，`release/package.json` 的 editor/title 与 editor/context 贡献按钮（`resourceExtname == .txt && editorLangId == stellaris`）。

## Alternatives considered

- **用正则直接做全文替换**：否决。双引号内的 `{}`、同行多参数、无花括号写法与嵌套块都容易误配，位置会漂移。AST 的 `Node.Position` 给出一致的源码范围。
- **复用 `InlineGraph.collectInlineGraph` 的 facts 生成预览**：否决。它产出的是统计事实（调用的 line 与展开 ID），不含完整模板文本，也不能保留原文件的所有注释/格式；另写纯文本展开更直接并适用于当前未保存缓冲区。
- **用 Webview 面板渲染**：否决。用户只要求文本预览，虚拟文档已具备只读、可搜索、可复制和只读标签页能力，且与 aura localisation 预览同一通道。

## Consequences

- 编辑器标题栏出现 **Preview Inline Scripts Expanded (This File) / 预览当前文件的 inline_script 展开结果** 按钮；命令面板也可执行。点击后打开 `cwtools://inline-expanded` 只读文档。
- 不修改原文件或模板；不触发校验/刷新。无调用时原样显示；缺失模板、循环引用、深度/容量超限仅警告。
- 展开是静态文本，`@[...]` 表达式不求值；同 `symbolInformationAtPos` 的 hover 参数替换保持原逻辑。
- 回归：`src/Main/InlineScriptExpansion.Tests.fsx` 覆盖参数替换/缩进/无花括号/嵌套/缺失/无调用/循环；`HostCapabilities.Tests.fsx` 验证只读命令；`manifestContributions.test.ts` 验证按钮与三份本地化标题。
