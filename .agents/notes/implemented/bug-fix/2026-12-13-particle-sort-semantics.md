# Agent Note: 粒子排序按引擎的三档 + invert，缺省不排序

Status: implemented

## Problem

`CParticleSortInstance::SortSystem`（dump 8448357）只处理三种情况：

- `sort = "depth"`：case 1，相机前向点积；
- `sort = "distance"`：case 2，到相机距离平方；
- `sort = "age"`：case 3，粒子年龄（`SParticle + 0x00`）。

比较器默认降序，`invert`（`SSubsystem + 0xa68`）翻转成升序。**缺省值 0 不排序**。

旧渲染器只区分 `depth` / `distance`，没有 `age` 和 `invert`，并且对**所有非加色子系统强制按距离排序**。这与引擎不符，尤其影响同帧生成的同位置粒子（age 排序是它们唯一稳定的顺序）。

## Decision

1. `particleSimulation.ts` 的 instance buffer 增加 `ages`，`writeInstances` 写入每个粒子的年龄。
2. `particleRenderer.ts`：
   - `sortModeOf(subsystem)` 返回 `depth` / `distance` / `age` / `null`；
   - 删除“非加色强制排序”的兜底；
   - `Batch` 记录 `sortMode` / `invertSort`；
   - 排序键：depth = `(pos - camera) · cameraForward`，distance = 距离平方，age = `buffer.ages`；
   - 比较器默认降序，`invert` 反转。
3. `particleSort.test.ts` 钉住四档映射、`invert` 比较器和 `ages` 写入；并断言不再出现非加色兜底。

## Alternatives considered

- **保留非加色强制距离排序**：否决。引擎缺省是 case 0（不排序），强制排序会让同帧粒子的绘制顺序与游戏不同。
- **用 CPU 排序 age 时读内部 `age` 数组**：否决。渲染器只拿到 instance buffer；把年龄写进 buffer 才能在不暴露 simulation 私有字段的情况下排序。
- **把 `depth` 当作距离**：否决。case 1 是前向点积（可为负），case 2 是距离平方，二者在斜视角下顺序不同。

## Consequences

- `sort = age` 与 `invert` 按引擎生效；未声明 `sort` 的子系统不再被强制排序。
- 每个粒子多一个 age float（约 4 B × capacity）；排序仍是 CPU 的 O(n log n)，只在 `count > 1` 时执行。
- 不影响粒子渲染的 shader / 尺寸 / 纹理。
