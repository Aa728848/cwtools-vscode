# Agent Note: 模型预览的 planet/star class 与 star surface payload

Status: implemented

## Problem

`star` / `atmosphere` family 不能只靠一个 shader injection：

- 大气壳的颜色/强度/宽度来自 planet class 的 `atmosphere_color` / `atmosphere_intensity` / `atmosphere_width`；
- 恒星表面需要 `worldgfx` 星类世界的 `lava_*` 颜色、三张 lava/stone 贴图和 `light_hdr_range`；
- 实体要反查自己属于哪个 planet class，以及该 class 属于哪个 star class 的 world。

fork 的模型 payload 只有网格/状态/粒子，没有这些数据，所以 webview 无法给 star/atmosphere 正确着色。

## Decision

1. 新增 `client/extension/planetClasses.ts`：
   - 扫 `common/planet_classes/**/*.txt` 与 `common/star_classes/**/*.txt`（最多 256 文件）；
   - 解析 `entity`、`entity_scale`（含 `@变量`）、`atmosphere_color`（HSV/RGB → sRGB 0-1）、
     `atmosphere_intensity`、`atmosphere_width`、`planet_size`；
   - 星类解析 `class`（world）与 `planet = { key = pc_… }` 列表；
   - `classesForEntity` 先精确匹配 entity，再按 `<entity>_` 前缀匹配变体；
   - `starWorldFor` 通过 pc key 找 star class 的 world；
   - 以 search roots 为键缓存，`clearCelestialClassCache()` 可清空。
2. `entityPanel.ts` 的模型 payload 增加：
   - `planetClasses`（key / entityScale / atmosphere 字段 / planetSize）；
   - `planetClassKey`（当前实体反查到第一条）；
   - `starClassWorld`。
3. `worldgfxPresets.ts` / `environmentTypes.ts` 增加 star surface 字段：
   - `lavaBrightColor/Intensity`、`lavaHotStoneColor/Intensity`、`lavaColdStoneColor/Intensity`；
   - `lightHdrRange`；
   - `tex_lava_noise`、`tex_lava_diffuse`、`tex_stone_diffuse` 解析为 `lavaNoiseUri` / `lavaDiffuseUri` / `stoneDiffuseUri`。
4. `planetClasses.test.ts` 用临时目录验证字段解析、实体前缀反查和 star world 映射。
5. webview 消费这些字段：
   - `PdxMeshStar` / `PdxMeshNeutronStarShell` 走 `upgradeStarMaterial`：`MeshBasicMaterial` +
     `installStarMaterial`（legacy injection），星色来自当前环境预设的 `lava_*`，贴图优先用
     `lavaDiffuseUri`；
   - `PdxMeshAtmosphere` / `PdxMeshAtmosphereStar` 走加色 `MeshBasicMaterial`，颜色/强度来自
     当前实体的第一条 planet class；
   - `entityPreview` 每帧 `advanceShaderTime`；换模型时 `clearAnimatables`。
6. `starAtmosphere.test.ts` 钉住分类、材质分支与 payload 接线。

## Alternatives considered

- **在 webview 里按 shader 名猜颜色**：否决。大气颜色是 class 数据，不是 shader 常量；猜测会在不同星球上出错。
- **只在 `.asset` 直接打开时按文件里的 `game_data`**：否决。star/atmosphere 的颜色不写在实体里。
- **把 planet class 解析放进 `cwtools-shared`**：本 PR 先放根仓库，因为 solar system 面板已经有一份自己的 class 扫描；等两边字段稳定后再收口。
- **一次性把 starSurface / atmosphere shell 也搬过来**：本 PR 只做 host payload。webview 的 `starSurface.ts` 与壳材质是下一步，避免 payload 与渲染同时改导致无法定位。

## Consequences

- 模型 payload 现在带得动 star/atmosphere 所需的 class 与 world 数据。
- 扫描按 search roots 缓存；planet/star class 文件变化时需要 `clearCelestialClassCache()`（下一步接入文件监听）。
- `PdxMeshStar` / `PdxMeshAtmosphere` 现在有可见的 star/aspect 路径；但 star 仍是 **legacy**
  `installStarMaterial`，没有使用 `starSurface.ts` 的三张 lava/stone 贴图与完整 `pdxStarInjection`。
  下一步才是把这套完整注入搬过来，并用实时预设更新已编译的 star 材质。
- atmosphere shell 目前是加色球壳，还没有 engine 的 `alpha = 1 + NdotL * 2.9` 与半球 discard；
  颜色/强度已正确，但边缘形状是近似。
- star 贴图走普通 webview URI；如果遇到 BC5/BC7，仍需单独补 DDS 解码。
