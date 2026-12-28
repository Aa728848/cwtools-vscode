# Agent Note: CW294–CW296——引号参数规则与参数化递归深度上限（群星 4.6 源码核实）

Status: implemented

## Problem

基于 Stellaris 4.6 反编译源码（`CTextLexer::GetTok`、`CReader::RegisterVariableInList`、`CReader::ParseAdvancedStatementWithVariables`、`CInlineScriptDatabase::Init`、`CreateInlineScriptReader`、`CMetaScriptTemplate`、`CVariableValue::ReadTriggerModifierOrScriptValue`、`CEffectDatabase::PostInit`、`CTriggerDatabase::PostInit`、`CScriptableLookupValueDatabase::PostInit` 与 `LocalizeAndReplaceInStringInternal`）全量核对后发现：

1. **引号与求值边界此前缺少诊断**：
   - 双引号 token `"..."` 会被标记为字符串类型 `0xf`、`isQuoted = 1`；`ParseAdvancedStatementWithVariables` 直接跳过 `isQuoted != 0`，因此非 `log` 的 `"@[ ... ]"` 与非文本字段的 `"@var"` / `"@$PARAM$"` 不会被展开。
   - `@var = "123"` 会把字符串类型 `0xf` 原样存入变量表，后续 `@[ var ]` 必报 `Variable ... is not a number` 并回退为 `0`。
   - `script_value` 管道语法 `value:fn|ARG|"val"|` 直接按 `|` 切分，不再剥离内层双引号，导致引号原样拼进模板。
   - `inline_script` / `scripted_*` / `script_value` 模板中，非文本/非可空字段的纯 `"$PARAM$"` 属于冗余引号：调用方实参已被词法器剥离外层引号，模板再包引号会把展开值强制锁定为 `0xf` / `isQuoted = 1`。
2. **参数化堆栈深度上限此前文档表述不准确且缺少校验**：
   - `stellaris-inline-script-templating` 曾把 `inline_script` 误写为“严守 ≤ 5 层上限”。4.6 源码实锤 `inline_script` 为读取期纯 C++ 调用栈递归，**无硬编码层数上限**且不占 `PostInit` 预算（`≤ 4` 层仅为工程建议）。
   - 真正有硬上限的是：`scripted_effect` **5 层**（`effect.cpp:0x49`）、`scripted_trigger` **10 层**（`trigger.cpp:0x62`）、`script_value` **10 层**（`scriptvalue.cpp:0xe6`），以及本地化 `$KEY$` **98 层**（`localize.cpp:0x290`，`depth < 0x62`）。

## Decision

- 在 `submodules/cwtools/CWTools/Validation/Validation.fs` 新增：
  - **`CW294`**（`Severity.Error`）：`QuotedInlineArithmetic`、`QuotedScriptedVarRef`、`QuotedNumericScriptedVar`、`QuotedScriptValuePipeArg`。
  - **`CW295`**（`Severity.Information`）：`RedundantQuotedParameter`。
  - **`CW296`**（`Severity.Error`）：`ScriptedRecursionDepthExceeded`、`ScriptedRecursionCycle`。
- 在 `STLValidation.fs` 新增 `validateQuotedParameterBreaksEvaluation`、`validateRedundantQuotedParameter`（注册在 `STLGame.validators`，扫描 `es.Raw`）与 `validateScriptedRecursionDepth`（注册在 `STLGame.globalValidators`，扫描展开 `inline_script` 后的 `entity.entity`）。
  - `CW294` / `CW295` 维护文本与可空键排除集合（`log`、`desc`、`title`、`text`、`custom_tooltip`、`name`、`fail_text` 等），避免对显示文本与空字符串误报。
  - `CW296` 对 `scripted_effect` 跳过 `limit`/`trigger`/`potential`/`allow`/`show_if`/`visible`/`enabled` 子块，避免同名触发器误连成环或虚增深度；3 色 DFS 仅在无环时写入 `memo`。
- 同步主仓 `client/extension/diagnosticI18n.ts`、`client/test/unit/diagnosticI18n.test.ts`、`docs/diagnostic-codes.md`（含 `CW259` 补充 98 层上限）、三个领域技能（`stellaris-inline-script-templating`、`stellaris-parameter-patterns`、`stellaris-expression-patterns`）及 `cwtools-mcp` 内置技能快照。

## Alternatives considered

1. **把模板内纯 `"$PARAM$"` 设为 Error。** 否决：对于不含 `@`、不走严格 `0xc` 类型检查的普通标识符，引擎仍会正常运行，设为 `CW295`（Information）既能提醒作者收口风险又不制造大面积阻断式误报。
2. **对 `inline_script` 嵌套层数也报 `CW296` Error。** 否决：4.6 源码已确认 `inline_script` 无硬编码上限且不计入 `PostInit` 预算，将其按 `5` 层报 Error 会与引擎真实行为不符；仅在技能规范中保留 `≤ 4` 层作为工程维护与加载性能建议。
3. **跨全部脚本目录统一建图检测 `CW296`。** 否决：同名 `scripted_effect` 与 `scripted_trigger` 在不同目录各成数据库且互不占用对方 `PostInit` 深度，必须按目录与触发子块隔离建图。

## Verification

- `dotnet test submodules/cwtools/CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`：408 项通过、2 项跳过、0 失败（新增 `CW294`、`CW295`、`CW296` 覆盖测试，并修复测试中发现的裸写 `value:fn|ARG|"val"|` 被 `"` 拆分为相邻 token 的漏检边界）。
- `dotnet build src/Main/ -m:1 --nologo`：成功生成，0 警告、0 错误。
- `npm run sync:mcp-skills` / `npm run check:mcp-skills`：3 个内置技能快照已同步且校验通过。
- `npm run lint`、`npm run typecheck:test`、`npm run test:unit`（含 `diagnosticI18n.test.ts`、`test:rules-sync` 64 项、`test:perf` 7 项）：全部通过。

## Consequences

- 编辑器可实时拦截 `"@[...]"`、非文本 `"@var"`/`"@$PARAM$"`、`@var = "123"` 与 `value:fn|ARG|"val"|`（`CW294`），提示模板内冗余引号参数（`CW295`），并在 `scripted_effect` > 5、`scripted_trigger` > 10、`script_value` > 10 或存在循环引用时报错（`CW296`）。
- 后续修改 `docs/diagnostic-codes.md` 或 `.agents/skills/` 时须继续运行 `npm run sync:mcp-skills` 同步 MCP 快照；当前 VS Code 窗口运行的是旧版打包的 `release/bin/server/`，新诊断须重新打包或启动调试后方可生效。
