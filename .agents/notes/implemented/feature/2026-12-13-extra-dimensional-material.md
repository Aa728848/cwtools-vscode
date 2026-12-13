# Agent Note: `PdxMeshExtraDimensionalShip` 材质与 `game_data`

Status: implemented

## Problem

`bwm_artifact.asset` 的 `bwm_artifact_bomb_2_hull_entity` 使用：

```pdx
pdxmesh = "bwm_lex_artifact_bomb_2_mesh"
game_data = { uv_animation_speed = 2.00 uv_animation_direction = { 0.0 0.1 } bloom_factor = 1.5 }
```

而该 mesh 的三个 meshsettings 全部是 `shader = "PdxMeshExtraDimensionalShip"`。

fork 的 `classifyShader` 只有 `pbr / additive / invisible`，所以它走普通 PBR；宿主没有 `game_data`
payload，webview 也没有 `extraDimensional` 程序。三层壳的 rim、双 diffuse 流动、dissolve 和
`bloom_factor` 都不会出现。

## Decision

1. `cwtools-shared`（cwtools-mcp#1）解析 `game_data`：`bloom_factor`、`uv_animation_speed`、
   `uv_animation_direction`（两分量）、`dissolve_on_death`。根仓库指针待该 PR 合并后更新。
2. `entityPanel.ts` 新增 `gameDataJson()`，根实体与 attach 子实体的 payload 都带 `gameData`。
3. webview 的 `EntityData` / `AttachData` 带 `gameData`；`resolveSubmeshTextures` 把它落到
   `ResolvedTextures`（`uvAnimationSpeed` / `uvAnimationDirection` / `bloomFactor`）。
4. `ShaderCategory` 增加 `extraDimensional`；`classifyShader` 在 PBR 之前匹配
   `pdxmeshextradimensionalship`（`Updated` 暂不抢，留作下一 family）。
5. 新增 `pdxShaderInjections/extraDimensional.ts`（从本地实现移植），以及最小依赖：
   - `shaderAnimation.ts`：`registerAnimatables` / `advanceShaderTime` / `clearAnimatables`；
   - `environmentCube.ts`：共享 `environmentMapUniform`（未绑定时 shader 退化为 sin 脉冲）。
6. `upgradeSubmeshMaterial` 在 PBR 分支前处理 `extraDimensional`：建 `MeshBasicMaterial` + 注入，
   把 `uv_animation_direction × uv_animation_speed` 写进 `uvAnimationDir`，`bloom_factor` 夹到 5。
7. `entityPreview` 每帧 `advanceShaderTime(delta)`（暂停时冻结），换模型时 `clearAnimatables()`。
8. 同一批接上不依赖新宿主字段的 family：`extraDimensionalUpdated`、`blackHole`、`blackHoleBillboard`、
   `astralRift`、`reanimatedLeviathan`、`planetRings`。它们共用 `installFamilyMaterial` 的
   材质替换路径；black-hole 两个变体各自注册 `onBeforeRender` 更新相机基。
9. `extraDimensional.test.ts` 钉住各 family 分类、uniform 默认值和 game_data 接线。
10. `star` / `atmosphere` / `flow` / `WPO` **没有**在这一批里：star/atmosphere 需要 planet class /
    star world 的 lava 贴图，flow/WPO 需要 ship shader 的 VFX 常量与切线；它们需要新增宿主 payload，
    不能只靠复制 injection。

## Alternatives considered

- **继续走 PBR，只补 game_data**：否决。`PdxMeshExtraDimensionalShip` 是 unlit procedural
  fragment；PBR 无法表达 rim + 双 diffuse 流动 + dissolve。
- **一次把 `extraDimensionalUpdated` 也接上**：否决。它是 flowmap 三相位程序，输入与经典版不同；
  先让经典 family 正确，再单独取证 updated。
- **把世界 cubemap 一起接进来**：本 PR 不绑。`environmentMapUniform` 先保持 null，shader 的
  cubemap 脉冲退化为 sin-only；这不影响三层壳的主体外观，等环境 cube 的绑定单独处理。
- **在根仓库重写 game_data 解析**：否决。`cwtools-shared` 是单一来源。

## Consequences

- `bwm_artifact_bomb_2_hull_entity` 的三个壳会走 extra-dimensional 程序，`uv_animation_speed` /
  `direction` / `bloom_factor` 生效。
- 其它 `PdxMeshExtraDimensionalShip` 模型同样受益；`Updated` 仍走 PBR，已知边界。
- 每个额外材质多一个 `time` uniform 注册；换模型时清空，避免跨模型累积。
- 依赖 cwtools-mcp#1 合并后 bump 子模块指针。
