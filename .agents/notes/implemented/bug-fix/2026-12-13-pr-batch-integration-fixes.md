# Agent Note: PR 批次合并时的粒子与材质契约修复

Status: implemented

## Problem

同一批 entity-preview / particle-preview PR 之间存在未覆盖的跨 PR 契约：

- 精灵表 `HalfPixelWH` 对整个图集做 `(1 - 2 * uTexel)` 缩放，图集内部格缝没有内缩；
- 非 `local_space` 顶层粒子已烘焙到世界系，但子系统的父锚点仍保存世界坐标，渲染器又乘一次 attachment；
- `local_space` 子粒子的头位置加了父锚点，拖尾仍停在局部原点；
- attach 子实体的初始 `next_state` 被 `!targetClip` 屏蔽，父驱动切换跳过子级 `propagate_state`，旧的 child mixer 循环仍会覆盖新状态机；
- `environment_map` holder 从未赋值，BlackHole 的 `bloom_factor` 只进了 billboard 分支；
- `PdsMeshStar` 的 legacy shader 无 map 时仍采样 `map`，且把 2D `DataTexture` 绑给 `samplerCube`；
- `starClassWorld` 只进 payload，没有选择对应的 worldgfx 环境。

## Decision

1. 精灵表 UV 改为逐 tile：`origin + uTexel + uv * (tile - 2 * uTexel)`。
2. 父锚点保存 effect-local 坐标；非 local 父系统用当前 `spawnTransform` 的逆矩阵回算。`rigidToParent` 子粒子的 trail 头尾使用同一锚点偏移。
3. attach 状态机保存选中的 variant；初始 `state_time` 不再依赖是否存在 clip；父驱动切换继续传播子状态；移除旧 child mixer 覆盖循环；粒子淘汰同步从各 runtime 移除。
4. `SkyboxEnvironment` 在加载 `environment_map` 时写入共享 holder，清理时置空；BlackHole 主材质读取 `bloomFactor`。
5. Star 材质在无 diffuse 时绑定共享白色 texel；`LavaNoise` fallback 改为真正的六面 `CubeTexture`；渲染前按 `starClassWorld` 选择已存在的 worldgfx preset。
6. attach 子实体的 mesh locator 使用 `childMeshScale / childBindScale`；已有 mesh locator 被脚本 `parent_joint` 覆盖时重新挂到目标骨骼。

## Verification

- `npm run compile`、`npm run typecheck:test` 通过。
- `npm run test:unit` 通过。
- 新增 `particleLocalSpace` 用例覆盖 baked parent 的局部锚点与 trail 同帧。
- `npm run lint` 无 error。

## Consequences

- 这批 PR 的共享文件冲突已在集成分支解决；后续单独回退任一 PR 时需要重新检查上述契约。
- 未使用的 `starSurface.ts` / `ddsTexture.ts` 脚手架已在 #13 最终 head 删除；当前星体产品路径仍是 legacy injection + preset 颜色/纹理，完整 lava noise / stone 纹理采样留待后续。
