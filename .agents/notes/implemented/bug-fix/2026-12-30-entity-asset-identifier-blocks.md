# Agent Note: 实体资产解析器跳过标识符前缀块

Status: implemented

## Problem

Stellaris 4.6.2 的三个原版实体文件（`extra_dimensional_01` 的 normal/green/orange entities）在 `game_data` 中使用了 `ship_color = hsv { ... }`。`entityAssetParser` 的通用未知字段分支在值前遇到标识符时只消费一个 token，随后把其后的 `{ ... }` 当成外层内容，提前关闭 `game_data` 和 `entity`，最终在后续 `state = { ... animation = ... }` 处抛出 `Expected '{', got 'idle'`。结果是三个文件共 170 个实体完全无法进入实体图，相关预览与引用诊断丢失对象。

## Decision

- 在 `packages/cwtools-shared/src/editors/entityAssetParser.ts` 增加统一的 `skipValue`：识别并完整跳过标量、块值以及 `identifier { ... }` 形式的块值，兼容 `hsv`/`rgb` 等匿名着色器结构。
- 将所有实体、状态、事件、locator、meshsettings、game_data、动画等解析循环的通用未知字段分支统一改为 `skipValue`，避免只修复一个上下文。
- 在 `client/test/unit/entityAssetParser.test.ts` 增加 `hsv { ... }` 后的状态与后续实体回归用例。
- 复扫全部 1,460 个 4.6.2 原版 `.asset` 文件，失败数由 3 降至 0，实体数恢复到 8,710；三个失败文件分别解析出 68、51、51 个实体。

## Alternatives considered

- 只特殊解析 `ship_color`：其它未知 `identifier { ... }` 值仍会破坏流结构，故采用通用值跳过。
- 忽略这三个文件的解析错误：会使原版实体缺失并污染预览/引用诊断，不可接受。

## Consequences

- 所有含标识符前缀块值的资产都可完整解析，不再吞掉后续 state 和 entity。
- 相关测试通过；未修改 4.6.2 规则库。