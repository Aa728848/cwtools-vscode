# Agent Note: 未知 TypeField 键不再级联缺失字段误报

## 背景与复现

Stellaris Mod 使用兼容资源时，可能通过 `stellarisLanguageServices.errors.ignore` 忽略未知字段诊断。截图中的 `add_resource = { sr_lingli = 1 mult = $ag_value$ }` 在忽略后仍报告 `CW242 Missing Field of TypeField (Simple "resource")`。

修复前回归用例实际产生一条 `CW262`（`sr_lingli is unexpected in add_resource`）和两条 `CW242`。后两条来自 `add_resource` 的 `<resource> = float` 与 `<resource> = value_field` 两个变体：最小基数统计只计入已经存在于 `typesMap` 的资源键，未知键不计入，因此同一问题被重复描述为“资源完全缺失”。

## 修复决策

在 `CWTools/Rules/RuleValidationService.fs` 的 `applyClauseField` 中，为 `NodeRule`、`LeafRule`、`LeafValueRule` 的 `TypeField` 最小基数检查增加未知候选计数：

- 候选必须与规则具有相同的子键类别，并且无法匹配当前块中任何同类别规则的左值；已知资源、`mult` 以及其它 TypeField 的合法键均不会成为候选。
- 抑制只在块内存在一种 TypeField 标识时生效；`<resource>` 的多个值变体可以共享未知候选，但一个未知键不能同时抵消 `<resource>` 与 `<technology>` 两种独立必填字段的 CW242。
- 只有未知候选足以补足 `min` 时才省略从属 CW242；真正的空块和只有 `mult` 的块仍然报告缺失资源。
- 未知键本身的 CW262/CW264 等诊断保持不变，所以未启用忽略设置时仍能看到原始错误；启用忽略后不会留下重复描述同一问题的 CW242。校验器不按资源名或前缀猜测未知键用途。
- 全规则扫描只会在有效键计数已经不足、即将产生缺失诊断的错误路径执行，正常脚本的热路径不增加额外遍历。

## 否决方案

- 把 `add_resource` 的两个 `<resource>` 变体改为 `0..inf`：会把空块和只有 `mult` 的块也错误放行，削弱规则。
- 在 LSP `diagnosticFilter` 中按错误码或位置成组删除 CW242：诊断位置无法证明字段对应关系，容易吞掉同一块中其它真实缺失字段。
- 把未知键直接视为有效类型引用：原始未知字段诊断必须保留，不能为了让忽略设置生效而改变类型索引。

## 回归测试与验证

`CWToolsTests/StellarisConfigValidationTests.fs` 新增 `unknown resource does not cascade into missing resource`，覆盖截图写法、已知 `energy`、空块、只有 `mult`，以及同块包含 `<resource>` 与 `<technology>` 两种必填 TypeField 的对照。截图写法修复前为 `CW262 + 2 × CW242`，修复后仅为 `CW262`；多类型对照仍保留两条 CW242。

- `dotnet test CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`：387 通过、0 失败、2 跳过；Expecto 的旧日志输出仍使进程退出码为 1，按测试汇总判定。
- `dotnet build src/LSP/ -c Release -m:1 --nologo`：0 警告、0 错误。
- `dotnet build src/Main/ -c Release -m:1 --nologo`：0 警告、0 错误。
- `npm run test:fsx`：38 通过、0 失败。

相关历史约束见 [Stellaris 4.6 原版报错归因与解析器/引擎/CWT 规则修复](2026-11-26-vanilla-4.6-parser-engine-and-cwt-fixes.md)：本次未放宽任何 Stellaris 规则，也未隐藏原版脚本自身错误。
