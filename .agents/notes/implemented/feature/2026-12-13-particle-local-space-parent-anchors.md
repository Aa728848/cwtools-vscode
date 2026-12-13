# Agent Note: 粒子 `local_space` 与父粒子锚点

Status: implemented

## Problem

fork 只把顶层 subsystem 平铺成系统：

```ts
this.systems = effect.subsystems.map(subsystem => new ParticleSystemSim(...));
```

没有 `childsystems`、没有父粒子锚点、没有 `spawnTransform`：

- 子子系统根本不发射；
- `local_space = yes` 的子粒子不会跟着父粒子；
- `local_space = no`（引擎缺省）的粒子不会在出生时烘焙到世界系，而是一直跟着锚点矩阵走。

## Decision

1. `ParticleSystemSim` 增加：
   - `ParentAnchors`（父系统 live slot 的位置 / active / generation / slots）；
   - `children` 与 `parentAnchors` / `rigidToParent`；
   - owner slot、`ownerGeneration`、`slotGeneration`，父槽复用后子粒子不再跟随新粒子；
   - `anchorsForChildren` / `captureAnchorPositions` / `emitterCount` / `nextLiveParentSlot`；
   - `spawnTransform` 与 `bakedIntoWorld`：非 `local_space` 的顶层粒子在出生时把位置和速度乘进锚点矩阵，之后留在世界系。
2. 子系统的有效发射率乘以 live parent 数；`local_space = yes` 的子粒子每帧把父粒子位置加到 instance position 上；非 local 的子粒子出生时只平移父位置，之后独立。
3. `buildChildSystems` 按 `subsystem.childsystems` 建一层子模拟，容量按 `maxAmount × min(parent slots, 16)` 预算。
4. `ParticleEffectSimulation.renderSystems` 把顶层与所有子模拟拍平，渲染器改用它；`spawnTransform` 由 `entityPreview` 每帧从锚点矩阵写入。
5. `ParticleRenderer.update` 只为未烘焙的系统把 `localToWorld` 应用到位置；已烘焙的系统仍用锚点矩阵提供朝向和尺寸。
6. `particleLocalSpace.test.ts` 覆盖 childsystems、父锚点、世界烘焙。

## Alternatives considered

- **只支持 `local_space`，不烘焙非 local 粒子**：否决。`local_space` 缺省是 false，多数效果都是非 local；不烘焙会让粒子跟着移动的锚点走，而不是留在世界。
- **让子粒子直接继承父粒子的完整矩阵**：否决。引擎只把父位置平移给非 local 子发射器；`local_space` 子粒子才保留父帧。
- **递归构建无限层 childsystems**：本 PR 只建一层。当前资产没有三层结构；`children` 是数组，后续扩递归只动 `buildChildSystems`。

## Consequences

- `childsystems` 会真正发射；父粒子死亡后，已出生的子粒子继续飞行，父槽复用时通过 generation 断开跟随。
- 非 `local_space` 粒子在出生时锁定世界位置/速度；锚点移动不会拖着它们走。
- 每个系统多几个小数组（owner/anchors/generation），子系统的 capacity 按父 slot 数预算，避免按父总容量平方膨胀。
- 渲染器现在遍历 `renderSystems`，诊断仍可看 `systems` 的顶层结构。
