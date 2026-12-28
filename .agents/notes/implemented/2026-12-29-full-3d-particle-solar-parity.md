# 3D、粒子与星系预览器全面对齐补齐

- **日期**：2026-12-29
- **范围**：
  - 子模块 `cwtools-mcp`：`packages/cwtools-shared/src/editors/solarSystemParser.ts`、`packages/cwtools-shared/src/editors/shipDesign/shipDesignProtocol.ts`、`packages/cwtools-node/src/hosts/shipDesignResources.ts`
  - 主仓 `cwtools-vscode`：
    - `client/webview/environmentTypes.ts`、`client/extension/worldgfxPresets.ts`、`client/webview/skyboxEnvironment.ts`
    - `client/webview/pdxShaders.ts`、`client/webview/pdxAnimClip.ts`、`client/webview/entityModelRuntime.ts`
    - `client/webview/pdxShaderInjections/{astralRift,gravitySnare,shipEffects,planetEffects}.ts`
    - `client/webview/entityPreview.ts`、`client/webview/shipDesignScene.ts`
    - `client/webview/particleSimulation.ts`、`client/webview/particleRenderer.ts`、`client/webview/particlePreview.ts`
    - `client/shared/solarSystemSceneProtocol.ts`、`client/extension/solarSystemPanel.ts`、`client/webview/solarSystem3D.ts`、`client/webview/solarSystemPreview.ts`
    - `client/test/unit/entityPreviewFlagColor.test.ts`、`client/test/unit/engineParityExtensions.test.ts`

## 本次补齐内容

1. **修复星界裂隙与共享几何/着色器**
   - 修复 `astralRift.ts` 中 `uSparkleUVAnimationSpeed` / `uSparkleUvAnimationSpeed` 大小写不匹配导致闪光流动速度恒为 `0` 的缺陷；接入 `uv1`、`customTexture` 可选贴图与原版 `lerp(Color, Diffuse.rgb, Emissive)` 自发光插值。
   - `buildGeometry()` 上传 `uv1` / `uv2` 通道，对齐 `PDX_MESH_UV1`。
   - 新增 `gravitySnare.ts`（双 UV 流动护盾光晕、菲涅尔与距离淡出网格）、`shipEffects.ts`（双相位 Flowmap、战损遮罩/灼烧边缘、光学迷彩、Voronoi 自发光噪点、边缘光与帝国色自发光重染）、`planetEffects.ts`（气态/熔岩/云层柔边/行星大气散射与暗面城市灯、`WPO`/`HologramWPO` 顶点偏移、`Erosion`/`AlphaTest` 溶解镂空）。
   - `pdxFlagColorLightingFragment` 对齐原版 `pdxmesh_ship.fxh:197-198`，改为在 `#include <metalnessmap_fragment>` 后仅于 gamma 空间对漫反射基底色染色，不再压暗镜面高光，并同步更新 `entityPreviewFlagColor.test.ts`。
   - 所有新增着色器动画对象按 `ShaderAnimatable = { time: { value: number } }` 注册至全局时钟。

2. **统一泛光、曝光与实时阴影**
   - `worldgfxPresets.ts` 解析 `bright_threshold`、`bloom_width`、`bloom_scale`、`emissive_bloom_strength`、`hdr_min/max_adjustment`、`hdr_adjustment_speed`。
   - `skyboxEnvironment.ts` 导出 `computeWorldBloomParams()` 并在内置 `EffectComposer` 中按 `RenderPass → UnrealBloomPass → OutputPass → LutPass` 顺序启用泛光与 LUT，温和同步 `tonemap_middlegrey` 曝光；`particlePreview.ts` 切换环境时同步更新泛光参数。
   - `entityPreview.ts`、`shipDesignScene.ts`、`solarSystem3D.ts` 均启用 `PCFSoftShadowMap` 阴影贴图。

3. **舰船设计器 3D 动画**
   - 新增共享 `pdxAnimClip.ts`（`buildBoneNameMap` + `pdxAnimToClip`）；子模块 `shipDesignProtocol.ts` / `shipDesignResources.ts` 扩展可选 `animations` / `defaultState` / `gameData` 下发；`shipDesignScene.ts` 自动加载并播放默认/待机骨骼动画（遵守 `prefers-reduced-motion`）。

4. **粒子特效补齐**
   - `particleSimulation.ts` 对齐反编译 `EvaluateCurves`（`stellaris_4.6_source.cpp:8663721`）实现 `suffixes` 多曲线顺序求值、`Range.extras` 区间包络采样与 `turbulence` `division` 频谱缩放。
   - 注：扫描原版全部 `gfx/particles/*.asset` 确认 `slave_particles` 均为 `0`，4.6 反编译源码亦无独立运行分支，保留字段仅兼容序列化。
   - `particleSimulation.ts` / `particleRenderer.ts` 新增 8 点环形历史轨迹缓冲与 7 段连续三角带 Ribbon 拖尾（刚出生时退化为头尾段防止废线）。

5. **星系解析器与 3D 预览升级**
   - `solarSystemParser.ts` 支持无 `eval` 的 `@[ expr ]` 四则常量表达式、静态提取 `create_starbase`、`create_fleet` 与 `every_system_planet`/`random_system_planet`/`if`/`else_if`/`else`/`random_list` 分支提示（`effectHints`）。
   - `solarSystemPanel.ts` 同步打包巨构完成态与建造态实体、小行星带原型实体（`asteroid_01_entity` / `icy_asteroid_01_entity`）、实体默认/待机 `.anim`（≤ 2 条、≤ 2MB）与默认状态粒子事件（复用 `resolveNamedParticleResources`）。
   - `solarSystem3D.ts` / `solarSystemPreview.ts` 新增恒星中心 `PointLight`（`decay = 0`）与 `sunDirection`（形成行星昼夜面与夜间城市灯）、骨骼动画播放、默认状态挂点粒子（并发上限 24）、`place_entity_on_planet_plane = no` 垂直偏移引导线、巨构完成/建造阶段切换、真实比例模式下取消巨构/环境物体尺寸钳制、`count > 1` 额外实例克隆真实网格、小行星带优先实例化真实小行星几何、以及星基/初始舰队/四向超空间出入口参考箭标。

## 未覆盖与实机边界
- 尚未进入 VS Code Extension Host 与《群星》本体做实机视觉与性能联调；复杂运行期脚本分支（条件求值、随机权重采样、动态 `event_target`）仅作静态标注提示，未执行游戏脚本虚拟机。
- 舰船设计器暂未挂载推进器/炮口等挂点粒子特效（当前已补齐骨骼动画与 `gameData` 特殊着色器）；`particle_destruction` / `ship_trail` / `projectile` / `storm_forecast_mesh` 等战斗/星图非网格着色器及屏幕空间点光源/HDR 自动曝光适配不在静态预览器范围内。
