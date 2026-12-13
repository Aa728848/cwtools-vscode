# Agent Note: 不把未采样通道的 scale 写成动画轨道

Status: implemented

## Problem

`.anim` 的每个骨骼有一个 `sa` 掩码，说明 `samples` 块采样了 `t` / `q` / `s` 中的哪些通道。解析器为未采样通道填入 `info` 块里的声明值，作为该骨骼的基础姿态；对 `t` / `q` 这是正确的引擎行为，但 `s` 不同：声明值是导出器的 rig 记录，不是姿态。

`pdxAnimToClip` 以前对 `bone.scales` 一律建 `scale` 轨道，于是未采样 `s` 的声明值会覆盖骨架的 bind。`TTZJ_YHTT_war_ship.mesh` 的骨骼 bind 是 `1/30`，`.anim` 声明 `s = 1`，整艘船因此被放大 30 倍（或与 bind 归一化叠加后尺寸反转）。

## Decision

在 `pdxAnimToClip` 中计算 `sampledScale = (bone.animatedChannels ?? '').includes('s')`，只有它为真且 `bone.scales` 有数据时才建 `scale` 轨道。`t` / `q` 的声明值仍然建轨（引擎的基础姿态规则不变）。

新增 `animationScale.test.ts` 钉住这个条件。

## Alternatives considered

- **继续给未采样 `s` 建轨**：否决。声明值经常与 bind 不一致（`TTZJ_YHTT` 的 1 vs 1/30，原版还有 `0.000` / `0.001` / `999999995904.0` 这类值），会把模型缩没或放大。
- **完全忽略所有 scale 轨道**：否决。`sa` 采样到 `s` 时，采样值是绝对姿态，原版 301 根检查过的骨骼都与 bind 一致，必须保留。
- **在解析器里丢掉未采样的 `s`**：否决。解析器的职责是如实保留文件内容；是否当姿态由动画轨道构建决定，且 `t` / `q` 仍需要这些声明值。

## Consequences

- 非单位 bind 的模型播放 `.anim` 时不再被未采样 scale 轨道改尺寸。
- 采样 scale 的动画行为不变。
- 只影响动画轨道构建，不涉及网格、attach 或粒子。
