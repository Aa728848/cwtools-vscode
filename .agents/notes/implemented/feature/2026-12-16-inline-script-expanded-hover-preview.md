# Agent Note: inline_script 悬停预览显示参数替换结果

Status: implemented

## Problem

在 `common/component_templates` 等脚本中悬停 `inline_script = { script = ... name = ... }` 时，`LanguageServerFeatures.inlineScriptPreview` 会把 `symbolInformationAtPos` 提供的模板文件前 20 行原样放进代码块。模板里的 `$name$`、`$tag$`、`$type$` 等占位符没有调用点实参，用户看到的是带占位符的源码而不是本轮展开后的可读结果。

## Decision

在根项目 `src/Main/LanguageServerFeatures.fs` 的 hover 展示层新增 `inlineScriptPreviewWithSubstitutions` 并在 `inlineScriptPreview` 渲染 Markdown 前调用。它从当前文档的调用点定位光标所在的 `inline_script = { ... }` 块，只读取该块中括号深度为 1 的标量实参（去引号，`script` 本身除外）；随后对模板预览中的 `$PARAM$`（含 `$PARAM|默认值$` 形式）逐一代入，未知参数保留原占位符。单行与多行块、相邻占位符、带引号值及嵌套块均按此规则处理；找不到所在调用块或没有任何实参时原样返回预览。

该替换只在悬停的展示层执行，不改 `SymbolInformation.localisation[preview]` 的既有契约；现有通用 `symbolInformationAtPos` 仍为其他消费者提供原始模板文本。

## Alternatives considered

- **在 CWTools 的 `symbolInformationAtPos` 生成 preview 时替换**：否决。该字段是通用符号信息契约，不只用于 hover 展示；为一次展示改动共享库并需要重建子模块，收益较低。
- **对整个模板文件做完整递归 inline_script 展开后预览**：本轮不做。悬停只展示模板前 20 行，用户要的是替换调用点实参；递归展开会引入循环、深度和截断的额外语义，而是否执行 `@[...]` 数值求值已有独立的表达式悬停。
- **未知参数替换为空串**：否决。会伪造模板中不存在的值并掩盖调用点拼写错误，保留原占位符更诚实。

## Consequences

- 悬停 `inline_script` 引用时，预览中的参数占位符显示当前调用传入的值（如截图中的 `$name$/$tag$/$type$` 变为 `makai/yuyuko_fan/small`）；未知占位符与无法定位调用点的文本保持原样。
- 新增 [LanguageServerFeatures.Tests.fsx](../../../../src/Main/LanguageServerFeatures.Tests.fsx) 的纯函数回归：单行、多行、相邻占位符、带引号参数、嵌套块和无关文本。
- 仅做当前调用点的一层参数替换，不递归加载嵌套 inline_script，也不计算 `@[...]` 表达式。
