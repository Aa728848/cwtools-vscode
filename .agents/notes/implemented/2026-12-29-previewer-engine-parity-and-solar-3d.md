# 粒子特效与星系预览器对齐 4.6 源码及星系 3D 可视化

- **日期**：2026-12-29
- **范围**：`client/webview/curveEditor.ts`、`client/webview/particleSimulation.ts`、`client/webview/particleRenderer.ts`、`client/webview/particlePreview.ts`、`submodules/cwtools-mcp/packages/cwtools-shared/src/editors/solarSystemParser.ts`、`client/extension/solarSystemObjects.ts`、`client/shared/solarSystemSceneProtocol.ts`、`client/extension/solarSystemPanel.ts`、`client/webview/solarSystem3D.ts`、`client/webview/solarSystemPreview.ts`、`client/webview/solarSystemPreview.css`、`rollup.config.mjs`、`.config/tsconfig.webview-solar.json`

## 决策与实现

### 1. 粒子特效预览器（对齐 Stellaris 4.6 反编译源码与原版 `particle.shader`）
- **曲线采样与语义**：在 `curveEditor.ts` 新增 64 点镜像端点 Catmull-Rom 预采样 LUT（`sampleEngineCurve`），按 `t * 63` 反查线性插值并修正段上限为 `n - 1` 防止 `t = 1` 越界；`particleSimulation.ts` 严格实现 `ADD`/`MUL`/`ABS` 与 `repeat` 按 `end = start + duration` 取模。
- **六种力场与发射器**：`FRICTION_RESPONSE_SCALE` 调回 `1.0`；`point` 去除距离衰减；`vortex` 区分 `yaw == 0` 纯径向与非零旋涡；`spin` 补齐反编译源码中的 `R(-theta)` 径向速度消除项防止离心发散；`turbulence` 使用确定性 3 轴偏移梯度噪声场；支持 `local_force` 默认跟随发射器、`emitter_yaw`/`emitter_pitch` 旋转（同步更新 `particlePreview.ts` 线框辅助体）、脉冲状态机、初始累加器与同帧位置插值、递归 `childsystems` 及 `DEFAULT_MAX_AMOUNT = 100`。
- **混合模式与拖尾**：导出 `particleBlendConfig`，修复 `ParticlePreAlphaBlend*` 误用 `AdditiveBlending` 为 `CustomBlending(One, OneMinusSrcAlpha)`，对齐 `ParticleAlphaBlendTrail*` 为 `AdditiveBlending`，拖尾模式禁用精灵表交叉淡化。

### 2. 星系解析器与 3D 可视化预览
- **解析与公式对齐**：`solarSystemParser.ts` 补齐文件级 `@variable`、`count > 1` 逐实例轨道与角度累加、`subPlanets` 间 `change_orbit`（含范围值）、`innerRadius`/`outerRadius`/`warningRadius`（对齐 `00_defines.txt`：`150` / `+30` / `+100` / `600`），以及星系与天体 `init_effect` 中的 `spawn_megastructure`、`create_ambient_object`、`add_asteroid_belt`、`set_planet_entity`、`save_event_target_as`/`save_global_event_target_as`、`while = { count = N }` 与 `prev` 作用域。统一使用 4.6 极坐标公式 `(-cos, -sin)`（并同步修正 2D 画布的 `orbitalToWorld`、环世界采样与拖拽 `atan2(-dy, -dx)` 逆运算）。
- **巨构与环境物体资产加载**：新增 `solarSystemObjects.ts` 解析 `common/megastructures` 和 `common/ambient_objects`（mod 优先于原版、支持 `@var`、有界缓存）；`solarSystemPanel.ts` 复用 `buildEntityGraph`、`loadCelestialClasses`、`loadEnvironmentPresets` 和 `entityTextureIndex` 按需打包当前星系引用的 `.mesh`（单文件 ≤ 16MB、总计 ≤ 48MB、递归挂点 ≤ 4 层）及贴图 URI，并更新 `localResourceRoots` 与 CSP（`connect-src` / `worker-src blob:`）。
- **复用 3D 运行时**：新增 `solarSystem3D.ts`，复用 `entityModelRuntime.ts`、`pdxMeshParser.ts`、`skyboxEnvironment.ts` 与 `EnvironmentUi` 实现星系 3D 预览（默认 `3D`，可切换 `2D` 与保留完整拖拽编辑的 `编辑` 模式）；支持天空盒/星类光照匹配、真实 `.mesh` 天体/巨构/环境物体、小行星带 `InstancedMesh`、轨道与边界圈、2D 叠加标签、Raycaster 拾取联动右侧只读属性卡与跳源码、WebGL 不可用自动降级 2D、`prefers-reduced-motion` 及完整 `dispose()`。

## 保留与未覆盖边界
- 保留仓库原有 5 条未提交改动（`package.json`、`release/CHANGELOG.md`、`release/package.json`、`submodules/cwtools-mcp` 原指针、`2026-12-29-release-v3.13.1.md`）。
- 尚未在 VS Code Extension Host 与《群星》游戏本体中做实机视觉联调；建议实机重点核对：巨构 `entity_offset` 三维轴向与模型朝向、多巨构星系加载耗时、`worldgfx` 星类天空盒与 LUT 色彩、无模型巨构/环境物体的占位辨识度及 2D 编辑拖拽手感。
