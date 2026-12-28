# 3D 预览器与共享 3D 运行时对齐原版着色器审计修复

- **日期**：2026-12-29
- **范围**：`client/webview/environmentTypes.ts`、`client/webview/skyboxEnvWorker.ts`、`client/webview/shaderAnimation.ts`、`client/webview/entityModelRuntime.ts`、`client/webview/solarSystem3D.ts`、`client/webview/shipDesignScene.ts`、`client/webview/pdxShaderInjections/{star,extraDimensional,extraDimensionalUpdated,reanimatedLeviathan,astralRift}.ts`、`client/test/unit/{skyboxDecode,extraDimensional}.test.ts`

## 发现并修复的问题

1. **天空盒 YCoCg 解码与 HSV 偏移偏差（`gfx/FX/sky.shader:104-125`）**
   - `ycocgToRgb` 补充可选第 4 参数 `scaleChannel`（`scale = b * (255/8) + 1`，偏置 `0.5 * 256/255`），并在 `skyboxEnvWorker.ts` 传入 `B` 通道。采样本地 `sky_rim.dds` 验证绝大多数像素 `B = 24`（`scale = 4`），修复前色度被放大约 4 倍。
   - `applyHsvShift` 的饱和度与明度从加法改为乘法缩放 `*(1 + shift)`，对齐 `sky.shader:125`。
2. **加色 / 半透明 / 全息 / 简单材质子网格隐身（`gfx/FX/pdxmesh.shader`）**
   - `classifyShader()` 细分 `'additive'`（`additive`/`hologram`）与 `'alphaBlend'`（`alphablend`/`flowalpha`/`pdxmeshsimple`/`portraitanimateuv`），并在 `entityModelRuntime.ts` 新增 `upgradeAdditiveOrAlphaMaterial()` 实际渲染它们；`shipDesignScene.ts` 仅跳过 `'invisible'` 网格。
3. **着色器兼容性与注入阶段修复**
   - `extraDimensionalUpdated.ts` 两处 `textureCubeLodEXT(..., 0.0)` 改为 `textureCube(...)`，解决 WebGL2 下编译失败。
   - `reanimatedLeviathan.ts` 伤害遮罩与消融边缘光逻辑从 `#include <opaque_fragment>` 移至 `#include <color_fragment>`（此前在输出完成后修改 `diffuseColor` 毫无效果），使用顶点传出的世界法线，且 `entityModelRuntime.ts` 不再把死亡动画时长 `dissolve_on_death` 误当当前伤害进度 `ShipVars.b`。
   - `extraDimensional.ts` 增加 `tangent` 零长度防护，避免缺少切线属性时 `normalize(0)` 导致 `NaN`。
4. **恒星、黑洞与显存生命周期**
   - `upgradeStarMaterial()` 接入 `worldgfx` 预设的 `stoneDiffuseUri`；`upgradeBlackHoleMaterial()` 接入 `atmosphere`（吸积盘光环色）与 `bloomFactor`。
   - 所有 1×1 fallback 贴图改为模块级懒加载单例；补齐材质升级取消时未释放克隆贴图的泄漏；在 `shaderAnimation.ts` 新增 `unregisterAnimatables()` / `hasAnimatables()` 与 `disposeEntityMaterial()`，统一在材质销毁时解绑。
5. **星系 3D 与舰船设计 3D 视图一致性**
   - `solarSystem3D.ts` 与 `shipDesignScene.ts` 补齐 `advanceShaderTime(dt)`（遵循 `prefers-reduced-motion`）、`environment.setSize(w, h)`、以及优先走 `environment.renderFrame(dt)` 使 `color_lut` 后处理生效。

## 刻意保留与未覆盖边界
- `pdxFlagColorLightingFragment` 按现有单测 `entityPreviewFlagColor.test.ts` 契约保持不变（`mix(vec3(1.0), pdxFlagColor, pdxFlagMask)` 作用于漫反射与高光）。原版 `pdxmesh_ship.fxh:198` 仅在 gamma 空间对漫反射基底色做 `lerp(vColor, vColor * (mask * primary), mask)`，后续如决定调整可同步更新该单测。
- 尚未在 VS Code 插件宿主与《群星》本体中做实机视觉对比。
