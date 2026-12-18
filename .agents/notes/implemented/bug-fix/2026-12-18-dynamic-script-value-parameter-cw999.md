# Agent Note: 动态脚本值参数名占位符触发 CW999 误报

Status: implemented

## Problem

Stellaris 模组可以把外层脚本效果或触发器的参数名转发到 `value:` 调用的参数名位置，例如 `value:touhou_calc_percent_damage|$percent_type$|yes|percent|$percent$|`。当外层 `percent_type` 为 `hull` 时，实际调用是 `|hull|yes|`，脚本值定义用 `[[hull] ... ]` 接收它。

CWTools 的脚本值参数校验读取原始调用引用。`parseScriptValueCallParams` 把 `$percent_type$` 规范化成 `percent_type` 后与定义接受的固定参数集合比较；因为 `percent_type` 只是尚未展开的占位符名称，校验错误地产生 `CW999 Unknown parameter percent_type for scripted value ...`。

## Decision

在 `CWTools/Validation/Common/CommonValidation.fs` 中，`parseScriptValueCallParams` 复用已有的 `scriptedParameterPattern`，仅当原始键从开头到结尾完整匹配一个参数占位符时，不把它加入 `parameterNames` 的未知参数比较集合。替换参数、成对结构检查、缺值诊断以及所有字面参数名的校验保持原样。形如 `$$broken_type$$` 的畸形键不会被识别为占位符。

回归覆盖位于 `CWToolsTests/FolderValidationTests.fs` 和独立的 `CWToolsTests/testfiles/scriptValuePlaceholder` 夹具：合法占位符与字面量 `hull` 不产生未知参数，字面量 `wrong_type`（值中含占位符）和畸形键仍产生 CW999，原有缺值诊断保持存在。

## Alternatives considered

- 要求模组删除动态参数或补伪参数：否决。合法写法不应为校验器缺陷让步，添加伪参数还会改变脚本值定义。
- 跳过所有包含 `$` 的参数名：否决。畸形键也会被放过，不能保证只在完整占位符时抑制比较。
- 在每个调用点重建完整的外层参数绑定后再校验最终名称：未采纳为本次最小修复。该层引用不一定携带具体绑定，扩展为跨脚本效果的数据流校验会扩大改动范围；当前保守跳过仅影响未展开占位符的未知名称检查。

## Consequences

- 原始参数名是外层占位符时不再产生 CW999 误报，模组脚本无需修改。
- 字面拼错的参数名、值中带占位符的非法字面量键、畸形占位符键以及缺失参数值仍会被检查。
- 此层不会断言动态参数最终解析成定义中的哪个名称；最终值的合法性仍需由展开后的调用信息校验。
