# Agent Note: 粒子精灵帧交叉淡化与 HalfPixelWH 内缩

Status: implemented

## Problem

粒子渲染只用一个整数帧索引取精灵表，缺三件引擎行为：

1. **交叉淡化**：引擎的 `InternalParticleUpdateInstance`（dump 8433202-8433216）写入
   `floor(frame)` 与 `fract(frame)`，片元用后者把当前格与下一格混合
   （`gfx/FX/particle.shader:158-199`）。此前 `fract` 被丢弃，`spritesheet_animation` 的动画是跳格的。
2. **HalfPixelWH 内缩**：引擎在 `gfx/FX/particle.shader:172-178` 把每格 UV 向内缩半个纹素，
   否则线性过滤会在格边缘采到相邻格。此前直接按格算 UV，格边界会漏色。
3. **`ParticleAdditiveNoDepth`**：这是 `gfx/FX/particle.shader` 里唯一绑定
   `DepthStencilNoZ`（`DepthEnable = no`）的粒子效果；此前所有粒子都开 `depthTest`。

另外 `spritesheet_animation_loop` 被当成秒数用；引擎把它当**每个粒子生命周期内的循环次数**
（`frame = xTiles * yTiles * age * loop / lifetime`）。`spritesheet_animation` 缺省也不是
“按进度动画”：`SSubsystemReader` 把该字段初始化为 0，非动画路径在出生时随机选一格
（dump 8431793-8431798）。

## Decision

1. `particleSimulation.ts`
   - `ParticleInstanceData` 增加 `frameBlends`，`makeBuffer` 同步分配。
   - 新增纯函数 `animatedSheetFrame(progress, frameCount, loop)`，返回整数格与 `fract` 权重；
     `writeSpriteFrame` 用它写入 `frames` / `frameBlends`。
   - `spritesheetAnimation !== true` 时保留出生时的随机格，`frameBlends = 0`（引擎缺省 false）。
2. `particleRenderer.ts`
   - 顶点着色器增加 `instanceFrameBlend`、`uTexel`、`vUvNext`、`vFrameBlend`；按
     `HalfPixelWH` 对当前格与下一格做内缩，片元按 `vFrameBlend` 混合两张采样。
   - 顶点色按 `gfx/FX/particle.shader:158/182` 的 `ToLinear`（`pow(2.2)`）转到线性。
   - `usesNoDepth()` 识别 `ParticleAdditiveNoDepth` 并关闭 `depthTest`；其余效果不变。
3. 测试
   - `particleSpriteRendering.test.ts`：`animatedSheetFrame` 的循环次数语义、`halfTexelOf`、
     `usesNoDepth`，以及着色器/属性/深度路径的源码级接线断言。
   - `particleSimulation.test.ts`：把“按进度动画”的旧用例改成显式 `spritesheetAnimation: true`，
     新增“缺省时保持同一格”的用例。

## Alternatives considered

- **只加 `frameBlends`，不改 `loop` 语义**：否决。`fract` 必须和 `floor` 一起从同一个
  `frame = count * progress * loop` 求值，否则淡化速度仍是错的。
- **继续把缺省值当“按进度动画”**：否决。原版多格子系统会逐格闪烁；引擎缺省是随机定格。
- **用 `nodedepth` 作为 shader 名匹配**：否决。实际名字是 `ParticleAdditiveNoDepth`，小写后包含
  `nodepth`；`nodedepth` 永远匹配不到（本地 IntelliJ 版本也有同样的单字符 typo，已在本 PR 修正
  fork 侧，待回写）。
- **把交叉淡化做成 CPU 双采样/两张贴图**：否决。引擎就是一次片元双采样，贴图只有一张。

## Consequences

- 动画精灵表不再跳格，格边缘不再漏相邻格；`ParticleAdditiveNoDepth` 的粒子不再被场景深度裁掉。
- `spritesheet_animation` 缺省的 373 个原版多格子系统会保持一张随机格，而不是逐格闪。
- 顶点色更暗/更接近引擎的线性值；这是 `ToLinear` 的正确方向，不是曝光调整。
- 现有 `particleSimulation.test.ts` 里依赖“缺省即动画”的那条用例已改成显式开启，行为断言与新语义一致。
