# Agent Note: 脚本条件参数块嵌套诊断（CW291）

Status: implemented

## Problem

Stellaris 4.x 的 scripted effect / trigger / script value 支持用条件参数块按布尔参数
开关内容（`[[PARAM] ... ]`，取反写法为 `[[!PARAM] ... ]`，原版文档见
`common/scripted_effects/99_advanced_documentation.txt:31-60`）。插件已能识别这种写法：
`RuleValidationHelpers.normalizeConditionalLeaf` 剥掉 `[[PARAM]` 前缀后按真实键校验，
`CommonValidation.applyBracketConditionals` / `resolveInlineBracketConditionals` 按括号深度
解析分支，`RuleValidationService` 还据此豁免宏分支的 `opts.max` 基数误报。

但这些实现都**容忍**嵌套：深度计数遇到内层 `[[PARAM]` 只是 `depth + 1`，
因此 `[[OUTER] ... [[INNER] ... ] ... ]` 这种游戏不会按写法求值的脚本不会得到任何诊断。
用户报告缺少该报错：块内不允许再出现条件参数块。

## Decision

- **新增诊断码 `CW291`（Error）**，实现在 `src/Main/ConditionalBlockValidation.fs`：
  纯文本单遍扫描 `.txt` 脚本，识别 `[[PARAM]` / `[[!PARAM]` 开启器（允许 `!` 与两侧空格），
  当扫描时已处于某个条件块内部（`depth > 0`）再次遇到开启器时，在内层开启器的精确范围上报错，
  消息带出原始开启器文本（如 `'[[!INNER]'`）。开启器自带闭合 `]`，所以计数单位是“块”而非“括号”。
- **跳过 `#` 注释与双引号字符串**，与 `Program.fs` 既有 `scanBraceIssues` 约定一致；
  注释在 `CKParser` 预处理阶段就被剥离，字符串里的 `[[`/`]` 若参与计数会制造假阳性。
  字符串内的 `\"` 转义引号按解析器的 `quotedCharSnippet` / `escapedChar` 约定跳过，
  不会提前结束字符串。
- **只扫 `.txt`**：本地化 `.yml` 的 `[[` 是转义字面量中括号，Shader 的 `[[ ]]` 是预处理器块，
  扫描器不进入这些语言。
- **挂点**：`src/Main/Program.fs` 的 `scriptSemanticErrors`，与 CW290 同址，
  在 generic（无游戏模型）、cached-interactive、完整深入校验三处并入最终诊断列表，
  因此打开、编辑、批量校验路径都会看到该诊断；未保存缓冲区文本参与扫描。
- **不修改 F# 引擎子模块**：引擎那套深度容忍的解析逻辑继续保留（它服务于参数求值），
  新增的只是语法层诊断，避免改变既有宏解析语义而引发原版兼容回归。

## Alternatives considered

- **在 `submodules/cwtools` 里加 AST 级校验器**：更贴近“识别”所在层，但需要新增跨游戏注册的
  `ValidationResult` 校验函数并改动校验装配；同时嵌套在 AST 里表现为“兄弟节点序列里的第二个
  `[[` 键”，判定要复用 `findClose` 的深度逻辑，耦合更深。语法规则用文本扫描更稳，且后端已
  有 `scanBraceIssues` 这类文本级语法诊断先例。
- **让引擎不再容忍嵌套（把内层块当非法并直接跳过解析）**：会改变参数求值语义，
  影响 `applyBracketConditionals` 的既有行为与已有单测，风险高于收益。
- **用 Warning 严重度**：被否决。嵌套块不是风格问题，游戏不会按写法求值，属确定性错误；
  原版 `common`/`events` 2351 个 `.txt`、74 个开启器的实测基线为 0 命中，Error 不会冲击原版。
- **限缩到 `common/scripted_effects` 等路径**：条件参数块同样出现在 `scripted_triggers`、
  `script_values`、`events` 与各 DLC 目录，路径白名单只会漏报。

## Consequences

- 用户写嵌套条件块时会在内层 `[[PARAM]` 上收到 CW291 红色错误，问题面板错误码链接指向
  `docs/diagnostic-codes.md#cw291`。
- 每次 lint 会在 `.txt` 文档上多做一次 O(n) 文本扫描；先用 `text.Contains("[[")` 短路，
  成本与既有 CW001 括号扫描同级。
- 引擎仍会把嵌套块按深度解析（参数求值行为不变），即诊断与求值逻辑有意分层：
  诊断负责告知写法无效，引擎不改变既有语义。
- 相关测试：`src/Main/ConditionalBlockValidation.Tests.fsx`（32 项断言，覆盖相邻块、块式/内联/三重嵌套、
  取反、注释/字符串/转义引号豁免、非 `.txt` 路径、原版文档样例与发布元组形状）。
