# Agent Note: 顶层 inline_script 参数化定义索引归属、刷新扇出与 CW274 去重聚合

Status: implemented

## Problem

在 Stellaris mod 中将完整实体定义（如 `$WSG_BUILDING_KEY$ = { ... }`、`utility_component_template = { ... }`、军团等）放进顶层 `inline_script` 模板时，存在三处互相叠加的检索与诊断问题：

1. **展开定义归属错误**：`RulesHelpers.getTypesFromDefinitions` 直接使用 `n.Position`（模板文件位置）作为 `TypeDefInfo.range`，导致 `TypeDefinitionSource.isInFiles` 无法把展开出来的定义归属到实际调用方业务文件，增量刷新/删除会遗留幽灵定义，引用查询和跳转也挤在模板同一行。
2. **模板变更/删除不刷新调用方类型与衍生修正符**：`Program.fs` 在编辑或删除 `inline_script` 文件时只调用 `PrepareInlineScriptCallers` / `CommitInlineScriptCallers` 更新展开 AST，未对受影响的业务调用方执行 `PrepareScriptedTypes` / `CommitScriptedTypes`，也未在 `RulesManager.prepareScriptedTypesFrom` 中重算依赖类型集合的动态修正符（如 `planet_building_<key>_build_speed_mult`）。
3. **跨调用方 `CW274` 重复刷屏**：多个业务调用方展开同一行模板并产生同一 `(code, range, message)` 的 `CW274` 时，由于各自 `relatedErrors` 不同，`ErrorCache` 的 `HashSet<CWError>` 无法合并，同一模板行会出现数十条重复标记。

## Decision

做三处最小正交修复，不改变原有 `addTrivia` 来源追踪语义：

1. `submodules/cwtools/CWTools/Rules/RulesHelpers.fs`：`getTypesFromDefinitions` 在生成 `TypeDefInfo`（节点及 `LeafValue`）时优先采用 `Trivia.originalSource`，无则回退至自身 `Position`，使 `TypeDefInfo.range`、`TypeDefinitionSource.isInFiles` 和类型跳转归属到业务调用方。
2. `submodules/cwtools/CWTools/Game/RulesManager.fs`：在 `prepareScriptedTypesFrom` 中，当 `stagedIndex.semanticChanged` 为 `true` 时，先刷新 `lookup.typeDefInfo` 并调用 `settings.refreshConfigAfterFirstTypesHook`，再同步变更过的类型键到 `finalTypeDefInfo`/`finalTempTypeMap`/`finalTypeDefInfoForValidation`，确保增量场景下由类型衍生的动态修正符同步更新；然后在 `src/Main/Program.fs` 的 `inline_script` 编辑与删除路径中，提交 `CommitInlineScriptCallers` 后对受影响业务调用方按 `additionalSemanticChanged = false` 执行 `PrepareScriptedTypes` / `CommitScriptedTypes`，仅在确实发生语义变更时推进 epoch 并扇出重校验跨文件引用方（锁忙时沿用既有 `needsTypeRefresh` 降级）。
3. `submodules/cwtools/CWTools/Game/ValidationManager.fs`：`ErrorCache.GetErrorsForFile` 与 `GetNonSelfErrorsForFile` 返回前合并相同 `(code, range, message)` 的 `CW274` 标记，取最严重 `severity` 并去重保留全部 `relatedErrors`。

## Verification

- 在 `submodules/cwtools/CWToolsTests/ContractTests.fs` 补充两项回归测试：顶层 `inline_script` 展开节点的 `TypeDefInfo.range` 归属调用方、`ErrorCache` 对同位置 `CW274` 合并去重且保留全部关联信息。
- 运行 `dotnet build src/Main/ -m:1 --nologo` 与 `submodules/cwtools/` 下的 `CWToolsTests`。
