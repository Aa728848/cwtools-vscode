# Changelog

## [3.16.1] - 2027-01-01

### GUI 预览器引擎对齐 / GUI Preview Engine Parity

- **[修复] GUI 预览器与离线截图对齐 Stellaris 4.6 引擎逐行覆写、按钮精灵尺寸与遮罩渲染（Align GUI preview and visual capture with Stellaris 4.6 overwrite order, sprite SetSize, and masking_texture）**：
  - 共享解析器改用引擎 `CReader` 逐行后写覆盖先写语义，对齐 `CResolutionCondition::ReadMember`：`if_resolution` / `if_scaled_resolution` 后方出现的同名普通属性会真实反盖条件块覆写，并在悬浮提示中标出被覆写属性。
  - 对齐 `CButtonStandard` 与 `CGraphicalObject::SetSize` 真实行为：普通 `spriteType`、`frameAnimatedSpriteType` 与 `portraitType` 在按钮中不再被 `size` 强行拉伸，仅可调尺寸精灵类型（`corneredTileSpriteType`、`textSpriteType`、`pieChartType`、`progressbartype`）或纯文本按钮响应显式 `size`。
  - 独立保留并渲染 `masking_texture`（覆盖单帧、多帧、九宫格精灵与 `portraitType` 模拟立绘底板），按原版 `00_portraits_main.txt` 提供 `portraitType` 默认渲染目标尺寸；修复视觉证据截屏未先按当前屏幕分辨率解析控件的问题，并同步支持遮罩合成与垂直多帧切分。
  - English: [Fix] Aligned the shared GUI parser with Stellaris 4.6 `CReader` last-write-wins and `CResolutionCondition::ReadMember` sequential overwrite order so plain properties written after `if_resolution` / `if_scaled_resolution` shadow earlier conditional overrides (with tooltip indicators). Matched `CButtonStandard` and `CGraphicalObject::SetSize` so plain `spriteType`, `frameAnimatedSpriteType`, and `portraitType` controls stay at single-frame sprite dimensions instead of stretching to button `size`, while resizable sprite types and text-only buttons honor explicit sizes. Separated and rendered `masking_texture` across single-frame, multi-frame, nine-slice, and `portraitType` preview surfaces (with vanilla `00_portraits_main.txt` default portrait dimensions), and fixed visual capture to resolve active screen resolution rules before rendering masks and vertical frame strips.

### CWT 规则修复 / CWT Rule Fixes

- **[修复] 补齐外交事件 `picture_event_data.background` 规则字段（Allow `picture_event_data.background` sprite field for diplomatic events）**：
  - 对照 4.6.2 源码在 `events.cwt` 的 `alias[picture_event_data]` 中补齐 `background = <sprite>`，消除合法外交事件背景写法的未知字段误报并保留精灵引用校验与补全。
  - English: [Fix] Added `background = <sprite>` to `alias[picture_event_data]` in `events.cwt` based on 4.6.2 source behavior, eliminating false unknown-field diagnostics on diplomatic events while preserving sprite validation and completion.

### 配套包版本 / Companion Packages

- **[维护] 同步发布 GUI 解析与知识库修复配套包（Release companion npm packages for the GUI parser and knowledge fixes）**：
  - 按依赖顺序发布 `cwtools-shared 0.11.1`、`cwtools-node 0.5.2`、`cwtools-mcp 0.8.1` 与 `dsh-cwtools 0.7.1`；扩展发布清单锁定 `cwtools-shared 0.11.1` 和 `cwtools-node 0.5.2`。
  - English: [Maintenance] Released `cwtools-shared 0.11.1`, `cwtools-node 0.5.2`, `cwtools-mcp 0.8.1`, and `dsh-cwtools 0.7.1` in dependency order; the extension release manifest pins `cwtools-shared 0.11.1` and `cwtools-node 0.5.2`.

## [3.16.0] - 2026-12-31

### Particle 与 Model 3D 资产 / Particle & Model 3D Assets

- **[特性] 补全 Particle 与 Model 资产源级解析及本地 MCP 查询（Complete Particle and Model source parsing and local MCP queries）**：
  - `cwtools-shared` 补齐 Particle 递归 `childsystem` 字段与动画曲线成对/递增诊断；新增 `pdxparticle` 别名解析与共享 Mesh/Anim 二进制解析器。MCP 新增只读、无 LSP 依赖的 `query_particle_asset` 与 `query_model_asset`，并新增 `.animsm` 结构解析。
  - 扩展的 Entity Preview 改走共享二进制解析，新增 Particle 与 Model 资产编辑技能；MCP 内置技能从 6 项增至 7 项。原版 4.6.2 的 3064/3064 `.mesh`、2766/2766 `.anim`、101/101 `.animsm` 及递归 1091/1091 Particle `.asset` 均通过结构解析。
  - English: [Feature] Completed Particle and Model source-level parsing. The shared package now diagnoses malformed Particle curves, resolves `pdxparticle` aliases, and owns the Mesh/Anim binary parser. MCP adds local read-only `query_particle_asset` and `query_model_asset` tools plus `.animsm` structure parsing. The extension Entity Preview reuses the shared binary parser, and the bundled Skill set grows from six to seven. All 3064 `.mesh`, 2766 `.anim`, 101 `.animsm`, and 1091 recursive Particle `.asset` files in vanilla 4.6.2 parse structurally.

- **[修复] 修正 Particle 规则与自动资产诊断（Correct Particle rules and automatic asset diagnostics）**：
  - 同步 4.6.2 规则，为递归 `childsystem` 补齐 `mass`、`rotation_speed_yaw`，并把 `animation.curve` 最少数值数从 4 修正为 2；共享解析器对奇数曲线点与不递增时间戳给出告警，且在真实原版语料上无误报。
  - English: [Fix] Synced 4.6.2 Particle rules for recursive `childsystem` fields and allowed two-value curves; shared curve diagnostics report odd values and non-increasing timestamps with no false positives on vanilla data.

### Shader 4.6.2 语义与工具 / Shader 4.6.2 Semantics & Tools

- **[特性] 以 4.6.2 引擎源码校准 Shader 前端、ABI 信任边界与 MCP 查询（Align Shader frontend, ABI trust, and MCP queries with 4.6.2 source）**：
  - Shader 状态与 Sampler 约束改由 CWT 单一维护，新增合法值诊断与补全；修复同一行多个标量属性被合并的问题。自动 ABI 库存不再被当成已确认的引擎入口。
  - MCP Shader 查询扩展到全部运行时声明类别，并新增随包分发的 Shader 编辑技能；同步 4.6.2 原版 Shader 回归基线与文档。
  - English: [Feature] Moved Shader state/Sampler constraints to a single CWT source with diagnostics and completion, fixed whitespace-separated scalar properties on one line, and stopped treating automatic ABI inventory as confirmed engine calls. Expanded Shader MCP query categories, bundled a Shader editing Skill, and refreshed the 4.6.2 vanilla regression baseline and documentation.

### 配套包版本 / Companion Packages

- **[维护] 发布粒子与模型查询所需的配套包（Release MCP, DSH, and library packages for the new asset tools）**：
  - 按依赖顺序发布 `cwtools-shared 0.11.0`、`cwtools-node 0.5.1`、`cwtools-mcp 0.8.0` 与 `dsh-cwtools 0.7.0`；扩展发布清单锁定 `cwtools-shared 0.11.0` 和 `cwtools-node 0.5.1`。
  - English: [Maintenance] Released `cwtools-shared 0.11.0`, `cwtools-node 0.5.1`, `cwtools-mcp 0.8.0`, and `dsh-cwtools 0.7.0` in dependency order; the extension release manifest pins `cwtools-shared 0.11.0` and `cwtools-node 0.5.1`.

## [3.15.0] - 2026-12-31

### Interface 知识与编辑 / Interface Knowledge & Editing

- **[特性] 重建 Interface 知识并加入源证据工作流（Rebuild Interface knowledge with source-grounded editing workflow）**：
  - 将旧的 Wiki 快照替换为带 Stellaris 4.6 反编译、4.6.2 原版语料与仓库解析器证据的结构化知识，明确验证状态和静态预览边界；新增内置 `stellaris-interface-editing` 技能，MCP 现携带 4 项技能。
  - `gui_draft` 扩展为可受控修改并删除白名单标量属性（字体、格式、文本、sprite 引用、frame、缩放、透明度和裁剪等），继续使用核心事务的 AST 复验、诊断和哈希保护。
  - English: [Feature] Replaced the old Wiki snapshot with structured entries grounded in Stellaris 4.6 decompilation, local 4.6.2 Interface files, and repository parser/preview implementation, including verification status and known static-preview boundaries. Added the bundled `stellaris-interface-editing` skill, bringing the MCP skill set to four. Extended `gui_draft` with validated scalar-property add/set/delete support (text, font, format, sprite references, frame, scale, alpha, clipping, and related whitelisted fields) inside the existing AST revalidation, diagnostics, and hashed transaction flow.

### 3D 与 2D 预览 / 3D and 2D Previews

- **[特性] 实体预览可隐藏世界坐标轴（Hide world axes in entity preview）**：
  - 实体预览工具栏新增默认勾选的三色世界坐标轴开关，仅影响坐标轴辅助对象，网格与定位器/变换手柄保持独立。
  - English: [Feature] Added a default-on world-axes toggle to the entity preview toolbar; it only hides the RGB axis helper and leaves grids, locators, and transform handles independent.

- **[修复] 星系预览对齐 4.6.2 游戏比例、默认尺寸与巨构变换（Align solar-system preview scale, default sizes, and megastructure transforms）**：
  - 默认缩放改为严格游戏比例；旧版保存的默认 `readable` 状态一次性迁移，用户仍可手动切换到可读比例。行星类缺省/随机尺寸使用其 `planet_size` 范围中点，显式尺寸不变；巨构位置保留 `entity_offset` 的 X/Y 平面分量，默认朝向改由未叠加图形偏移的巨构坐标计算。
  - 同步复核行星/恒星尺寸、环境物体与巨构偏移、随机朝向等源码行为；星系 2D/3D 预览共享这些解析与缩放结果。
  - English: [Fix] Made strict game scale the default solar-system preview mode with a one-time state migration; explicit readably-scaled choices remain available. Used the midpoint of planet-class `planet_size` ranges for omitted/random sizes while preserving explicit sizes. Restored both planar `entity_offset` components for megastructure placement and derived default facing from the megastructure's own coordinates rather than the graphically offset position, after revalidating planet/star sizes, environmental objects, and random orientations against the engine source.

### MCP 工具面、结果语义与技能 / MCP Tool Surface, Result Semantics & Skills

- **[重构] 精简 MCP 工具并用单一入口覆盖同源查询（Consolidate the MCP tool surface around task-level entry points）**：
  - 六个游戏定义查询合并为 `query_game_definitions(kind=...)`，精灵/声音候选合并为 `find_asset_candidates(kind=...)`；摘要、派发和版本说明已统一。工具总数从 62 降至 46，写入/初始化工具缩减为 5 个，`typed_pdx_write`、`candidate_transaction`、媒体转换/部署及诊断忽略项写入不再作为 Agent 工具暴露；草稿事务保留为 GUI、舰船和静态星系编辑器的内部机制并改用所属草稿工具授权。
  - English: [Refactor] Merged the six game-definition queries into `query_game_definitions(kind=...)` and sprite/sound candidate search into `find_asset_candidates(kind=...)`; unified schemas, dispatch, and guidance. The exposed surface dropped from 62 to 46 tools, with five write/initialization tools remaining. Removed `typed_pdx_write`, `candidate_transaction`, media conversion/deployment tools, and diagnostic-ignore mutation from the Agent surface. Draft transactions now remain internal to the GUI, ship, and static-galaxy editors and authorize through the owning draft tool.

- **[修复] 不再把查询失败伪装成空结果（Stop reporting failed lookups as empty success）**：
  - 索引和本地化查询、符号回退、`verify_pdx_identifier`、`document_symbols`、IDE 工具及忽略诊断审计现在传播底层失败或 `inconclusive`，避免将服务不可用误判为对象不存在。
  - English: [Fix] Workspace/localisation index queries, symbol fallbacks, `verify_pdx_identifier`, `document_symbols`, IDE tools, and ignored-diagnostic audits now propagate backend failures or `inconclusive` state instead of turning an unavailable service into evidence of absence.

- **[修复] 对齐 4.6.2 技能与实体资产解析（Align 4.6.2 skills and entity-asset parsing）**：
  - 索敌技能与工具描述更新至经 4.6.2 原版和反编译复核的基线；界面编辑技能移除已下线的通用事务写入指引；修正索敌技能引用不存在的工具注册表路径。实体资产解析器现在完整跳过 `identifier { ... }` 形式的值（如 `ship_color = hsv { ... }`），恢复 4.6.2 原版三个文件中的 170 个实体并添加回归测试。
  - English: [Fix] Updated targeting guidance and tool metadata to a baseline rechecked against 4.6.2 scripts and decompilation; removed retired transaction-write guidance from interface editing and corrected stale registry references. The entity asset parser now skips complete identifier-prefixed values such as `ship_color = hsv { ... }`, restoring 170 entities from three 4.6.2 vanilla files with regression coverage.

- **[维护] 规则审计区分原版与启用 Mod 的脚本文档（Separate mod-contributed script documentation from vanilla rule drift）**：
  - 规则报告只把在原版 `common/` 或 `events/` 中实际定义或引用的 modifier 计为原版新增，其余列入 `unverified`；刷新 GUI 审计基线至 4.6.2。
  - English: [Maintenance] The rules report now counts only modifiers defined or referenced in vanilla `common/` or `events/` as vanilla additions and lists the rest as `unverified`; refreshed the GUI audit baseline to 4.6.2.

### 配套包版本 / Companion Packages

- **[维护] 发布配套 npm 包与 DSH 工作台插件（Release companion npm packages and the DSH workbench plugin）**：
  - 按依赖顺序发布 `cwtools-shared 0.10.0`、`cwtools-node 0.5.0`、`cwtools-mcp 0.7.0`，并发布依赖它们的 `dsh-cwtools 0.6.0`；扩展 `release/package.json` 与锁文件锁定 `cwtools-shared 0.10.0` 和 `cwtools-node 0.5.0`。
  - English: [Maintenance] Released `cwtools-shared 0.10.0`, `cwtools-node 0.5.0`, and `cwtools-mcp 0.7.0` in dependency order, followed by `dsh-cwtools 0.6.0`. The extension release manifest and lockfile pin `cwtools-shared 0.10.0` and `cwtools-node 0.5.0`.
## [3.14.8] - 2026-12-29

### 3D 星系预览修复 / 3D Solar System Preview Fixes

- **[修复] 修复骨骼动画查找、粒子挂点、`scripted_scale` 缩放与星基/空实体定位（Fix skeletal animation lookup, particle bone attachments, `scripted_scale`, and empty-entity/starbase placement）**：
  - `solarSystemPanel` 修复动画两步查表（`state.animation` -> `meshDef.animations[id]` -> `graph.animations[type]`）并支持按 `.mesh` 同目录、`*_{animName}.anim` 约定与根目录依次解析 `.anim` 文件。
  - `solarSystem3D` 修复粒子骨骼挂点、`scripted_scale` 缩放与空实体/星基定位，修正球体包围半径 `√3` 偏差及可读模式下巨构平面高度，并移除星基与舰队占位标记。
  - English: [Fix] Fixed two-step animation lookup (`state.animation` -> `meshDef.animations[id]` -> `graph.animations[type]`) and `.anim` path resolution in `solarSystemPanel` (checking `.mesh` dir, `*_{animName}.anim`, and search roots). Fixed particle bone attachments, `scripted_scale` scaling, empty-entity/starbase placement, the `√3` sphere bounding-radius bias, readable-mode megastructure plane height, and removed starbase and fleet placeholder markers in `solarSystem3D`.

### GUI 预览与解析器对齐 / GUI Preview & Parser Parity

- **[修复] 对齐《群星》4.6 的 GUI 布局、边距、分辨率规则与坐标计算（Align GUI layout, margins, resolution rules, and coordinates with Stellaris 4.6）**：
  - `cwtools-shared`（`guiParser` / `guiPreview`）新增百分比位置解析、`margin` / `borderSize` 支持以及 `if_resolution` / `if_scaled_resolution` 分辨率条件覆写规则；扩展端 `guiPreviewLoader`、`guiLayout`、`guiPreview`、`guiVisuals` 与样式同步对齐 4.6 布局与坐标行为。
  - English: [Fix] Added percentage position parsing, `margin`/`borderSize` support, and `if_resolution`/`if_scaled_resolution` override rules in `cwtools-shared` (`guiParser` / `guiPreview`), and aligned `guiPreviewLoader`, `guiLayout`, `guiPreview`, `guiVisuals`, and preview styling with Stellaris 4.6 layout and coordinate rules.

### 规则库修补（4.6.2）/ Stellaris 4.6.2 Rule Fixes

- **[修复] 修补政体触发条件、效果/枚举规则与文档日志（Patch government trigger rules, effects/enums, cardinalities, and documentation logs）**：
  - 同步 `cwtools-stellaris-config`（`8dd22b9`）：补全 `governments.cwt` 的 `show_if_met`、`show_if_trigger_false`、`show_trigger_if_true`、`country_trigger` 与 `ship_categories`，修复 `traits` / `preferred_planet_class` / `graphical_culture` 目标类型错误及重复行；`effects.cwt` / `triggers.cwt` / `enums.cwt` 补齐 `create_ideology` 派系作用域、`transfer_pop_amount` 三选一 `keep_automodding`、`set_saved_date` 间谍网旗标分支、`has_carrier_flag` 通用旗标枚举引用及缺失枚举值（`ideology`、`GROWTH_CAT_SPECIES_MOD`、`waystation_pact`、`affected_by_nexus_storm`、`affected_by_shroud_storm`、`cultural_envoy_convert_in_progress`）。
  - 放宽 `buildings.cwt` 的 `can_demolish` 条件块写法，以及 `scripted_action`、思潮 `country_modifier.custom_tooltip`、科技替换分支 `prereqfor_desc.custom` 和间谍网策略 `operations` 的数量上限；标注已移除的 `common/trade_conversions` 为 legacy；同步 `trigger_docs.log` 并清理 `modifiers.log` 中 9 个 4.6.2 已移除旧修正。
  - English: [Fix] Synced `cwtools-stellaris-config` (`8dd22b9`): added `show_if_met`, `show_if_trigger_false`, `show_trigger_if_true`, `country_trigger`, and `ship_categories` to `governments.cwt` and fixed wrong target types and duplicate lines; updated `create_ideology` faction scope, `transfer_pop_amount` `keep_automodding` enum (`none`/`habitability_only`/`all`), `set_saved_date` spynetwork flag branch, `has_carrier_flag` enum lookup, and missing enum entries; allowed trigger-block `can_demolish` and multiple `scripted_action`, ethic `country_modifier.custom_tooltip`, `technology_swap` `prereqfor_desc.custom`, and `ai_espionage` `operations` entries; marked removed `common/trade_conversions` as legacy; updated `trigger_docs.log` and pruned 9 removed modifiers from `modifiers.log`.

### 配套包版本 / Companion Packages

- **[维护] 独立发布修复版配套 npm 包（Release companion npm patch versions）**：
  - 按依赖顺序发布 `cwtools-shared 0.9.6`、`cwtools-node 0.4.10` 与 `cwtools-mcp 0.6.11`（包含 GUI 百分比位置、边距与分辨率规则解析修复）；扩展 `release/package.json` 与 `release/package-lock.json` 锁定 `cwtools-shared 0.9.6` 与 `cwtools-node 0.4.10`。
  - English: [Maintenance] Released `cwtools-shared 0.9.6`, `cwtools-node 0.4.10`, and `cwtools-mcp 0.6.11` in dependency order; extension runtime dependencies now pin `cwtools-shared 0.9.6` and `cwtools-node 0.4.10`.

## [3.14.7] - 2026-12-29

### 3D 星系、宇宙风暴与模型粒子修复 / 3D Solar System, Cosmic Storms & Particle Fixes

- **[修复] 对齐星球/恒星核心包围球与原版大气背面衰减着色器（Align planet/star core bounds and vanilla BackSide Fresnel atmosphere）**：
  - `solarSystem3D` 在构建 3D 场景时跳过 `Collision` / `shadow` / `invisible` 隐藏子网格，并新增 `computeCoreBoundingRadius`（归一化时排除大气外罩），彻底解决恒星因日冕壳缩水近一半、普通行星与小行星因碰撞盒缩水约 32% 的问题；可读比例模式保留恒星种类与气态巨行星的相对体量层次，严格比例模式同步修正选中环与标签锚点高度。
  - `entityModelRuntime` 将 `PdxMeshAtmosphere` / `PdxMeshAtmosphereStar` 重写为原版 `THREE.BackSide` + 加色混合 + 不写深度的幂次衰减着色器，消除实心硬边黄圈与行星白圈过曝；并消除 `planetFx` / `wpo` 材质下 `map`/`normalMap` 为 `undefined` 的控制台警告。
  - `solarSystemParser` 与 `solarSystem3D` 补齐环世界分段 `set_planet_entity` 实体覆写透传。
  - English: [Fix] Skipped `Collision`/`shadow`/`invisible` submeshes in `solarSystem3D` and added `computeCoreBoundingRadius` (excluding atmosphere shells) so stars and planets are no longer scaled down by hidden collision boxes or corona shells, while preserving relative star/gas-giant hierarchy in readable mode. Rewrote `PdxMeshAtmosphere` and `PdxMeshAtmosphereStar` to match vanilla `BackSide` additive power-law falloff (removing solid yellow/white rings), removed undefined texture-map warnings, and forwarded ring-world segment `set_planet_entity` overrides.

- **[修复] 放宽大型巨构/风暴体积上限并补齐建造平台与大小写兜底（Raise mesh size caps and add construction-platform & case-insensitive fallbacks）**：
  - `solarSystemPanel` 将单模型上限由 `16 MB` 提升至 `64 MB`、单星系总上限由 `48 MB` 提升至 `128 MB`，覆盖星系抑制器（~42.8 MB）、巨型星基（~33.2 MB）、漂泊者星基（~28.5 MB）、黑洞设施（~28.4 MB）与太阳风暴（~34.2 MB）；超限时记录日志便于排查。
  - 新增 `resolvePrefixedEntityName` 为 `construction_platform_entity` 等省略建筑风格前缀的建造实体按文化前缀兜底查找；扩展端与前端均补充忽略大小写实体查表。
  - English: [Fix] Raised `MAX_SINGLE_MESH_BYTES` from `16 MB` to `64 MB` and `MAX_SYSTEM_MESH_BYTES` from `48 MB` to `128 MB` with truncation logging so large megastructures and cosmic storms render real meshes instead of placeholders. Added `resolvePrefixedEntityName` for unprefixed construction entities (such as `construction_platform_entity`) and case-insensitive entity lookups on both host and webview.

- **[修复] 修复宇宙风暴 `PdxMeshWPO` / `AnimateUV` 着色器与子挂点粒子丢失（Fix cosmic storm WPO/AnimateUV shaders and attached child particles）**：
  - 共享解析器 `entityAssetParser` 补解析 `game_data` 的 `shader_type`、`wpo_animation_*` 及实体顶层 `erosion_in` / `erosion_out`，并经由 `solarSystemSceneProtocol` 与 `solarSystemPanel` 全链路透传。
  - 修复 `PdxMeshWPO` 误走不透明材质及 `MeshBasicMaterial` 下 `objectNormal` / `normal` 编译错误（改用原版加色透明不写深度并按宏兼容法线，温和钳制无 `WPOMask` 时的偏移振幅）；为 `PdxMeshAlphaAdditiveAnimateUV` 补齐 UV 滚动动画、水波纹与 `bloom_factor` 支持。
  - `solarSystemPanel` 递归收集并透传 `attachData` 子挂点的默认粒子与动画（如星门传送门特效），放宽单实体（`6 → 16`）、单星系（`10 → 32`）与并发（`24 → 64`）粒子上限；宇宙风暴等星系级环境物体在可读比例模式下不再被强行压成半径 `26`，纯粒子无网格风暴改按发射半径估算选中环与标签高度。
  - English: [Fix] Parsed `shader_type`, `wpo_animation_*`, `erosion_in`, and `erosion_out` in `entityAssetParser` and wired them end-to-end. Fixed `PdxMeshWPO` blending (additive transparent, no depth write) and `MeshBasicMaterial` normal compilation (clamping unmasked displacement amplitude), and added UV scroll, ripple, and `bloom_factor` support for `PdxMeshAlphaAdditiveAnimateUV`. Forwarded and collected `attachData` particle events and animations, raised particle limits (`16` per entity, `32` per system, `64` active), stopped clamping system-scale storm entities to radius `26`, and estimated bounds for particle-only storm entities.

### 配套包版本 / Companion Packages

- **[维护] 独立发布修复版配套 npm 包（Release companion npm patch versions）**：
  - 按依赖顺序发布 `cwtools-shared 0.9.5`、`cwtools-node 0.4.9` 与 `cwtools-mcp 0.6.10`（包含 `entityAssetParser` WPO/溶解字段与 `solarSystemParser` 环世界分段 `entity` 覆写解析）；扩展 `release/package.json` 与 `release/package-lock.json` 锁定 `cwtools-shared 0.9.5` 与 `cwtools-node 0.4.9`。
  - English: [Maintenance] Released `cwtools-shared 0.9.5`, `cwtools-node 0.4.9`, and `cwtools-mcp 0.6.10` in dependency order; extension runtime dependencies now pin `cwtools-shared 0.9.5` and `cwtools-node 0.4.9`.

## [3.14.6] - 2026-12-29

### 3D 星系、粒子与着色器修复 / 3D Solar System, Particle & Shader Fixes

- **[修复] 修复 3D 星系预览灰屏、粒子渲染崩溃与着色器数值异常（Fix 3D solar system grey-screen, particle rendering crash, and shader numerical guards）**：
  - 在后处理管线 `RenderPass` 与 `UnrealBloomPass` 之间新增 `SanitizeHdrShader` 消毒 NaN/负数/Inf/超限像素并强制 `alpha = 1.0`；`LutGradeShader` 同步改为 GLSL 1.00 兼容的 2D 条带 LUT、通道消毒并强制输出不透明 alpha，避免 D3D11 合成器因 NaN/透明像素透出底色灰屏。
  - 为 `star`、`planetEffects`、`blackHole`、`extraDimensional` 等着色器补齐 `pow(max(..., 1e-6))`、零法线保护与 `customProgramCacheKey`；`entityModelRuntime` 补充有限值校验与非共享贴图释放；`skyboxEnvironment` 在加载天空盒期间保留深空底色。
  - 拆分 `particleRenderer` 的 QUAD（10 属性）与 TRAIL（14 属性）顶点布局，消除粒子无法运行问题，并对 `blendSrc`/`blendDst`/`blendEquation` 做非空守卫；修复 `particleSimulation` 在 `dt = 0` 时的阻尼除零问题；`solarSystem3D` 改用 `THREE.PCFShadowMap` 并为后处理帧渲染补充直出回退保护。
  - English: [Fix] Added `SanitizeHdrShader` between `RenderPass` and `UnrealBloomPass` to sanitize NaN/negative/Inf values and force `alpha = 1.0`, updated `LutGradeShader` to a GLSL 1.00-compatible 2D strip LUT with channel sanitization and opaque alpha, and prevented D3D11 grey-screen compositing. Guarded `pow(max(..., 1e-6))`, zero-length view normals, `star` program cache keys, non-finite material uniforms, and `dt = 0` drag division. Split `particleRenderer` QUAD/TRAIL vertex attributes, guarded undefined blend fields, switched to `THREE.PCFShadowMap`, and added direct-render fallback around post-processing.

- **[修复] 对齐 4.6 源码修复模型尺寸、环世界、巨构与环境物体解析渲染（Align model scaling, ring worlds, megastructures, and ambient objects with Stellaris 4.6）**：
  - 补解析行星类 `fixed_entity_scale`、`asteroid`、`star`、`ringworld` 字段；天体缩放严格按 4.6 三分支公式（固定缩放 / 小行星 / 普通星体及卫星 `0.7` 系数）计算。
  - 关闭「可读比例」时，将恒星、行星、卫星、环世界、巨构与环境物体统一按原版 `1 / 10`（`1 / SYSTEM_SPACE_SCALE_MULT`）缩放放入星系坐标并还原小行星平面高度差；开启「可读比例」时在正确基准上做温和封顶。
  - 修复环世界在负角度（如堕落帝国首段 `-30`）与大跨度缺口段（如 `130`）下的塌陷/重叠，改为按真实 `30°` 弧宽居中排布并增加半径浮点容差；环世界识别统一改用词法解析结果并剥离 `#` 注释，防止注释误判；补充环世界分段实体打包与空根实体保留逻辑。
  - 巨构解析移除不存在的顶层 `scale`、`entity_offset` 仅读 `{ x y }`，补齐 `plane_offset`、`scale_offset`、`scales_with_planet`、`rotate_to_center`、`construction_scale`、`build_type`（兼容旧 `build_outside_gravity_well`）与 `random_pos` 按 `build_type` 的三段确定性分布，并修正 `entity_offset` 不再错误旋转、检视器同步展示新字段。
  - 修正环境物体 `entity_face_object` / `base_angle_towards` 漏减 `90°` 导致的偏移方向错误，兼容原版 `ambient_object = { name = "..." }` 包裹语法，移除定义中不存在的 `scale` 字段，并接入 `use_3d_location`、`entity_scale_to_size` 与未指定目标时的随机水平旋转。
  - English: [Fix] Added `fixed_entity_scale`, `asteroid`, `star`, and `ringworld` parsing to `planetClasses` and implemented the three-branch Stellaris 4.6 entity-scale formula (including `MOON_SCALE = 0.7`). Strict scale mode (`readableScale = false`) now scales all real models by `1 / SYSTEM_SPACE_SCALE_MULT` (`0.1`) and reflects the asteroid plane offset. Fixed negative/gapped ring-world segment angles, stripped comments before ring-world detection, and retained empty root entities with attachments/particles. Removed non-existent definition `scale` fields, parsed megastructure `entity_offset { x y }`, `plane_offset`, `scale_offset`, `scales_with_planet`, `rotate_to_center`, `construction_scale`, `build_type`, and `random_pos` distributions, stopped rotating `entity_offset`, and implemented ambient object `ambient_object = { name = ... }`, `entity_face_object` (`-90°`), `use_3d_location`, `entity_scale_to_size`, and default random yaw.

### 语言服务与编码 / LSP & Encoding

- **[修复] 修复 Windows 百分号编码盘符 URI 解析错误（Fix Windows percent-encoded drive-letter URI handling in LSP）**：
  - 在 `Ser.fs` 新增 `normalizeFileUriText` 并在 `Program.fs` 全部入口统一调用，仅将 Windows `file:///` / `file://localhost/` 盘符后的 `%3A`/`%3a` 还原为 `:`，同时保留路径中 `%23`、`%25`、`%3F` 等合法编码，避免被误解析为双盘符或截断；补充 `JsonRpcProtocol.Tests.fsx` 回归用例。
  - English: [Fix] Added `normalizeFileUriText` in `Ser.fs` and applied it across `Program.fs` URI entry points so Windows encoded drive colons (`%3A`/`%3a`) normalize to `:` while preserving `%23`, `%25`, and `%3F` in file paths, with regression tests in `JsonRpcProtocol.Tests.fsx`.

### 配套包版本 / Companion Packages

- **[维护] 独立发布修复版配套 npm 包（Release companion npm patch versions）**：
  - 按依赖顺序发布 `cwtools-shared 0.9.4`、`cwtools-node 0.4.8` 与 `cwtools-mcp 0.6.9`（包含 4.6 环世界角度、巨构 `random_pos` 分布及环境物体朝向 `-90°` 修复）；扩展 `release/package.json` 与 `release/package-lock.json` 锁定 `cwtools-shared 0.9.4` 与 `cwtools-node 0.4.8`。
  - English: [Maintenance] Released `cwtools-shared 0.9.4`, `cwtools-node 0.4.8`, and `cwtools-mcp 0.6.9` in dependency order; extension runtime dependencies now pin `cwtools-shared 0.9.4` and `cwtools-node 0.4.8`.

## [3.14.0] - 2026-12-29

### 3D、粒子与星系预览 / 3D, Particle & Solar System Previews

- **[特性] 新增 3D 星系预览并全面对齐 4.6 引擎渲染管线（Add 3D solar system view and align 3D/particle/solar previews with Stellaris 4.6）**：
  - 新增 `solarSystem3D` 交互式 3D 星系视图（支持巨构、环境物体、星基、舰队、轨道与星球真实位置预览），补充曲线编辑器与 3D 场景协议。
  - 对齐 4.6 引擎的天空盒 YCoCg/HSV 解码、additive/alphaBlend 着色器、WebGL2 兼容、泛光、丝带拖尾、舰船骨骼/关键帧动画（`pdxAnimClip`），补齐星体/星灵裂隙/重力陷阱/星舰特效着色器注入与粒子模拟算法。
  - English: [Feature] Added an interactive 3D solar system preview (megastructures, ambient objects, starbases, fleets, orbits, and planets) with a curve editor, and aligned skybox YCoCg/HSV decoding, additive/alphaBlend shaders, WebGL2 compatibility, bloom, ribbon trails, ship animation clips, and particle simulation with Stellaris 4.6.

### GUI、GFX 与解析器对齐 / GUI, GFX & Parser Parity

- **[修复] 对齐 `interface/*.gfx`、GUI 布局预览与核心解析器（Align interface `.gfx`, GUI preview, and core parsers with Stellaris 4.6）**：
  - 修复 `interface/*.gfx` 与模型 `.gfx` 解析、九宫格切片、滚动条/饼图布局、克隆链及 GUI 预览渲染。
  - 对齐 `planetClasses`（支持 `hsv/rgb` 颜色块与 `@[expr]` 数学表达式）、`solarSystemObjects`、`targetWeightPanel`、`techTreePanel` 等解析与展示逻辑，并通过 `cwtools-mcp` 同步核心解析器、闪避上限与 DDS/TGA 解码修复。
  - English: [Fix] Fixed interface/model `.gfx` parsing, nine-slice rendering, scrollbars/piecharts, clone chains, and GUI preview layout; aligned `planetClasses`, `solarSystemObjects`, `targetWeightPanel`, `techTreePanel`, targeting evasion caps, and DDS/TGA decoding with Stellaris 4.6.

### 语言服务、编码与规则 / LSP, Encoding, Rules & Hover Performance

- **[修复] 修复 LSP URI 编码、JSON 错误转义、列 0 查找与内联模板展开（Fix LSP URI encoding, JSON escaping, col-0 lookup, and open inline templates）**：
  - 修复 `DocumentStore`、`LanguageServer`、`Ser`、`Tokenizer`、`InlineScriptExpansion` 及 `CWTools` 编码处理问题。
  - 修复全局失效（`GlobalUnknown`）被动态展开队列抢收导致新增实体/粒子后 `CW240` 长期不消的问题，并恢复项目知识库在 `stale`/`missing` 时的全量重建（避免长期卡在 `unavailable`）。
  - English: [Fix] Fixed LSP URI encoding, JSON error escaping, col-0 symbol lookup, open inline script template expansion, and `CWTools` encoding handling; routed `GlobalUnknown` invalidations to the full rule drain so `CW240` clears promptly, and recovered stale/missing project knowledge via full rebuild.
- **[修复] 补全 4.6/4.6.2 `override_modes.cwt` 与修正规则及性能悬停提示（Update 4.6/4.6.2 `override_modes.cwt`, rules, and hover performance tips）**：
  - `override_modes.cwt` 条目由 164 补齐至 207（`UNKNOWN` 从 41 降至 2）：修正 `governments/authorities`、`species_classes`、`economic_plans` 为 `MERGE`，更新 `diplomacy_economy` 并标注已移除旧目录，补齐 43 个缺失的 4.6.2 目录。
  - 修正 `scope_changes.cwt` 中 `count_bypass_in_system`、`any_bypass_in_system`、`*_system_planet_colony`、`count_system_ship_colony` 的目标作用域及重复项；去重并补齐 `localisation.cwt` 与 `scopes.cwt` 中的确认项。
  - 对照 4.6 源码修正性能悬停提示矛盾：`has_relation_flag` 改为 `o(n)`、`num_fleets` 改为 `o(1)`，并修正 `is_at_war_with`、`exists`、`used_naval_capacity_percent`、`opinion` / `their_opinion` / `opinion_level`、`is_criminal_syndicate`、`is_exhibit_active` 与 7 条 `o(n^2)` 效果的说明文本。
  - English: [Fix] Expanded `override_modes.cwt` from 164 to 207 entries (`UNKNOWN` 41 -> 2), fixed `governments/authorities`, `species_classes`, and `economic_plans` to `MERGE`, replaced legacy `diplomatic_economy` with `diplomacy_economy`, fixed bypass/colony push scopes and duplicates in `scope_changes.cwt`, `localisation.cwt`, and `scopes.cwt`, and corrected hover engine-cost ratings/descriptions (`has_relation_flag` -> `o(n)`, `num_fleets` -> `o(1)`, plus consistent descriptions for `is_at_war_with`, `exists`, opinion/naval-capacity triggers, and `o(n^2)` effects).

### 配套包版本 / Companion Packages

- **[维护] 独立发布配套 npm 包（Release companion npm patch versions）**：
  - 按依赖顺序发布 `cwtools-shared 0.9.3`、`cwtools-node 0.4.7` 与 `cwtools-mcp 0.6.8`（包含 4.6 解析器、瞄准权重、闪避上限与 DDS/TGA 解码修复，以及此前 `0.9.2`/`0.4.6`/`0.6.7` 的知识库回退全量重建与动态技能说明）；扩展 `release/package.json` 锁定 `cwtools-shared 0.9.3` 与 `cwtools-node 0.4.7`。
  - English: [Maintenance] Released `cwtools-shared 0.9.3`, `cwtools-node 0.4.7`, and `cwtools-mcp 0.6.8` in dependency order; extension runtime dependencies pin `cwtools-shared 0.9.3` and `cwtools-node 0.4.7`.

## [3.13.0] - 2026-12-28

### 脚本验证与错误提示 / Script Validation & Diagnostics

- **[特性] 新增引号参数求值错误检测 `CW294` 与模板冗余引号提示 `CW295`（Add `CW294` quoted evaluation errors and `CW295` redundant template parameter quotes hint）**：
  - 基于 Stellaris 4.6 反编译源码核实引号词法与解析行为：`"@[ ... ]"`（`log` 除外）、非文本字段的 `"@var"` / `"@$PARAM$"`、`@var = "123"` 以及 `script_value` 管道内 `value:fn|ARG|"val"|`（含裸写被双引号截断与外层引号内转义 `\"` 两种写法）均会破坏求值或保留字面量引号，现统一报 `CW294`（Error）。
  - 在 `common/inline_scripts/`、`common/scripted_effects/`、`common/scripted_triggers/`、`common/script_values/` 模板内，对非文本/非可空字段的纯 `"$PARAM$"` 给出 `CW295`（Information）提示，引导仅在含空格、空字符串或字面量 `@` 文本时保留引号。
  - English: [Feature] Verified against Stellaris 4.6 decompilation, `CW294` (Error) now flags `"@[ ... ]"` (except `log`), non-text `"@var"` / `"@$PARAM$"`, `@var = "123"`, and quoted inner values inside `script_value` pipe syntax (`value:fn|ARG|"val"|`, both unquoted split tokens and escaped outer-quoted strings). `CW295` (Information) hints on pure `"$PARAM$"` on non-text/non-nullable fields inside template folders.
- **[特性] 新增脚本递归深度与循环依赖检测 `CW296`（Add `CW296` scripted recursion depth and cycle validation）**：
  - 基于 Stellaris 4.6 初始化源码核实各机制硬上限：`scripted_effect` **5 层**、`scripted_trigger` **10 层**、`script_value` **10 层**，本地化 `$KEY$` **98 层**（已同步补充至 `CW259` 说明）；`inline_script` 本身无硬编码深度上限且不占初始化预算。
  - `CW296`（Error）在展开 `inline_script` 后的语法树上检查三类脚本的嵌套超限与循环依赖（检测 `scripted_effect` 时跳过条件子块以避免同名触发器误连）。
  - English: [Feature] Verified against Stellaris 4.6 `PostInit` implementations, `CW296` (Error) enforces recursion limits of 5 for `scripted_effect`, 10 for `scripted_trigger`, and 10 for `script_value`, and reports direct/indirect recursive cycles across expanded ASTs (`inline_script` has no hardcoded engine depth cap and does not consume `PostInit` depth). Localisation `$KEY$` recursion limit (98) is documented under `CW259`.

### 文档与领域技能 / Documentation & Skills

- **[优化] 同步诊断中文文案、双语手册、领域技能与 MCP 内置技能快照（Sync Chinese diagnostic hints, docs, domain skills, and MCP skill snapshots）**：
  - 补齐 `CW294`–`CW296` 的简体中文诊断提示与单元测试，并在 `docs/diagnostic-codes.md`、`stellaris-inline-script-templating`、`stellaris-parameter-patterns`、`stellaris-expression-patterns` 及 `cwtools-mcp` 技能快照中同步 4.6 引号矩阵、各机制递归上限和 `inline_script` 替换注意事项（同时修正旧文档将 `inline_script` 误标为 5 层硬上限的表述）。
  - English: [Optimization] Added Simplified Chinese hints and unit tests for `CW294`–`CW296`, updated `docs/diagnostic-codes.md`, the three Stellaris domain skills, and `cwtools-mcp` bundled skill snapshots with the verified 4.6 quote matrix and recursion limits.

## [3.12.1] - 2026-12-28

### 舰船设计预览器 / Ship Design Preview

- **[修复] 修复带 `inline_script` 的直接声明武器导致后续武器图标丢失（Fix missing weapon icons after keyed templates using inline_script）**：
  - `cwtools-shared` 目录加载器现在优先按块起始行号配对 `inline_script` 武器模板，避免像直接写 `key` 同时又调用 `inline_script` 的导弹/武器导致紧随其后的模板序号错位并被当成重复定义忽略。
  - English: [Fix] `cwtools-shared` now pairs `inline_script` weapon templates by block start line, preventing keyed templates that also invoke `inline_script` from shifting subsequent inline entries and dropping weapons/icons as false duplicates.
- **[修复] 修复超长槽位网格把分段标题折到左侧并支持吸顶与角标防裁切（Keep section captions pinned above tall slot grids）**：
  - 纵向分段容器显式禁止换行，分段标题改为吸顶固定在各自网格正上方，并适当增加网格内边距与顶部工具条留白，防止圆形槽位角标被裁边或顶边压到右上角按钮。
  - English: [Fix] Enforced `flex-wrap: nowrap` on vertical section strips so long slot grids never wrap their caption sideways, pinned captions sticky at the top, and added padding around corner badges and below the viewport toolbar.
- **[优化] 多槽位自适应向两侧展开并新增「组件位」显隐开关（Adaptive multi-column slot grids and slot visibility toggle）**：
  - 少槽位（≤25 个，含辅助槽）维持 5 列不变；超多槽位按分段数与可用宽度自适应扩展至 6–12 列，充分利用两侧视口空间并显著缩短纵向滚动。
  - 3D 视口右上角工具条（「重置视角」「定位点」旁）新增同款风格的「组件位」开关，支持一键隐藏/显示所有槽位与右侧必需部件栏并持久化状态。
  - English: [Optimization] Kept compact sections (≤25 slots, including utilities) at 5 columns while widening dense sections to 6–12 columns based on section count and viewport width. Added a matching `Slots` toggle in the viewport toolbar to hide/show slot overlays and the required-components rail persistently.

### 语言服务与内联脚本预览 / Language Server & Inline Script Previews

- **[修复] 编辑改完整后立即刷新诊断并自动恢复 MCP `stale` 状态（Publish fixed diagnostics immediately and recover stale MCP queries）**：
  - 增量提交完成后、基于新模型重验前重新采样失效凭证，防止本次 `lint` 误丢弃自己刚算出的最新诊断（如已修复的旧错误不清空）。
  - MCP 查询 `get_diagnostics` 遇到 `stale` / `pending` 且服务端空闲时，按单文件 3 秒冷却异步触发只读缓存重验，避免无人编辑的文件长期卡在 `stale`。
  - English: [Fix] Refreshed the invalidation admission right before validating against a newly committed model so a lint pass no longer discards its own up-to-date result. MCP diagnostic queries on `stale`/`pending` files now asynchronously queue a read-only cached revalidation (3s per-file cooldown) when the server is idle.
- **[修复] 多级 `inline_script` 命令与悬停预览支持递归展开（Expand nested inline_script calls in both preview command and hover）**：
  - 命令展开预览新增注释、引号与花括号感知的回退扫描器，解决第 1 级参数（如空引号 `""`）展开出空右值导致解析失败并静默跳过后续层级的问题。
  - 鼠标悬停预览同步接入递归展开（带深度、调用次数与输出长度上限保护）。
  - English: [Fix] Added a comment/quote/brace-aware fallback scanner in `InlineScriptExpansion` so empty-RHS expansions (e.g. `""` arguments) no longer silently halt nested expansion. Hover previews now recursively expand nested `inline_script` calls within bounded depth, call, and length limits.

### 配套包版本 / Companion Packages

- **[维护] 独立发布修复版配套包（Release companion npm patch versions）**：
  - 按依赖顺序独立发布 `cwtools-shared 0.9.1`、`cwtools-node 0.4.5`、`cwtools-mcp 0.6.6`；扩展 `release/package.json` 与锁文件同步锁定至 `cwtools-shared 0.9.1` 与 `cwtools-node 0.4.5`。
  - English: [Maintenance] Released `cwtools-shared 0.9.1`, `cwtools-node 0.4.5`, and `cwtools-mcp 0.6.6` in dependency order; extension runtime dependencies now pin `cwtools-shared 0.9.1` and `cwtools-node 0.4.5`.

## [3.12.0] - 2026-12-26

### 脚本诊断与刷新 / Script Diagnostics & Refresh

- **[特性] 新增 CW292，校验不受支持目录的顶层 `inline_script`（Add CW292 validation for top-level inline_script directories）**：
  - 依据群星 4.6 加载器源码，对 15 个不支持在根作用域展开 `inline_script` 的目录报告 Error，避免游戏把模板调用当作无法加载的实体；定义块内部以及受支持目录中的顶层展开保持合法。
  - English: [Feature] Added an Error for 15 directories whose Stellaris 4.6 root-scope loader does not expand `inline_script`, preventing template calls from being read as invalid definitions. Nested uses inside definition blocks and top-level expansion in supported directories remain valid.
- **[特性] 新增 CW293，禁止纯字符串列表内部直接写 `inline_script`（Add CW293 for inline_script inside string-list fields）**：
  - 覆盖 `convert_to`、`building_sets`、`upgrades`、`prerequisites`、`zone_slots`、`size_restriction`、`class_restriction`、`tags`、`ai_tags`、`point_defence_targets`，同时检查业务文件和 `common/inline_scripts/` 模板自身；在列表外层整块输出字段仍然合法。
  - English: [Feature] Added CW293 for direct `inline_script` calls inside `convert_to`, `building_sets`, `upgrades`, `prerequisites`, `zone_slots`, `size_restriction`, `class_restriction`, `tags`, `ai_tags`, and `point_defence_targets`. The check covers business files and inline-script templates; replacing the whole field from its parent definition remains valid.

### 内联算术与编辑器预览 / Inline Arithmetic & Editor Previews

- **[修复] 对齐群星 4.6 的内联算术求值（Align inline arithmetic evaluation with Stellaris 4.6）**：
  - 宏展开、悬停计算与行内提示现在共用同一 F# 求值器，GUI 与舰船索敌计算共用同一 TypeScript 求值规则；补齐 `%`、嵌套绝对值、空白和数字负号前缀支持，并按引擎边界拒绝除零、非法字符、未配对表达式、前置一元正号及 `^` 等写法，不再静默跳过或误算。
  - 局部文件脚本变量现在正确覆盖全局变量；无法安全求值时保持无结果，不新增误报诊断。
  - English: [Fix] Macro expansion, hover evaluation, and inlay hints now share one F# evaluator, while GUI and ship-targeting calculations share one TypeScript implementation. Added modulus, nested absolute values, whitespace, and signed numeric literals, and rejected divide/modulo by zero, invalid characters, unpaired expressions, leading unary plus, and `^` according to engine boundaries instead of silently skipping or mis-evaluating them. Local scripted variables now correctly override globals; unsupported inputs stay unevaluated without new false-positive diagnostics.

### 开发文档与配套发布 / Documentation & Companion Releases

- **[维护] 同步技能文档与独立包版本（Sync skill guidance and companion package versions）**：
  - 更新 `inline_script` 模板化、参数传参、表达式三项技能正文并刷新 MCP 内置快照；独立发布 `cwtools-shared 0.9.0`、`cwtools-node 0.4.4`、`cwtools-mcp 0.6.5` 和 `dsh-cwtools 0.5.1`，扩展运行时依赖同步锁定到新的共享包与 Node 包。
  - English: [Maintenance] Updated the inline-script templating, parameter-pattern, and expression skills and refreshed the bundled MCP snapshot. Independently released `cwtools-shared 0.9.0`, `cwtools-node 0.4.4`, `cwtools-mcp 0.6.5`, and `dsh-cwtools 0.5.1`; extension runtime dependencies now pin the new shared and Node packages.

## [3.11.1] - 2026-12-26

### 脚本诊断与刷新 / Script Diagnostics & Refresh

- **[修复] 顶层 `inline_script` 模板变更后刷新调用方类型并合并重复 `CW274`（Refresh caller types for top-level inline_script templates and coalesce duplicate CW274 diagnostics）**：
  - 修改或删除 `inline_script` 模板后，受影响调用方现在会重新准备并提交脚本类型，并继续刷新依赖这些定义的跨文件引用方；由类型派生的动态修正符同步更新，写锁繁忙时回退到后续类型刷新，避免丢失更新。
  - 顶层模板展开出的实体定义、引用查询与跳转现在归属到实际调用文件；多个调用方共享同一模板行产生的重复 `CW274` 合并为一条，并保留全部关联位置。
  - English: [Fix] Editing or deleting an `inline_script` template now re-prepares and commits scripted types for affected callers, then refreshes cross-file type referrers and type-derived dynamic modifiers; if the writer lock is busy, the update falls back to a later type refresh instead of being lost. Definitions, reference lookups, and navigation for expanded top-level definitions now belong to the actual caller files, and duplicate `CW274` markers from callers sharing a template line are coalesced while retaining every related location.

### 配套 MCP / Companion MCP

- **[特性] 独立 MCP 包内置三项 Stellaris 编写技能并按需加载（Bundle three Stellaris authoring skills in the standalone MCP package for on-demand loading）**：
  - 独立发布的 `cwtools-mcp 0.6.4` 内置 `stellaris-inline-script-templating`、`stellaris-parameter-patterns`、`stellaris-expression-patterns`。支持 MCP Resources 的 Agent 可通过 `cwtools://skills/catalog` 发现，再按需读取对应的 `cwtools://skills/<name>`，不依赖当前工作区，也不受 CWTools 项目支持状态限制；同名工作区或用户技能会覆盖内置版本。
  - 该包独立维护和发布，不随扩展 VSIX 打包；扩展内同步提供生成快照的同步与漂移检查脚本。
  - English: [Feature] The standalone `cwtools-mcp 0.6.4` release bundles `stellaris-inline-script-templating`, `stellaris-parameter-patterns`, and `stellaris-expression-patterns`. Agents that support MCP Resources can discover them through `cwtools://skills/catalog` and read a relevant `cwtools://skills/<name>` body on demand, independent of the workspace and even when CWTools is disabled for that directory; same-name workspace or user skills override the bundled copy. The package is released independently and is not included in the VSIX; this repository includes the snapshot sync and drift-check tooling.

### 开发文档与 Agent 技能 / Documentation & Agent Skills

- **[维护] 校正 inline_script 与参数/表达式技能文档（Correct inline_script, parameter, and expression skill guidance）**：
  - 明确引号内参数、修正块内和深层子块内的 `inline_script` 调用在引擎中合法，将无引号拼接与较浅嵌套定位为风格偏好而非红线；补充 mod 标识前缀、通用化命名、保留旧薄壳接口、中文参数注释与 `@[...]` 公式特例校验规范。
  - English: [Maintenance] Clarified that quoted parameters and `inline_script` calls inside modifier blocks or deeper sub-blocks are valid in the engine, treating unquoted concatenation and shallower nesting as style preferences rather than hard errors. Added guidance for mod prefixes, generalized names, preserving legacy thin wrapper APIs, aligned Chinese parameter comments, and preserving irregular values when extracting `@[...]` formulas.

## [3.11.0] - 2026-12-26

### 诊断导航与事件排错 / Diagnostic Navigation & Event Troubleshooting

- **[特性] 看错误时直接定位当前文件并支持悬停快捷跳转（Locate active file in error views and jump from diagnostic hovers）**：
  - 打开「检查概览」时复用只读视图，自动将当前文件置顶并滚动定位；新增「查看当前文件错误」与「跳转到当前文件」命令，检查概览及导出的 `errors.csv` 中所有文件、行列和关联位置均支持点击跳转。
  - 鼠标悬停在红线或黄线报错上时，悬停提示直接列出关联根因跳转链接，并在底部提供当前文件错误统计及一键查看当前文件全部错误/在检查概览中定位当前文件的快捷入口。
  - English: [Feature] Opening Inspection Overview now reuses a read-only view that pins and scrolls to the active file automatically. Added View Current File Diagnostics and Jump to Current File commands, and made file headings, line/column entries, related locations, and exported `errors.csv` rows clickable. Hovering over error or warning squiggles now lists deduplicated jump links to related root causes along with current-file counts and quick links to open current-file diagnostics or locate the file in Inspection Overview.

- **[特性] 精确定位事件文件爆裂根因并关联“缺失事件”报错（Pinpoint broken event root causes and link them from missing-event diagnostics）**：
  - 启动加载、后台全量扫描与编辑校验统一分析事件文件语法与结构断链：修复转义引号导致括号错乱，新增未闭合双引号、事件块未闭合吞并后续事件（含缩进错位子块定位与括号意外配平场景）、以及多余 `}` 提前截断事件的精准诊断与中文说明。
  - 其他文件因事件文件解析或结构损坏而报“缺失事件”时，报错信息直接指出损坏的事件文件与出错行，并通过「相关信息」一键跳转到出错根因行和原事件声明位置。
  - English: [Feature] Startup loading, background full validation, and single-file linting now share unified event-file syntax and structure diagnostics: fixed escaped-quote handling in brace scanning, added unclosed-string detection, unclosed event blocks swallowing subsequent events (with indentation mismatch pinpoint and balanced-brace cases), and premature event closes caused by extra `}` braces, with localized Chinese guidance. Missing-event diagnostics referencing an event declared in a broken event file or namespace now identify the failing file and line inline and attach clickable Related Information links to the root cause and original declaration.

## [3.10.2] - 2026-12-26

### 内存与性能 / Memory & Performance

- **[修复] 长时间编辑时内存不再持续上涨（Stop memory from growing during long editing sessions）**：
  - 修复每次全量刷新都会叠加一份旧索引的问题，大型模组每次约泄漏 600 MB。
  - 不再常驻保存未配置语言的本地化条目；停止操作约 30 秒后会自动归还编辑期间占用的内存。
  - English: [Fix] Full refreshes no longer stack another copy of the previous index, which leaked about 600 MB each time in large mods. Localisation entries of languages that are not configured are no longer kept in memory, and memory used while editing is returned after about 30 seconds of inactivity.

- **[修复] 脚本效果大量互相调用的模组现在可以正常加载（Load mods whose scripted effects call each other heavily）**：
  - 修复展开脚本效果时枚举所有调用路径、导致加载长时间不结束且内存暴涨的问题。实测一个此前数分钟仍未加载完的大型模组，现在约 20 秒可用。
  - English: [Fix] Expanding scripted effects no longer enumerates every call path, which could keep a workspace loading for minutes while memory climbed. A large mod that previously did not finish loading within minutes is now ready in about 20 seconds.

- **[优化] 降低编辑期间的 CPU 尖峰与补全延迟（Reduce CPU spikes and completion latency while editing）**：
  - 后台重新校验不再反复检查未变化的文档，也不再处理贴图、音效等无需校验的文件；某一批校验失败时不再无限重试。
  - English: [Optimization] Background revalidation no longer rechecks unchanged documents over and over, skips files that have nothing to validate such as textures and sounds, and stops retrying a failing batch endlessly.

### 脚本诊断与刷新 / Script Diagnostics & Refresh

- **[修复] 编辑脚本效果或触发器后保留已保存事件目标的作用域（Keep saved event target scopes after editing scripted effects or triggers）**：
  - 此前编辑后，`event_target:` 的精确作用域会丢失，直到下次全量刷新才恢复，期间会漏报 `CW247` 等作用域错误。现在编辑后的诊断与全量刷新一致，因此可能立即看到以前延迟出现的报错。
  - English: [Fix] Exact `event_target:` scopes were lost after such an edit until the next full refresh, hiding scope errors such as `CW247` in the meantime. Diagnostics after an edit now match a full refresh, so errors that used to appear late may show up immediately.

- **[修复] Windows 上同一文件的诊断不再重复，已改名或删除的脚本效果不再残留（No duplicate diagnostics on Windows and no leftover scripted definitions）**：
  - English: [Fix] Background revalidation no longer publishes a second copy of a file's diagnostics on Windows, and renamed or deleted scripted effects and triggers no longer linger until the workspace is reloaded.

## [3.10.1] - 2026-12-26

### 脚本诊断与刷新 / Script Diagnostics & Refresh

- **[修复] 多层嵌套 `inline_script` 不再丢失 `CW274` 底层报错信息（Preserve underlying error messages in nested `inline_script` `CW274` diagnostics）**：
  - 修复 `RuleValidationService` 在多层嵌套 `inline_script` 展开报错时直接将内层错误 `relatedErrors` 覆写为 `"Related source"` 并把外层 `CW274` 填充为内层通用提示的问题。现在每一层都会保留既有 `relatedErrors` 并透传底层真实子错误位置与消息（去重），使悬停提示能定位真正错误，并让客户端 `ignoredKeys` 白名单在任意嵌套层级下继续生效。
  - English: [Fix] Fixed `RuleValidationService` overwriting inner `relatedErrors` with `"Related source"` and filling outer `CW274` markers with generic inner marker messages when nested `inline_script` expansions fail. Every layer now preserves existing `relatedErrors` and forwards underlying error locations and messages (deduplicated), so hover details stay actionable and client-side `ignoredKeys` matching works across arbitrary nesting depths.

- **[修复] 删除 `inline_script` 文件后刷新调用方并清理 `ErrorCache` 残留（Refresh callers and clean `ErrorCache` when deleting `inline_script` files）**：
  - 在 `FileChangeType.Deleted` 增量提交成功后，对被删除的 `inline_script` 补齐 `PrepareInlineScriptCallers` / `CommitInlineScriptCallers` 刷新（写锁繁忙时回退 `needsTypeRefresh`），立即调用 `game.CleanupCache` 清理已删源文件的跨文件错误残留，并在直接 caller 为空时触发一次现存 `CW274` 载体文件的重验。
  - English: [Fix] After an incremental `FileChangeType.Deleted` commit, deleted `inline_script` files now run `PrepareInlineScriptCallers` / `CommitInlineScriptCallers` (falling back to `needsTypeRefresh` if the writer lock is busy), invoke `game.CleanupCache` immediately to purge stale cross-file entries from `ErrorCache`, and revalidate existing `CW274` carrier files once when no direct callers remain.

- **[修复] 后台全量验证主循环补齐 `diagnosticInvalidation.Complete`（Mark background full validation files complete in `diagnosticInvalidation`）**：
  - 修复全量后台验证主循环发布诊断后丢弃 `admission` 未调用 `Complete` 的问题，并复用单次 `backgroundAdmissionIfCurrent` 读取避免竞态，防止验证完成后诊断状态长期停留在 `stale` / `pendingFiles`。
  - English: [Fix] Fixed the full background validation main loop dropping the admission returned by `backgroundAdmissionIfCurrent` without calling `diagnosticInvalidation.Complete`, reusing the single admission lookup to avoid races and preventing workspace diagnostics from remaining stuck in `stale` / `pendingFiles` after validation finishes.

## [3.10.0] - 2026-12-26

### 舰船设计工作台 / Ship Design Workbench

- **[特性] 从 `inline_script` 模板解析武器标签与炮塔实体（Resolve weapon tags and turret entities from `inline_script` templates）**：
  - 舰船设计目录现在会递归收集 `inline_script` 模板顶层 `tags = { ... }`（含参数 `$param$` 展开、深度限制与循环环检测，未解析占位符不会混入标签），与组件显式 `tags` 大小写不敏感去重合并；`weaponType` 优先选取 `weapon_type_energy` / `weapon_type_kinetic` / `weapon_type_explosive`，否则取首个其他 `weapon_type_*`。
  - 区段模板炮塔实体查找在 `weaponType` 未命中时，现在会按组件 `tags` 顺序回退匹配，使仅声明自定义 `weapon_type_*` 标签的 `inline_script` 武器也能正确显示炮塔实体模型。
  - English: [Feature] The ship design catalog now recursively collects top-level `tags = { ... }` from `inline_script` templates (expanding `$param$` placeholders with recursion-depth and cycle guards, excluding unresolved placeholders) and merges them case-insensitively with explicit component tags. `weaponType` prefers `weapon_type_energy`, `weapon_type_kinetic`, or `weapon_type_explosive`, falling back to the first other `weapon_type_*`. Turret entity lookup now falls back across component `tags` in order when `weaponType` misses, so inline weapons using custom `weapon_type_*` tags resolve their turret meshes.

### 开发文档与 Agent 技能 / Documentation & Agent Skills

- **[维护] 精简 `AGENTS.md` 并新增三项 Stellaris 开发技能（Streamline `AGENTS.md` and add three Stellaris authoring skills）**：
  - 按渐进披露精简根目录 `AGENTS.md` 索引结构，不改变运行时行为。
  - 新增 `stellaris-inline-script-templating`、`stellaris-parameter-patterns`、`stellaris-expression-patterns` 三项 `.agents/skills/` 技能文档，沉淀 `inline_script` 模板化与 `sub/` 分层规范、跨机制参数用法（含 `$P|default$` / `[[P]...]` 边界、管道传参、安全作用域 `?=` 及 `.yml` UTF-8 with BOM 铁律）与脚本表达式实战模式；上述开发文档不改变扩展 VSIX 运行时依赖。
  - English: [Maintenance] Streamlined root `AGENTS.md` with progressive disclosure without changing runtime behavior. Added three `.agents/skills/` authoring skills—`stellaris-inline-script-templating`, `stellaris-parameter-patterns`, and `stellaris-expression-patterns`—capturing inline-script templating and `sub/` layering rules, cross-mechanism parameter patterns (including `$P|default$` / `[[P]...]` boundaries, piped script values, optional scopes `?=`, and UTF-8 with BOM for `.yml`), and script expression idioms.

## [3.9.2] - 2026-12-22

### 实体与模型预览 / Entity & Model Previews

- **[修复] 跨目录解析舰船 mesh 内嵌材质贴图（Resolve embedded mesh textures across model folders）**：
  - Entity Preview 现在会为 `gfx/models` 下的贴图建立跨目录文件名索引。仅保存裸文件名的内嵌漫反射、法线与高光贴图可以加载其他模型目录中的文件，例如 `Impellor` 船体可从兄弟目录 `Compellor/sourceimages` 取得主体材质，无需修改或复制模组资源。
  - 模型自身目录的贴图与较高优先级搜索根优先，同名项采用稳定排序选择，不会覆盖本地光圈贴图，也不会让原版根反向遮蔽 Mod 贴图。
  - English: [Fix] Entity Preview now indexes bare texture filenames across `gfx/models`, allowing mesh-embedded diffuse, normal, and specular references to load textures kept in another model folder. For example, Impellor now finds its hull materials under the sibling `Compellor/sourceimages` tree without editing or copying mod files. Mesh-local textures and higher-priority search roots take precedence, with deterministic resolution for same-name files.

### 舰船设计工作台 / Ship Design Workbench

- **[修复] 大型设计不再因默认装配队列容量丢失部件（Stop dropping components beyond 256 in large ship designs）**：
  - 舰船设计预览在异步网格资源乱序到达时，装配队列的默认容量现在随当前视图的计划节点数增长，并至少保留 256 个位置。包含超过 256 个组件的设计不会再把等待父节点的合法资源判定为队列已满并丢弃，所有部件都能完成挂载；调用方显式指定的容量限制保持不变。
  - English: [Fix] The ship design preview's asynchronous assembly queue now defaults to at least 256 slots or the number of nodes in the current view, whichever is larger. Large designs with more than 256 components no longer treat valid out-of-order assets waiting for an ancestor as overflow and drop them, so every component can attach. Explicit capacity limits supplied by callers are unchanged.

### 开发与配套工具 / Development & Companion Tooling

- **[维护] 固定 Stellaris Blender 资产流水线与 DSH 原生插件版本（Pin the Stellaris Blender asset pipeline and DSH native plugin revisions）**：
  - 仓库新增独立的 `stellaris-blender-pipeline` 子模块并固定到 `pdxflow 0.3.3`，用于模型与贴图检验、材质重建、原生导出和暂存验收；它是配套开发工具，不随扩展 VSIX 打包。
  - 随仓库跟踪的 DSH 原生插件子模块更新到 `dsh-cwtools 0.5.0`，跟进 DSH 0.3.0-rc.4；本项仅同步子模块指针，不改变 VS Code 扩展的运行时依赖。
  - English: [Maintenance] Added the independent `stellaris-blender-pipeline` submodule pinned to `pdxflow 0.3.3` for model and texture qualification, material rebuilding, native export, and staging checks; it is companion development tooling and is not bundled into the extension VSIX. Updated the tracked DSH native plugin submodule to `dsh-cwtools 0.5.0` for DSH 0.3.0-rc.4 compatibility; this only advances submodule pointers and does not change the VS Code extension's runtime dependencies.

## [3.9.1] - 2026-12-19

### 脚本诊断与稳定性 / Script Diagnostics & Stability

- **[修复] 图形文化 fallback 链成环时启动验证内存失控（Prevent unbounded memory growth when graphical culture fallbacks contain cycles）**：
  - 修复 Section、Component、Megastructure 图形资源验证对循环 fallback 的无限展开。遇到自身回退或多文化回环时只遍历每个唯一 fallback 一次，无环定义保持原有解析顺序；受影响的模组可正常完成启动验证，不再持续增长内存或卡在最后一个进度。
  - English: [Fix] Section, component, and megastructure graphics validation now handles cyclic graphical-culture fallback chains. Self-referential or multi-culture loops are traversed once per distinct fallback instead of expanding indefinitely, while acyclic definitions keep their original resolution order, so affected mods complete startup validation without unbounded memory growth or stalling at the final progress step.

- **[修复] 不再将脚本值调用中的动态参数名占位符误报为 CW999（Stop reporting unresolved script value parameter placeholders as CW999）**：
  - 当脚本值调用的参数名是外层 `scripted_effect` / `scripted_trigger` 占位符（如 `$percent_type$`）时，不再将其当作未知字面参数名；字面拼错的参数名、畸形占位符和缺值诊断仍会报告。
  - English: [Fix] A placeholder used as a script value call's parameter name, such as `$percent_type$` forwarded from the enclosing scripted effect or trigger, is no longer compared as an unknown literal parameter. Misspelled literal parameter names, malformed placeholders, and missing values are still reported.

## [3.9.0] - 2026-12-16

### 舰船顶部图标表 / Ship Top-Icon Sheets

- **[特性] 舰船顶部图标表支持 section 模板 inline_script（Ship icon sheets read inline_script section templates）**：
  - 从模型生成舰船顶部图标表时，`common/section_templates` 中的 `inline_script = { script = ... }` 现在会按调用点实参展开，正确读取模板生成的 `key`、`ship_size`、`fits_on_slot`、`entity` 与 `compatible_with_all_ship_sizes` 字段；支持参数替换、嵌套脚本与递归保护，直属字段优先，缺失模板只告警并继续读取其余字段。
  - English: [Feature] Generate Ship Icon Sheet from Models now expands `inline_script` calls in section templates with their call-site arguments and reads the generated `key`, `ship_size`, `fits_on_slot`, `entity`, and `compatible_with_all_ship_sizes` fields. Supports parameter substitution, nested scripts, direct-field precedence, and recursion limits; missing templates warn without discarding other fields.

### 内联脚本预览 / Inline Script Preview

- **[特性] inline_script 悬停与整文件展开预览（Inline script hover and whole-file expanded preview）**：
  - 悬停 `inline_script` 引用时，预览中的 `$name$`、`$tag$`、`$type$` 等占位符会按当前调用实参替换，未知参数保持原样。新增编辑器标题栏/右键菜单的 **预览当前文件的 inline_script 展开结果** 按钮，可在只读 `cwtools://inline-expanded` 文档中查看整文件的递归展开结果，保留缩进，缺失模板、循环引用及超限只给警告。
  - English: [Feature] Hovering an `inline_script` reference now shows its template with the enclosing call's parameter values substituted, leaving unknown placeholders intact. A new **Preview Inline Scripts Expanded (This File)** editor-title/context-menu button opens a read-only `cwtools://inline-expanded` document with the entire file recursively expanded and indentation preserved; missing or cyclic templates and limit overflows only produce warnings.

## [3.8.0] - 2026-12-14

### 静态银河编辑器 / Static Galaxy Editor

- **地图边界**：默认显示 X、Y 轴 ±500 的参考框，可通过“边界”开关隐藏。“适应全部”同时保留框外的星系和星云，不会裁剪自定义坐标。
  - English: **Map borders** show the ±500 X/Y guide by default. Toggle it with **Borders**. **Fit all** includes systems and nebulas outside the guide without clamping custom coordinates.
- **多选移动**：编辑模式下按住 Shift 单击星系可加入或移出选区。拖动任一选中星系即可整组平移，最多同时移动 200 颗星系。
  - English: **Group movement** lets you Shift-click systems in Edit mode to add or remove them. Drag any selected system to move up to 200 systems together.
- **连续喷涂**：短按生成一颗，按住左键持续生成，快速拖动时沿路径补点。每笔最多 200 颗，整笔喷涂或整组移动均可一步撤销。
  - English: **Continuous spray** places one system on a quick click, keeps spraying while held, and fills gaps during fast drags. Each stroke is capped at 200 systems. Undo a stroke or a group move in one step.

### 实体与粒子预览 / Entity & Particle Previews

- 改进附属实体的独立骨骼、动画状态和粒子事件，修正绑定缩放与定位点挂接，扩展材质和恒星、行星类别的预览支持。
  - English: Attached entities now use their own skeletons, animation states and particle events. Corrected bind scaling and locator attachment, and expanded material and star/planet class support.
- 粒子预览支持精灵表帧间混合和局部空间子系统，修复图集格缝、排序及父节点跟随问题。
  - English: Particle previews now support sprite-sheet cross-fades and local-space child systems. Fixed tile bleeding, sorting and parent tracking.

### 脚本诊断 / Script Diagnostics

- 修复 `add_resource` 等语句中未知资源键引发的重复 `CW242` 误报，保留未知键本身以及真正缺少资源时的诊断。
  - English: Unknown resource keys in blocks such as `add_resource` no longer trigger redundant `CW242` errors. Unknown-key and genuinely missing-resource diagnostics remain intact.

## [3.7.2] - 2026-12-11

### 保存与定义索引 / Save & Definition Indexing

- **[修复] 修复保存文件后的大面积误报与定义跳转失效（Fix widespread false diagnostics and broken definition navigation after saving）**：
  - 修复无来源的 `range.Zero` 被误归属于 FileIndex 0 对应真实文件的问题；保存该文件时不再误删内嵌或生成定义，也不会让后续校验在残缺的类型索引上运行。
  - 类型键发现、增量定义替换与引用方重算现在只处理真实来源范围，避免保存 scripted_effect 等定义文件时触发无关的全库扇出和长时间等待。
  - English: [Fix] Source-less `range.Zero` entries are no longer treated as belonging to the real file assigned FileIndex 0. Saving that file no longer removes embedded or generated definitions, corrupts definition navigation, or revalidates against an incomplete type index. Type discovery, incremental replacement, and referrer refreshes now consider only real source ranges, preventing unrelated workspace-wide fan-out and prolonged saves.

## [3.7.1] - 2026-12-10

### Remote-SSH 稳定性 / Remote-SSH Reliability

- **[修复] 修复 SSH 断连后的语言服务残留与缓存并发写入（Fix orphaned language servers and concurrent cache writes after SSH disconnects）**：
  - Remote-SSH 断开或远端扩展宿主被强制终止时，服务端先尝试正常排空，并在最多 2 秒内强制退出；重连后不再留下旧实例与新实例同时校验，避免长时间占用 CPU/内存、频繁 GC 和 `server not responding`。
  - 原版缓存正文与元数据改为同目录临时文件写入后原子替换；启动时遇到截断或损坏的 `.cwb` 缓存会强制重建一次并重试，不再因半份缓存产生成片作用域/类型误报。
  - English: [Fix] When a Remote-SSH connection drops or the remote extension host is killed, the server now attempts a graceful drain and exits within 2 seconds, preventing an orphaned instance from competing with the newly connected server and causing sustained CPU/memory use, frequent GC, and `server not responding`. Vanilla cache bodies and metadata are now written to a same-directory temporary file and atomically replaced; truncated or corrupt `.cwb` caches are rebuilt once and retried instead of flooding diagnostics with scope/type errors.

### Stellaris 4.6.2 规则 / Stellaris 4.6.2 Rules

- **[特性] 同步 Stellaris 4.6.2 脚本契约与增量规则（Sync Stellaris 4.6.2 script contracts and incremental rules）**：
  - 补齐 `has_pop_category` 触发器和 `switch_to_ideology` 效果，更新 `change_government.add_civic`、`convert_to_ideology.amount/percentage`、7 个按 ethic 生成的殖民地修饰符，以及 `ai_budget`、`defines`、`starbase_level`、`on_actions` 与 Shader ABI 差异。
  - 原版全量校验诊断由 3,984 条降至 3,955 条，新增 0 条；非本地化 Error 由 203 条降至 174 条。
  - English: [Feature] Added the `has_pop_category` trigger and `switch_to_ideology` effect, updated `change_government.add_civic`, `convert_to_ideology.amount/percentage`, seven ethic-generated colony modifiers, and the 4.6.2 `ai_budget`, `defines`, `starbase_level`, `on_actions`, and Shader ABI contracts. Full vanilla diagnostics dropped from 3,984 to 3,955 with zero new findings; non-localisation errors dropped from 203 to 174.

- **[修复] 放宽 `create_ambient_object.scripted_scale` 的数值与表达式支持（Accept numeric and expression values for `create_ambient_object.scripted_scale`）**：
  - 将 `scripted_scale` 从狭窄的 `scripted_scale_type` 枚举改为 `value_field`，数字、变量和表达式写法不再误报 `CW240`，同时保留可选基数约束。
  - English: [Fix] Changed `scripted_scale` from the narrow `scripted_scale_type` enum to `value_field`, so numeric, variable, and expression values no longer produce a false `CW240` while the optional cardinality constraint is preserved.

## [3.7.0] - 2026-12-07

### 性能 / Performance

- **[优化] 核心解析、校验与本地化端到端提速 5.9×（5.9× end-to-end speedup across parsing, validation, and localisation）**：
  - 在 Stellaris + Kuat Ancient Empire 真实 Mod 全量基准（43,259 文件 / 5,530 可校验文件）下，端到端耗时由 `204,824 ms` 降至 `34,871 ms`（**5.87× / -83.0%**；CWB v3 前 Batch 12 均值 `34,421.5 ms` / **5.95×**），GC 累计分配由 `486,190 MiB` 降至 `57,158 MiB`（**-88.2% / 8.51×**），峰值工作集由 `16,335 MiB` 降至 `5,404 MiB`（**-66.9% / 3.02×**），全部 `21,852` 条诊断严格零差异。
  - 引入零回溯手写 `FastCKParser`（畸形与边界输入自动回退 FParsec）、无锁分块 `StringResourceManager` 与 `.NET 10` `GetAlternateLookup<ReadOnlySpan<char>>()` 1024 分片锁、`RulesMemoize` 共享编译规则桶、`InfoService` 单趟折叠与批量刷新、零正则 `ParameterSubstitution`、移除热路径 `Guid.NewGuid()`、并行 `LocalisationManager` 与线性 `YAMLLocalisationParser`，以及全热路径 `StringComparison.Ordinal`。
  - `fsx` 测试运行器改为 8-worker 有界并发，运行耗时由 `65.6 s` 降至 `10.4 s`（**6.3×**）。
  - English: [Optimization] On the full Stellaris + Kuat Ancient Empire real-mod benchmark (43,259 files / 5,530 validated files), end-to-end runtime dropped from `204,824 ms` to `34,871 ms` (**5.87× / -83.0%**; `34,421.5 ms` / **5.95×** mean in Batch 12 prior to CWB v3), total GC allocation fell from `486,190 MiB` to `57,158 MiB` (**-88.2% / 8.51×**), and peak RSS fell from `16,335 MiB` to `5,404 MiB` (**-66.9% / 3.02×**), with zero diagnostic drift across all `21,852` errors. Key changes include a backtracking-free `FastCKParser` with FParsec fallback, lock-free chunked `StringResourceManager` with `.NET 10` `GetAlternateLookup<ReadOnlySpan<char>>()` 1024-shard locks, shared `CompiledRuleBucket` in `RulesMemoize`, single-pass `InfoService` folds and batch refresh, regex-free `ParameterSubstitution`, removal of hot-path `Guid.NewGuid()`, parallel `LocalisationManager` with a linear `YAMLLocalisationParser`, `StringComparison.Ordinal` on hot paths, and bounded 8-worker concurrency in the `fsx` runner (`65.6 s` → `10.4 s`).

### 缓存格式与源码定位 / Cache Format & Source Range

- **[特性] 升级 `.cwb` / `.cwv` 缓存至 v3 并扩展 `Position.range` 为 128-bit 布局（Upgrade `.cwb`/`.cwv` cache format to v3 with 128-bit `Position.range`）**：
  - `Position.range` 在保持精确 **16 字节**体积不变的前提下升级为零跨字位域：`FileIndex` 扩展至 31 位（`2,147,483,647`）、行号 22 位（`4,194,303`）、列号 21 位（`2,097,151`），全字段饱和截断并移除 `fileIndexOfFile` 的 `% 65535` 回绕；`range.Equals` / `GetHashCode` 改为完整比较 `(codeLo, codeHi)`，消除跨文件与截断碰撞。
  - `.cwb` / `.cwv` 新增 8 字节显式魔数与版本头（`"CWB\0"` / `"CWV\0"` + uint32 LE `3`）并同步 `vanillaCacheSchemaVersion`；更新后首次启动会自动识别旧版 v2 缓存、清理 `.meta.json` 并平滑重建。
  - 修复 `.NET 10` 反序列化 `ConcurrentDictionary<string, StringTokens>` 缺失 `StringComparer.Ordinal` 的隐蔽异常。
  - English: [Feature] Upgraded `Position.range` within its existing **16-byte** footprint to a zero-cross-word 128-bit layout (31-bit `FileIndex` up to `2,147,483,647`, 22-bit line up to `4,194,303`, 21-bit column up to `2,097,151`) with saturating clamps, removed the `% 65535` wraparound in `fileIndexOfFile`, and updated `range.Equals` / `GetHashCode` to compare full `(codeLo, codeHi)` words. Added an 8-byte magic/version header (`"CWB\0"` / `"CWV\0"` + uint32 LE `3`) to `.cwb`/`.cwv` and aligned `vanillaCacheSchemaVersion`, so legacy v2 caches are automatically invalidated and rebuilt on first startup. Also fixed a `.NET 10` deserialization bug where `ConcurrentDictionary<string, StringTokens>` lost `StringComparer.Ordinal`.

### 修复与可靠性 / Fixes & Reliability

- **[修复] 修复星系编辑器打包后样式表被覆盖导致的界面异常（Fix broken Solar System editor styling in packaged VSIX）**：
  - 移除 `package.ps1` 在 Rollup 打包后用原始 `solarSystemPreview.css` 覆盖拼接产物的残留拷贝逻辑，改为校验 4 份 Rollup 拼接 CSS 文件存在且非空，并新增逐字节回归测试。
  - English: [Fix] Removed a stale `Copy-Item` in `package.ps1` that overwrote the Rollup-concatenated `solarSystemPreview.css` (missing shared `mapPreviewCommon.css` rules) after bundling. Replaced it with existence/non-empty validation for all four concatenated preview stylesheets plus a byte-for-byte regression test.

- **[修复] 修复 38 处安全、并发、解析与事务边界缺陷（Fix 38 security, concurrency, parsing, and transaction invariant defects）**：
  - 强化路径与 URI 安全：拒止 symlink / junction 逃逸、拦截 `INLINE_SCRIPT` 路径穿越、修复 `toFileUri` 与 `PosHelper` 对 `%`、`#`、`?` 及 UNC 路径的编码。
  - 修复 `WriteLockQueue` 死锁、`CandidateTransaction` TOCTOU / BOM / 0 字节回滚与多重集快照比较、`RefreshCoordinator` 唤醒信号覆盖、`ErrorCache.Cleanup`、`Tokenizer` 字节级行读取与 128 MiB 上限、`DocumentStore.findRangeFast` 越界钳位、`ValueClause.SecondKey` 单键越界、`NameSuggestion` 空串行最小值及 Shader 预处理/语法边界问题。
  - English: [Fix] Fixed 38 invariant violations across the extension, LSP backend, and shared MCP packages: symlink/junction escape rejection, `INLINE_SCRIPT` traversal blocking, proper `%`/`#`/`?`/UNC encoding in `toFileUri` and `PosHelper`, a `WriteLockQueue` deadlock, `CandidateTransaction` TOCTOU/BOM/zero-byte rollback and multiset snapshot diffing, overwritten `RefreshCoordinator` wake signals, `ErrorCache.Cleanup`, byte-level `Tokenizer` line reads with a 128 MiB cap, `DocumentStore.findRangeFast` bounds clamping, `ValueClause.SecondKey` single-key guard, `NameSuggestion` empty-string minimum handling, and shader preprocessor/syntax edge cases.

### 代码精简与质量保障 / Code Simplification & Quality

- **[优化] 零裁剪精简核心代码并新增 76 组属性测试（Deduplicate production code without dropping features and add 76 property-based test suites）**：
  - 完整保留全部 10 个 Webview 编辑器与 MCP 套件，移除 17 个死文件与旧 shim，收敛 `BaseGame`、`GameLoader`、`Serializer`、`Process`、`ProjectKnowledge`、共享 Webview 样式/DOM/HTML 辅助模块及 `catalog.ts` 重复定义，三仓生产源码净精简逾 4,000 行，ESLint 保持 0 警告。
  - 新增 76 组属性测试（覆盖 `CWToolsTests`、`fsx`、Extension Host 单测与 `cwtools-mcp` 契约测试），完整覆盖 25 项高优先级历史缺陷与关键不变量。
  - English: [Optimization] Preserved all 10 webview editors and MCP tool surfaces while removing 17 dead files/legacy shims and consolidating repeated logic across `BaseGame`, `GameLoader`, `Serializer`, `Process`, `ProjectKnowledge`, shared webview CSS/DOM/HTML helpers, and `catalog.ts` (net reduction of over 4,000 production lines across all three repositories, 0 ESLint warnings). Added 76 property-based test suites spanning F# `CWToolsTests`, `fsx`, extension unit tests, and `cwtools-mcp` contract tests, covering all top-25 historical bugs and key invariants.

## [3.6.0] - 2026-12-03

### Stellaris 4.6.1 规则同步 / Stellaris 4.6.1 Rules Sync

- **[特性] 补齐 Stellaris 4.6.1 命令、类型契约与 Shader ABI（Add 4.6.1 commands, type contracts, and Shader ABI）**：
  - 补齐 4 个 Trigger、3 个 Effect、意识形态宿敌迭代器与 `combined_emitter_reach_score` 的 colony limit 契约；`has_free_slot_for_building` 绑定 `<building>`，`ideological_push_mult` 分类改为 `Megastructures, Starbases`，并同步 4.6.1 Shader ABI。
  - 原版全量诊断由 3,930 条降至 3,917 条，非本地化 Error 由 146 条降至 133 条；差集新增 0 条，移除项均为未注册命令导致的误报。
  - English: Added the four Stellaris 4.6.1 triggers and three effects, ideological-rival iterators, the colony-scoped `combined_emitter_reach_score` contract, building-typed `has_free_slot_for_building`, corrected `ideological_push_mult` categories, and synchronized the 4.6.1 Shader ABI. Full vanilla diagnostics dropped from 3,930 to 3,917 with zero new findings; non-localisation errors dropped from 146 to 133.

### 性能 / Performance

- **[优化] 核心热路径减少重复扫描与分配（Reduce core hot-path scans and allocations）**：
  - 规则验证按类型与实体预索引，补全/hover 复用有界正则缓存，目录枚举和脚本快照减少重复复制；真实 Mod 全量基准相对基线耗时 **-30.33%**、分配 **-22.75%**，诊断结果保持一致。
  - English: Added type/entity indexes to rule validation, reused bounded regex caches for completion and hover, and removed repeated directory enumeration and script-snapshot copying. On the real-mod benchmark, wall time fell **30.33%** and allocation **22.75%** versus baseline, with identical diagnostics.

### Remote-SSH 远程开发 / Remote-SSH

- **[特性] 支持在 Remote-SSH 工作区端运行（Run the extension and language server on the Remote-SSH workspace host）**：
  - 显式声明工作区扩展，按远端平台/架构选择语言服务端，并新增远端主机、服务端缺失、游戏目录不可读与启动失败的本地化诊断；Linux ARM64 不再静默回退到无法执行的 x64 服务端。
  - 远端游戏目录必须在该主机上可读；本机桌面目录不会被远端扩展主机读取。远端规则缓存、规则仓库和手动规则目录同样在远端解析。
  - English: Declared the extension as a workspace extension, selected the language server by remote platform and architecture, and added localized diagnostics for remote host, missing server, unreadable game data, and startup failures. Linux ARM64 no longer silently falls back to an x64 binary it cannot execute. Game data, rules cache, remote rules, and manual rule folders must be readable or resolvable on the remote host; local desktop paths are not visible to the remote extension host.

- **[修复] 缺少可读游戏数据时不再批量误报 CW999（Stop flooding CW999 when readable game data is unavailable）**：
  - 完整游戏模式的 Mod 工作区没有可读原版目录时，过滤依赖原版类型索引的 `CW999 Unknown type referenced`，并提示在远端选择游戏目录；CWT-only 规则工作区仍保留真实规则类型错误。
  - English: Full-game mod workspaces without readable vanilla data now filter game-data-dependent `CW999 Unknown type referenced` diagnostics and prompt for a remote-readable game folder. CWT-only rule workspaces continue to surface genuine rule-type errors.

## [3.5.1] - 2026-12-01

### 外部 Agent / External Agents

- **[修复] 项目知识改为显式初始化，不再污染无关工作区（Stop implicit project-knowledge writes in unrelated workspaces）**：
  - 启动、保存文件和配置变更不再自动创建 `.cwtools` 或 `CWTOOLS.md`；只有显式调用 `initialize_project` 生成 `.cwtools/project/profile.json` 后，该项目才进入自动增量刷新。未识别或存在歧义的工作区始终返回 `project_unsupported`，不接触 LSP，也不写项目文件。
  - English: [Fix] Startup, file saves, and configuration changes no longer create `.cwtools` or `CWTOOLS.md`. Automatic incremental refresh begins only after an explicit `initialize_project` has created `.cwtools/project/profile.json`. Unsupported and ambiguous workspaces always return `project_unsupported` without contacting the LSP or writing project files.

## [3.5.0] - 2026-11-29

### Stellaris 脚本校验 / Stellaris Script Validation

- **[特性] 新增 `CW291`：条件参数块嵌套报错（New `CW291`: nested conditional parameter block error）**：
  - `scripted_effect` / `scripted_trigger` / `script_value` 的条件参数块（`[[PARAM] ... ]` / `[[!PARAM] ... ]`）内再出现条件参数块时，在内层开启器上给出 **Error**，消息带出原始 `[[PARAM]` 文本。此前的实现按括号深度解析、对嵌套静默通过，而游戏并不会按写法求值。
  - 扫描覆盖 `.txt` 脚本的打开、编辑与批量校验路径；跳过 `#` 注释、双引号字符串与 `\"` 转义引号；本地化 `.yml`（`[[` 为转义字面量中括号）、`.gui`、`.csv` 与 Shader 的 `[[` 含义不同，不参与扫描。
  - 原版 Stellaris `common` / `events` / `dlc` 共 2,351 个 `.txt`（17 个含 `[[`）实测 0 命中，Error 级不会干扰官方脚本。诊断说明见 `docs/diagnostic-codes.md#cw291`。
  - English: [Feature] Added `CW291`, an Error diagnostic for a conditional parameter block (`[[PARAM] ... ]` / `[[!PARAM] ... ]`) nested inside another one in `scripted_effect` / `scripted_trigger` / `script_value`. The finding is reported on the inner opener with the offending token quoted. The previous implementation resolved these blocks by bracket depth and silently accepted the nesting, which the game does not evaluate as written. The check runs on the open, edit, and batch-validation paths for `.txt` scripts, skips `#` comments, double-quoted strings and `\"` escapes, and leaves localisation `.yml` (where `[[` escapes a literal bracket), `.gui`, `.csv`, and shader `[[` to their own meanings. Vanilla `common` / `events` / `dlc` (2,351 `.txt` files, 17 containing `[[`) produces zero findings. Documented at `docs/diagnostic-codes.md#cw291`.
## [3.4.0] - 2026-11-28

### Stellaris 4.6 引擎规则与校验同步 / Stellaris 4.6 Engine Rules & Validation Sync

- **[特性] 全量对齐 Stellaris 4.6.0（Corona Borealis）CWT 规则与引擎成本标注（Full Stellaris 4.6.0 CWT rules and engine cost annotations）**：
  - 基于 Stellaris 4.6.0 反编译源码全量重锚 1,100 条触发器/效果成本标注，补齐 52 条新增 Ideology（意识形态）命令及 3 条同编译单元命令、15 条同步触发岗位重算的 `sync_effect = pop_jobs` 效果、双批处理开关（`set_reach_update_batch` / `set_spawn_system_batch`）与 4 条资源导出模板。
  - `modifier_categories.cwt` 补齐 `Stations`、`Ship Components`、`Cosmic Storm Influence Field`、`Galactic Community`，完整覆盖 4.6 引擎全部 34 个修正类别；`defines.cwt` 补充 4.6 新增的 `SHIP_DISENGAGE_INACTIVITY_DAYS` 说明。
  - English: [Feature] Synchronized CWT rules and engine cost annotations with Stellaris 4.6.0 (Corona Borealis): re-anchored 1,100 evidence lines, added 52 Ideology commands plus 3 companion commands, 15 `sync_effect = pop_jobs` effects, dual `refresh_batch` toggles (`set_reach_update_batch` / `set_spawn_system_batch`), 4 resource export templates, and all 4 missing modifier categories (covering all 34 engine categories), along with `SHIP_DISENGAGE_INACTIVITY_DAYS` documentation in `defines.cwt`.

- **[特性] 性能提示与脚本反模式校验全面适配 4.6（Engine performance hints and anti-pattern validators updated for 4.6）**：
  - `CW279` / `CW288` 热路径补齐 `common/pop_jobs/` 与 `common/zones/`，并纳入 4.6 可空作用域 `ideology`。
  - 因 4.6 变量键并入全局 65535 `CPdxIntegerFlags` 池，`CW281` 扩展检测动态数字后缀变量、POI、定时/关系 flag 与 `set_saved_date`。
  - `CW284` / `CW286` / `CW287` 扩展支持 `pop_job`、`colony`、`overlord`、`controller`、`starbase`、`sector`、`federation`、`ideology`；`CW290` 新增武器 `size_damage_factor >= 0` 非负校验；`CW120` 预触发建议扩展至 4.6 全部 10 种事件类型及 `pop_jobs` 的 `is_robotic`；`validateShipDesigns` 纳入全部 5 个 4.6 内置 `DEFAULT_*` 区段模板。
  - 同步更新中英双语诊断提示、悬停性能提示（补齐 `change_*_flag`）与诊断代码文档。
  - English: [Feature] Updated engine performance and anti-pattern validators for 4.6: added `common/pop_jobs/` and `common/zones/` hot contexts plus nullable `ideology` for `CW279`/`CW288`; expanded `CW281` to cover dynamic variable names (now sharing the 65,535 global flag pool in 4.6), POIs, timed flags and `set_saved_date`; extended `CW284`/`CW286`/`CW287` scope coverage; added `size_damage_factor >= 0` validation to `CW290`; expanded `CW120` pre-triggers across all 10 Stellaris 4.6 event types and `pop_jobs` `is_robotic`; and added all 5 vanilla 4.6 `DEFAULT_*` ship section templates to ship design validation, together with bilingual diagnostics and `change_*_flag` hover hints.

### 索敌权重分析与预览 / Targeting Weight Analysis & Preview

- **[修复] 索敌计算模型修正三处行为偏差并支持 `target_focus` 自动联动（Fix three targeting-model discrepancies and auto-sync `target_focus` in preview）**：
  - 对照 4.6.0 源码修正共享计算器与面板逻辑：`Mrec (0.3)` 仅在 `target_focus = spread` 或困惑时对全部记忆项生效；舰船阶段无武装（`×0.005`）与星基（`×0.75`）降权为 `if / else if` 互斥分支；舰船阶段对称施加 `Mcur` / `Mrec`。
  - 武器索敌提取器新增 `target_focus`（含 `inline_script` 展开）解析；索敌预览面板选中武器时自动联动勾选 `target_focus = spread` 并在模板事实卡展示显式 `target_focus`。
  - English: [Fix] Aligned the shared targeting-weight calculator and preview panel with Stellaris 4.6.0 source: `Mrec (0.3)` now applies only under `target_focus = spread` (or confused) to all remembered targets; Stage 1 unarmed (`×0.005`) and starbase (`×0.75`) penalties are mutually exclusive `if / else if` branches; and Stage 1 applies `Mcur`/`Mrec` symmetrically. The extractor now reads `target_focus` directly and through `inline_script`, and the preview panel auto-syncs the `target_focus = spread` toggle and displays declared `target_focus` facts.

### 解析、数据流分析与本地化修复 / Parsing, Flow Analysis & Localisation Fixes

- **[修复] 核心回退常量、事件链扫描、`calc_true_if` 作用域推断与 PDX 数据流分析修复（Core fallbacks, event chains, `calc_true_if` scope inference, and PDX flow analysis fixes）**：
  - `STLConstants` 补充 `Background Colony` / `Ideology` 默认作用域与 12 个 4.x/4.6 默认修正类别；事件链引用扫描从 6 种扩充至 4.6 全部 21 种 `*_event`。
  - `STLProcess` 支持穿透 `calc_true_if` 递归推断脚本触发器作用域，并豁免内置 `amount` 字段避免严格模式清空推断结果。
  - `PdxFlowAnalysis` 补充 4.6 遍历/状态作用域、`export_*_to_variable`（同步优先提取 `variable` 字段）、`change_*_flag` 与算术变量循环进度，并修复低权重实体遍历因默认 `"any"` 初值权重过高而始终退化为 `"any"` 的缺陷。
  - `gameProfiles` 将 Stellaris 本地化支持语言表精确对齐至 4.6 官方 10 种语言（移除 Stellaris 不支持的 `l_turkish`，保留给现代/通用 Paradox 游戏）。
  - English: [Fix] Added `Background Colony`/`Ideology` default scopes and 12 missing 4.x/4.6 default modifier categories to `STLConstants`; expanded event-chain scanning from 6 to all 21 Stellaris 4.6 `*_event` calls; added `calc_true_if` recursive scope inference (exempting its built-in `amount` key in strict mode); updated `PdxFlowAnalysis` with 4.6 scopes, `export_*_to_variable` (`variable` subject priority), `change_*_flag`, arithmetic loop-progress ops, and fixed low-weight entity traversals collapsing to `"any"`; and aligned Stellaris localisation language tags with the 10 official 4.6 languages while keeping `l_turkish` for modern/generic profiles.

### 文档与知识库 / Documentation & Knowledge Base

- **[文档] 同步引擎参考文档、索敌技能与 Shader 契约至 Stellaris 4.6.0（Sync engine docs, targeting skill, and shader contracts to 4.6.0）**：
  - 更新伤害结算文档（平反 §9.5 `+0x80` 虚槽走 `CShip::TakeDamage` 三层分配并更新 4.6 偏移）、静默数据损坏清单（记录 4.6 变量并入 65535 全局 flag 表）与索敌权重一手核验文档/技能，并对齐 Shader 渲染契约版本元数据。
  - English: [Docs] Updated combat damage resolution (rehabilitating the §9.5 `+0x80` vtable slot into `CShip::TakeDamage` and refreshing 4.6 offsets), silent corruption catalog (documenting variables sharing the 65,535 global flag pool in 4.6), ship targeting weights specification/skill, and shader renderer contract metadata to Stellaris 4.6.0.

## [3.3.1] - 2026-11-27

### 性能优化 / Performance

- **[优化] 手动保存不再无谓写入知识库（Manual saves no longer rewrite unchanged project knowledge）**：
  - 保存后先按内容哈希去重，原样保存或仅改格式不再触发知识库刷新。
  - 内容变化时在写库前比较知识事实指纹，定义、引用、事件图与内联图都未变化时直接返回 `unchanged`，不提交事务、不更新时间戳。
  - 有效增量更新合并为单次 SQLite 事务；耗时与数据库大小改为返回诊断，不再每次落库。
  - 保存事件改为 1500ms 尾沿去抖加 10s 最大等待，连续编辑期间合并刷新，同时保留图级文件必须全量刷新的规则。
  - English: [Optimization] Manual saves no longer rewrite unchanged project knowledge. Saves are deduplicated by content hash, so a no-op save or a formatting-only edit no longer triggers a refresh. When content does change, knowledge-fact fingerprints for definitions, references, event graph and inline graph are compared before any write; an unchanged result returns `unchanged` without committing a transaction or updating timestamps. Effective incremental updates now commit in a single SQLite transaction, while duration and database size became returned diagnostics instead of per-save rows. Save events use a 1500 ms trailing debounce plus a 10 s maximum wait so continuous editing coalesces, while graph-wide files still force a full rebuild.

### 依赖更新 / Dependencies

- **[说明] 内置运行时依赖升级（Bundled runtime dependencies upgraded）**：
  - 内置 `cwtools-shared` 0.7.0 与 `cwtools-node` 0.4.2，对应独立发布版本为 `cwtools-shared@0.7.0`、`cwtools-node@0.4.2`、`cwtools-mcp@0.6.2` 与 `dsh-cwtools@0.4.0`。
  - English: [Note] This release bundles `cwtools-shared` 0.7.0 and `cwtools-node` 0.4.2; the matching standalone releases are `cwtools-shared@0.7.0`, `cwtools-node@0.4.2`, `cwtools-mcp@0.6.2` and `dsh-cwtools@0.4.0`.

## [3.3.0] - 2026-11-26

### 重新打包：更新内置运行时依赖 / Repackaged with Updated Runtime Dependencies

- **[说明] 与 3.2.0 功能一致，内置运行时依赖对齐 npm 最新版（Same features as 3.2.0 with runtime dependencies aligned to the npm latest）**：
  - 本版本仅重新打包：内置 `cwtools-shared` 0.6.0 与 `cwtools-node` 0.4.1，与 npm 上对应包的 `latest` 一致。
  - 对应的独立发布版本为 `cwtools-shared@0.6.0`、`cwtools-node@0.4.1`、`cwtools-mcp@0.6.1` 与 `dsh-cwtools@0.3.3`；`0.4.0` / `0.6.0` / `0.3.2` 与它们内容完全一致，仅版本号不同。
  - English: [Note] This is a repackaging of 3.2.0 with the bundled runtime dependencies aligned to the npm latest: `cwtools-shared` 0.6.0 and `cwtools-node` 0.4.1. The matching standalone releases are `cwtools-shared@0.6.0`, `cwtools-node@0.4.1`, `cwtools-mcp@0.6.1` and `dsh-cwtools@0.3.3`; `0.4.0` / `0.6.0` / `0.3.2` carry identical content under a different version number.

## [3.2.0] - 2026-11-26

### 编辑器解析器单源化 / Single-Source Editor Parsers

- **[重构] 编辑器解析器迁入 cwtools-shared，扩展侧改为兼容转发（Shared editor parsers replace the duplicated copies）**：
  - tokenizer、实体/粒子/GUI/事件链/舰船设计/静态星系的纯解析与协议代码统一迁到 `cwtools-shared/src/editors`，并新增浏览器安全的 `./editors` 子路径导出；VS Code 扩展、DSH 插件与 Standalone MCP 现在共用同一份实现。
  - 原 `client/extension` 下的同名模块改为 re-export 兼容层，既有导入无需改动；净减少约一万行重复代码，序列化与协议校验只有一处定义。
  - 仅宿主可用的 DDS 解码与舰船图标/精灵资源迁入 `cwtools-node`。
  - English: [Refactor] The pure editor parsers and protocols for tokenizer, entity/particle/GUI/event-chain/ship-design/static-galaxy now live in `cwtools-shared/src/editors` behind a browser-safe `./editors` subpath, shared by the VS Code extension, the DSH plugin and the standalone MCP server. The extension modules become re-export shims so existing imports keep working, removing roughly ten thousand duplicated lines; Host-only DDS decoding and ship icon/sprite resources move to `cwtools-node`.

### 领域写入工具 / Domain Write Tools

- **[特性] 新增 GUI、舰船设计与静态星系候选写入工具（GUI, ship-design and static-galaxy draft tools）**：
  - 新增 `gui_draft`、`ship_design_draft`、`static_galaxy_draft`，全部基于既有的 `pdxWrites` 事务：先产出候选，校验通过后才落盘，失败则不写入。
  - 写入仍受既有白名单约束，默认关闭，需要显式配置授权。
  - English: [Feature] Add `gui_draft`, `ship_design_draft` and `static_galaxy_draft` on top of the existing `pdxWrites` transaction: a candidate is produced, validated, and only then committed. Writes stay behind the existing allowlist and remain off by default.

- **[特性] `get_semantic_catalog` 作为只读工具开放（Expose `get_semantic_catalog` as a read-only tool）**：
  - 语义目录可以按工作区直接查询，并标记为依赖加载完成，模型未就绪时不会返回空结果冒充成功。
  - English: [Feature] The semantic catalog is queryable per workspace and marked load-dependent, so an unready model no longer returns an empty result that looks like success.

### 缺陷修复 / Bug Fixes

- **[修复] 图像与房间悬停忽略越界行号（Image and room hovers ignore stale line positions）**：
  - Extension Host 传来的位置可能指向当前文档之外，导致 `Illegal value for line` 报错并让悬停失效。
  - 现在图像悬停、房间补全/定义/悬停四处都先校验位置落在文档内，再读取行内容。
  - English: [Fix] Positions coming from the Extension Host could point past the end of the document, throwing `Illegal value for line` and breaking the hover. Image hover and the room completion/definition/hover providers now validate the position against the document before reading the line.

- **[修复] 原版 locator 允许省略等号的 rotation 块（Accept vanilla locator rotation blocks without an equals sign）**：
  - 部分原版 `.asset` 使用 `rotation { 0 0 45 }` 而不是 `rotation = { ... }`，此前解析中断。
  - 现在仅当紧随其后的是 `{` 时接受省略等号的形式，其余写法不受影响。
  - English: [Fix] Some vanilla `.asset` files write `rotation { 0 0 45 }` instead of `rotation = { ... }`, which aborted parsing. The equals sign is now optional only when the next token is `{`, leaving other forms untouched.

- **[修复] LSP 空响应不再被当成成功（A null LSP response is no longer reported as success）**：
  - 工具调用拿到 `null`/`undefined` 响应时曾以空结果返回成功，掩盖了后端未就绪的真实状态。
  - 现在视为 unavailable，并按加载依赖工具处理。
  - English: [Fix] A `null` or `undefined` LSP response used to be returned as an empty success, hiding that the backend was not ready. It is now treated as unavailable and handled like the other load-dependent tools.

### 性能优化 / Performance

- **[优化] CarrierSnapshot 按根节点缓存数组，首次构建少分配约 35%（Cache per-root node arrays when building CarrierSnapshot）**：
  - 构建快照时对同一个 root 反复枚举全部节点，导致首次构建峰值分配约 777MB。
  - 现在按 root 身份缓存 node 数组并在单次构建内复用，峰值降到约 505MB。
  - English: [Optimization] Building the snapshot re-enumerated every node for each root, peaking around 777 MB of allocation. Node arrays are now cached per root identity and reused within a build, bringing the peak down to about 505 MB.

### 原生工作台 / Native Workbench

- **[特性] DSH 原生右侧栏 CWTools 工作台（Native right-sidebar CWTools workbench in DSH）**：
  - 工作台以 DSH 原生 Session Tab 形式出现在右侧栏，包含 GUI 画布、星系画布、Three.js 实体与粒子预览，以及证据中心、本地化矩阵、语义检查器三个面板。
  - 实际 Mod 只读展示；写操作只在显式授权的隔离环境中生效。
  - English: [Feature] The workbench ships as a native DSH right-sidebar Session Tab with the GUI canvas, galaxy canvas, Three.js entity and particle previews, plus the evidence center, localisation matrix and semantic inspector panels. Real mods stay read-only; writes only happen in explicitly authorized isolated fixtures.

## [3.1.0] - 2026-11-24

### 兼容性报错忽略修复 / Diagnostic Ignore Fix

- **[修复] 忽略名单不再写进一个没人读取的键（The ignore allowlist now lands where filtering reads it）**：
  - 「忽略兼容性报错」面板此前把白名单写入 `stellarisLanguageServices.ai.ignoredDiagnostics`，而诊断过滤读取的是 `stellarisLanguageServices.diagnostics.ignoredKeys`。后者默认值是空数组而非未定义，导致「回退到旧键」的逻辑永远不会触发，勾选后不会有任何报错被忽略。
  - 现在读写统一到 `diagnostics.ignoredKeys`；旧键仍作为只读回退保留，已有工作区不必重新配置。
  - 该命令的快捷键此前绑定在已随内置 Agent 移除的 `ai.enabled` 设置上，条件恒为假，Ctrl+Shift+I 实际不可达，现已恢复可用。
  - English: [Fix] The ignore panel wrote to `ai.ignoredDiagnostics` while filtering read `diagnostics.ignoredKeys`; because that key defaults to an empty array rather than undefined, the legacy fallback never fired and nothing was ever suppressed. Reads and writes now share `diagnostics.ignoredKeys`, the legacy key stays readable, and Ctrl+Shift+I works again instead of being gated on a setting removed with the built-in agent.

### 创意工坊上传版本号 / Workshop Upload Versions

- **[特性] 上传面板可编辑 Mod 版本与支持的游戏版本（Edit mod and supported game versions in the upload form）**：
  - 面板新增两个输入框，打开时用 `descriptor.mod` 中 `version=` 与 `supported_version=` 的现值预填。
  - 两值都不是 Steam 的工坊字段，因此上传成功后写回 `descriptor.mod`，与既有 `remote_file_id` 回写并列；写回保留原有缩进与换行风格，缺失时才追加声明。
  - 写回失败只降级为警告，不会把已经成功的上传报告成失败；留空的输入被忽略而非删除已有声明。
  - English: [Feature] Add editable "Mod version" and "Supported game version" fields, prefilled from `descriptor.mod`. Neither value is a Steam Workshop field, so they are written back to the descriptor after a successful upload alongside `remote_file_id`, preserving indentation and line endings. A failed write degrades to a warning, and blank input never deletes an existing declaration.

### 持续集成修复 / CI Fixes

- **[修复] CI 的 TypeScript 任务补齐 cwtools-node 构建（Build cwtools-node in CI）**：
  - 扩展依赖 `cwtools-node` 的类型产物，而 `packages/*/dist` 被 gitignore；CI 只构建了 `cwtools-shared`，导致四个任务因 `TS2307: Cannot find module 'cwtools-node'` 全部失败。
  - 改为与发布流程一致的 `npm run build -w cwtools-node`（其 prebuild 会连带构建 shared），并移除拆分后已不存在的 `check:mcp-schema` 步骤。
  - English: [Fix] The extension imports types from `cwtools-node`, whose `dist` output is gitignored, but CI only built `cwtools-shared`, so four jobs failed with TS2307. CI now runs `npm run build -w cwtools-node` like the release workflow, and the obsolete `check:mcp-schema` step is gone.

## [3.0.0] - 2026-11-24

### 破坏性变更：移除内置 Agent，迁移到外部 Agent 宿主 / Breaking: External Agent Hosts Replace the Built-in Agent

- **[破坏性] 删除内置 Chat、Agent Manager、Runner、Provider/号池、行内 AI 补全与内置 MCP Client（Remove the built-in agent stack）**：
  - 扩展不再提供内置聊天、Agent 运行管理、模型供应商/订阅号池或行内 AI 补全；相关联的命令、设置与界面一并移除。既有用户数据不会被主动删除。
  - 通用规划、文件编辑、Shell、Git、网页与记忆能力交由外部 Agent；CWTools 专注 Paradox 语言服务、项目知识、可视化与领域工具。请通过支持 MCP 的 Agent 或 DSH 插件访问这些能力。
  - English: [Breaking] Remove the built-in Chat, Agent Manager, Runner, provider/subscription pools, inline AI completion and MCP client, together with their commands, settings and UI. Existing user data is not deleted. External Agents now own general planning, file editing, shell, Git, web and memory workflows, while CWTools focuses on Paradox language services, project knowledge, visual tools and domain capabilities through MCP or the DSH plugin.

### 统一领域工具与独立宿主 / Unified Domain Tools and Standalone Hosts

- **[特性] 58 个 Paradox 领域工具统一由 shared 目录提供（58-tool shared domain catalog）**：
  - VS Code Bridge、Standalone MCP 与 DSH 复用同一工具目录和语义调度；完整 Bridge 提供 58 项，Standalone 提供 55 项并排除三个仅 IDE 可执行的工具，CWT-only 项目仅披露七项适用工具。
  - 新增真实 `initialize_project`，支持 full/incremental、single-flight、取消与 readiness 等待，生成 V4 profile 和 V7 SQLite 项目知识；Standalone 补齐 typed PDX 写入、候选事务、媒体转换和二进制资产部署。
  - English: [Feature] Share one 58-tool Paradox catalog and semantic dispatcher across the VS Code Bridge, Standalone MCP and DSH. Standalone exposes 55 tools, excludes three IDE-only operations, implements real typed PDX writes, candidate transactions, media conversion and binary asset deployment, and adds cancellable full/incremental project initialization with V4 profile and V7 SQLite knowledge outputs.
- **[特性] DSH 原生插件与有界 GUI 证据（Native DSH plugin and bounded GUI evidence）**：
  - DSH 默认只读，所有写入和项目初始化均需显式授权；Code Mode 继续使用宿主现有的按需工具发现，不在会话中动态改写工具声明面。
  - GUI 预览留在独立面板，通过 `capture_gui_preview` 按需返回有界 PNG、Before/After/Diff artifact 与选择/版本元数据，不恢复内置 Agent 自动验证回合。
  - English: [Feature] Keep DSH read-only by default with explicit write and initialization authorization, preserve Code Mode's on-demand tool discovery without mutating the tool declaration surface, and expose bounded GUI PNG and Before/After/Diff artifacts on demand instead of restoring built-in Agent review loops.

## [2.39.0] - 2026-11-23

### Stellaris 4.6.0 正式版规则支持 / Stellaris 4.6.0 (Corona Borealis) Rule Support

- **[特性] 完整同步 Stellaris 4.6.0（Corona Borealis）正式版规则库（Full Stellaris 4.6.0 rule sync）**：
  - 新增完整意识形态子系统规则（`ideology`、`ideology_tenet`、`ideology_action`、`ideology_reach_type`）与巨构模块规则（`megastructure_modules`），补齐 `ideology` 作用域及 100+ 新增 Trigger、Effect、Modifier、Scope 与 Localisation 命令；全部强类型绑定，零新增 `scalar`。
  - 补齐 `common/` 149+ 新增字段（含正式版市场 AI 参数、`unchecked_defines` 界面参数、`Willpower` DLC、巨构模块容量、`casus_belli`/`war_goals`、`ethics`/`traits`/`pop_faction`/`situations`/`zones` 等）以及 `game_rules`、`on_actions` 新子类型与作用域契约（登记 `on_entering_war` → `on_war_entered` 迁移提示）。
  - 同步刷新 4.6.0 Shader ABI 清单，补齐 `interface/gui_types.cwt` 的 `scroll_wheel_factor` 与 `max_slots` 属性；修复 `trigger_docs.log` 分隔符与缺失条目、`ideologies.cwt` 的 `filepath[...]` 语法以及 `country_types.cwt` 漏写 `##` 的 `replace_scope` 注释。
  - English: [Feature] Fully sync the bundled Stellaris rule set to Corona Borealis v4.6.0: add the complete ideology subsystem (`ideology`, `ideology_tenet`, `ideology_action`, `ideology_reach_type`) and `megastructure_modules` rules, the `ideology` scope, 100+ new triggers/effects/modifiers/scopes/localisations, 149+ common fields (including release market AI defines, `unchecked_defines`, `Willpower` DLC, megastructure module slots, war goals and README optional fields), new `game_rules`/`on_actions` subtypes and scope contracts (`on_entering_war` -> `on_war_entered`), refreshed 4.6.0 Shader ABI data, and `scroll_wheel_factor` / `max_slots` in `gui_types.cwt`. Also fixes `trigger_docs.log` section delimiters, `ideologies.cwt` `filepath[...]` syntax, and a malformed `replace_scope` line in `country_types.cwt`.

### 废弃字段迁移警告与智能补全过滤 / Deprecated Field Warnings and Completion Filtering

- **[特性] 块级废弃警告支持、补全过滤与 31 项 Stellaris 4.x 迁移提示（Block-level deprecation warnings, completion filtering, and 31 Stellaris 4.x migration hints）**：
  - 语言服务器规则校验将 `## error_if_only_match` 扩展至块级规则（此前仅对叶子键值对生效），同时自动补全自动隐藏已标注废弃提示的旧键，不再推荐用户写入过期字段。
  - 经原版脚本、官方文档与引擎可执行文件双重核实，为 13 个 CWT 文件中 31 个已移除或改名的旧字段补充黄色迁移警告：区划 `is_capped_by_modifier`（改用 `is_uncapped = { ... }`）、`inherits_capped_modifiers_from`（改用 `shared_capacity_modifier`）、`base_cap_amount`；区带 `include`/`exclude`（改用 `included_buildings`/`excluded_buildings`）；舰船 `possible_starbase`/`potential_starbase`/`potential_planet`/`possible_planet`（改用 `*_construction`）；人口与职业 4.0 移除的 12 个旧字段；以及巨构、领袖、超空间通道、恒星基地、国家类型、派系、议程与行星类型中的过期字段。
  - English: [Feature] Extend `## error_if_only_match` validation in the CWTools F# rule engine from leaf rules to block (`NodeRule`) rules and omit deprecated keys from auto-completion suggestions. Annotate 31 engine-removed or renamed Stellaris 4.x fields across 13 CWT files with warning-level migration messages, including district `is_capped_by_modifier` -> `is_uncapped` and `inherits_capped_modifiers_from` -> `shared_capacity_modifier`, zone `include`/`exclude` -> `included_buildings`/`excluded_buildings`, ship size `*_starbase`/`*_planet` -> `*_construction`, 12 removed pop/job fields, and legacy megastructure/leader/bypass/starbase/country/faction/agenda/planet fields.

### 规则同步维护与文档 / Rules Sync Tooling and Documentation

- **[优化] 新增 GUI 控件审计、反向陈旧字段审计与双语文档精简（GUI widget audit, reverse stale-field audit, and documentation streamlining）**：
  - `tools/rules-sync/` 新增原版 `interface/**/*.gui` 控件覆盖与 7 个关键外交/自定义事件窗口基线审计（`npm run rules:stellaris:gui`），以及对照原版脚本与引擎可执行文件的反向陈旧字段审计（`npm run rules:stellaris:stale-fields`），统一集成进 HTML 对比报告。
  - 精简并去重根目录双语文档、架构文档与代码注释，同步更新 4.6.0 Shader 契约单测。
  - English: [Optimization] Add vanilla `interface/**/*.gui` widget coverage plus 7 tracked diplomacy/custom_gui window baselines (`npm run rules:stellaris:gui`) and a reverse stale/engine-removed CWT field audit (`npm run rules:stellaris:stale-fields`) into `tools/rules-sync/` and its HTML report. Streamline bilingual repository docs and code comments, and update the 4.6.0 Shader contract unit test.

## [2.38.1] - 2026-11-22

### 编辑器修复与维护 / Editor Fixes and Maintenance

- **[修复] 知识库全量刷新不再阻塞 VS Code 折叠（Project knowledge refresh no longer blocks VS Code folding）**：
  - 保存 `.gui` 等图级输入后，知识库全量导出不再同步占住语言服务器主队列或独占模型写锁；全量与增量导出均在模型读锁下执行，SQLite 发布继续按数据库串行化，因此长时间刷新期间折叠/展开请求仍可被处理。
  - 保持图级知识必须完整重建的正确性规则，不把 GUI、GFX、Asset 或 Shader 改动强行降级为可能丢失跨文件关系的普通增量更新。
  - English: [Fix] Full project knowledge exports triggered by saving `.gui` and other graph-wide inputs no longer synchronously block the language server queue or exclusively hold the model write lock. Full and incremental exports now run under the model read lock while SQLite publication remains serialized per database, so folding and unfolding requests can still be served during a long refresh. Graph-wide changes still require a complete rebuild to preserve cross-file interface and shader relationships.

- **[优化] 静态检查与仓库文档同步（Static-check cleanup and repository documentation synchronization）**：
  - 清理舰船设计标量正则中的冗余转义及 GUI 视觉回顾测试中的未使用变量，并同步当前实现的双语仓库文档、Marketplace README、架构资料、诊断代码指南和代码注释；不改变运行时行为。
  - English: [Optimization] Remove a redundant escape in the ship-design scalar regular expression and an unused variable in the GUI visual-review test, and synchronize bilingual repository documentation, the Marketplace README, architecture material, the diagnostic-code guide and code comments with the current implementation. Runtime behavior is unchanged.

## [2.38.0] - 2026-11-21

### 全局舰船设计可视化工作台 / Global Ship Design Workbench

- **[特性] 游戏式舰船设计器（In-game style ship designer）**：
  - 打开 `common/global_ship_designs/*.txt` 后运行“打开舰船设计工作台”，在当前编辑器列中按游戏舰船设计器布局编辑设计：全幅星云视口按真实 mesh/locator 组装船体、区段与武器，上下方显示武器与通用槽位图标，右侧竖排必需部件，底部按船型分组的设计卡片，右侧为生产与舰船数据；显示名按本地化语言解析。
  - 点击槽位打开“增加部件”组件库（仅兼容部件，带真实图标、等级与尺寸）；点击部件后“拿起”，可安装槽位高亮，逐个点击即可放置，右键或 Esc 取消；也支持拖放替换、拖入“填充全部”批量填入所有兼容槽位（可选仅填空槽）。组件库支持名称搜索、按升级链等级筛选、隐藏已淘汰部件、隐藏原版部件与排序。
  - 所有编辑只修改工作台草稿，撤销、重做、放弃同样只作用于草稿，点击保存才一次性写回源文件；每次放置都由扩展端重新校验兼容性、数量上限与固定槽位，未保存草稿受 Agent 写入保护。替换部件只重建对应模型，不再整体闪烁；大型船体网格（数十 MB）以流式加载，不再缺失。
  - 支持按角色与科技范围生成可解释的离线草稿；保留注释、未知字段与成长阶段原文，语义不兼容的设计仍可保存，语法、版本冲突与工作区越界写入会被拒绝。界面、错误提示与草稿说明均随 VS Code 显示语言提供中英文。
  - English: [Feature] Open a global ship design file and run "Open Ship Design Workbench" to edit designs in an in-game style layout in the current editor column: a nebula viewport assembles hulls, sections and weapons from real meshes and locators, with weapon/utility slot icons, a vertical required-component rail, ship-size grouped design cards, and production and ship-data panels. Selecting a slot opens the "Add components" library (compatible components only, with icons, tiers and sizes); click a component to pick it up and click highlighted slots to place it, or drag it onto slots or "Fill all". The library offers search, upgrade-tier filtering, hide obsolete, hide vanilla, and sorting. Edits, undo, redo and discard affect only a draft that is written back on Save; the extension re-validates every placement, and unsaved drafts are protected from Agent writes. Component swaps rebuild only the affected model, large hull meshes are streamed, offline drafts can be generated by role and technology scope, and all UI, errors and draft explanations follow the VS Code display language.

### 界面语言 / Display Language

- **[修复] 可视化预览命令提示随显示语言切换（Localized preview command prompts）**：
  - GUI、恒星系、实体、粒子预览与舰船设计工作台在无活动编辑器或文件类型不符时的提示，以及恒星系预览的目录确认对话框，现在随 VS Code 显示语言显示中英文。
  - English: [Fix] The "no active editor" and wrong-file-type prompts for the GUI, solar system, entity and particle previews and the ship design workbench, plus the solar system directory confirmation, now follow the VS Code display language.

### Agent 管理器 GUI 预览 / Agent Manager GUI Preview

- **[特性] 管理器内 GUI 预览、结构化选区与自主视觉验证（GUI preview, structured selection and visual verification）**：
  - 独立 Agent 管理器新增与“变更 / 运行 / 设置”平级的“预览”页，与完整 GUI 工作台共享解析、布局与纹理加载；支持缩放、平移、单选、多选、框选和双击跳转源码，选中的元素以引用芯片加入对话，发送时按最新文档重新解析并限制上下文体积。
  - Agent 写入 `.gui` 后预览自动刷新；目标存在未保存草稿时写入会被拒绝。同一次运行中可生成 Before/After/Diff 视觉对比并回送给模型自主核对，最多两轮。
  - English: [Feature] The standalone Agent Manager gains a "Preview" tab beside Changes / Runs / Settings that shares parsing, layout and texture loading with the full GUI workbench. Zoom, pan, single/multi/box selection and double-click-to-source turn canvas elements into chat reference chips that are re-resolved against the latest document when sent. Agent writes refresh the preview, writes are refused while a .gui draft is unsaved, and the agent can review up to two rounds of Before/After/Diff visual verification in the same run.

## [2.37.0] - 2026-11-15

### 更新路径收口到市场与发布自动化 / Update Path Consolidated onto the Marketplace and Automated Releases

- **[简化] 移除扩展自建自动更新（Remove the in-extension self-updater）**：
  - 删除 `client/extension/updateChecker.ts` 与对应单元测试：激活时不再请求 GitHub `releases/latest`、不再下载并安装 VSIX，也不再为同版本重装去停止语言服务。
  - 用户设置 `stellarisLanguageServices.checkForUpdates` 与三份 NLS 描述同步下线；遗留的设置值由 VS Code 忽略，不做迁移。升级路径统一交给 VS Code 市场，从 Releases 安装 VSIX 的用户需要手动重新下载（README 双语安装章节已说明，并补充了市场安装入口）。
  - 新增 `client/test/unit/updatePolicy.test.ts` 守住下线面：发布清单、三份 NLS、激活流程与模块文件都不得再出现自更新链路。
  - English: [Simplification] `client/extension/updateChecker.ts` and its unit test are gone: activation no longer queries GitHub `releases/latest`, downloads or installs VSIX packages, or stops the language server for a same-version reinstall. The `stellarisLanguageServices.checkForUpdates` setting and its three NLS strings are removed, leftover user values are ignored without migration, and upgrades are left to the VS Code Marketplace; the README documents the Marketplace entry point and that VSIX installs must be reinstalled by hand. A new `updatePolicy` test keeps the retired surface from returning.

- **[流程] 标签驱动的市场发布 CI（Tag-driven Marketplace release pipeline）**：
  - 新增 `.github/workflows/release.yml`：推送 `v*` 标签（或手动运行并填写已有标签）后，在 Windows runner 上构建三平台自包含 VSIX、运行发布门禁、通过 Marketplace Trusted Publishing（GitHub OIDC）发布到市场、把 VSIX 留档为工作流产物，并以该版本更新日志创建或更新 GitHub Release。
  - 认证不再依赖长期个人访问令牌（Azure DevOps 全局 PAT 于 2026-12-01 退役）；标签与两处 `package.json` 版本不一致时任务会在任何上传之前失败，市场发布失败时不会留下半成品 Release。
  - 工作流显式补齐了此前只存在于本地预置状态的两个前提：`cwtools-mcp` 子模块的 `cwtools-shared` 构建产物，以及 `release/` 的运行时依赖闭包。
  - English: [Process] A new `.github/workflows/release.yml` builds the universal VSIX on a Windows runner when a `v*` tag is pushed (or when the workflow is dispatched with an existing tag), runs the release gates, publishes through Marketplace Trusted Publishing over GitHub OIDC, keeps the VSIX as a workflow artifact, and creates or updates the GitHub Release from that changelog section. No long-lived personal access token is stored, a mismatched tag fails before any upload, and a failed Marketplace publish never leaves a partial Release. The job also materializes the two prerequisites that previously only existed in a prepared local checkout: the `cwtools-shared` build output and the `release/` runtime dependency closure.

- **[修复] CI 恢复绿灯（Restore a green CI baseline）**：
  - `typescript`、`vscode-integration`、`platform-overlay-e2e` 三个作业在检出后先安装 `cwtools-mcp` 工作区并构建 `cwtools-shared`，修复 `Cannot find module 'cwtools-shared'` 导致的编译失败。
  - `client/webview/vscode.d.ts` 中模拟 three.js 事件表的空载荷类型获得作用域化 lint 例外；Kimi 请求装配用例按模块重载成本调整 mocha 超时，不再在共享 runner 上超时。
  - English: [Fix] The three jobs that compile TypeScript now install the `cwtools-mcp` workspace and build `cwtools-shared` before type checking, which fixes the `Cannot find module 'cwtools-shared'` failures. Empty event-payload types in `client/webview/vscode.d.ts` get a scoped lint exception, and the Kimi request-assembly suite gets a timeout that matches its module-reload cost so it no longer fails on shared runners.

## [2.36.0] - 2026-11-10

### 订阅渠道扩展、模型目录刷新与供应商收敛 / Subscription Pool Expansion, Model Catalog Refresh, and Provider Convergence

- **[特性] 重新接入 WorkBuddy 国内桌面订阅并新增 OpenDesign 统一订阅号池（Re-integrate WorkBuddy Desktop Subscription and Add OpenDesign Subscription Pool）**：
  - `workbuddy-subscription` 重新接入共享多账号号池：发现本机 `~/.workbuddy/.info` 桌面上游凭据，支持 `$wbEncrypted` AES-256-GCM 静态落盘加密解封与回写、国内 `claude-*` `/v1/messages` 与其余模型 `/v2/chat/completions` 请求级 gzip 流式传输、出站反风控会话标头、国内每日签到与多加油包配额仪表。
  - 新增 `opendesign` 供应商并接入统一多账号号池：同时支持 OAuth 设备码登录（自动保存 `controlKey` 与 `runtimeKey`）和静态 API Key 粘贴入池，集成 AMR 5 小时 / 7 天滚动窗口与钱包余额三联配额仪表、三层模型目录合并（内置 24 模型基线 + 远端 `/models` + `/v1/models` 探测，自动过滤 `locked`/`disabled` 条目），以及 403 套餐档位不足（`tier_required`/`insufficient_tier`）按临时不可用切号而不污染 `authFailures`。
  - English: [Feature] Re-integrate `workbuddy-subscription` into the shared multi-account pool with `~/.workbuddy/.info` desktop credential discovery, `$wbEncrypted` AES-256-GCM at-rest key unsealing and sealed write-back, CN `claude-*` `/v1/messages` and `/v2/chat/completions` request-level gzip streaming, outbound anti-risk session headers, CN daily check-in, and multi-package quota meters; and add the `opendesign` provider with a unified account pool supporting both device-code OAuth (`controlKey` + `runtimeKey`) and static API keys, AMR 5h/7d/wallet quota meters, 3-layer model catalog merging, and 403 tier-entitlement failover without recording `authFailures`.

- **[特性] 2026-11 供应商模型目录、Claude Fable 5.2、思考契约与人民币缓存定价刷新（2026-11 Provider Catalog, Claude Fable 5.2, Thinking Contracts, and CNY Cache Pricing Refresh）**：
  - 全面刷新内置与订阅目录：Claude 补齐 Opus / Sonnet / Haiku 5.5 与 Claude Fable 5.2（`claude-fable-5-2` / `anthropic/claude-fable-5.2`，200K 上下文 / 128K 输出，直连 `claude` 与 `claude-subscription` 自动注入 `thinking.block_binding` 与 `anthropic-beta: thinking-binding-controls-2026-08-01`，缓存读取按 2.5% 计费），Claude Code 订阅指纹对齐 CLI `2.1.323`；Codex 新增 `gpt-6.1-terra`（400K 窗口与自适应思考）；MiniMax 全面切换至 GA 版 `MiniMax-M3.1-Flash`（`M3-Pro` 保留为显式可选，旧 `M3.1-Flash-Preview` 在配置迁移中透明升级）；Command Code 同步上游 109 模型目录与推荐置顶；智谱新增 GLM-5.3 系列（Coding 订阅直连升级至 `/api/coding/paas/v4`）；Gemini 升级至 Gemini 4 Pro / Flash / Flash-Lite 与 3.8 Flash；通义千问升级至 Qwen 4 / 3.8 系列。
  - 思考降级（`getReducedThinkingParams`）改为先按有效网关路由（TokenRhythm / OpenRouter / SiliconFlow / OpenAI Responses）分发再按模型族回退，防止聚合网关下 Claude / Gemini / DeepSeek 降级参数漏发；同步更新全量人民币百万 Token 定价与缓存命中折扣系数。
  - English: [Feature] Refresh built-in and subscription model catalogs for 2026-11: add Claude Opus/Sonnet/Haiku 5.5 and Claude Fable 5.2 (`claude-fable-5-2` / `anthropic/claude-fable-5.2` with 200K context, 128K output, `thinking.block_binding` + `anthropic-beta: thinking-binding-controls-2026-08-01` on direct `claude` and `claude-subscription`, and a 2.5% cache-read discount) and bump the Claude Code fingerprint to CLI `2.1.323`; add Codex `gpt-6.1-terra`; promote `MiniMax-M3.1-Flash` to GA with transparent migration from `MiniMax-M3.1-Flash-Preview`; sync Command Code's 109-model catalog; and update Zhipu GLM-5.3 (`/api/coding/paas/v4`), Gemini 4 / 3.8 Flash, and Qwen 4 / 3.8 catalogs. `getReducedThinkingParams` now routes by effective gateway before model-family fallback, and CNY pricing plus cache-read discount tables are updated in step.

- **[简化] 移除 Antigravity 供应商与独占补全服务（Remove Antigravity provider and dedicated completion services）**：
  - 内置供应商注册表、Gemini 封装请求流、原生 Tab/FIM 补全、Tab Jump 命令、账号 OAuth/号池、设置卡片、Webview 协议、12 MiB 图片预算与签名消息字段全部移除；发布清单的 provider 枚举、命令与三语 NLS 同步收窄。旧 `antigravity` 配置值沿用现有未知供应商回退，不改写用户设置，也不主动删除既存 SecretStorage 凭据。
  - 通用订阅代理、provider 无关号池、其余订阅线路、通用行内补全与其他 provider 的 Gemini/Anthropic/Responses 请求路径保持不变。模型可见读取路径恢复为仅限工作区、配置游戏根和辅助可信根，不再默认放行任意本地文件。
  - English: [Simplification] The Antigravity provider and its dedicated completion services are gone: the built-in registry entry, wrapped Gemini request flow, native Tab/FIM completion, Tab Jump command, OAuth/account pool, settings card, Webview messages, 12 MiB image budget and signed content field are removed. Release provider enums, command contributions and all three NLS catalogs are narrowed in step. Legacy `antigravity` setting values use the existing unknown-provider fallback; user settings and existing SecretStorage credentials are left untouched. The shared subscription proxy, provider-agnostic account-pool kernel, remaining subscription lines, generic inline completion and other Gemini/Anthropic/Responses paths remain intact. Model-visible reads again require a workspace, configured game root or auxiliary trusted root.

### 原生后端共享与证据级工作区识别 / Shared Native Backend Host and Evidence-Based Workspace Detection

- **[架构] `cwtools-node` 宿主包、后端能力握手与可取消请求（New `cwtools-node` host package, backend capability handshake and cancellable requests）**：
  - 新建 `cwtools-node`（0.1.0），把 `nodeHostServices`、`lspProcessHost`、`projectDetect`、`projectSettings`、`revalidation`、`vscodeCache` 六个宿主模块从 MCP 包迁出，依赖图收敛为 `cwtools-shared` ← `cwtools-node` ← `cwtools-mcp`；任何宿主不再需要为了跑语义而引入 MCP SDK，`cwtools-mcp` 的旧深路径导入经 re-export 保持兼容。
  - 新增只读命令 `cwtools.ai.getHostCapabilities`（协议版本 1，与 `getValidationStatus` 同级、在 `gameObj` 匹配前返回，因此游戏模型加载前即可应答）。Node 宿主在 `initialize` 之后、触发加载的 `workspace/didChangeConfiguration` 之前握手，不兼容后端在付出加载代价前被拒绝；`serverVersion` 由最近的 `release/package.json` 提供，开发构建与 VSIX 共用同一来源。
  - 扩展在既有 manifest 中新增 `cwtoolsNativeRpcUrl`/`cwtoolsNativeHealthUrl`，通过独立 `/cwtools/*` 路由只转发必需的只读命令与五个文档/导航 LSP 方法。`NativeBridgeLspHost` 复用已活跃的扩展后端而不另起进程；manifest 缺失、畸形、pid/工作区/健康/协议不匹配时回退独立进程，绝不双开。
  - `LspCommandOptions` 增加 `AbortSignal`：每个请求把中止信号与超时接到 `vscode-jsonrpc` 的取消令牌，向语言服务发出真正的 `$/cancelRequest`；`AbortError` 直接抛出而不再被统一转成 `unavailable`，诊断复验（`RevalidationCoordinator`）同样传播取消。
  - 索敌权重公式迁入共享包，`query_targeting_weight` 不再只有工具名与 schema 而无实现，宿主无需复制公式。
  - English: [Architecture] A new `cwtools-node` package (0.1.0) moves the six Node host modules out of the MCP package, so the dependency graph becomes strictly `cwtools-shared` ← `cwtools-node` ← `cwtools-mcp` and any host can run CWTools semantics without the MCP SDK; a new read-only `cwtools.ai.getHostCapabilities` command (protocol version 1) is answered before the game model loads, and the Node host performs the handshake after `initialize` but before the `workspace/didChangeConfiguration` that starts loading, so an incompatible backend is rejected before the load cost is paid. The extension exposes `cwtoolsNativeRpcUrl`/`cwtoolsNativeHealthUrl` in its existing manifest so `NativeBridgeLspHost` can reuse an already-active extension backend instead of spawning a second one, falling back to a standalone process only when the manifest is missing, malformed, stale or mismatched. Every LSP request now honours an `AbortSignal` by sending a real `$/cancelRequest`, and aborts propagate instead of being flattened into `unavailable`.

- **[特性] 基于证据分级的 Paradox/CWT 工作区识别与能力门禁（Evidence-graded workspace detection and capability gating）**：
  - `client/extension/workspaceGameDetection.ts` 成为扩展、Bridge 与 Standalone 共用的检测真源，输出 `mod | vanilla | cwt-only | unsupported | ambiguous`、游戏、实际匹配根与证据；路径文本和游戏分数只在结构证据成立后才参与选择。
  - 强证据为 `descriptor.mod`、根路径一致的 V4 项目 Profile、游戏专属嵌套目录、已知 Workshop App ID、以及位于已验证游戏数据路径内部；单个 `common/`、`events/` 或任意 `.mod` 不再构成证据，CWT 聚簇要求至少六个规则/日志文件且含真实 `.cwt`。
  - 非支持/歧义项目不再披露任何工具与资源（消除外部 Harness 的固定上下文成本），Standalone 不创建 LSP；CWT-only 只披露 `get_diagnostics`、`analyze_diagnostic_error`、`get_completion_at`、`document_symbols`、`workspace_symbols`、`go_to_definition`、`find_references` 七项能力，且通用/CWT 模式不再借用 Stellaris 规则与缓存。
  - 检测器、Workshop 适配与静态 Profile 证据表由 `tools/generate-mcp-detection.cjs` 生成到 `cwtools-shared/src/generated/`，`npm run generate:mcp-detection` 与 `npm run check:mcp-detection` 分别更新与只读校验，避免扩展与 standalone 各自漂移。
  - English: [Feature] `workspaceGameDetection.ts` becomes the single source of truth shared by the extension, the bridge and standalone hosts, reporting `mod | vanilla | cwt-only | unsupported | ambiguous` plus game, matched root and evidence. A lone `common/` or `events/` directory or an arbitrary `.mod` file no longer counts as evidence, and CWT clusters require at least six rule/log files including a real `.cwt`. Unsupported or ambiguous roots publish no tools and no resources and never spawn an LSP, CWT-only roots publish exactly seven game-model-independent tools, and generic/CWT modes never borrow Stellaris rules or caches.

- **[特性] 受控领域写入默认激活（Whitelisted domain writes on by default）**：
  - `write_localisation`、`typed_pdx_write`、`candidate_transaction`、`convert_image_to_dds`、`convert_audio`、`deploy_mod_asset` 六个白名单写入工具在受支持的游戏工作区默认披露并允许，CLI `enableWrites` 默认 `true`，`--enable-writes` 与 `--allow-domain-writes` 作为幂等兼容别名保留，不提供 `--read-only`。
  - 默认开启不改变边界：`workspace_write` 路径包含校验、单文件写锁、预检与本地化 BOM 规则照旧；非白名单工具、非支持/歧义项目与 CWT-only 项目的拒绝策略不变。
  - English: [Feature] The six whitelisted domain write tools are enabled by default in supported game workspaces, with `enableWrites` defaulting to true and `--enable-writes` / `--allow-domain-writes` kept as idempotent aliases; path containment, write locks, preflight checks and BOM-safe localisation writes still apply, and non-whitelisted tools and unsupported/CWT-only projects remain rejected.

- **[修复] 聚合诊断去重、新鲜度披露与语义工具失败信号对齐（Aggregate Diagnostics Deduplication, Freshness Reporting, and Semantic Tool Failure Signal Alignment）**：
  - `cwtools.ai.getAllDiagnostics` 在 LSP 聚合出口按 `file.toLowerCase() + line + column + code + message` 去重，消除同一文件被多个缓存桶收录时的重复计数，并在响应中新增 `freshness`（`"complete"` | `"partial"`）与 `pendingGlobalKinds`；`severity` 过滤统一对齐 `error | warning | information | hint`，`cwtools.ai.queryTypes` 显式返回 `typeKnown: boolean`。
  - 工具失败信号对齐：LSP 命令返回 `ok: false` 时在扩展与共享契约层统一标记为工具失败；`find_references` 在索引未就绪退化为词法扫描时返回 `status: "partial"`、`degraded: true` 与 `warnings`；`get_diagnostics` 指定不存在的 `file` 时精确报错 `file_not_found`（并归一化反斜杠与 `./` 前缀）；`explore_pdx_project` 校验 `exact` 布尔类型；LSP 探测遇到 `unavailable` 时立即失效缓存（`cwtools-mcp` `9caa698`、`dsh-cwtool` `d2f8a0e`）。
  - English: [Fix] Deduplicate `cwtools.ai.getAllDiagnostics` by lowercase file path, line, column, code and message at the LSP aggregation boundary, add `freshness` (`"complete"` | `"partial"`) and `pendingGlobalKinds`, align `severity` filtering across `error | warning | information | hint`, and return `typeKnown: boolean` from `cwtools.ai.queryTypes`. Tool failure signals now surface `ok: false` LSP responses as tool errors, report lexical fallback in `find_references` as `status: "partial"` (`degraded: true`), return `file_not_found` when `get_diagnostics.file` targets a missing file, validate `explore_pdx_project.exact` as a boolean, and invalidate the readiness cache on `unavailable` (`cwtools-mcp` `9caa698`, `dsh-cwtool` `d2f8a0e`).

## [2.35.0] - 2026-11-07

### 内置 Agent 收敛为 Paradox 单 Agent / Built-in Agent Convergence to a Single Paradox Assistant

- **[架构] 退役通用/混合领域、命令工具与多 Agent 编排（Retire General/Hybrid Domains, Command Tools, and Multi-Agent Orchestration）**：
  - 能力领域收敛为单一 `paradox` 领域、调度模式收敛为 `single`：`AgentRuntimeDomain`、`AgentDispatchMode` 与 `AgentExecutionStrategy` 同步收窄，`AgentMode` 移除 `utility`、`orchestrator`、`script`，输入区的领域下拉与切换协议一并移除。旧话题与 V4 checkpoint 中持久化的 `'general' | 'hybrid'` 领域、`'parallel' | 'specialist'` 调度模式在读取时自动归一化为 `'paradox'` 与 `'single'`，历史会话照常打开。
  - 模型可见工具面裁剪：移除命令与进程工具 `run_command`、`manage_process`，以及多 Agent 编排与团队协作工具 `dispatch_agents`、`query_blackboard`、`merge_results`、`cancel_dispatch`、`team_send_message`、`team_members`、`team_close`、`team_task_create`、`team_task_list`、`team_task_update`；`git_ops`、`web_search`、`web_open`、`web_find`、`mcp_call`、媒体转换/部署工具与全部 Paradox 语义查询、受保护写入工具保留。历史话题中已记录的这些工具调用结果仍按原样渲染，只是不再可被调用。
  - 删除整套运行时模块：`ai/orchestrator/` 下的编排器、DAG 任务图、Agent Teams 运行时/邮箱/任务看板、Blackboard、质量门与子代理沙盒共 23 个模块，以及 `sandboxRunner`、`sandboxBroker`、`commandPreflight`、`permissionPolicy`、`permissionRequest`、`autoReviewer`、`processRegistry`；`client/extension/ai/` 净减超过 1.6 万行，本次提交整体净删除约 2.6 万行。
  - 配置与界面同步移除：`stellarisLanguageServices.ai.approvals.reviewer`、`approvals.reviewerProvider`、`approvals.reviewerModel`、`developer.disableSecuritySandbox`、`policy.preset`、`shell.commandRules`、`orchestrator.agentModels` 以及设置页的 Agent Profile 模型配置区块。已写入 `settings.json` 的旧键会变成未识别配置（原值保留但不生效），不影响扩展启动。
  - 保留的安全护栏：工作区路径包含校验、本地化 `.yml` 强制走 `write_localisation`（UTF-8 BOM）、`EvidenceGate` 语义预检、单文件写锁与 Plan 模式 `plan_write_only` 门禁；文件写入仍保留 `confirm`（写入前出 Diff 确认卡片）与 `auto`（直接写入）两档切换。订阅渠道池（Antigravity、Codex、Command Code、Kimi、MiniMax Code、Claude 订阅与号池）完全不受影响。
  - 提示词同步：`PROMPT_TEMPLATE_VERSION` 递增至 `11`，旧版本冻结的提示词缓存自动失效；系统提示词移除 Shell 命令、临时脚本、通用编码与多 Agent 编排说明。
  - 迁移建议：需要重型工程、Shell 执行或多子代理编排的场景，改用外部 Agent（DSH / Claude Code / Codex）通过 `cwtools-mcp` 桥接获得同等的 Paradox 语义能力。
  - English: [Architecture] The built-in Agent now runs as a single `paradox`-domain assistant: `AgentRuntimeDomain` narrows to `'paradox'`, `AgentDispatchMode` to `'single'`, `AgentMode` drops `utility`/`orchestrator`/`script`, and the composer's domain selector is removed, while persisted `'general' | 'hybrid'` domains and `'parallel' | 'specialist'` dispatch modes are normalized on load so old topics and V4 checkpoints still open. The model-visible surface loses `run_command`, `manage_process`, `dispatch_agents`, `query_blackboard`, `merge_results`, `cancel_dispatch` and the `team_*` tools (their recorded results in historical topics still render, but can no longer be called), and the 23-module `ai/orchestrator/` subsystem (orchestrator, DAG task graph, Agent Teams runtime/mailbox/task board, Blackboard, quality gate, sub-agent sandbox) is deleted together with `sandboxRunner`, `sandboxBroker`, `commandPreflight`, `permissionPolicy`, `permissionRequest`, `autoReviewer` and `processRegistry` — over 16k lines leave `client/extension/ai/` and about 26k lines leave the commit overall. The `approvals.reviewer*`, `developer.disableSecuritySandbox`, `policy.preset`, `shell.commandRules` and `orchestrator.agentModels` settings and the Agent Profile model section are removed; previously written keys become unrecognized configuration that stays in `settings.json` without effect. Workspace path containment, BOM-safe localisation writes, `EvidenceGate`, single-file write locks and the Plan-mode `plan_write_only` gate remain, file writes keep the `confirm`/`auto` switch, and the subscription channel pool is untouched. `PROMPT_TEMPLATE_VERSION` moves to `11`, and the system prompt drops shell, temporary-script, general-coding and multi-agent instructions. Users who need heavy engineering, shell execution or multi-agent orchestration should drive an external Agent (DSH / Claude Code / Codex) through `cwtools-mcp`.

### MCP 桥接全量对齐与受控领域写入 / MCP Bridge Alignment and Controlled Domain Writes

- **[特性] `cwtools-mcp` 0.2.9：只读工具全量对齐、受控领域写入、技能资源与 IDE 现场感知（MCP 0.2.9: Read-Only Alignment, Controlled Writes, Skills Resources and IDE Context）**：
  - 只读桥接白名单与 MCP 导出的工具 Schema 全量对齐，当前共 40 个只读工具：补齐此前缺失的 7 个 Shader 工具（`query_shader_symbol`、`query_shader_compile_unit`、`query_shader_platform_variants`、`query_shader_callers`、`explain_shader_reachability`、`validate_shader`、`compare_shader_with_vanilla`）与 `search_rule_capabilities`、`explain_scope`、`parse_pdx_fragment`、`query_inline_instantiation`、`analyze_pdx_flow`，桥接白名单少于导出工具列表的缺口消除。
  - 受控领域写入：新增 `--allow-domain-writes` / `--enable-writes` 开关，显式开启后暴露 6 个 Paradox 写工具——`write_localisation`（保留 UTF-8 BOM 与键值结构）、`typed_pdx_write`、`candidate_transaction`（写入前经过 CWTools 语法与规则预检）、`convert_image_to_dds`、`convert_audio`、`deploy_mod_asset`；未开启时仍严格只读拒绝，写工具不进入默认工具面。
  - 技能资源：新增 `cwtools://skills/catalog` 与 `cwtools://skills/<name>` MCP Resources，自动发现并暴露内置、项目级（`.agents/skills`、`.cwtools/skills`）与用户级（`~/.cwtools/skills`）四类 Paradox 技能。
  - IDE 现场感知与可视化联动：`get_ide_context` 只读返回当前激活编辑器文件、语言、光标行列、选区文本、未保存脏缓冲区、当前文件实时诊断，以及已打开的 CWTools 可视化面板（GUI / Entity / Particle / Solar System / Tech Tree / Event Chain / Targeting Weight）与结构摘要；`open_in_visual_editor` 可在对应面板打开或刷新指定文件（`auto | gui | entity | particle | solar_system | tech_tree | event_chain | target_weight`）并返回解析后的节点/结构摘要。
  - `cwtools-mcp` 0.2.9 已在其独立仓库发布并推送至 npm；扩展 VSIX 仍不内置 MCP 服务端，用户通过 `npx -y cwtools-mcp` 安装。
  - English: [Feature] `cwtools-mcp` 0.2.9 closes the gap between the extension bridge whitelist and the exported MCP tool schema — 40 read-only tools now, including the seven previously missing shader tools (`query_shader_symbol`, `query_shader_compile_unit`, `query_shader_platform_variants`, `query_shader_callers`, `explain_shader_reachability`, `validate_shader`, `compare_shader_with_vanilla`) plus `search_rule_capabilities`, `explain_scope`, `parse_pdx_fragment`, `query_inline_instantiation` and `analyze_pdx_flow`. A new `--allow-domain-writes` / `--enable-writes` switch opts into six Paradox write tools (`write_localisation` with UTF-8 BOM and key-structure preservation, `typed_pdx_write`, `candidate_transaction` with CWTools syntax and rule prechecks, `convert_image_to_dds`, `convert_audio`, `deploy_mod_asset`); without it the server stays strictly read-only and write tools stay out of the default surface. New `cwtools://skills/catalog` and `cwtools://skills/<name>` resources expose built-in, project-level (`.agents/skills`, `.cwtools/skills`) and user-level (`~/.cwtools/skills`) skills. `get_ide_context` returns the active editor file, language, cursor line/column, selection text, dirty buffers, live diagnostics and the open CWTools visual panels with structure summaries, while `open_in_visual_editor` opens or refreshes a file in the matching panel (`auto | gui | entity | particle | solar_system | tech_tree | event_chain | target_weight`). 0.2.9 is published to npm from its own repository; the VSIX still does not bundle the MCP server, which users install with `npx -y cwtools-mcp`.

### 文档与一致性 / Documentation and Consistency

- **[维护] 单源文档与发版工件同步（Single-Source Docs and Release Artifacts）**：
  - `README.md`、`ARCHITECTURE.md` 与 `AGENTS.md` 同步改写为单 Agent 现状，不再描述通用编码领域、`run_command` 的跨平台 Shell 解析、子 Agent 模型指派（`~/.cwtools/agent-models.json`）与项目级 MCP 服务器首次连接前的一次性批准。
  - 三语 NLS 词条、`release/package.json` 配置贡献与发版技能（`release-extension`）流程保持同步，版本号仍只以根目录 `package.json` 与 `release/package.json` 为唯一来源。
  - English: [Maintenance] `README.md`, `ARCHITECTURE.md` and `AGENTS.md` now describe the single-Agent reality and no longer mention the general coding domain, `run_command` cross-platform shell resolution, per-sub-agent model assignment (`~/.cwtools/agent-models.json`) or the one-time approval for project-level MCP servers. The three NLS catalogs, `release/package.json` contributions and the `release-extension` procedure stay in sync, and versions remain sourced only from the root and `release` manifests.

## [2.34.1] - 2026-11-06

### 校验热路径性能与分配优化 / Validation Hot-Path Performance and Allocation Reduction

- **[优化] 规则校验结果记忆化与服务重建分配收敛（Rule-Validation Memoization and Refresh Allocation Reduction）**：
  - `ValidationManager` 对已完成消费的规则校验结果做有界 LRU 记忆化（上限 1024 条，按规范化路径、Entity/Service 引用、资源与本地化纪元及 computed-data `Lazy` 求值态定键），命中时直接跳过 `RuleValidateEntity` 本体而保留全部下游汇总与过滤器；文件删除与编辑时主动剔除旧 Entity 条目，取消或中途取代的运行不入缓存。
  - 动态校验器的全工作区 `EntitySet` 改为按资源纪元单槽复用；`RulesWrapper`、冻结类型表、变量表与 alias 键表按不可变源引用共享缓存；staged processed-localisation 候选在 prepare 阶段解析并通过三层守卫（`proccessedLoc` 引用、parsed-source 身份、本地化纪元）原子发布，移除提交期重复全量重算；`forceRecompute` 仅替换已创建的 `Lazy` 实例，不再预热未求值项（`cwtools` 子模块 `559f4f24`）。
  - English: [Optimization] Memoize completed `RuleValidateEntity` results in a bounded 1024-entry LRU keyed by normalized path, entity/service reference, resource/localisation epochs, and computed-data `Lazy` state while keeping all downstream aggregation and filters intact; reuse the dynamic-validator workspace `EntitySet` snapshot per resource epoch; cache `RulesWrapper` and frozen type/var/alias maps by immutable source identity; stage processed-localisation command candidates during prepare with a three-layer commit guard instead of recomputing on commit; and limit `forceRecompute` to already-created `Lazy` instances (`cwtools` submodule `559f4f24`).

### Stellaris 4.5.3 规则同步与参数漂移检测 / Stellaris 4.5.3 Rules Sync and Parameter Drift Detection

- **[维护] 同步 Stellaris 4.5.3 规则与命令块参数校对（Stellaris 4.5.3 Rules and Command Parameter Reconciliation）**：
  - 同步 4.5.3 规则基线与 Shader ABI 目录（471 条 catalog 与 13 条 renderer contract 完整保留）：`common/game_rules.cwt` 的 `species_has_uncapped_habitability_on_planet` 与 `_on_ship` 补齐 `from = country`；`localizations.log` 基线对齐 4.5.3，同时保留 `localisation.cwt` 的 `GetIcon = any` 与宽范围 `GetNamePlural` 兜底以避免原版职业调用误报。
  - `tools/rules-sync/report.ts` 新增命令块第一层花括号参数键提取与并列块并集比对（`parameterDrift`），并据此补齐 4.5.3 公告与历史漏检参数：`transfer_pop_amount` 新增可选 `keep_automodding = bool`，`total_system_workforce_with_job_tag` 补齐 `limit` 触发器块，`create_country` 补齐 `ruler` 与 `flag.use_ship_color`（`cwtools-stellaris-config` `1aba83ae`、`cwtools-mcp` `57116f4`）。
  - English: [Maintenance] Sync Stellaris CWT rules and shader ABI catalogs to 4.5.3 (`from = country` on `species_has_uncapped_habitability_on_planet` / `_on_ship`, updated `localizations.log` baseline while keeping the `GetIcon = any` / `GetNamePlural` overrides in `localisation.cwt`), add brace-depth-1 command block parameter drift reporting (`parameterDrift` with sibling-block union) to `tools/rules-sync/report.ts`, and reconcile command parameters in CWT rules (`transfer_pop_amount.keep_automodding`, `total_system_workforce_with_job_tag.limit`, `create_country.ruler`, and `flag.use_ship_color`; `cwtools-stellaris-config` `1aba83ae`, `cwtools-mcp` `57116f4`).

## [2.34.0] - 2026-10-27

### Kimi K3.1 双线模型刷新 / Kimi K3.1 Dual-Line Model Refresh

- **[特性] Kimi 两条线路默认升级到 K3.1，并由实时目录驱动模型、窗口与思考档位（Kimi K3.1 Defaults and Live-Catalog Capabilities）**：
  - `kimi` 线路默认改为 `kimi-k3.1-pro` 并新增 `kimi-k3.1-pro-highspeed`；`kimi-code-plan` 默认改为 `k3.1-pro` 并新增 `k3.1-pro-highspeed`，K3、K3-256K 与 `kimi-for-coding(-highspeed)` 仍可选。上游已下线的 `kimi-k2.5` 从该线路内置选项中移除，K2.6/K2.7 与其他供应商的兼容条目不受影响。
  - 随包目录改为逐模型声明窗口与能力，实时目录真正驱动订阅模型清单：解析 `limit.context`/`limit.input`、`think_efforts`、`reasoning_options` 与 `supports_thinking_type`，输入预算取窗口与输入上限的较小值；目录只给出档位而未给默认值时继承静态默认，K3.1 不会从 `max` 被悄悄降为 `high`；目录不可读时记录带模型名与错误详情的 debug 后安全回退静态能力。
  - 设置页、快捷档位切换与请求装配共用同一份目录解析结果，目录独有的有效档位原样进入 `reasoning_effort`，不再被静态规则二次映射。
  - 两条 Kimi 线路统一发送 `max_completion_tokens`（显式 `maxTokens` 仍优先），开放平台与订阅各取本线路的默认输出预算，不再把订阅的 32768 强抬为开放平台的 131072。官方价格按 MTok 记为 Pro 输入/输出 ¥13/¥68、高速版 ¥26/¥136，缓存命中比例分别为 0.1 与 0.05，不再因命中价同为 ¥1.30 而共用比例。
  - 复用既有 reasoning 三键检测与 `message.reasoning_key` 回写，不另建全局方言：K3.1 在两条线都保留每条 assistant 的 reasoning 字段；Kimi 的空正文工具调用省略 `content`；usage 接受顶层与 `choices[0].usage` 且缓存数量不重复累加，官方 `api.moonshot.ai` 与 `api.kimi.ai` 一并启用相应能力。修复 `kimi-for-coding` 因规则只匹配缩短名而未命中 `thinking.keep: "all"` 的问题。
  - `kimi-k2.5` 配置在读取有效配置时迁移到 `kimi-k3.1-pro`，覆盖主模型、快速切换、inline、翻译与 orchestrator 指派，只改内存不写回用户文件；K3.1 不可关闭思考，兼容档位 `none` 映射为 `low`。
  - 新增与更新目录解析、模型元数据、价格、快捷档位、请求装配、usage、缓存区域与迁移共 7 个单测文件。
  - English: [Feature] Both Kimi lines now default to K3.1: `kimi` moves to `kimi-k3.1-pro` with a new `kimi-k3.1-pro-highspeed`, `kimi-code-plan` moves to `k3.1-pro` with a new `k3.1-pro-highspeed`, while K3, K3-256K and `kimi-for-coding(-highspeed)` stay selectable. The withdrawn `kimi-k2.5` leaves the `kimi` line's built-in list (K2.6/K2.7 and other providers are untouched). The bundled catalog now declares per-model windows and capabilities and the live catalog really drives the subscription model list — `limit.context`/`limit.input`, `think_efforts`, `reasoning_options` and `supports_thinking_type` are parsed, the input budget takes the smaller of window and input limit, a directory that lists efforts without a default inherits the static default (so K3.1 is not silently dropped from `max` to `high`), and an unreadable catalog logs a model-named debug and falls back to static capabilities. Settings, the quick effort switcher and request assembly share one parse result, and directory-only efforts reach `reasoning_effort` verbatim instead of being remapped. Both lines send `max_completion_tokens` (an explicit `maxTokens` still wins) with per-line default output budgets, official pricing is ¥13/¥68 per MTok for Pro and ¥26/¥136 for the highspeed model with cache-hit ratios of 0.1 and 0.05, existing reasoning-key detection is reused (empty-content tool calls omit `content`, usage accepts top-level and `choices[0].usage` without double-counting cache), `api.moonshot.ai`/`api.kimi.ai` gain the same capabilities, and `kimi-k2.5` configs migrate in memory to `kimi-k3.1-pro` with `none` mapped to `low`. Covered by seven new or updated unit-test files.

## [2.33.0] - 2026-10-22

### 舰船顶部图标表 / Ship Top-Icon Sheets from Models

- **[特性] 从模型生成舰船顶部图标表（Ship Top-Icon Sheets from Models）**：
  - 新命令 `从模型生成舰船顶部图标表`（`cwtools.shipIcons.generateSheet`，Mod 工作区的编辑区右上角另有按钮）：选图形文化 → 按 `class` 分类多选 → 选舰船尺寸 → 保存，直接产出可替换的 `ship_sizes_top.dds` 与其 `_top_damaged` 破损版。产出按原版面板画法（1px 透明留白 + 1px 亮边框 + 上亮下暗渐变 + 近黑剪影 + 同色系光晕），破损态只换红色系，不挖缺口。
  - 解析与游戏一致：`icon` 经 `GFX_<icon>_top` 的 `default_frame` 决定帧位，`section_templates` → 实体 → `pdxmesh` 取网格，并沿 `attach` 链最多追四层（即使实体自带 pdxmesh）；分段几何按船体坐标合并、不施加 locator 平移，重复路径与重复告警都会去重。
  - 帧位冲突不再丢弃：先按定义帧位放（aligned），冲突的塞进空闲帧（packed），整张放满则加宽（widened）。输出通道给出可直接粘贴的 `spriteTypes` 片段——两条 sheet 精灵（带实际 `noOfFrames`）+ 每尺寸一对 `GFX_<尺寸名>_top` / `_top_damaged`，并附 `icon =` 清单，供逐船寻址。
  - 解析不出模型的尺寸不出现在列表里；需要强行指定时用尺寸列表顶部的手动入口，按尺寸写进工作区设置 `stellarisLanguageServices.shipIcons.meshOverrides`（实体名或 `.mesh` 路径，可多条，清空即恢复自动解析）。
  - 修复 `graphical_culture = no` 被当成文化名导致 148 个尺寸被隐藏的问题；物理碰撞代理与 alpha/additive 特效面片不进入剪影；投影改为固定 Y 向上（群星模型约定），修复高瘦模型被画成侧视的问题。新增 132 个单元测试。
  - English: [Feature] New command (`cwtools.shipIcons.generateSheet`, plus an editor-title button in mod workspaces): pick a graphical culture, a class category and the ship sizes, confirm the destination, and get a drop-in `ship_sizes_top.dds` plus its `_top_damaged` companion. Frames follow the vanilla panel (1px transparent gutter, 1px accent border, vertical gradient, near-black silhouette, same-hue glow) and the damaged sheet only swaps to the red palette. Sizes are resolved the way the game does — `icon` → `GFX_<icon>_top` frame, `section_templates` → entity → `pdxmesh`, following `attach` chains up to four levels even when the entity carries its own mesh — and section art is merged in authored hull space with duplicate paths and warnings collapsed. Icon-frame collisions are no longer dropped: aligned frames stay, the rest are packed into free frames, and the sheet is widened when it runs out. The output channel carries a paste-ready `spriteTypes` block (both sheets with the produced `noOfFrames`, a `GFX_<ship_size>_top` / `_top_damaged` pair per size) plus the `icon =` list, so every ship can reach its own frame. Sizes without geometry are hidden and can be supplied per size through the manual entry that persists to `stellarisLanguageServices.shipIcons.meshOverrides`. Also fixes `graphical_culture = no` hiding 148 sizes, keeps collision proxies and alpha/additive planes out of the silhouette, and projects with a fixed Y-up axis so tall models no longer render as side views. 132 new unit tests.

### 移除 WorkBuddy 与 OpenCode Go 线路 / Removal of the WorkBuddy and OpenCode Go Lines

- **[简化] 两条订阅线路整体下线（WorkBuddy and OpenCode Go Line Removal）**：
  - **解决什么**：`workbuddy-subscription`（WorkBuddy / CodeBuddy 订阅）与 `opencode-go`（OpenCode Go 套餐）不是本项目要服务的线路，却要长期维护账号、区域、网关契约与模型目录，并持续影响模型选择器、号池调度、计价与发布清单。
  - **删了什么**：WorkBuddy 整个 `client/extension/ai/workbuddy/` 模块（凭据、网关客户端、实时目录、离线兜底表、额度、身份、每日签到）、`aiService` 的运行时分支与 8 个公开方法、设置页卡片与三条 webview 消息、号池凭据原型；`opencode-go` 的内置供应商条目、协议格式函数、13 条模型上限、13 条计价与缓存折扣分支、provider 枚举与 nls 描述。相关测试同步收敛，不留 `.skip`。
  - **没动什么**：`opencode`（OpenCode Zen）线路、号池 / 额度内核与其余五条订阅线路完全不受影响；历史 CHANGELOG 条目与已实现笔记保持原样，旧 WorkBuddy 笔记归档并交叉链接到新决策笔记。
  - English: [Simplification] The `workbuddy-subscription` (WorkBuddy / CodeBuddy) and `opencode-go` (OpenCode Go) lines are gone: the whole WorkBuddy module (credentials, gateway client, live catalog, offline table, quota, identity, daily check-in), its aiService runtime branches and eight public methods, its settings card and three webview messages, and its pool credential prototype are removed, along with the OpenCode Go provider entry, wire-format function, 13 model limits, 13 price entries, cache-discount branch, provider enums and nls descriptions. The `opencode` Zen line, the account-pool and quota kernels and the remaining five subscription lines are untouched; shipped changelog entries and implemented notes stay as history, and the old WorkBuddy note is archived with a cross-link to the new decision note.

## [2.32.1] - 2026-10-19

### Agent 技能沉淀与路径边界修复 / Agent Skill Saving and Path Boundary Fixes

- **[修复] `save_skill` 默认披露与经验库/技能路径保护重定向（`save_skill` Disclosure and Recoverable Write Redirect）**：
  - 将 `save_skill` 纳入 `file_write` 披露组，工作区写入轮次启动时默认对模型可见；在 `explore`、`planner`、`reviewer` 内置 Profile 白名单及 `read_only` 调度授权检查中补齐 `run_skill` 与 `save_skill`，并在系统提示词中明确引导使用 `save_skill` 沉淀技能、禁止直接读写宿主自动管理的 `experience.json` / `experience.md`。
  - 修复 `.cwtools` 路径别名在存在 `topicId` 时将裸 `.cwtools` 及 `.cwtools/skills`、`.cwtools/experience.md` 等工作区共享项误重写到 `workspaceStorage/.../topics` 的问题；当模型误用 `write_file`/`edit_file`/`replace_lines` 直接写技能目录或 `experience.json` 时，返回可恢复的 `save_skill` 引导错误，不再触发 `outside the writable roots`（`policy_denied`）直接中止整轮对话。
  - English: [Fix] Put `save_skill` in the `file_write` disclosure group so workspace-write turns expose it by default, allow `run_skill` and `save_skill` across the `explore`/`planner`/`reviewer` profiles, keep shared `.cwtools` segments (`skills`, `experience.md`, `mcp.json`, `hooks.json`) rooted in the workspace instead of private topic storage, and return a recoverable `save_skill` redirect instead of a run-terminating `outside the writable roots` denial when generic file-write tools target skill directories or `experience.json`.

## [2.32.0] - 2026-10-19

### 审批边界与对话持久化 / Approval Boundary and Chat Durability

- **[特性] 审批审阅模型可独立配置（Configurable Approval Reviewer Model）**：
  - 新增 `stellarisLanguageServices.ai.approvals.reviewerProvider` 与 `approvals.reviewerModel`：可以把「是否批准这次工具调用」交给更便宜、稳定、支持 JSON 输出的专用模型，留空沿用主模型；改动即时生效，无需重建 reviewer 或重启扩展宿主。设置页 Agent 区新增对应下拉与输入框，provider 为空时明确标注「继承对话模型」。
  - 审批器现在能看见「本次执行离开了沙箱」：`unsandboxed` 进入审批 payload 与系统提示，两条不经模型直接放行的规则快路径在无沙箱执行时失效，且这类决策既不读也不写记忆批准缓存。
  - English: [Feature] `approvals.reviewerProvider` / `approvals.reviewerModel` hand approve/deny to a cheaper JSON-capable model (empty = inherit the conversation model), applied without rebuilding the reviewer or restarting the extension host. The reviewer now sees `unsandboxed` in its payload and system prompt; the two rule fast-paths are disabled for unsandboxed runs, and those decisions neither read nor write the remembered-approval cache.
- **[特性] 无强制沙箱后端时的「批准一次」降级（Consent-Based Degradation Without a Sandbox Backend）**：
  - 在没有可验证沙箱后端的主机（例如部分 Windows 环境）上，命令执行不再直接抛出 `SandboxUnavailableError` 让模型停住，而是降级为需要用户逐次确认的执行；paradox-coder 子代理的命令能力在策略层与物理层之间也已对齐，不再被硬编码白名单拦死。
  - English: [Feature] On hosts without a verifiable sandbox backend, command execution degrades to consent-based execution instead of dead-ending with `SandboxUnavailableError`; the paradox-coder sub-agent's command capability is now consistent between the policy and enforcement layers.
- **[修复] 话题历史重启后不再丢失（Chat Topic History Durability）**：
  - 修复「重启后已归档对话消失」：话题存储改为原子写入，读取失败时不再静默当成空列表回写（此前会形成「解析失败 → 内存空 → 覆盖写空」的不可逆链路），单条损坏也不再被永久删除。
  - English: [Fix] Chat topics now use atomic writes and survive read failures: a parse error no longer silently resets the store to an empty list that is then written back, and a single corrupt record is no longer dropped permanently.

### 仓库与许可 / Repository and License

- **[维护] 仓库脱离 fork 网络与许可双署名（Standalone Repositories and Dual Attribution）**：
  - `cwtools-vscode` 与子模块仓库 `cwtools`、`cwtools-stellaris-config` 已从上游 fork 网络脱离，改为同名独立仓库；`.gitmodules`、子模块指针与所有仓库链接保持不变。MIT 协议补全为「保留上游署名 + 追加本项目署名」，并列出 `src/LSP` 与三个子模块等衍生来源。
  - English: [Maintenance] The root repository and the `cwtools` / `cwtools-stellaris-config` submodules left the upstream fork network and are now standalone repositories under unchanged URLs; `.gitmodules` and every repository link stay as they were. The MIT license now carries both the upstream notice and this project's attribution, listing `src/LSP` and the submodules as derivative sources.

## [2.31.0] - 2026-10-15

### 舰船索敌权重工具链 / Ship Targeting Weight Toolchain

- **[特性] 索敌权重分析面板（Targeting Weight Analysis Panel）**：
  - 新命令 `cwtools.targetWeights.open` 与编辑器右键「在光标处打开索敌权重面板」：完整还原 Stellaris 4.5.2 反编译的两阶段乘法链（舰船层尺寸/闪避/存活时间因子 × 武器层精度/追踪/伤害修正），纯 CSS 条形图逐因子可视化，VETO 与 `use_ship_main_target` 有专门横幅，中英双语。
  - 武器模板从工作区与 vanilla 一并提取，全部字段可编辑、无模板也可手动分析，缺省项明确标注「估算」而非假装来自模板。
  - English: [Feature] New targeting-weight analysis panel (`cwtools.targetWeights.open`, plus an editor context-menu entry that preselects the component template at the cursor): it reproduces the decompiled 4.5.2 two-stage multiplicative chain with pure-CSS per-factor bars, dedicated VETO / ship-main-target banners, and bilingual UI. Weapon templates are extracted from workspace and vanilla; every field is editable and defaults are explicitly marked as estimated.
- **[特性] AI 工具 `query_targeting_weight` 与 Agent 技能（Agent Tool and Skill）**：
  - 纯计算模块同时接入 Agent 工具注册表与 MCP 只读面（cwtools-mcp 0.2.8 已发布 npm，共 37 个工具）；新 Agent 技能 `stellaris-targeting-weights` 内置两阶段公式、10/50 tick 节流、19 个 defines 速查与十条常见误区。
  - English: [Feature] New pure-computation tool `query_targeting_weight`, wired into both the in-extension agent and the read-only MCP surface (cwtools-mcp 0.2.8 on npm, 37 tools), plus a `stellaris-targeting-weights` agent skill carrying the formula, tick throttling, defines and common misconceptions.
- **[特性] CWT 规则补全与 modifier 文档进 hover（Rules and Hover Docs）**：
  - `target_weights` 键按 `<ship_size>` 强类型（vanilla 取证）、15 个武器字段的公式注释、20 个 NCombat/NShip defines、`shipsize_$_target_weight_mult` alias（cwtools-stellaris-config `bcccad4`）；typed modifier 的 `###` 文档注释接入 hover（cwtools `107dee77`）。
  - English: [Feature] CWT rules: `target_weights` keys typed as `<ship_size>` (vanilla-verified), formula docs for 15 weapon fields, 20 NCombat/NShip defines and the `shipsize_$_target_weight_mult` alias; typed-modifier `###` documentation now surfaces in hovers.
- **[特性] 新诊断 CW290（Weapon accuracy/tracking Range Warning）**：
  - 武器组件 `accuracy`/`tracking` 超出 [0.0, 1.0] 时给 Warning（中英双语）：引擎命中率公式把它当概率夹取，越界值只会在游戏日志中报错，脚本层原本完全静默。
  - English: [Feature] New diagnostic CW290 (Warning, bilingual): weapon component `accuracy`/`tracking` outside [0.0, 1.0] — the engine clamps them as probabilities and only logs to the game error log.

### 面板实测迭代 / Hands-On Panel Iterations

- **[修复] 分析死路与六点可用性（Analysis Dead-End and Usability Fixes）**：
  - webview 在顶层误读 host payload 导致分析死路（「请先选择模板」）、reveal 失效、字段渲染 undefined；武器列表合并工作区 + vanilla 并带本地化显示名与输入筛选；目标 ship_size 由扫描结果提供全量候选；武器字段区 CSS grid 修复（不再逐字竖排）。
  - English: [Fix] The webview read the host payload at the top level, dead-ending analysis and breaking reveal; the weapon list now merges workspace and vanilla entries with localised display names and filter-as-you-type; target ship_size candidates come from the scan; the weapon-fields grid no longer wraps one character per line.
- **[修复] vanilla 数值与船型真实来源（CSV Stats and Real Ship Sizes）**：
  - vanilla 武器战斗数值在 `common/component_templates/*.csv` 而非 txt：按表头映射合并进模板空缺字段（显式 txt 值优先，CSV 填充项带徽标）；目标船型下拉列出工作区 + vanilla 真实 ship_size 并预填 σ/闪避/最大 hull（跨 root 解析 `@` 脚本变量）；本地化跟随显式语言设置，否则跟随 VS Code UI 语言。
  - English: [Fix] Vanilla weapon combat stats live in component_templates CSV files, not the txt templates — they are merged with header-driven column mapping (explicit txt values win, CSV-filled fields carry a badge); the target ship-size dropdown lists real sizes with sigma/evasion/max-hull prefilled; localisation follows the explicit language setting, then the VS Code UI language.
- **[特性] 自绘 ComboBox 与 inline_script 字段级展开（ComboBoxes and inline_script Expansion）**：
  - 三个选择器（预设/武器/船型）换成限高、可子串筛选、键盘导航的自绘 ComboBox；解析 `$other_key$` 本地化引用链（工作区索引 + vanilla 惰性键值表），解不出的成对 `$key$` 回退为裸 id。
  - 字段级 inline_script 展开：`$param$` 插值（含拼接标识符）、`@[…]` 四则表达式与脚本变量求值、嵌套调用 BFS（damage_type/fixup 链，深度上限 2）。全参数化 mod（如 Kuat Ancient Empire）武器从 0 → 80 件入列，vanilla 114 件回归不变。
  - English: [Feature] Self-drawn ComboBoxes (bounded height, substring filter, keyboard nav) replace native select/datalist; `$other_key$` localisation reference chains are resolved; field-level inline_script expansion interpolates `$param$` (including composed identifiers), evaluates `@[…]` arithmetic with scripted variables, and expands nested calls (damage_type/fixup chains) up to depth 2 — fully parameterized mods such as Kuat Ancient Empire went from 0 to 80 listed weapons, with the vanilla 114 unchanged.

## [2.30.0] - 2026-10-14

### 诊断刷新与校验修复 / Diagnostics Refresh and Validation Fixes

- **[修复] 定义变更后引用方诊断免重启刷新（Reference Revalidation Without Restart）**：
  - **解决什么**：在 `common/technology/` 等普通类型目录新增/修改/删除定义后，引用它的文件持续报「不存在」，只有重启插件才恢复。根因有二：引用方发现被路径白名单挡死（只认 events 与 scripted 目录）；且纯类型索引提交不会重建校验服务冻结的取值集合。
  - **修复方式**：引用方发现改为类型引用索引驱动并覆盖所有类型定义目录（输入取「编辑前 ∪ 提交后」并集，新增定义也能找到引用方）；普通 `type[...]` 键的语义变更在编辑与删除两条路径上都升级为增量服务重建；events 的 id 集合变更同样纳入。**全程不触发全量刷新**，内存占用与之前持平。
  - English: [Fix] Adding, editing or deleting a definition in ordinary type directories (e.g. `common/technology/`) no longer leaves referrers reporting "does not exist" until restart. Reference discovery now runs through the type-reference index for every type-defining path (fed by the pre-/post-commit definition union), and ordinary type-key semantic changes escalate to an incremental service rebuild on both the edit and the delete path — no full refresh is ever triggered.

- **[修复] 引用方后台自动刷新（Background Referrer Refresh）**：
  - events 引用方过去只标脏不驱动，要点开文件才刷新；且所有定义路径的后台重算走「只发布动态展开域」的旧管线，「technology 不存在」这类规则域诊断（CW240）永远等不到重发。现在所有定义路径的引用方统一走新的规则域后台重算管线：完整校验、完整发布，并保留 300ms 防抖、每批 500 上限、补全期间让位等全部节流护栏。
  - English: [Fix] Referrers now revalidate in the background. Previously event referrers were only marked stale until focused, and the background pipeline republished only the dynamic-expansion domain, so rule-domain errors such as CW240 never cleared on their own. All definition paths now share a rule-domain background drain with the existing throttles intact.

- **[修复] AI 建文件后诊断不刷新（AI-Created Files Now Validate）**：
  - AI 工具写出的新文件此前几乎收不到 didOpen（服务器恒回 ok 短路了兜底），且「从未校验」被误当「陈旧无错」——新文件表现为假空诊断。现在写后对未打开文件总是补 didOpen，服务器通过 `validated` 字段显式区分「从未校验/陈旧」，客户端识别后立即触发校验而不是干等超时。
  - English: [Fix] Files created by AI tools now actually validate: the client always emits didOpen for unopened files after a write, and the server's new `validated` flag lets the client tell "never validated" apart from "stale" instead of waiting out a timeout and reading the stale Problems panel.

- **[特性] 新命令「重新校验全部文件 / Revalidate All Files」**：
  - 命令面板新增手动兜底：优先调服务器端 `cwtools.ai.revalidateAll`（全局失效 + 有界分批排空，本地化域走整批刷新），旧服务器自动回退为客户端分批 `revalidateFiles`。带中英进度与完成提示。
  - English: [Feature] New "Revalidate All Files" palette command: prefers the server-side `cwtools.ai.revalidateAll` (global invalidation with bounded batched draining, localisation handled by the batch refresh) and falls back to batched `revalidateFiles` on older servers, with bilingual progress reporting.

- **[优化] 引用穷举扫描记忆化与索引缓存加固（Reference Scan Memoization）**：
  - scripted 目录的引用发现兜底（全工作区 AST 遍历）现在按资源纪元记忆化（512 条有界），同一文件多个定义的编辑不再重复全库扫描；类型索引提交现在主动清理引用索引缓存，正确性不再依赖上层升级分支这条隐性约定（上游 cwtools 子模块 `6a3b43c0`）。
  - English: [Optimization] The exhaustive reference-scan fallback is now memoized per resource epoch (bounded at 512 entries), and type-index commits clear the reference-index cache themselves instead of relying on an implicit upstream escalation contract (cwtools submodule `6a3b43c0`).

## [2.29.0] - 2026-10-13

### Agent Skill 体系与 Home 配置 / Agent Skills and Home Configuration
- **[特性] `/skill` 斜杠直呼（Slash Skill Invocation）**：
  - **解决什么**：Agent Skill 过去只能由模型自己判断「相关」后调用 `run_skill`——技能名与描述躺在系统提示的索引里，正文要等模型主动取。用户明确知道自己要哪个技能时，仍要多打一轮模型、指望它选对并记得调用。
  - **两种形态**：新增 `/skill <技能名> [参数]` 与 `/skill:<技能名> [参数]`，解析后收敛到同一结果；命令弹窗按已安装技能自动补全，名字过不了 `^[A-Za-z0-9._-]+$` 的技能不 advertise（否则冒号形态会把名字拆成「名字 + 参数」）。
  - **命中即起一轮**：SKILL.md 正文包成 `<skill name="…">` 注入该轮用户消息，用户看到的仍是 `/skill release-extension` 而非数万字正文；不切任务模式、不改域、不改权限档。
  - **allowed-tools 与 `run_skill` 完全同源**：策略挂在 `run:<runId>` 上，随 run 的 finally 清理；同一 run 再加载第二个技能取**交集**，绝不放宽。
  - **目录热刷新**：会话中途 `save_skill`、设置页安装或删除技能后重发命令目录，已打开的弹窗立即看到新命令，不必重开面板。
  - English: [Feature] Slash skill invocation. A skill previously had to be discovered by the model and loaded through `run_skill`; `/skill <name>` and `/skill:<name>` now load it directly. The SKILL.md body is injected into the turn's user message, and the skill's `allowed-tools` narrows the run exactly as `run_skill` does, keyed on the run id and intersected rather than widened when a second skill loads. The command catalog is resent whenever the installed skill set changes, so an open completion popup updates immediately.

- **[特性] 用户级 Home 配置 `~/.cwtools`（Home-Level Configuration）**：
  - **技能**：`~/.cwtools/skills` 成为用户级安装目标，与项目级 `.agents/skills`、`.cwtools/skills` 及扩展内置目录按优先级合并扫描；旧 `globalStorage` 目录只读保留，不迁移不删除。
  - **MCP 三层合并**：设置项 < `~/.cwtools/mcp.json`（用户级）< `.cwtools/mcp.json`（项目级），同名后者整体覆盖；**项目级服务器首次连接前必须一次性批准**（配置文件改动后需重新批准），因为随仓库分发的配置等同于 clone 即执行任意 stdio 命令。未批准的项目级服务器不参与动态工具披露，内联补全永不连接项目级 MCP。
  - **供应商与子代理模型**：`~/.cwtools/providers.json` 声明额外供应商（端点、模型列表、API Key 用环境变量名引用），`~/.cwtools/agent-models.json` 按子代理 profile 指派模型；`~/.cwtools/CWTOOLS.md` 提供对所有工作区生效的全局指令。
  - English: [Feature] User-level `~/.cwtools` configuration. Skills install to `~/.cwtools/skills`; MCP servers merge settings < user file < project file with one-time approval required before a project-level server is ever spawned (a repo-shipped config is untrusted input, and inline completion never connects to one); extra providers, per-sub-agent models, and global instructions live in `providers.json`, `agent-models.json`, and `CWTOOLS.md`.

- **[特性] `save_skill` 模型可见工具（Agent-Saved Skills）**：
  - AI 可把会话中沉淀出的可复用流程写成技能：`project` scope 落到 `.agents/skills/<name>/SKILL.md`（Kimi Code 同一约定目录，保存的技能可跨 agent 通用），`user` scope 落到 `~/.cwtools/skills`。名称正则 + `path.resolve` 纵深校验防穿越，写盘走临时文件 + rename 原子落盘，重名默认拒绝。
  - 技能索引缓存改用目录签名（子目录名 + 每个 `SKILL.md` 的 `mtimeMs:size`），纯新增/删除技能也会使冻结提示指纹失效——此前新保存的技能不会刷新索引。
  - English: [Feature] `save_skill`. The agent can persist a reusable process as a skill (`.agents/skills/<name>/SKILL.md` for project scope, `~/.cwtools/skills` for user scope) with atomic writes and path-traversal guards, and the skill-index cache now keys on a directory signature so a pure addition or removal invalidates the frozen prompt fingerprint.

- **[修复] YAML 折叠标量 frontmatter 解析（Folded Block Scalars）**：
  - `description: >-`（Kimi Code / Claude Code 风格）此前被读成字面量 `">-"`，于是技能索引里模型看到的描述就是 `>-`，弹窗行也只有标签没有说明。`parseFrontmatter` 现在支持折叠与字面两族块标量（`>`/`>-`/`>+`/`|`/`|-`/`|+`）与缩进续行，SKILL.md 与项目 workflow markdown 共享同一份解析层。
  - 块以缩进为界终止：遇 `---` 结束符、列 0 的行、或比块缩进更浅的行即结束，绝不采用会吞掉后续 key 的宽松规则；折叠族续行以空格连接、块内空行成为段落换行，字面族保留换行。尾部 chomping 三态刻意等价（这些值只喂单值提示字段）。
  - English: [Fix] Folded block scalars in frontmatter. `description: >-` used to be read as the literal string `">-"`, so the skill index showed the model `>-` instead of the description. `parseFrontmatter` now handles the folded and literal block families with indentation-bounded termination (a `---` terminator, a column-0 line, or a dedent ends the block), shared by SKILL.md and project workflow markdown.

### AI Workflow 子系统移除 / AI Workflow Removal
- **[架构] 彻底移除 AI Workflow 子系统（Remove AI Workflow）**：
  - **为何移除**：它与 Agent Skill 高度重叠而实际价值接近于零。三个「真实行为」里，工具白名单与 `promptSupplement` 注入都已被 skill 覆盖；唯一看似独有的调度覆写，其 5 个内置 workflow 的 domain/intent/strategy **全部等于默认值**（`strategy: 'multi'` 一个都没用）。更糟的是白名单是写死的 32–45 个工具名，上游每加一个工具就会静默过期。
  - **移除面**：删除 `workflowRegistry` / `workflowI18n` / `workflowViewModel` 与 webview 的 workflow 模型（约 1,231 行）、`/workflow:*` 四条命令、`save_workflow` 工具全链路，以及 `projectProfile` 里指向已删实体的 5 条 `recommendedWorkflowByIntent` 悬空提示。
  - **行为回正**：激活 workflow 期间原本会**跳过整条自动模式路由**；移除后自动路由对所有轮次生效，`/plan`、`/execute`、`/explore`、`/review`、`/mode` 的钉住语义不变。
  - **旧数据安全**：历史话题里残留的 `workflowId`、`workflowReturnSchedulingState` 被忽略而非拒绝（旧实现里 `workflowId` 存在但回退态损坏会**整条丢弃话题**），`routingSource: 'workflow'` 降级为未知而不抛错。
  - English: [Architecture] Remove the AI Workflow subsystem. It overlapped Agent Skills while delivering almost nothing: two of its three real behaviours are covered by skills, and its five built-ins all resolved to the default domain/intent/strategy. Its hand-written tool allowlist silently rots as tools are added, and activating one skipped automatic turn routing entirely. The registry, i18n, view model, `/workflow:*` commands, and the `save_workflow` tool are gone; persisted topics still carrying `workflowId` or `routingSource:'workflow'` keep loading, with the legacy fields ignored and the legacy routing source degraded to unknown.

### MCP 服务器 / MCP Server
- **[维护] `cwtools-mcp` 发布 0.2.7（MCP 0.2.7）**：随扩展工具定义重新生成 MCP 工具 Schema——`query_project_profile` 的描述不再宣称已被移除的 workflow routing；同时带上 0.2.6 之后累积的 Schema 收紧（`get_pdx_block` 的 `line`/`column` 由 `number` 收紧为 `integer` + `minimum: 0`、`additionalProperties: false`，`analyze_diagnostic_error` 移除已废弃的 `reflection` 入参）。工具数仍为 36。根仓库子模块指针已提升到该发布提交。
  - English: [Maintenance] Publish `cwtools-mcp` 0.2.7 with the regenerated tool schema: `query_project_profile` no longer advertises the removed workflow routing, plus the schema tightening accumulated since 0.2.6 (`get_pdx_block` integer bounds, `additionalProperties: false`, the retired `reflection` parameter dropped from `analyze_diagnostic_error`). Tool count is unchanged at 36.


### PTC 模式移除与 NATIVE 统一 / PTC Mode Removal and Native Unification
- **[架构] 彻底移除 PTC（程序化工具调用）模式（Remove PTC mode）**：
  - PTC 自 v2.20.0 起是默认呈现模式：模型可见面收窄为 `run_code`，其余 90 余个工具收敛为 QuickJS/WASM 沙箱内的能力池。其唯一收益是每轮省下原生工具 Schema 的 token，代价却由宿主长期承担，并持续暴露四类结构性问题：工具结果在进入模型前被 `budgetToolResult` 按键去重与分段裁剪且 `totalMatches` 只统计入列条数、脚本把沙箱不可用等失败当作数据继续执行（`exitCode` 不在失败判据内）、3000 余行自研运行时（`runCode.ts` + 2618 行手写词法类型擦除器）缺陷密度高、`RUN_CODE_BLOCKED_TOOLS` 使 16 个工具在 PTC 下不可达。真正省 token 的机制是与 PTC 无关的动态工具披露，因此 PTC 的边际收益不抵其维护与缺陷成本。
  - 现统一为 **NATIVE 标准函数调用**单一路径：删除 `run_code` 工具与 QuickJS 沙箱、`ToolPresentationMode` 类型及在配置/话题/面板/运行选项上的全部字段、`PTC_DIRECT_TOOLS` 直连拦截与 SDK 提示词注入、`quickjs-emscripten` 依赖及其 5 个传递依赖，净删除约 3000 行。
  - 界面同步协调移除：输入栏的「工具调用模式」触发器与下拉、设置面板的「工具调用模式」三选一、`release/package.json` 的配置贡献项与三个 NLS 文件的词条、PTC 子调用徽标与缩进样式；历史话题里已存的 `run_code` 与子调用行在渲染前被过滤，不再显示。
  - 旧数据安全降级：`readStoredTopic` 是白名单式重建，历史 JSON 中残留的 `"ptc"` / `"hybrid"` 既不报错也不会被写回，下次保存自然消失，无需迁移脚本。
  - English: [Architecture] Remove PTC (Programmatic Tool Calling) entirely and unify on NATIVE standard function calling. PTC was the default since v2.20.0: the model saw only `run_code` while every other tool became a capability pool inside a QuickJS/WASM sandbox. Its only benefit was saving per-turn schema tokens, while it kept producing four structural defects — tool results were deduplicated and segmented by `budgetToolResult` before reaching the model with no true total, scripts treated a missing sandbox backend as data because `exitCode` is not a failure signal, the ~3000-line in-house runtime (including a 2618-line hand-written lexical type eraser) carried a high defect density, and `RUN_CODE_BLOCKED_TOOLS` made 16 tools unreachable. Dynamic tool disclosure is the mechanism that actually saves tokens and it is unrelated to PTC. The codebase now has a single native path: the `run_code` tool, the QuickJS sandbox, the `ToolPresentationMode` type and all its config/topic/panel/runner fields, the direct-call guard, the injected SDK prompt, and the `quickjs-emscripten` dependency tree are gone. The UI is removed in step — composer mode trigger, settings dropdown, the contributed configuration entry with its NLS strings, and the PTC subcall badge/styling — and historical `run_code` steps are filtered out before rendering. Old topics degrade silently: `readStoredTopic` rebuilds by whitelist, so leftover `"ptc"`/`"hybrid"` values neither fail nor get written back.

## [2.28.0] - 2026-10-10

### 原版读取链路修复 / Vanilla Read Path Fixes
- **[修复] PTC 模式提问与原版脚本读取（PTC Questions & Vanilla Reads）**：
  - **PTC 模式下无法提问**：三道闸门同时关掉了 `ask_user_question`——面向模型的工具面收窄到只剩 `run_code`、PTC 直调守卫拒绝其它工具、`RUN_CODE_BLOCKED_TOOLS` 又把它排除在 `run_code` 能力池外。第三道必须保留：该工具等待人类、没有超时，而 `run_code` 有 300 秒预算，塞进程序里会掐断用户的长考。改为把它暴露为第二个直调工具，`PTC_DIRECT_TOOLS` 成为投影与守卫共用的唯一真相来源。
  - **原版文件搜得到读不到**：grep 从 `getConfiguredGameRoots()` 解析自己的根并返回相对路径，而 `read_file` 把相对路径锚在工作区根，绝对根在 `GrepResult` 投影时被丢弃；同时已配置的原版根只下发给委派的子代理，主 Agent 只能猜盘符然后收到 ENOENT。这从来不是沙箱拒绝——`resolveReadablePathInput` 接受任何可读本地路径。现在原版命中返回绝对路径并附上扫描根，主 Agent 的提示词也会陈述由 cwtools 自己解析出的根。
  - English: [Fix] PTC user questions and vanilla read paths. `ask_user_question` was unreachable in PTC mode (the default) because three independent gates each closed it; the `run_code` exclusion must stay (a human wait has no timeout while `run_code` has a 300s budget), so it is now a second direct-call tool with `PTC_DIRECT_TOOLS` as the single source of truth. Separately, vanilla files could be searched but never read: grep returned paths relative to roots that `read_file` does not anchor to, and the configured game roots reached delegated children only. Vanilla matches now carry absolute paths plus the scanned roots, and the main agent prompt states the roots cwtools itself resolved. This was never a sandbox refusal.

### 设置页草稿保护 / Settings Draft Preservation
- **[修复] 登录刷新不再重置未保存的设置草稿（Draft-Safe Repaint）**：
  - 为订阅线路登录时，设置页会退回已保存的供应商：负责重绘的签名把账号状态和表单输入混在一起，因此一次只改账号状态的推送也会用 `current` 重建整个表单，把供应商下拉、Endpoint、模型、上下文窗口与推理档位一起冲掉。
  - 现在把「重建表单」与「重绘账号卡」拆开：`keepDraft` 在一处判定（`!reloadForm && !settingsSavePending && settingsHasUnsavedDraft()`）并在写入任何字段前短路，草稿、字段值与未保存基线一并保留；只重绘账号卡，且按当前选中的线路绘制而非已保存的线路。
  - 同时修掉同一渲染路径上的两个相邻缺陷：内联补全供应商把 `current.inlineCompletion?.provider` 与 `''` 比较，导致「- 与对话相同 -」永远选不中；页面的显示/隐藏逻辑原本重复在两处，现由 `presentSettingsPage` 共用。
  - English: [Fix] Keep the settings draft when a sign-in refresh repaints. The re-render signature mixed account state with the form's own inputs, so a push that changed only account state rebuilt the whole form from `current` — resetting the provider, endpoint, model, context window and reasoning effort together. The form rebuild is now split from the account repaint, with `keepDraft` decided in one place and short-circuiting before any field is written. Two adjacent defects are fixed with it: "- Same as chat -" could never be selected for inline completion, and the page's show/hide was duplicated across two call sites.

### WorkBuddy 离线模型表与推理档位 / WorkBuddy Offline Catalog & Reasoning Depth
- **[特性] 登录前即可选择模型、并暴露推理深度（Offline Model Table & Thinking Depth）**：
  - **模型列表为空**：此前 `defaultModel: ''` 且 `models: []`，设置页又把网关上实时拉取的 `/v3/config` 目录当成唯一来源，于是网关不可达或尚无凭据时下拉框空空如也。新增随包发出的离线表（网关目录逐字转录：30 个国区、25 个国际区、8 个共享，共 47 个唯一 id），并让每次查找都「实时缓存优先、离线表兜底」。
  - **区域语义**：无区域信息时返回两区并集（两区列表并非嵌套）；凭据给出区域后按区过滤——向一个不提供该模型的区域请求会返回 400 code 11102。
  - **推理深度被隐藏**：`getModelReasoningCapability` 没有 workbuddy-subscription 分支，回落到 `NO_REASONING`，Webview 据此渲染成 `display:none`。新增分支复用与请求路径相同的解析器，保证卡片与请求对某一档位的判断永远一致；只有网关声明可跳过思考的模型才提供 `none`，非推理模型仍然不显示控件。
  - **两处实测陷阱**：13 条随包条目在自己的 low/high/max 阶梯之外声明了 `medium` 默认值，因此在读取时收敛默认值（不收敛就发送会丢掉该字段，网关随即返回空的 `reasoning_content`）；两个来源都不认识的 id 现在返回 `undefined`，而不是把一个未经验证的档位放行。
  - English: [Feature] WorkBuddy offline model table and reasoning depth. The dropdown was empty before sign-in because the shipped provider had no models and the settings page treated the live gateway catalog as its only source; a verbatim transcription of that catalog (47 unique ids) now backs every lookup as a fallback. A region-less lookup yields the two-region union, and once a credential names the region the list is filtered, since asking a region for a model it does not serve answers 400 code 11102. The thinking-depth control was hidden because the capability resolver had no branch for this line and fell through to `NO_REASONING`; it now shares the request path's resolver, so the card and the request can never disagree. Two measured traps are handled rather than transcribed away: 13 entries declare a `medium` default outside their own ladder (converged at read time, since sending it unconverged drops the field), and an unknown id now returns `undefined` instead of passing an unvalidated level through.

### 引擎成本与规则锚定 / Engine Cost & Rule Anchoring
- **[修复] 成本注解重新锚定到 4.5.2 dump 并防止被规则同步冲掉（Re-anchored With Line Evidence）**：
  - `extract-engine-cost.cjs` 现在记录证据函数所在的签名行，每条断言都能在 dump 里打开核对，而不是按类名取信。
  - 新增 `merge-engine-cost.cjs` 作为 `## cost:` 的唯一写入方：逐命令比较，当提取器更粗糙时保留人工维护值（提取器能证明是循环，但分不清「全银河扫描」与「只扫描作用域对象的容器」）。
  - 子模块提升到重新锚定后的规则（1,224 条注解带行级证据）；新增回归测试锁定精选基线，让未来的日志 dump 大声失败而不是静默漂移。
  - English: [Fix] Re-anchor cost annotations to the 4.5.2 dump with line evidence. `extract-engine-cost.cjs` now records the evidence function's signature line so each claim can be opened in the dump instead of trusted by class name, and the new `merge-engine-cost.cjs` is the only writer for `## cost:`, keeping the maintained value whenever the extractor is coarser. The submodule is bumped to 1,224 re-anchored annotations, and a new regression test pins the curated baseline so a future log dump fails loudly. Also removes a one-off `test-server-initialize.cjs` probe and wires the perf tool tests into `test:perf`, which were never in any suite.

### 文档 / Documentation
- **[文档] Stellaris 战斗伤害结算文档（Combat Damage Resolution）**：新增 `docs/better_stellaris/16_combat_damage_resolution.md`（1,047 行）并接入文档索引。
  - English: [Docs] Add the combat damage resolution reference for Stellaris and link it from the documentation index.

### AI 设置保存健壮性 / AI Settings Save Resilience
- **[修复] 单个未注册配置项不再中断整次保存（Per-Key Configuration Writes）**：
  - **解决什么**：Linux 用户点「保存设置」后只看到输出通道里的 `Error handling webview message 'saveSettings'`，既没有「设置已保存」，其余设置也没有落盘，设置页卡在「正在保存…」。根因是保存流程由四十余次直写串成且没有 try：VS Code 只接受**已注册**的配置键写入，未注册的键会抛 `ERROR_UNKNOWN_KEY`，于是一行失败就带走了整次保存。
  - **补上缺失的注册**：`stellarisLanguageServices.ai.reasoningKey`（推理字段名覆盖，此前界面可改却写不进 `settings.json`）与 `stellarisLanguageServices.ai.endpoint`（历史单端点键的清理壳）此前未在扩展清单中声明，现已注册并补齐中英三份本地化描述。
  - **逐键容错**：每条配置写入各自 try/catch，失败只跳过该键并在输出通道点名报出，其余设置照常保存、成功提示照常给出。
  - **SecretStorage 写入刻意不吞**：钥匙串真的拒绝写入 API Key 时保存仍然中止——不能让用户以为供应商已经配置好。
  - English: [Fix] Per-key AI configuration writes. Saving settings used to be one un-guarded chain of `workspace.getConfiguration().update()` calls, so a single unregistered key (`ai.reasoningKey`, `ai.endpoint`) threw VS Code's `ERROR_UNKNOWN_KEY` and aborted the whole save — no success notification, no persisted settings, and a settings page stuck on "Saving…". Both keys are now registered with English and Chinese descriptions, every configuration write is individually guarded and reports the offending key in the output channel, and only the SecretStorage write for the API key is still allowed to abort the save so a keyring failure can never look like success.

## [2.27.0] - 2026-10-08

### Steam 创意工坊上传文件过滤 / Steam Workshop Upload File Filtering
- **[特性] 按忽略规则过滤上传内容（Ignore-Aware Upload Filtering）**：
  - **解决什么**：此前上传会把 Mod 文件夹里的每个文件一并交给 Steam——包括 `.git` 对象库、编辑器目录和构建产物，导致工坊物品体积虚胖甚至超出 Steam 限制。
  - **为何不能交给 Steam**：Steam 的内容接口只接受目录、没有逐文件过滤参数，也不读取任何忽略文件，因此过滤必须在扩展侧完成：先按忽略规则生成一份暂存副本，再把副本目录交给 Steam。
  - **gitignore 语义**：Mod 自带的 `.gitignore` 与 `.steamignore` 按 git 自身规则生效，支持否定规则（`!keep.log`）与按目录作用域（子目录的 `.steamignore` 只影响自身所在目录）。版本控制与编辑器元数据（`.git`、`.github`、`.vscode`、`.idea` 等）始终排除。
  - **零拷贝快路径**：没有任何内容需要排除时直接上传原目录，完全不做拷贝——无忽略文件的 Mod 行为与成本与该功能存在前完全一致。
  - **可见与可控**：上传结果报告实际上传与排除的数量；符号链接等无法逐字复制的条目会被跳过并在结果中列出，而非静默损坏。暂存副本在上传结束、失败或取消后必定清理。
  - **新设置项**：`workshop.useIgnoreFiles`（默认开启）与 `workshop.extraIgnorePatterns`（补充构建产物等忽略文件未覆盖的规则）。
  - English: [Feature] Ignore-aware Workshop upload filtering. Steam's content API only accepts a directory and applies no filtering of its own, so the extension now builds a filtered staging copy first. The mod's `.gitignore` and `.steamignore` are honoured with git semantics, including negation and per-directory scoping, and VCS/editor metadata (`.git`, `.github`, `.vscode`, `.idea`) is always excluded. A mod with nothing to exclude is uploaded directly with no copy at all. The result reports how many files were uploaded and excluded, symlinks are skipped and surfaced rather than silently corrupted, and the staging copy is always cleaned up. Adds `workshop.useIgnoreFiles` (on by default) and `workshop.extraIgnorePatterns`.

### 代码清理 / Code Cleanup
- **[工程] 移除未使用的文件与目录结构整理（Unused File Removal）**：清理仓库中未被引用的冗余文件。
  - English: [Chore] Remove unused files and tidy up directory structure.

## [2.26.0] - 2026-10-07

### Steam 创意工坊 Mod 上传 / Steam Workshop Mod Upload
- **[特性] 扩展内创意工坊直传面板（In-Extension Workshop Upload Panel）**：
  - **解决什么**：此前 Mod 创作者新建或更新工坊物品必须依赖外部工具或官方启动器，扩展内仅具备工坊路径感知能力，缺乏直接发布的闭环。
  - **全流程集成**：集成 `steamworks.js` 原生 SDK（Node-API 稳定绑定），提供独立的侧边栏上传视图（活动栏专属容器 `cwtools-workshop-panel`）与命令面板入口（`cwtools.workshop.upload`）。支持创建新工坊条目或更新既有条目，涵盖标题、描述、可见性、标签集、更新说明及内容目录的完整发布。
  - **双向同步与智能预填**：更新已有条目时通过 Steam UGC API 读回工坊上的实时长文本描述并预填表单；首次创建成功后自动将新分配的 `remote_file_id` 原子回写至 `descriptor.mod`。
  - **上传状态与可靠性保障**：支持详细阶段划分（配置就绪、内容预备、内容上传、缩略图上传、最终提交）与字节级传输进度百分比，具备进程内单飞行互斥与错误码语义化解析，且通过按需懒加载（Lazy Require）确保原生库不影响扩展常规激活性能。
  - English: [Feature] In-extension Steam Workshop upload panel. Mod authors can now create and update Steam Workshop items directly within VS Code without switching to external tools. Powered by `steamworks.js` (Node-API bindings), the new dedicated sidebar panel and `cwtools.workshop.upload` command support editing titles, descriptions, visibility, tags, change notes, and content folders. Existing items automatically prefill with their current Steam description via UGC APIs, and newly created item IDs are atomically written back to `descriptor.mod`. Features multi-stage progress reporting (configuration, content preparation, content upload, preview upload, and committing) with single-flight mutex protection and lazy-loaded native bindings.

### 底层 CWTools 引擎与 CLI / CWTools Core & CLI Fixes
- **[修复] CLI 解析与列表子命令输出（CLI Parse & List Subcommands）**：
  - 将 CLI `parse` 子命令正确接入 `CKParser`，修复此前命令未触发实际解析的问题；
  - 调整 `list` 子命令的输出管道，确保其扫描到的文件清单与条目能够被调用方完整捕获与观测。
  - English: [Fix] CLI parse and list subcommands. Wires the `parse` CLI subcommand into `CKParser` for actual file parsing, and fixes the output stream of the `list` subcommand to ensure scanned files and entries are fully observable.
- **[工程] 子模块构建与元数据对齐（Submodule Build & Metadata Alignment）**：
  - 将 `cwtools` 子模块的发布流水线对齐至 `.NET 10` SDK，消除版本漂移引起的构建中断；
  - 修复 LF 换行格式下测试 fixture 的解析兼容性；
  - 同步 fork 仓库相关元数据与文档说明。
  - English: [Chore] Submodule build and metadata alignment. Updates the `cwtools` submodule release workflow to `.NET 10` SDK, resolves LF line-ending test fixture parsing differences, and aligns fork repository metadata and documentation.

## [2.25.0] - 2026-10-06

### AI 订阅账号池与供应商扩展 / Subscription Account Pools & Provider Expansion
- **[特性] 多账号订阅账号池（Multi-Account Subscription Pools）**：
  - **解决什么**：此前每条订阅线路只认一个登录账号，凭据一旦 401 / 429 就只能干等冷却；而且**登录按钮在已有账号后被隐藏**，第二个账号根本无从添加——恰好只有 WorkBuddy 与 MiniMax 两条线保留着按钮，也恰好只有它们能加第二个账号。
  - **统一内核**：新增与供应商无关的账号池内核与共享 OAuth 凭据工厂，所有线路共用一套**轮换、冷却与账号保留**规则：顺序 / 轮询 / 粘性三种调度策略、429 冷却故障转移、401 强制刷新、凭据吊销后停用账号、桌面账号幂等入池，并在设置中提供策略、主账号、冷却时长与移除项。
  - **第二个账号可达**：所有线路的登录按钮保持可用并改标为「添加另一个账号」；Codex 登录也正式注册入池（此前是唯一未注册的线路）；同一凭据槽上的两个 provider id 共享同一池实例，不再用两份文档抢一个存储。
  - English: [Feature] Multi-account subscription pools. Every subscription line now runs on one provider-agnostic pool kernel plus a shared OAuth credential factory, so rotation, cooldown and account-retention rules are identical everywhere: sequential / round-robin / sticky scheduling, 429 cooldown failover, 401 forced refresh, parking a revoked account, idempotent desktop-account seeding, and settings for strategy, primary account, cooldown and removal. The sign-in control stays visible and is relabelled "add another account" — previously every line hid it once an account existed, which is exactly why only WorkBuddy and MiniMax could add a second one — and Codex sign-in now registers into its pool (it was the only line that did not).
- **[特性] 订阅线路大幅扩展（Subscription Provider Expansion）**：
  - **claude-subscription（新增）**：Claude Pro/Max OAuth 登录、逐模型思考形态、必需的 Claude Code 身份头、独立 PKCE 状态。
  - **workbuddy-subscription（新增）**：仅流式、前置 system prompt、分区域凭据、`/v3/config` 模型目录、桌面凭据扫描与原子回写；模型下拉现由网关目录填充（此前目录只被用来取上下文窗口）。
  - **minimax-code（新增）**：Anthropic Messages + 仅 Bearer 鉴权、内置模型目录（其 `/v1/models` 不对订阅流量开放）、三态思考；**默认模型改为 M3.1 Flash**，供应商上下文上限随之跟进。
  - **commandcode（增强）**：浏览器 OAuth（loopback 回调）、实时模型目录，以及按**精确模型 id**（而非名称）转录的能力表（图像支持与思考阶梯）。
  - **codex-chatgpt（增强）**：真实模型目录（实时列表 + 快照）、`x-codex-turn-state` 续接、按目录决定 verbosity，默认不再发送 reasoning summary，GPT-6 系上下文拆分，新增 `openai-beta` 请求头。
  - **kimi-code-plan（增强）**：RFC 8628 设备码登录、令牌生命周期、K3 保留思考；**模型列表与上下文窗口改为读实时目录**（按实际请求所用的账号取键，因为该目录按账号划分），并补上此前遗漏、但服务端真实提供的 **k3-256k**。
  - English: [Feature] New and expanded subscription lines: **claude-subscription** (Claude Pro/Max OAuth, per-model thinking forms, the mandatory Claude Code identity header, independent PKCE state), **workbuddy-subscription** (stream-only, leading system prompt, regional credentials, the `/v3/config` catalog, desktop credential scan with atomic write-back), **minimax-code** (Anthropic Messages with bearer-only auth, a hardcoded catalog because its `/v1/models` route is not open to subscription traffic, three-state thinking, now defaulting to M3.1 Flash), **commandcode** (browser OAuth over a loopback callback, a live catalog, and a capability table transcribed by exact model id rather than name), **codex-chatgpt** (real catalog with live listing plus snapshot, `x-codex-turn-state` continuation, catalog-driven verbosity, GPT-6 context split, `openai-beta` header), and **kimi-code-plan** (RFC 8628 device-code sign-in, token lifecycle, K3 preserved thinking, a live catalog read as the authority on both the model list and each window, and the previously unreachable k3-256k).
- **[特性] 每账号配额展示与 WorkBuddy 每日签到（Per-Account Quota & WorkBuddy Check-In）**：
  - **解决什么**：配额此前**完全没有渲染**——WorkBuddy 的配额元素存在却无人写入，任何池行都不带用量。用户只能看到「登录了」，看不到「还剩多少」。
  - **各线路在自身行下展示本线路各账号的额度**，端点取自参考实现的实测结果：WorkBuddy billing/meter、Kimi coding 主机上的 `/v1/usages`、Claude `/api/oauth/usage`（返回百分比，与同名的 0-1 头不同）、Codex 与 Command Code 复用账号状态、MiniMax `coding_plan/remains`（只带 Bearer——官方客户端的第一方归因头不是我们该伪造的）。**只有分子没有分母的计量按陈述值绘制**，而不是编造一个比例。
  - **配额是呈现而非路由状态**：不写入池文档，区块上屏后按需读取一次、按账号缓存；读取失败只让该行没有数字，而不是停用账号。
  - **WorkBuddy 每日签到已实现并接线**：请求契约、幂等调度器、原子日状态存储，以及卡片上的一行与手动运行入口。按设计**仅限中国区账号**——国际账号没有可领取的活动。
  - English: [Feature] Per-account quota and the WorkBuddy daily check-in. Quota was never rendered, so a signed-in account gave no hint of what remained; each line now draws its own accounts' allowance under its row. Quota is presentation, not routing state: it is absent from the pool document, read once when the section is on screen, cached per account, and a failed read leaves that row without numbers rather than parking the account. Endpoints are the ones the reference implementation measured, and a meter that reports an amount with no denominator is drawn as a stated value instead of an invented fraction. The WorkBuddy check-in ships with its request contract, an idempotent scheduler, an atomic day-state store, and a card row with a manual run; it is CN-only by design, because an international account has no activity to claim.

### AI 账号身份、轮换与登录可达性修复 / Account Identity, Rotation & Sign-In Reachability Fixes
- **[修复] 账号池区块此前对多条线路不可见或张冠李戴（Account Pool Section Fixes）**：
  - **入池种子只扫描桌面凭据文件**，于是插件托管的登录读出来是个空池：卡片显示已登录，池区块却把自己藏了，账号从未进入调度。WorkBuddy 与 MiniMax Code 现在同时从两个来源入池，按身份合并，重复登录仍只更新同一行。
  - **载荷只带已保存 provider 的池**，不保存就切换下拉框时屏幕上仍是上一条线路的账号；现在所有线路的池一起下发，区块跟随所选值。**池操作作用于已保存的 provider 而非正在查看的线路**，编辑草稿会改动另一条线路的池。**区块在 Codex 分支的提前 return 之后渲染**，对 Codex 完全不可达——四处独立缺陷全部修复。
  - English: [Fix] The account-pool section had four independent defects. Seeds scanned only the desktop credential files, so a plugin-managed sign-in read as an empty pool — the card showed the account while the pool hid itself and the account was never scheduled; WorkBuddy and MiniMax Code now seed from both sources, merged by identity. The payload carried only the saved provider's pool, so switching the dropdown without saving left the previous line's accounts on screen. Pool actions acted on the saved provider rather than the line being viewed. And the section was rendered after the Codex branch's early return, making it unreachable for Codex.
- **[修复] 账号身份判定与轮换竞态（Account Identity & Rotation Races）**：
  - **WorkBuddy 身份改从访问令牌的 `sub` claim 解析**，在解析凭据时完成、早于任何账号键计算。账号接口只是尽力而为的请求，拿不到它的凭据此前会退化成显示名，把同一账号存成两行。
  - **MiniMax 刷新令牌是单次使用的**：边界上的并发轮次各自消耗一次，除首个外全部拿到 `invalid_grant`，读起来像账号被吊销而实际只是一次竞态。轮换现按令牌单飞，拒绝则记为墓碑而不是立即重试。
  - **统一的失败分类驱动所有池化线路的轮换**：死凭据停用账号，账号级限额按计费周期尺度冷却，无法归因的 429 保持全局（否则对着它轮换会把整个池烧掉）。Claude 线路此前**完全没有**账号级处理。
  - **同一账号两次登录写出两行**：给托管凭据加身份键只能阻止**新增**重复，已经写成两行的文档原封不动；内核现在在读取时按去重键折叠行——主标记移到幸存行，指向被丢弃行的粘性指针被清理——旧文档在下一次写入时自愈。
  - English: [Fix] Account identity and rotation. WorkBuddy identity now comes from the access token's `sub` claim, resolved as the credential is parsed and before any account key is computed; the account endpoint is only a best-effort request, so a credential without it previously fell back to a display name and the same account was stored twice. MiniMax's refresh token is single-use, so concurrent turns at the boundary each spent it and all but the first got `invalid_grant` — which reads as a revoked account after what was really a race; rotations are now single-flighted per token and a refusal is a tombstone instead of an immediate retry. One shared failure classification now drives rotation for every pooled line: a dead credential parks the account, an account-scoped limit cools it for a billing-cycle scale, and an unlabelled 429 stays global; the Claude route previously had no account-scoped handling at all. Finally, giving the managed credential an identity key only stops NEW duplicates, so the kernel now collapses rows that share a dedupe key on read and a stale document repairs itself on the next write.
- **[修复] 各线路登录与传输细节（Provider Sign-In & Transport Details）**：
  - **Kimi 的 OAuth 主机按区域区分，而登录被钉在中国大陆那台**，全球区账号根本无法授权；区域现为每次登录的参数，卡片上配有选择器。
  - **WorkBuddy 身份头现带 `accept: application/json`**，因为目录读取是普通 JSON GET；把它们合并到流式请求上是向一个正在流式返回正文的网关索要 JSON。
  - **Codex loopback 回调服务器此前只用 `close()` 拆除**，闲置的 keep-alive 套接字仍挂着；添加第二个账号要重绑 1455 端口，可能以 EADDRINUSE 失败——现在持有中的套接字随服务器一起释放。
  - **Kimi 账号身份改从令牌 claims 读取**（该 API 无档案接口），此前每次重新登录都新建一行只有「Account N」的池行。
  - English: [Fix] Provider sign-in and transport details. Kimi's OAuth host is per region but the sign-in was pinned to the mainland one, so a global account could not be authorized at all; the region is now a per-login argument with a selector on the card. The WorkBuddy identity headers now carry `accept: application/json` because the catalog read is a plain JSON GET. The Codex loopback callback server releases held keep-alive sockets instead of tearing down with `close()` alone, so adding a second account can no longer fail with EADDRINUSE on port 1455. Kimi account identity comes from the token's claims, since this API has no profile endpoint.

### AI 请求健壮性与参考实现对齐 / AI Request Robustness & Reference Parity
- **[修复] 参考实现逐项对齐审计的 12 项硬失败（Twelve Hard Failures from the Parity Audit）**：
  - **Claude 订阅**：自适应思考形态从不携带 `block_binding`，尽管条目已声明该模型把思考绑定到前缀；一旦压缩、工具列表变更或图片卸载改动了这段前缀，opus-5-5 在每次重试上都回 400。
  - **Command Code**：`max_completion_tokens` 从未发送，该线路上每个 GPT 系模型都因沿用旧字段而 400。
  - **Kimi**：计划声称已完成的 2 MB 请求体保护**根本不存在**；k3 按 1M 预算而计划权益是 256K（越界后服务端回 401）；Kimi 自己的溢出措辞未被识别，溢出变成失败而不是触发压缩；并且在拒绝 `temperature` 的路由上强传显式温度，每轮白白多一次必然 400 的往返。
  - **MiniMax**：声明的刷新余量从未作用于账号池，且该线路没有 401 刷新重放，一小时的令牌边界直接让这一轮失败而不是轮换。
  - **WorkBuddy**：被拒绝的刷新现在携带状态，账号池得以停用该账号；该线路终于请求 usage trailer——此前完全没有令牌计量。
  - **Codex**：新增线级守卫，把 GPT-6 系被拒绝的思考档位映射到该族下限。
  - **潜在工具调用 bug**：工具名用 `+=` 累积，网关在后续 delta 中重复它时就会产出匹配不到任何工具、因而永不派发的名字。
  - English: [Fix] Twelve findings from a feature-by-feature audit against the reference implementation - each requiring a real file:line on both sides - are fixed. Claude's adaptive thinking form never carried `block_binding` although the entry declares the model binds thinking to the prefix, so once compaction, a tool-list change or an image offload edited that prefix opus-5-5 answered 400 on every retry. Command Code never sent `max_completion_tokens`, 400-ing every GPT-family model on that line. Kimi's 2 MB body guard did not exist at all, k3 was budgeted at 1M against a 256K entitlement (401 past it), Kimi's own overflow wording was unrecognised so an overflow failed instead of compacting, and an explicit `temperature` was forced onto a route that rejects it. MiniMax's declared pre-expiry refresh margin was never applied to the pool and the line had no 401 refresh-and-replay. WorkBuddy's rejected refresh now carries its status so the pool can park the account, and the line finally asks for a usage trailer. Codex maps a rejected GPT-6 effort rung onto the family floor. Also fixes a latent tool-call bug where the name was accumulated with `+=`, so a gateway repeating it in a later delta produced a name that matched no tool and never dispatched.
- **[修复] 分线路的图片预算、缓存断点与出站文本（Per-Line Image Budgets, Cache Breakpoints & Outbound Text）**：
  - 图片预算改为**按线路分别计算**：Anthropic 8 MB 并带 8000px / 超 20 张后 2000px 的长边规则，Kimi 1.5 MB（其请求体上限 2 MB），Antigravity 12 MB。**长边规则最关键**：历史会保留每一张图片，会话一旦越过收紧后的线，此后每一轮都是本地无法恢复的 400。
  - **Claude 缓存断点移到最后一个 user 轮**：放在倒数第二个时，它会在下一轮变成最后一个，整段历史被当作全新输入重新计费——命中率归零而界面毫无异常。
  - **出站文本被清洗**：一个 NUL 或一个孤立代理字符会让整个请求体成为非法 JSON，而孤立代理字符还会留在历史里，于是之后每一次请求都以同样方式失败。
  - English: [Fix] Image budgets are now per line - Anthropic 8 MB with the 8000px/2000px-past-20-images long-edge rule, Kimi 1.5 MB against its 2 MB body, Antigravity 12 MB - and the long-edge rule matters most because history keeps every image, so a session that crosses the tightened line becomes permanently unrequestable. The Claude cache breakpoint moved onto the LAST user turn: on the second-to-last it becomes the last next round, and that whole span of history is re-billed as fresh input with a zero hit rate and nothing visibly wrong. Outbound text is sanitized, because a NUL or a lone surrogate makes the whole body invalid JSON and - for the surrogate - stays in history, so every later request fails the same way.
- **[修复] 缓存标记、终帧用量、停止原因与思考预算（Cache Markers, Terminal Usage, Stop Reasons, Thinking Budgets）**：
  - **MiniMax 此前完全没有提示缓存标记**：断点供应商集合被声明却从未被读取，没有任何分支回应它——在该端点上标记是产生缓存命中的**唯一**途径。死集合已删除，每个成员现在都有显式分支。
  - **Anthropic 终帧现在携带完整用量计数**而非只有 `output_tokens`：若干部署在 `message_start` 发送清零用量、真实数字放在 `message_delta`，只读开始事件会让每轮都报约 0 令牌并误判压缩规模；`output_tokens` 是替换而非累加。
  - **拒绝或上下文超限的一轮不再报成干净的停止**：干净停止会把这一轮当作成功收尾，若旁边有 `tool_use` 还会执行被拒绝那一轮的工具调用；上下文超限现映射为 length 以便压缩恢复。
  - **思考预算落在 `max_tokens` 之内**而不是超出它；MiniMax 强制思考模型获得实测的 512 令牌下限——低于它服务端只返回思考块而没有正文。Claude 订阅的思考请求 `display: summarized`，避免令牌照计而思考界面空白。
  - English: [Fix] MiniMax had no prompt-cache markers at all - the breakpoint provider set was declared and never read, so no branch answered for it, and on that endpoint markers are the only thing that creates a cache hit. The Anthropic terminal frame now carries the usage counters rather than just `output_tokens`: several deployments send a zero-filled usage on `message_start` and the real numbers in `message_delta`, so reading only the start event reported ~0 tokens every turn and mis-sized compaction. A refusal or a context-exceeded turn no longer reports as a clean stop, which would end the turn as if it worked and - beside a `tool_use` - run the refused turn's tool calls; the context-exceeded case maps to length so compaction can recover it. Thinking budgets now fit inside `max_tokens`, MiniMax's forced-thinking models get the measured 512-token floor, and Claude subscription thinking requests `display: summarized` so the thinking UI is not silently empty while the tokens are billed.
- **[修复] Codex 模型目录只剩审查 slug（Codex Review-Only Catalog Fix）**：
  - Codex 选择器此前**只有一个模型** `codex-auto-review`，那是代码审查 slug，永远无法回答对话轮。目录接受任意 slug，而「非空列表优先」的规则让一份纯审查列表占据了整个选择器。审查 slug 现已排除；一份**无法回答选择器**的列表也不再被当作账号可调用范围的缩窄视图——改用内置表兜底，读取失败仍保留内置表而不是清空选择器。
  - English: [Fix] The Codex picker offered exactly one model, `codex-auto-review`, which is a code-review slug and can never answer a chat turn. The catalog accepted every slug and the "non-empty listing wins" rule made a review-only listing the whole picker. Review slugs are now excluded, and a listing that cannot answer the picker is not a narrower view of what the account may call - the shipped table answers instead, while a failed read keeps that table rather than emptying the picker.

### 规则同步工具与内置规则 / Rules-Sync Tooling & Bundled Rules
- **[特性] 规则同步的作用域契约提取与报告（Scope Contract Extraction & Reporting）**：
  - **相对从句不再被误判为所有权**：`starbase that changed controller` 这类注释此前会因从句里的「controller」被判成 `country`，产生假不一致；现在先按中心名词解析作用域，多态作用域（`planet|ship`、`astral_rift|planet` 等）也不再因为描述以第一个类型开头就被选成那个类型。
  - **跨行字符串被正确识别**：PDX 字符串可以跨行（`inline_script TRIGGER = "owner = {\n...}"`），逐行扫描的字段统计此前把字符串内容当成键；现在引号状态在行间传递，且只在未加引号的 token 里遇到游离撇号时才继续截断。报告与字段级统计的入口同时导出以便回归测试。
  - English: [Feature] Scope-contract extraction and reporting for the rules sync. A relative clause now resolves against its head noun, so `starbase that changed controller` is no longer read as `country` from the ownership word inside the clause, and a polymorphic contract is not selected merely because the description starts with the first type. Multi-line PDX strings (`inline_script TRIGGER = "owner = {\n...}"`) are handled by carrying the open-quote state between lines, so string content is never counted as a field key, while a stray apostrophe in an unquoted token does not swallow the rest of the file. The report and field-scan entry points are exported for regression coverage.
- **[维护] 内置规则与子模块同步（Bundled Rules & Submodule Sync）**：
  - 同步 `submodules/cwtools-stellaris-config`（Stellaris 规则数据）与 `submodules/cwtools-mcp`（只读 MCP 服务器）子模块指针。
  - English: [Maintenance] Synced the `cwtools-stellaris-config` (Stellaris rules data) and `cwtools-mcp` (read-only MCP server) submodule pointers.

## [2.24.0] - 2026-09-30

### 引擎事实驱动的性能反模式静态检查（CW279-CW289）/ Engine-Fact-Driven Performance Anti-Pattern Lint
- **[特性] 新增 11 条引擎事实驱动的脚本性能诊断（Engine-Fact-Driven Performance Diagnostics）**：
  - **解决什么**：2.23.0 标注了每条命令的引擎开销，但**标注只是知识**——引擎对「哪些写法真的会掉帧」的反常识行为仍完全不可见：岗位重排 effect 在循环内同步重跑整星球分配、`create_country` 在循环内同步联络全银河并重建数据库数组、权重块里的 `factor = 0` 根本不会提前退出、高频块里没加 `?` 的作用域跳转失效时会把整个作用域序列化进错误日志。
  - **CW279 高频块中的高开销命令 / CW280 带 modifier 块的 MTTH**：把「全银河级开销」（`o(n)_galaxy` / `o(n^2)` / `combat` / 新增的 `script_eval` 沉重求值类）落进引擎高频求值的位置——岗位 `weight`/`possible`、决议 `potential`/`allow`、宣战理由 `potential`、建筑/区段 triggered modifier、`mean_time_to_happen` 的 modifier 块，并**新增** `pop_faction_types`、`edicts`、`special_projects`、`situations`、`archaeological_site_types`、`technology`、`colony_automation`、`game_rules` 八个高频宿主。
  - **CW282 循环内岗位同步 effect / CW283 循环内 `create_country`**：新增 `## sync_effect` 规则通道（`pop_jobs` / `heavy`），后端只做分类与匹配。**事实住规则文件**，新增或调整副作用标注无需改代码、无需发版。两层及以上嵌套循环内的 `create_country` 会升级为 **Warning**。
  - **CW284 嵌套作用域迭代 / CW285 权重块 `factor = 0` 不短路 / CW286 循环内跨作用域读变量 / CW287 重复链式作用域跳转 / CW288 高频上下文未加 `?` 的作用域切换 / CW289 `inline_script` 高复用次数**：分别对应 $O(N^2)$ 嵌套迭代、硬性排除写错块、每次迭代深拷贝事件作用域、重复构造 1.8KB 栈帧、失效作用域刷错误日志、每个调用点重复复制并重解析整棵 AST。
  - **分级克制**：性能类一律 Information，次要风险 Warning，**不设 Error**——强阻断日常编写；`create_country` 单层循环为 Information，仅深层嵌套升级为 Warning；`inline_script` 复用阈值取 20 而非 5，因为十余次模板复用在正常 mod 中很常见。
  - English: [Feature] 11 new engine-fact-driven script performance diagnostics (CW279-CW289). 2.23.0 annotated each command's engine cost, but an annotation is only knowledge: the counter-intuitive engine behaviour that actually causes frame drops was still invisible - pop-job re-assignment effects re-run the whole planet's job pipeline synchronously inside a loop, `create_country` synchronously contacts every galactic country and rebuilds the database arrays, `factor = 0` in a weight block does not early-exit at all, and a scope switch without `?` in a hot block serialises the entire scope into the error log on every tick. **CW279** flags galaxy-scale cost commands (`o(n)_galaxy` / `o(n^2)` / `combat`, plus the new `script_eval` class) placed in a high-frequency host, and extends that host list with eight new contexts (`pop_faction_types`, `edicts`, `special_projects`, `situations`, `archaeological_site_types`, `technology`, `colony_automation`, `game_rules`); **CW280** flags an MTTH with `modifier` blocks, where the engine evaluates the whole trigger before rolling. **CW282/CW283** cover the synchronous pop-job (`EnsurePopJobsAreUpToDate`) and `create_country` effects inside iteration loops, through a new `## sync_effect` rule channel (`pop_jobs` / `heavy`) so the facts stay in the rules and annotating another effect needs no code change and no release; a `create_country` in two or more nested loops escalates to **Warning**. **CW284-CW289** cover nested scope iteration ($O(N^2)$), `factor = 0` not short-circuiting in a weight block, cross-scope variable reads inside a loop (a deep copy of the event scope per iteration), repeated identical scope chaining (1.8KB frames rebuilt each time), an unsafe scope switch in a hot context, and high `inline_script` reuse (every call point duplicates and re-parses the whole AST with no instance sharing). Severity is deliberately restrained: performance findings are Information, secondary risk is Warning, and nothing is Error, because blocking routine mod authoring is worse than reporting. `create_country` in a single loop stays Information, and the `inline_script` threshold is 20 rather than 5 since a dozen template reuses is normal.
- **[修复] 动态名以数字结尾会撞名（Dynamic Name Collision Fix）**：
  - **CW281**（Warning）：动态 flag / 事件目标名是「基础名 + 十进制 ID」**无分隔符**拼接（`name@123`），因此以数字结尾的基础名会撞名——`a1@23` 与 `a12@3` 生成完全相同的名字。请让基础名部分不以数字结尾。
  - English: [Fix] **CW281** (Warning) - dynamic flag/event-target names are formed as `base + decimal ID` with no separator (`name@123`), so a base name ending in a digit can collide: `a1@23` and `a12@3` produce the same name.
- **[优化] 引擎开销分类细分与两处反直觉结论修正（Engine Cost Class Refinement）**：
  - 新增 `script_eval`（复杂脚本求值）与 `scope_copy`（作用域深拷贝）两个开销类别，使 `opinion`、`habitability`、`has_valid_civic` 等真正沉重的命令不再逃逸 CW279 检查；`triggers.cwt` / `effects.cwt` / `scope_changes.cwt` 中笼统的 `o(n)` 细分为 `script_eval`、`o(n)_galaxy`、`o(n)_owned`、`o(n^2)`、`o(1)`、`o(log n)`。
  - `log` 此前被标注为 O(n)，实为 **O(1)**：`CTextBase::ProcessString` 确实被调用（dump L6035613）但循环遍历的是字符串字符而非游戏容器，且 `CLogEffect`/`CLogTrigger`（L6035532 / L6880834）内根本无循环。`extract-engine-cost.cjs` 随之排除文本/格式化工具的容器扫描证据，避免该误判复发。
  - CW282 与 CW283 初版定为 Warning/Error，复核后按实操体验降为 Information（嵌套 `create_country` 仍为 Warning），移除了阻塞性的 Error。
  - English: [Optimization] Added the `script_eval` and `scope_copy` cost classes so genuinely heavy commands (`opinion`, `habitability`, `has_valid_civic`) are no longer missed by CW279, and refined the coarse `o(n)` annotations in `triggers.cwt` / `effects.cwt` / `scope_changes.cwt` into `script_eval`, `o(n)_galaxy`, `o(n)_owned`, `o(n^2)`, `o(1)` and `o(log n)`. Corrected `log` from O(n) to **O(1)**: `CTextBase::ProcessString` is called (dump L6035613) but loops over string characters rather than a game container, and `CLogEffect`/`CLogTrigger` (L6035532 / L6880834) contain no loop at all; `extract-engine-cost.cjs` now excludes text/formatting utilities from container-scan evidence so the false positive cannot recur. CW282/CW283 were also lowered from Warning/Error to Information (nested `create_country` stays Warning), removing the blocking Error.

### 文档扩充与 CI 子模块修复 / Documentation & CI Submodule Fix
- **[修复] CI 检出失败修复（CI Checkout Fix）**：
  - 自 `364646df` 起每次 CI 运行都在 `actions/checkout` 失败：内层工作副本把 `cwtools-mcp` 的规则子模块固定到一个重复且**未推送**的 commit（`979a7060`，与已推送的 `4c88434` 树与父提交完全相同），而按 SHA 的浅拉取恰好报出 CI 看到的错误。`cwtools-mcp` 现指向 `650d119`，固定的是已推送的副本。
  - 经验：**绝不要从嵌套工作副本提交嵌套子模块指针**，否则会固定一个别人无法拉取的 commit。
  - English: [Fix] CI had failed at `actions/checkout` on every run since `364646df` with `upload-pack: not our ref 979a7060f...`. A nested working copy had pinned `cwtools-mcp`'s bundled rules submodule to a duplicate **unpushed** commit (`979a7060`, identical tree and parent to the already-pushed `4c88434`), and a shallow fetch by SHA fails with exactly that error. `cwtools-mcp` now points at `650d119`, which pins the pushed copy. Lesson recorded: never commit a nested submodule pointer from a nested working copy, or it pins a commit nobody else can fetch.
- **[维护] 新增 Stellaris 4.5 引擎性能与正确性分析文档（Stellaris 4.5 Engine Analysis）**：
  - 新增 `docs/better_stellaris/` 16 篇反编译分析（UI 每帧开销、脚本引擎、人口与经济修正、舰队寻路 AI、核心与存档、模组作者指南、良好设计范式、flag/target/规则/战斗、内联脚本、effect 副作用成本、种族与外交、AI 自动化、日常子系统、触发器开销目录、14 处静默损坏 bug），以及 `docs/stellaris-engine-performance-scan.md` 全量开销清单（trigger 658/892、effect 590/774）与剩余引擎事实 lint 工作交接文档。
  - English: [Maintenance] Added `docs/better_stellaris/` (16 decompilation analyses: per-frame UI cost, script engine, pops and economy modifiers, fleet pathfinding and AI, engine core and save/load, modder guide, good designs, flags/targets/rules/combat, scripted triggers and inline scripts, effect side costs, species/leaders/diplomacy, AI economy automation, daily subsystems, trigger cost catalog, and 14 silent-corruption bugs) plus `docs/stellaris-engine-performance-scan.md` (full cost inventory: trigger 658/892, effect 590/774) and a handoff document for the remaining engine-fact lint work.

## [2.23.0] - 2026-09-28

### 脚本命令引擎开销悬停与静态银河编辑修复 / Engine Cost Hover & Static Galaxy Edit Fix
- **[特性] 悬停显示脚本命令的引擎开销与硬编码行为（Engine Cost Hover）**：
  - **解决什么**：悬停此前只展示规则能描述的**语法**，不展示**引擎实现**。于是 `has_tradition` 与 `num_ships` 写法几乎一样、引擎代价却相差一个数量级，写进逐日 `on_action` 后性能后果完全不同；同时 `set_update_modifiers_batch` 的 begin/end 语义、`is_designable` 对自动设计生成的门控、`has_any_flag` 只读计数不做搜索这类反常识行为对作者完全不可见。
  - **覆盖范围**：为 **1248 / 1657** 条 trigger/effect 标注引擎开销（`O(n)` 718、`O(1)` 523、`O(n²)` 2、`O(log n)` 2、其余 3）。悬停额外显示开销等级、硬编码行为一句话，以及**已确认时的引擎函数与 dump 行号**。
  - **事实写在 CWT 而非代码里**：新增 `## cost` / `## engine` / `## engine_evidence` 三个规则指令，事实由规则维护者拥有，**新增条目无需改代码、无需发版**。`## cost` 取值非法时只会退化为"无标注"，不会输出错误结论；无 `## engine_evidence` 的条目显式标注"未确认，仅作提示"。
  - **推导可复现**：新增 `tools/engine-cost/extract-engine-cost.cjs`，从反编译结果链接命令与其引擎实现类、按花括号深度统计循环嵌套，且**只在有正面证据时才给出等级**。它排除日志/计时器等基础设施自身循环与 mod 自撰的事件目标链，并跳过 `if`/`switch`/`while` 等控制流关键字（其 "n" 是嵌套子句数，不是引擎扫描的容器）。
  - **纠正了流传的结论**：`has_tradition` 实为 **O(n)**（`CCountry::HasTradition` 线性扫描，dump L2079989），并非 O(1)；`num_researched_techs` 亦为 **O(n)**（`CalcTotalTechLevels`，L1504171）；`has_any_flag` 才是 **O(1)**（只比较数组长度，L6773819）；所有 `*_flag` 命令共用同一实现，作用域家族只决定虚调用返回哪个数组。
  - **未覆盖的部分**：其余 409 条命令保持未标注——dump 中其注册虚表不含类名，无法定位实现，猜测一个等级比留白更糟。
  - English: [Feature] Hover now shows reverse-engineered engine cost and hardcoded behaviour for the command under the cursor. Hover previously described only syntax, so it was impossible to tell that `has_tradition` is O(n) while `has_technology` is O(1), or that `has_any_flag` merely reads the flag count. **1248 of 1657** triggers/effects are annotated (O(n) 718, O(1) 523, O(n²) 2, O(log n) 2, 3 other); hover adds the cost class, a one-line behaviour note, and - when confirmed - the engine function and dump line. Facts live in CWT (`## cost` / `## engine` / `## engine_evidence`), so adding more needs no code change and no release; an unrecognised `## cost` value degrades to no annotation rather than a wrong claim, and entries without `## engine_evidence` are explicitly marked unconfirmed. `tools/engine-cost/extract-engine-cost.cjs` derives them from the decompilation, linking each command to its implementation class and tracking loop nesting by brace depth, and only emits a class with positive evidence - excluding logging/profiling infrastructure and mod-authored event-target chains that would otherwise mark nearly everything O(n), and skipping control-flow keywords whose "n" is the number of nested clauses. Corrects the record: `has_tradition` is O(n) (linear scan, dump L2079989), `num_researched_techs` is O(n) (L1504171), `has_any_flag` is O(1) (L6773819), and all `*_flag` commands share one implementation. The remaining 409 commands stay undeclared because the dump labels their registration vtables without a class name.
- **[修复] 静态银河新增连线的 ID 引号形式（Static Galaxy ID Quoting Fix）**：
  - 预览/编辑器右键新增 Hyperlane 时，此前写出裸整数（`add_hyperlane = { from = 3215 to = 2834 }`），与官方 `static_galaxy_example.txt` 的带引号形式不一致；现统一按 vanilla 风格写出 `from = "3215"`。仅改"写出"而非"解析"，重新解析后 ID 仍归一化为数字，端点匹配与"重连不产生重复声明"的既有契约不变。
  - 同类修复：`specimens.cwt` 的 `resources.category` 补上 `## cardinality = 0..1`，消除原版 `common/specimens/specimens.txt` 上的 **64 条** CW242 误报（该文件诊断数 64 → 0）。
  - English: [Fix] Adding a hyperlane from the static galaxy preview/editor now writes IDs in vanilla's quoted form (`from = "3215"`) instead of a bare integer. Only the writer changed, not the parser, so re-parsing still yields numeric IDs and endpoint matching plus the "no duplicate declarations on reconnect" contract are unchanged. Also declares `resources.category` in `specimens.cwt` as `## cardinality = 0..1`, removing **64** CW242 false positives on vanilla `common/specimens/specimens.txt` (64 -> 0).
- **[维护] 内置 Stellaris 规则包同步（Bundled Stellaris Rules Update）**：
  - 刷新 `release/rules/stellaris-rules.zip` 内置规则包，包含本次 1248 条引擎开销标注与标本规则修复。
  - English: [Maintenance] Refreshed the bundled `release/rules/stellaris-rules.zip`, including the 1248 engine-cost annotations and the specimen rule fix.

### 文档可选字段自动探测与 CW242 误报修复 / Documented-Optional Field Detection & CW242 Fix
- **[修复] `num_pops_assigned_to_job` 省略 `pop_group` 时误报 CW242（Optional Field False Positive Fix）**：
  - **根因**：原版脚本文档把 `pop_group` 标注为可选（`pop_group = <target> (if not specified, check total number)`），而 `triggers.cwt` 中的 alias 字段没有 `## cardinality`，CWT 默认基数 `1..1`；于是 `num_pops_assigned_to_job = { value > 0 }` 这类合法写法每个都报 `Missing pop_group, expecting at least 1`（CW242）。
  - **同类修复**：自动探测同时发现 `has_opinion_modifier` 的 `who` 被文档标注为 `<target (optional)>` 却仍是必填，一并补上 `## cardinality = 0..1`。
  - **自动探测取代人工穷举**：新增 `tools/rules-sync/optional-fields.ts`，从 `config/logs/trigger_docs.log`（及 `effect_docs.log`）解析行内可选标注（`(optional)`、`if not specified`、`(default)`），与 `triggers.cwt`/`effects.cwt` 中每个 alias 变体的字段基数比对，列出「文档说可选、规则仍必填」的字段。新增 `npm run rules:stellaris:optional-fields` 独立审计，`check`/`update` 以 action `optional_field` 报告并在 `--ci` 下以退出码 2 拦截，`report` 新增「可选字段契约」页签。
  - **验证**：用 CWToolsCLI 对同一 mod 事件做实机对照——修复前 `CW242 Missing pop_group`（1 条），修复后该诊断消失；`npm run test:rules-sync` 新增 9 条回归用例。
  - English: [Fix] The script documentation marks `num_pops_assigned_to_job.pop_group` optional ("if not specified, check total number") and `has_opinion_modifier.who` as `<target (optional)>`, but without an explicit `## cardinality` a CWT alias field defaults to `1..1`, so every legal usage that omitted the field reported `Missing <field>, expecting at least 1` (CW242). Both fields now declare `## cardinality = 0..1`, and the drift is detected automatically instead of by hand: `tools/rules-sync/optional-fields.ts` derives documented-optional fields from `config/logs/*_docs.log` and compares them against every alias variant, exposed as `npm run rules:stellaris:optional-fields`, an `optional_field` action in `check`/`update` that fails `--ci`, and a new "可选字段契约" report tab. Verified against CWToolsCLI on a probe event: the CW242 disappears while the surrounding diagnostics stay unchanged; 9 regression tests were added.
- **[维护] 刷新内置 Stellaris 规则包（Bundled Stellaris Rules Update）**：
  - 刷新 `release/rules/stellaris-rules.zip` 内置规则包，并同步 `submodules/cwtools-stellaris-config` 与 `submodules/cwtools-mcp` 子模块指针。
  - English: [Maintenance] Refreshed the bundled `release/rules/stellaris-rules.zip` and synced the `cwtools-stellaris-config` / `cwtools-mcp` submodule pointers.

## [2.22.1] - 2026-09-25

### 编辑器读操作卡死修复与 Stellaris 规则同步 / Editor Read Freeze Fix & Stellaris Rules Sync
- **[修复] 后台写锁等待不再冻结悬停、补全与高亮（Writer Wait Lock Starvation Fix）**：
  - **根因**：根读写锁 `gameStateLock` 是写者优先的——只要有一个写者在等待，所有新的读者都会被阻塞；而批量校验会连续持有读锁 6–37 秒，于是排队等待的写者让这段时间内所有悬停/补全/高亮/语义着色请求读锁超时并静默返回空结果。
  - **轮询式获取写锁**：新增 `tryAcquireWriteLockPolling`，以零超时轮询获取写锁，不再进入“写者等待”状态；读者在写者等待期间照常服务，写者在当前读者释放后立即获得锁，超出预算则保留待处理状态留待下一轮唤醒。
  - **写请求与通知收敛**：LSP 写请求改为轮询获取，超时返回明确超时错误而不是长时间卡住；修改模型的通知改为重新入队（每 250ms 重试）而不是阻塞消息邮箱；`Initialized` 握手不再获取写锁。
  - **修复 `reloadrulesconfig`**：该命令此前重复进入 LSP 写请求路径已持有的写锁，因此始终以 `-32603` 失败。
  - **覆盖与观测**：新增 `Locking.Tests.fsx` 锁原语行为测试与 `RefreshLockIntegration.Tests.fsx` 刷新锁集成测试；内存诊断新增 `write_lock_busy` 原因标签。挂起等待的写者由 `Program.fs` 10 处降至 4 处、`LanguageServer.fs` 2 处降至 0 处。
  - English: [Fix] Writer wait lock starvation — `ReaderWriterLockSlim` blocks every new reader while a writer is waiting, and bulk validation holds the model read lock for 6–37s, so a queued writer silently timed out every hover/completion/highlight/semantic-token request for tens of seconds. Added `tryAcquireWriteLockPolling` (zero-timeout polling never enters the writer-waiting state, so readers stay served) and used it for LSP write requests and model-mutating notifications, which now answer a bounded timeout or re-queue instead of stalling the mailbox; `Initialized` no longer takes the writer; fixed `reloadrulesconfig`, which re-entered the writer already held by the write-request path and therefore always failed with `-32603`; added lock-primitive and refresh-lock integration tests plus a `write_lock_busy` memory-diagnostic label. Parked writer acquisitions: `Program.fs` 10 -> 4, `LanguageServer.fs` 2 -> 0.
- **[维护] 同步内置 Stellaris 规则包（Bundled Stellaris Rules Update）**：
  - 刷新 `release/rules/stellaris-rules.zip` 内置规则包，并同步 `submodules/cwtools-stellaris-config` 与 `submodules/cwtools-mcp` 子模块指针。
  - 规则内容：`pop_force_add_ethic` / `pop_remove_ethic` 的 `amount`、`random` 由 `int` 放宽为 `float`；`rename_species` 的 `name` 由 `scalar` 收紧为 `localisation`；武器偏好效果与触发器改用 `enum[weapon_type]`；新增 `create_rebels.nomadic`、`spawn_random_anomaly.surveyor`、`pop_ethic_amount` 的 `limit` 触发器块与 `harvesting_rights` 情报等级；修正 `prevent_anomaly` 的可用作用域。
  - English: [Maintenance] Refreshed the bundled `release/rules/stellaris-rules.zip` and synced the `cwtools-stellaris-config` / `cwtools-mcp` submodule pointers — `amount`/`random` of `pop_force_add_ethic`/`pop_remove_ethic` widened to `float`, `rename_species.name` narrowed to `localisation`, weapon-preference effects and triggers switched to `enum[weapon_type]`, added `create_rebels.nomadic`, `spawn_random_anomaly.surveyor`, a `limit` trigger block for `pop_ethic_amount` and the `harvesting_rights` intel level, and corrected the `prevent_anomaly` scope list.

## [2.22.0] - 2026-09-23

### 光环本地化自动导出与虚拟缓冲区更新修复 / Aura Localisation Generator & Virtual Buffer Refresh Fix
- **[特性] 光环（friendly_aura / hostile_aura）Tooltip 本地化自动导出（Aura Localisation Generator）**：
  - **一键生成 Tooltip 文本**：把 `common/component_templates/*.txt` 中 `friendly_aura` / `hostile_aura` 块的 `modifier` 与 `damage_per_day` 自动转换为可直接粘贴进本地化 `.yml` 的行，例如 `SRA_Aura_5_1:0 "§Y防御性光环§!\n对盟友舰船效果：\n $MOD_SHIP_SHIELD_DAMAGE_MULT$：§G+50%§!\n ..."`。
  - **两种范围 + 三处入口**：可选择"光标所在块"或"当前文件全部光环"，两者均可从命令面板、编辑器右键菜单（`component_templates` 下的 `.txt`）以及编辑器灯泡菜单调用。
  - **修正与伤害渲染规则**：修正使用 `$MOD_<键名大写>$` 引用对应本地化；`_mult`/`_mult_base`/`_perc`/`_percent` 结尾或字面量含小数按百分比渲染（`0.5` → `§G+50%§!`，负值红色 `§R-50%§!`），其余按写入原值输出；`damage_per_day` 逐项输出每日伤害、护盾/装甲/船体伤害、命中率、护盾/装甲穿透、体积伤害系数等中文标签；本地化键取 `stack_info.id`（缺失时回退 `name`，重复键保留首个并提示）。
  - **只读交付**：结果写入只读虚拟文档 `cwtools://auraloc`，不写盘、不修改光环脚本；无法生成时以 `# 原因` 注释行反馈，并给出可直接使用的本地化键。
  - English: [Feature] Aura localisation generator — turns `friendly_aura` / `hostile_aura` modifiers and `damage_per_day` in `common/component_templates/*.txt` into paste-ready localisation lines through a new read-only language-server command exposed from the Command Palette, the editor context menu and the lightbulb (cursor block or every aura in the file); emits `$MOD_<KEY>$` references with percent/sign/colour formatting, labelled daily-damage fields and `stack_info.id`-based keys, writes nothing to disk, and reports failures as `#` comment lines in the read-only `cwtools://auraloc` buffer.
- **[修复] 只读虚拟文档连续更新被丢弃（Virtual Buffer Refresh Fix）**：
  - 修复 `cwtools://` 虚拟文档在连续生成时因 `has changed in the meantime` 被 VS Code 忽略编辑、导致缓冲区停留在上一次内容的问题；现按缓冲区当前位置重新计算替换范围，并在内容不一致时重读重试（最多 3 次）。既有的 `Generate missing loc` 与各类 `List all …` 虚拟文件同样受益。
  - English: [Fix] Virtual buffer refresh — repeated updates of a content-provider backed `cwtools://` buffer are no longer dropped ("has changed in the meantime"), so the buffer always shows the newest content; the existing `genlocfile` / `genlocall` and `List all …` buffers benefit as well.
- **[维护] 更新内置 Stellaris 规则包（Bundled Stellaris Rules Update）**：
  - 刷新 `release/rules/stellaris-rules.zip` 内置规则包。
  - English: [Maintenance] Refreshed the bundled `release/rules/stellaris-rules.zip`.

## [2.21.0] - 2026-09-23

### 聊天面板 LaTeX 数学公式渲染与计划审批稳健性 / Chat LaTeX Math Formula Rendering & Plan Approval Robustness
- **[特性] 新增纯前端轻量级 LaTeX 数学公式解析与排版引擎（Chat Math Formula Rendering）**：
  - **行内与块级公式支持**：在 Webview 聊天面板中实现无外部重型依赖的 LaTeX 解析引擎（`client/webview/chat/math.ts`），支持行内 `$...$` 与独立块级 `$$...$$` 语法，完美支持分数（`\frac{a}{b}`）、根号（`\sqrt{x}`）、上下标（`x^2`、`a_i`）、希腊字母（`\alpha`、`\beta` 等）、数学运算符及自适应缩放括号。
  - **定制数学排版与主题融合**：结合 `client/webview/chatPanel.css` 实现了精美的衬线数学字体、居中块级容器、上下标相对基准线偏移及分数排版，在 VS Code 各种亮色与暗色主题下均获得原生级阅读体验。
  - **计划审批交接稳健性提升**：修复 `executePlanHandoff` 在处理包含 UTF-8 BOM 字符时的收据解析异常；去除非计划模式下冗余的前置守卫，确保审批计划在跨会话、分叉与持久化加载时的稳定传递与执行。
  - English: [Feature/Fix] Chat LaTeX math formula rendering & plan approval robustness — added a zero-dependency client-side LaTeX rendering engine in `chat/math.ts` supporting inline (`$...$`) and block-level (`$$...$$`) expressions, fractions, square roots, sub/superscripts, Greek letters, math symbols, and adaptive brackets; styled with specialized serif math typography and seamless dark/light theme integration; hardened plan approval handoff by properly handling UTF-8 BOMs and removing unreachable guards for bulletproof receipt processing.

### 新一代 AI 模型生态全面支持：GPT-6 系列与小米 Mimo 2.6 / Next-Gen AI Models: GPT-6 Series & Xiaomi Mimo 2.6
- **[特性] 全面支持 OpenAI GPT-6 旗舰家族（GPT-6 Series Integration）**：
  - **完整系列支持**：在 Provider 模型注册表中完整集成 `gpt-6-sol`（旗舰推理）、`gpt-6-luna`（全能平衡）与 `gpt-6-astra`（轻量高性价比）三款全新一代模型。
  - **参数与计费配置**：精确配置了各型号的上下文窗口（Context Window）、最大输出 Token、思维链推理（Thinking）参数及计费价格数据；扩展 Codex OAuth 服务以支持 GPT-6 动态 Token 授权与无缝刷新。
  - English: [Feature] OpenAI GPT-6 family integration — comprehensively added `gpt-6-sol`, `gpt-6-luna`, and `gpt-6-astra` into the AI provider matrix with complete context windows, output limits, thinking parameters, pricing tables, and Codex OAuth dynamic token refresh support.

- **[特性] 新增小米 Mimo 2.6 系列支持（Xiaomi Mimo 2.6 Integration）**：
  - **Mimo 2.6 接入**：引入小米全新 Mimo 2.6 与 Turbo 系列模型（`mimo-v2-turbo`、`mimo-v2.6` 等），提供对应的思维预算控制、模型能力描述与计费配置，为模组作者提供更高性价比的推理选择。
  - English: [Feature] Xiaomi Mimo 2.6 integration — added Xiaomi's latest Mimo 2.6 and Turbo models with thinking budget controls, capability tags, and pricing data.

### 群星 Stellaris v4.5 规则库同步与自动化技能体系 / Stellaris v4.5 Rules Sync & Skill SOP
- **[特性] 同步 Stellaris v4.5 语法规则库与 MCP 子模块（Stellaris v4.5 Rules Sync）**：
  - **规则库同步**：依据群星官方 v4.5 脚本更新同步最新 CWT 规则定义，更新 `submodules/cwtools-stellaris-config` 与 `submodules/cwtools-mcp` 子模块指针，保持游戏语法补全、校验及悬停提示与最新游戏版本一致。
  - **自动化规则同步技能 SOP**：沉淀并引入 `stellaris-rules-sync` 技能，明确从游戏脚本文档日志提取、规则比对、防范 scalar 滥用、原版深度反查强类型到自动化门禁测试的标准化流程规范。
  - English: [Feature] Stellaris v4.5 rules sync & dedicated skill SOP — synchronized CWT grammar rules and submodules (`cwtools-stellaris-config` and `cwtools-mcp`) with Stellaris v4.5 official script logs; established the `stellaris-rules-sync` agent skill defining standardized pipelines for log ingestion, anti-scalar validation, vanilla type cross-referencing, and contract regression checks.

### 工程治理与构建加固 / Engineering Governance & CI Hardening
- **[维护] 对齐 DSH 文档标准与修复 ESLint 门禁（Governance & CI Hardening）**：
  - **文档治理对齐**：按照 DSH 标准体系规范了 Agent Notes 的分类归档标准与维护责任（Owning Note）。
  - **ESLint 修复**：清理测试夹具中无用的正则转义字符，确保 CI 检查与静态分析全绿通过。
  - English: [Maintenance] Governance & CI hardening — aligned Agent Notes governance with DSH documentation standards; fixed redundant escape characters in adversarial test fixtures to ensure green CI and clean lint gates.

## [2.20.0] - 2026-09-19

### PTC 与 NATIVE 工具呈现模式及子调用流式可视化 / Tool Presentation Modes & Streaming Subcalls
- **[特性] 新增 PTC 与 NATIVE 工具呈现分流机制（Tool Presentation Modes）**：
  - **呈现分流体系**：引入 `ToolPresentationMode = 'ptc' | 'native' | 'hybrid'`，支持在 AI 设置中全局配置并在 `ChatTopic` 中持久化；在话题首轮输入前支持自由选择，发送后即刻随话题锁定，保证上下文一致性。
  - **Schema 载荷投影与冷启动死锁消除**：在 `ptc` 模式下，大模型 API 载荷仅暴露唯一的 `run_code` 工具，其余原生工具全量收敛为沙箱内可编程能力池，大幅削减 Schema 占用的 Token 开销；同时将 `run_code` 加入 `ALWAYS_DISCLOSED_TOOLS`，彻底杜绝动态工具披露策略下的首轮死锁隐患。
  - **子调用（Subcall）实时流式呈现**：执行脚本期间，沙箱内部发起的每次工具调用均以独立 `subcall` 步骤实时发射；活动流水线将其渲染为带有微型 `<span class="codex-subcall-pill">PTC</span>` 徽标的独立活动项，结果摘要展示双语执行次数统计，彻底杜绝原始 JSON 暴露。
  - **输入栏与顶部栏交互重构**：废除输入框上方生硬的预选横条与顶部红色冲突徽章，将模式切换按钮以 `.composer-tool-mode-trigger` 优雅嵌入底部工具栏（30px 通用规格、中轴基线像素级对齐），并构建严格的下拉菜单互斥机制。
  - English: [Feature] Tool presentation modes & streaming subcalls — introduced `ToolPresentationMode` (`ptc` | `native` | `hybrid`) with per-topic lifecycle persistence and topic-bound locking; projected model-facing tools in PTC mode to expose only `run_code` to save massive schema tokens while keeping all tools callable in sandbox; marked `run_code` always disclosed to eliminate cold-start deadlocks; streamed nested subcalls in real time with dedicated `<span class="codex-subcall-pill">PTC</span>` badges and bilingual execution counts without exposing raw JSON; embedded the mode trigger into composer bottom bar with pixel-perfect baseline alignment and strict menu mutual exclusion.

### 纯词法感知的 TypeScript 类型擦除引擎与沙箱加固 / Lexical Type Erasure & Sandbox Hardening
- **[重构] 全新纯分词词法感知类型擦除引擎（Lexical Type Erasure Engine）**：
  - **分词隔离与零污染**：新增独立分词擦除引擎 `typeErasure.ts`，彻底替代易误伤代码的复杂正则匹配；独立扫描并保护字符串字面量、嵌套模板、正则字面量与注释，杜绝源码内容被误伤改写。
  - **修复对象字面量布尔值误删缺陷**：彻底修复旧正则将 `{ isRegex: false, limit: 40 }` 误改写为 `{ isRegex, limit: 40 }` 导致 QuickJS 严格模式抛出 `ReferenceError: isRegex is not defined` 的致命问题，使带布尔及可选参数的脚本调用完全恢复可用。
  - **真实运行时语义保留与常量计算**：数值枚举支持常量表达式（`1 + 2`/`1 << 2`）求值与自引用（IIFE 作用域包裹）；构造函数参数属性（`constructor(private x: number)`）自动补全字段初始化赋值（`this.x = x`）；泛型与比较运算符通过内容守卫消歧；完整保留 ECMAScript 运行时修饰符与语法。
  - **彻底解决沙箱对象只读报错**：将沙箱属性生成调整为 `writable: true` 并在宿主工具分发层进行浅拷贝解构，彻底杜绝工具就地重写属性时触发严格模式只读锁定（`Cannot assign to read only property`）。
  - English: [Refactor] Lexical type erasure engine & sandbox hardening — replaced brittle regexes with a dedicated tokenizer in `typeErasure.ts` that safely masks string literals, nested template interpolations, regexes, and comments; resolved a critical bug where object literal values (`{ isRegex: false }`) were deleted causing `ReferenceError: isRegex is not defined`; evaluated enum constant expressions and self-references within IIFEs; restored constructor parameter properties via automatic field assignments (`this.x = x`); resolved generic vs. comparison ambiguities; eliminated `Cannot assign to read only property` errors by enabling `writable: true` and shallow argument cloning.

### 确定性任务模式调度与计划审批边界收敛 / Deterministic Intent & Plan Boundary
- **[重构] 彻底退役关键词自动路由并收敛计划审批判定边界（Deterministic Intent & Plan Boundary）**：
  - **移除关键词自动路由**：彻底移除 `agentProfile.ts` 中的全部关键词正则路由（`PLAN_INTENT_RE`、`WRITE_INTENT_RE` 等），普通对话中出现“方案/规划/设计”等词汇不再被误判为计划模式，彻底杜绝工作区写入权限被静默剥夺的问题。
  - **确定性任务模式调度**：任务模式来源完全收敛为两处确定性入口：用户显式指定（如 `/plan`）与 Agent 运行中显式调用 `enter_plan_mode` 升级；未指定时默认解析为可写 `execute`。
  - **严格收敛计划审批卡弹出边界**：在 `executePlanHandoff` 中彻底移除非计划模式下的宽泛 Markdown 标题检测，确立严格守卫条件——只有在显式处于 `plan` 模式、工具调用了 `write_design_blueprint`、或正文包含完整计划合约块时才触发计划审批卡，普通技术长文解答恢复正常流畅回复。
  - English: [Refactor] Deterministic intent & plan boundary — retired all keyword regex matching from `agentProfile.ts`, ensuring regular queries mentioning "plan/design" are never silently downgraded to read-only plan mode; converged task mode resolution strictly to user explicit pins or agent `enter_plan_mode` upgrades; removed loose heading heuristics from `executePlanHandoff` so plan approval cards only render for explicit plan modes or formal contract blocks, allowing lengthy technical explanations to stream smoothly.

## [2.19.0] - 2026-09-18

### Agent Teams 同行协作与统一看板底座 / Agent Teams Peer Collaboration & Unified Multi-Agent Board Substrate
- **[特性] 新增 Agent Teams 同行协作机制与团队工具集（Agent Teams Peer Collaboration）**：
  - **同行消息传递与冷启动唤醒**：引入 `TeamMailbox` 支持同级 Agent 间的精准消息路由、定向 steer 优先级交付与待机休眠/冷启动唤醒机制。
  - **CAS 并发任务看板**：引入 `TeamTaskBoard`，支持乐观并发控制（CAS）、`blockedBy` 依赖图分析与基于文件的建议性写入范围锁定（advisory write scopes）。
  - **团队调度与生命周期管理**：新增 `dispatch_team`、`team_send_message`、`team_task_create/list/update`、`team_members`、`team_close` 等团队工具；支持静默检测、团队主动关闭与会话快照持久化。
  - **Webview 双语呈现与状态监控**：在聊天面板完整呈现团队协作图标、双语动作短语及成员参数状态。
  - English: [Feature] Agent Teams peer collaboration — introduced `TeamMailbox` with targeted steer routing and cold-start wake, `TeamTaskBoard` featuring CAS concurrency control, `blockedBy` DAG task dependencies, and advisory write scopes; added 7 dedicated team tools (`dispatch_team`, `team_send_message`, `team_task_*`, etc.) with quiet/close settlement and persistent snapshots; enhanced Webview chat UI with bilingual phrases and team telemetry.

- **[重构] 统一多智能体入口、存储与质量门禁（Unified Multi-Agent Substrate & DAG Convergence）**：
  - **统一调度入口**：将多智能体入口统一为 `dispatch_agents`（`tasks` 参数驱动 DAG 波次协作，`members` 参数驱动同行团队），统一底层存储至 `orchestration/<id>.json`。
  - **收敛至团队看板底座**：将 DAG 任务执行平滑收敛到 Agent Teams 看板底座，共享统一的执行看板引擎。
  - **统一质量门禁检查**：将 Orchestrator 约 260 行质量门禁逻辑提取为通用的 `runQualityGatePhase`，使同行协作团队与 DAG 波次执行共享严格的代码审查与有界自动修复闭环。
  - English: [Refactor] Unified multi-agent substrate & DAG convergence — unified multi-agent dispatch into `dispatch_agents` and consolidated execution storage under `orchestration/<id>.json`; converged DAG wave execution onto the Agent Teams board substrate; unified quality-gate review and bounded auto-repair cycles across both DAG and peer-team flows.

### 任务模式自主决策与状态持久化 / Agent-Decided Task Mode & State Persistence
- **[特性] Agent 自主决定任务模式与用户覆盖控制（Agent-Decided Task Mode & User Override）**：
  - **自主流转工具**：新增 `enter_plan_mode` 与 `exit_plan_mode` 工具，允许模型根据任务复杂度自主决策是否进入规划阶段；进入 Plan 模式后即刻锁定写权限（`plan_write_only`），防范未授权修改。
  - **用户手动覆盖控制**：新增 `/plan`、`/execute`、`/explore`、`/review` 及 `/mode [auto|plan|execute|explore|review]` 快捷斜杠指令，用户可显式置顶工作模式并立即在状态栏与输入框体现。
  - **审批边界安全强化**：用户审批（`beginApprovedPlanExecution`）是唯一解除计划模式并恢复工作区写入权限的路径，模型无法单方面通过退出工具规避用户审查。
  - English: [Feature] Agent-decided task mode & user override — added `enter_plan_mode` and `exit_plan_mode` tools enabling agents to escalate to planning autonomously with strict write locking; introduced user slash commands (`/plan`, `/execute`, `/explore`, `/review`, `/mode`) to pin task modes; hardened approval boundaries ensuring workspace write permissions can only be unlocked via explicit user plan approval.

- **[重构] 任务模式状态持久化与语义分类器退役（Mode State Persistence & Router Retirement）**：
  - **会话与分叉状态持久化**：将模式置顶与已审批计划制品（`approvedPlanArtifact`）持久化存储于 `ChatTopic`，在跨话题切换、窗口重新加载及话题分叉时完整保留。
  - **退役逐轮语义分类器**：彻底移除原有基于单轮 Prompt 的 LLM 意图分类模型调用，消除了分类延迟与决策不确定性，精简历史代码。
  - English: [Refactor] Mode state persistence & router retirement — persisted mode overrides and approved plan artifacts across topic switches, window reloads, and forks; retired the legacy per-turn LLM semantic intent classifier and cleaned up dead routing logic.

### 候选事务与本地化写入增强 / Candidate Transaction & Localisation Staging
- **[修复] 本地化文件纳入候选事务与空事务提交保护（Localisation Writes in Candidate Transaction）**：
  - **完整生命周期纳入**：解决 `write_localisation` 仅修改内存覆盖层未注册至 `CandidateTransactionManager` 的缺陷，确保纯本地化任务能够正确暂存、参与 LSP 验证与原子提交。
  - **网络与验证层故障解耦**：将语言服务器传输异常（`infrastructureError`）与内容语法错误分离，避免模型陷入无谓的事务重试或跳过；支持空修改事务作为 no-op 安全提交。
  - English: [Fix] Localisation writes in candidate transaction — resolved an issue where `write_localisation` bypassed candidate staging, ensuring pure localisation edits stage files, validate against LSP, and commit atomically; isolated LSP transport errors from candidate validation errors and allowed empty transactions to commit safely as no-ops.

### 语言服务器与原版校验优化 / Language Server & Vanilla Validation Optimization
- **[优化] 原版错误跳过设置与跨平台路径判定（Vanilla Validation Skip Settings & PathIdentity）**：
  - **跨平台路径精准识别**：在 F# 后端引入标准化的 `PathIdentity` 处理，确保在 Windows 与类 Unix 系统上精确比对原版安装目录与模组路径。
  - **错误跳过逻辑优化**：完善 `errors.vanilla` 与 `skip_validation` 配置项对原版文件的错误抑制逻辑，提升大型模组环境下的验证效率与诊断清晰度。
  - English: [Optimization] Vanilla validation skip settings & PathIdentity — introduced robust cross-platform path identity normalization in the F# LSP backend, optimizing `errors.vanilla` and `skip_validation` rules to eliminate spurious validation warnings on vanilla assets.

## [2.18.0] - 2026-09-16

### 多根工作区架构适配 / Multi-root Workspace Architecture
- **[特性] AI 根目录动态跟随活动编辑器（Multi-root Workspace Root Alignment）**：
  - **动态感知活动工作区**：重构 AI 调度器（Agent Runner）、工具链沙箱（Agent Tools）与提示词构建器（Prompt Builder），支持根据用户当前活动编辑器文件所属的工作区文件夹动态切换 `aiRoot`。
  - **跨工作区路径校验与沙箱强化**：放宽并完善工作区相对路径解析，确保多根工作区环境下跨目录的只读/写入工具权限准确判定，彻底杜绝路径误判为工作区外非法访问的问题。
  - **话题与本地制品隔离**：支持针对各独立工作区根目录隔离存储会话记录与本地生成制品（Archetype Artifacts）。
  - English: [Feature] Multi-root workspace root alignment — refactored Agent Runner, Agent Tools sandbox, and Prompt Builder to dynamically resolve `aiRoot` based on the active editor document's workspace folder; expanded workspace path validation to safely support multi-root directories without false positive sandbox violations; isolated topic storage and archetype artifacts per workspace folder.

### CommandCode 供应商与配额监控 / CommandCode Provider & Quota Tracking
- **[特性] 新增 CommandCode 供应商接入与账户额度可视化（CommandCode Provider & Quota Tracking）**：
  - **支持双接入协议**：深度集成 CommandCode 官方通道，支持标准版与 Messages 协议双接入模式（`commandcode` 与 `commandcode-messages`），共享 API 凭据与模型目录。
  - **账户状态与用量数据流**：Extension Host 统一聚合用户画像、用量汇总、积分余额及 5 小时/每周滑动窗口限额；实现 60 秒内存缓存与并发请求防抖。
  - **可视化配额进度条卡片**：在 AI 设置面板新增专属配额卡片，展示当前套餐、积分余额、用量百分比及重置时间倒计时；引入危险（>=90%）/警告（>=70%）动态色阶，并支持一键手动刷新。
  - English: [Feature] CommandCode provider & quota tracking — integrated official CommandCode channels supporting both standard and Messages protocols (`commandcode` & `commandcode-messages`) with shared credentials; built Extension Host account service pulling user info, usage summaries, credit balances, and 5-hour / weekly sliding window limits with in-memory caching; added dedicated quota telemetry card in AI settings featuring real-time percentage progress bars, color-coded tiers, and manual refresh triggers.

### AI 运行时韧性与思考自愈 / AI Runtime Resilience & Repetition Recovery
- **[特性] 推理死循环检测与动态降级重试自愈（Agent Repetition Loop Recovery & Thinking Backoff）**：
  - **输出模式僵化与重复检测**：引入 `OutputRepetitionRecovery` 机制，实时监测模型在复杂长链思考中陷入固定输出模式或工具调用重复死锁的情况。
  - **协调器动态介入重试**：当检测到推理死锁时，`RecoveryCoordinator` 自动接管，采用降低思考等级（Low Thinking）配合定向引导词进行现场重试，有效突破推理停滞并恢复任务执行。
  - English: [Feature] Agent repetition loop recovery & thinking backoff — introduced `OutputRepetitionRecovery` to detect output stagnation and tool call repetition loops during extended reasoning traces; coordinated dynamic recovery via `RecoveryCoordinator` to retry with reduced thinking levels and targeted guidance, successfully recovering from model deadlock.

### 模型目录与默认配置全面升级 / Models & Default Catalogs Refresh
- **[特性] 默认模型升级至 GPT-6 Astra（Default Model Upgrade to GPT-6 Astra）**：
  - **全渠道默认模型升级**：OpenAI API 与 ChatGPT Codex 订阅渠道的默认推荐模型均统一升级为 `gpt-6-astra`。
  - **Codex 1M 超大上下文支持**：为 ChatGPT Codex 订阅渠道中的 GPT-5.6 与 GPT-6 系列模型开放最高 1,050,000 Token（1M）上下文窗口，保留 272K 默认安全窗口，并在设置面板提供 272K / 1M 快捷预设按钮与动态提示。
  - English: [Feature] Default model upgrade to GPT-6 Astra — promoted `gpt-6-astra` to the default model for both OpenAI API and ChatGPT Codex subscription providers; unlocked up to 1,050,000-token (1M) context windows for Codex GPT-5.6 and GPT-6 models while maintaining the 272K default preset, complete with quick-preset buttons in the settings UI.

- **[特性] DeepSeek 模型目录与 V4.1 Flash 刷新（DeepSeek Catalog Refresh & V4.1 Flash）**：
  - **支持 V4.1 Flash 模型**：默认模型更新为 `deepseek-flash`，原生支持视觉多模态、1M 上下文及 384K 输出预算。
  - **工作日峰谷阶梯费率**：配套上线官方 V4.1 Flash 阶梯计费算法（区分工作日白天高峰期与夜间/周末低谷期）。
  - English: [Feature] DeepSeek catalog refresh & V4.1 Flash — upgraded default model to `deepseek-flash` with vision support, 1M context, and a 384K output budget; implemented official weekday peak and off-peak tiered pricing calculations.

### 图形与语言服务缺陷修复 / Graphics & Language Server Fixes
- **[修复] 实体预览 3D 脚本定位器旋转修正（Entity Preview Locator Pitch/Roll Fix）**：
  - **消除 180° 反转镜像缺陷**：移除 `pdxScriptEuler` 中多余的 pitch/roll 取反补偿（该补偿曾导致挂接特效朝向颠倒 180°），使脚本定位器在 3D 视口中与模型骨骼、模型定位器完全对齐。
  - English: [Fix] Entity preview locator pitch/roll fix — removed redundant script pitch/roll inversion in `pdxScriptEuler` that previously flipped attached locators by 180 degrees, restoring faithful visual alignment for effect locators in the 3D entity preview.

- **[修复] CW226 本地化事件目标作用域验证修复（CW226 Localisation Event Target Scope Validation）**：
  - **同步上游 cwtools 引擎**：更新 `submodules/cwtools` 子模块，修复 Stellaris 本地化代码中事件目标引用的作用域校验缺陷。
  - English: [Fix] CW226 localisation event target scope validation — updated `submodules/cwtools` submodule to resolve scope validation errors on event target references within localisation files.

### 工程维护与代码规范 / Repository Maintenance
- **[维护] 仓库换行符归一化与 EditorConfig 配置（Line Endings Normalization & EditorConfig）**：
  - **统一 LF 换行风格**：规范化仓库内现有文件的换行符为 LF，并补充 `.editorconfig` 配置，防止跨平台开发出现 CRLF 污染。
  - English: [Maintenance] Line endings normalization & EditorConfig — normalized repository text files to standard LF endings and configured `.editorconfig` to enforce consistent cross-platform line formatting.

## [2.17.1] - 2026-09-07

### AI 计划审批与工作区展示 / AI Plan Approval & Workspace Presentation
- **[修复] 计划审批卡弹出竞态与独立界面右侧展示异常（Plan Approval Card Display & Dismiss Race Condition）**：
  - **消除异步清理销毁竞态**：修复前端收到 `renderPlan`、`renderWalkthrough` 和 `renderBlueprint` 时因调用异步延时 `dismissCard` 导致刚挂载的新审批卡在 260ms 后被意外移出 DOM 树的竞态缺陷；重构为安全的同步去重清理，确保当前复用卡片与新卡片稳定呈现。
  - **复用卡片样式重置**：在复用既有审批卡片时强制重置内联透明度与过渡样式，防止卡片因残留动画状态不可见。
  - **服务端话题计划文件双目录兼容检索**：修复服务端仅检索私有话题目录的问题，同时支持私有与标准话题目录检索，并在当前步骤与消息快照中多阶段精准匹配 `Implementation_Plan.md`。
  - **独立界面右侧审查区联动与挂载兜底**：优化独立管理器工作区 Tab 推荐逻辑，存在审批卡片等工作区条目时优先切换至审查面板，并引入容器完整性检查杜绝假性命中缓存导致的空界面。
  - English: [Fix] Plan approval card display & dismiss race condition — eliminated the asynchronous `dismissCard` race where freshly mounted or reused plan approval cards were prematurely removed from the DOM after 260ms; refactored card lifecycle to perform deterministic synchronous cleanup of non-reused cards while resetting inline opacity/transition styles on reused cards; expanded host-side topic plan discovery across both private and shared topic storage directories with multi-stage snapshot resolution; enhanced agent manager workspace tab selection to prioritize changes view on active workspace entries and added DOM integrity verification to prevent empty inspector renders.

## [2.17.0] - 2026-09-06

### AI 提供商扩展与原生智能补全 / AI Providers & Intelligent Tab Completion
- **[特性] 深度集成 Antigravity AI 提供商与 OAuth 账户服务（Antigravity AI Provider Integration & OAuth Service）**：
  - **支持 Antigravity 官方代理模型**：新增 Antigravity 提供商，集成 Claude 3.5 Sonnet、Claude 3.7 Sonnet、Claude Opus / Haiku 与 Gemini 2.5 Flash / Pro 等核心模型，支持模型目录与别名动态解析。
  - **OAuth 本地服务鉴权与多账号状态管理**：实现本地临时服务器 OAuth 回调认证流程与账号状态同步协议，在会话面板直观展示多账户配额、订阅层级与调用诊断信息。
  - **完备的工具调用与参数对齐**：完整保留 Antigravity 工具的 JSON Schema 定义，支持 Gemini 思考等级映射与工具执行回放机制。
  - English: [Feature] Antigravity AI provider integration & OAuth service — integrated Antigravity provider supporting Claude 3.5/3.7 Sonnet, Claude Opus/Haiku, and Gemini 2.5 Flash/Pro models; built local OAuth loopback authentication and account status sync protocol surfacing account tiers and quota telemetry; preserved full tool JSON schemas while aligning Gemini thinking levels and tool replay pipelines.

- **[特性] Antigravity 行内代码补全与智能光标跳转（Antigravity Tab Completion & Cursor Jumping）**：
  - **原生行内补全（Inline Completion）**：新增专属 Tab 补全通道，基于编辑器上下文提供低延迟、高精度的多行代码预测。
  - **智能光标跳转（Tab Jump）**：基于预测标记支持智能光标跨块快速跳跃，加速括号、控制块与语法结构的闭合与编辑。
  - English: [Feature] Antigravity Tab completion & cursor jumping — added dedicated inline completion channel providing low-latency multi-line code predictions; introduced intelligent cursor jump recommendations to accelerate structure closing and syntax block navigation.

### 网络韧性与代理治理 / Network Resilience & Shared Proxy
- **[特性] 订阅渠道共享网络代理支持（Shared Proxy for Subscription Providers）**：
  - **全面支持 SOCKS5 / HTTP / HTTPS 代理**：允许为 Codex、Copilot 与 Antigravity 等订阅提供商配置独立的网络代理，支持用户名与密码鉴权。
  - **网络受限环境穿透能力**：将订阅凭证拉取、流式调用与令牌刷新流量通过统一代理网关转发，显著提高在特定网络隔离环境下的稳定性与响应率。
  - English: [Feature] Shared network proxy for subscription providers — added SOCKS5 / HTTP / HTTPS proxy support with optional credentials for subscription channels (Codex, Copilot, Antigravity); routed authentication, streaming, and token refresh through a unified proxy gateway to enhance reliability across restricted network environments.

### AI 会话架构与交互体验 / AI Chat Architecture & Workspace Experience
- **[重构/优化] 会话面板架构重塑与话题视图管理（Chat Panel Architecture & Topic Views）**：
  - **独立话题（Topic Views）生命周期**：支持对话面板内的话题独立管理、检查器（Inspector）与同行标签切换。
  - **设置侧边栏重构**：统一模型总览卡片、提供商折叠卡片与布局间距，提升设置面板在窄侧边栏与多窗口下的响应式表现。
  - English: [Refactoring/Improvement] Chat panel architecture & topic view management — restructured chat panel with independent topic views, inspector peer tabs, and model settings overview card; streamlined sidebar layouts for improved responsiveness across narrow editor splits.

### 图形与编辑器体验 / Graphics & Editor Features
- **[修复] 图形悬停预览缓存自动失效与临时资源清理（Graphics Hover Preview Cache Invalidation & Cleanup）**：
  - **图片修改即时刷新**：修复在工作区外部或内部修改 DDS/TGA 纹理文件后，VS Code 悬停预览依然加载旧缓存图像的缺陷。
  - **变动自动失效与陈旧文件清理**：通过文件监听器在文件保存与变更时主动使对应缓存条目失效，并清理残留的陈旧临时缩略图。
  - English: [Fix] Graphics hover preview cache invalidation & cleanup — resolved stale DDS/TGA hover preview images by automatically invalidating preview caches on file changes and purging orphaned temporary preview files.

## [2.16.9] - 2026-09-05

### AI 提供商与模型扩展 / AI Providers & Model Capabilities
- **[特性] 新增 GPT-6 Astra 提供商支持与多模型思考参数优化（GPT-6 Astra Provider Support & Reasoning Controls）**：
  - **支持 GPT-6 Astra 模型**：在 OpenAI API 与 ChatGPT Codex 订阅模型目录中新增 `gpt-6-astra` 模型，允许在模型选择器与提供商配置中自由切换。
  - **完备能力与上下文注册**：注册多模态图像输入能力、1,050,000 Token API 上下文窗口（Codex 订阅继承 272,000 上限）以及 128,000 Token 输出上限。
  - **灵活的推理努力级别**：支持从 `low` 到 `max` 级别的原生推理控制；降级模式自动采用 `low` 并省略 sampling temperature，确保与官方推理模型调用协议完全对齐。
  - **定价与计费换算支持**：补充标准 API 价格（$10 输入 / $50 输出每百万 Token，按 6.82 汇率折算）及 10% 缓存输入比率。
  - English: [Feature] GPT-6 Astra provider support & reasoning controls — added `gpt-6-astra` to both OpenAI API and ChatGPT Codex catalogs; registered multimodal image inputs, 1,050,000-token API context window (Codex subscription inherits 272,000-token limit), 128,000-token output capacity, and native reasoning effort levels ranging from `low` to `max`; aligned reduced-thinking fallbacks to `low` while omitting temperature; added standard token pricing and cache ratio mappings; verified through full unit test suites.

### 语言服务器与序列化稳定性 / Language Server & Serialization Resilience
- **[修复] 递归 LSP 响应序列化与内联模板符号范围收敛（Recursive LSP Response Serialization & Inline Symbol Scope Containment）**：
  - **根除内联模板大纲深度膨胀**：修复重度复用内联模板（Inline Template）展开时因范围相同导致的大纲（Document Symbols）递归嵌套深度持续膨胀问题，消除了前端解析坐标异常引起的 `asRange / Invalid arguments` 崩溃。
  - **工厂级延迟序列化写入器缓存**：在 `Ser.fs` 中为每类递归类型（Record、List、Option）在工厂内建立类型级 Writer 缓存，确保深层嵌套递归类型能复用完整初始化的序列化器，杜绝因未完成展开而回退填充 null 损坏必需字段。
  - **运行期遍历深度保护**：在序列化层引入运行时遍历深度安全阈值，超限时触发可恢复异常由请求层捕获并返回内部错误，防止破坏语言服务器主进程可用性。
  - **符号索引严格父子区间收敛**：在 `SymbolIndex.fs` 中自动去除完全重叠的相同符号，并严格要求区间真包含作为父子级联关系，同范围不同符号保持兄弟关系。
  - English: [Fix] Recursive LSP response serialization & inline symbol scope containment — resolved artificial outline depth explosion on heavily reused inline templates that caused client-side `asRange / Invalid arguments` failures; introduced per-factory deferred writer caching in `Ser.fs` for recursive record, list, and option types, preventing deeper required fields from degrading to null; implemented runtime traversal depth guard to safeguard server availability with recoverable internal errors; enforced strict range containment and deduplication in `SymbolIndex.fs`.

## [2.16.8] - 2026-09-04

### 服务端内存治理与 GC 架构优化 / Language Server Memory Governance & GC Architecture
- **[优化/重构] 语言服务器 GC 架构调整与大对象堆压缩收缩（Language Server GC Architecture & Milestone Compaction）**：
  - **切换至 Workstation GC 模式**：将 .NET 语言服务器的垃圾收集器模式由 Server GC 切换为桌面 IDE 专用的 Workstation GC。彻底杜绝多 CPU 逻辑核心导致每个核心独立分配堆段的乘数膨胀，阻止 CLR 在未达系统物理内存临界压力前扣留空闲段，释放约 5.5 GB 闲置 Committed 内存，使虚拟内存页可积极退还 Windows 操作系统。
  - **三大生命周期里程碑深度收缩**：引入显式的 `forceTrimMemory` 机制，在“工作区初始化发布完成”、“后台全量规则批处理校验结束”以及“原版二进制缓存重新生成完毕”三大关键业务转折点触发 `CompactOnce` 深度堆压缩与强力回收，彻底消除大对象堆（LOH）中积累的约 1.63 GB 不可复用内存碎片孔洞，使整体物理工作集内存从 12.6 GB 断崖式压降超 60% 至 4.5 - 5.2 GB 真实存活基线。
  - **常规交互后台回收防空转**：优化平缓交互时的 `maybeCollectGarbage` 机制，将触发模式从可能被运行时跳过的 `Optimized` 调整为 `Forced`，同时保持非阻塞并发模式，确保日常代码补全、打字与悬停体验零卡顿。
  - English: [Optimization/Refactoring] Language server GC architecture & milestone memory compaction — switched .NET language server runtime from Server GC to desktop-focused Workstation GC, eliminating multi-core per-heap segment multiplier blowup and preventing CLR from withholding committed segments before reaching system-wide critical memory pressure, reclaiming approx. 5.5 GB unused committed virtual memory; implemented explicit `forceTrimMemory` with `CompactOnce` invoked strictly at three milestone boundaries (post-workspace publication, post-background validation, and post-vanilla-cache generation) to eliminate approx. 1.63 GB non-reusable LOH fragmentation, slashing physical working set memory from 12.6 GB by over 60% to the 4.5 - 5.2 GB live-data baseline; promoted interactive `maybeCollectGarbage` from runtime-droppable `Optimized` mode to `Forced` background mode for non-blocking yet responsive everyday editor performance.

## [2.16.7] - 2026-09-03

### AI 运行时稳定性与上下文度量优化 / AI Runtime Resilience & Context Meter Calibration
- **[修复] AI 对话上下文估算与展示修正（AI Conversation Context Estimation & Meter Calibration）**：
  - **解耦活跃上下文与累计计费消耗**：严格区分模型单次请求的活跃上下文窗口（Context Window Tokens）与整个会话多轮迭代累积的总计费 Token（Billing Cumulative Tokens）。
  - **修复流式无 Usage 下的估算溢出**：修复 Webview 在流式 API 未返回 usage 时误将多轮累加的计费总 Token 传给单次上下文进度条的缺陷，彻底消除状态栏出现类似 `~4932k / 1049k tokens` 虚假爆满变红的显示问题。
  - **上下文上限安全钳位保护**：为上下文上限引入 `MAX_SAFE_CONTEXT_TOKENS`（2M tokens）硬保护，防止因用户配置或输入异常偏高导致后端自动上下文压缩（Compaction）阈值被推高而失效。
  - English: [Fix] AI conversation context estimation & meter calibration — decoupled single-turn active context window tokens from multi-turn cumulative billing totals; fixed webview fallback estimation when streaming APIs omit usage trailers, preventing multi-turn totals from overflowing the single-turn meter and eliminating false `~4932k / 1049k` gauge overflows; clamped context limits to `MAX_SAFE_CONTEXT_TOKENS` (2M tokens) to protect automatic compaction watermarks.

- **[修复] 接口异常捕获与网络重试韧性增强（Network Error Handling & Fetch Retry Resilience）**：
  - **深入解析 Node 原生 Fetch 异常**：针对 Node 18+ 原生 fetch 抛出的 `TypeError: fetch failed`，深度解析其底层 `error.cause` 中的网络错误代码（包括 `ECONNRESET`、`ETIMEDOUT`、`UND_ERR_SOCKET`、`ECONNREFUSED` 等）。
  - **自动指数退避重试**：将服务端连接重置、TCP 握手闪断等网络层瞬断纳入 `fetchWithRetry` 自动重试流程（最多 3 次），显著提升第三方代理与中转端点的网络韧性。
  - **展示底层诊断明细**：在重试耗尽抛出异常时，自动将底层错误原因拼接入报错提示（如 `fetch failed (read ECONNRESET)`），避免无信息的裸报错。
  - English: [Fix] Network error handling & fetch retry resilience — inspected `TypeError: fetch failed` and extracted underlying `error.cause` codes (`ECONNRESET`, `ETIMEDOUT`, `UND_ERR_SOCKET`, `ECONNREFUSED`); enabled exponential backoff retry for socket resets and transient network drops up to 3 times, improving relay reliability; surfaced detailed root causes on terminal errors.

- **[优化] 用户交互提问等待机制与心跳降噪（Indefinite User Question Wait & Heartbeat De-noising）**：
  - **用户提问无超时等待**：将 `ask_user_question` 交互等待超时设为无限制（0），允许用户根据需要随时作答，彻底消除超过 30 秒默认工具超时导致 AI 自行重发重复提问打断思考的问题。
  - **交互期间心跳降噪**：在等待用户交互输入期间屏蔽每 15 秒的心跳进度日志（`orchestrator_progress`），避免日志噪音刷屏。
  - English: [Improvement] Indefinite user question wait & heartbeat de-noising — set `ask_user_question` timeout to 0 (indefinite) to allow users unlimited time to respond without triggering 30s timeout cancellations or model question loops; suppressed heartbeat logging while awaiting user input.

## [2.16.6] - 2026-09-01

### 交互与执行流程优化 / Interaction & Execution Workflow Improvements
- **[优化] 提问工具（ask_user_question）交互时机优化与前置澄清（Interactive Question Timing & Pre-Write Clarification）**：
  - **执行模式提问时机严格前置**：在 Build Mode 和 General Coding Mode 中明确要求，若在探索/读取代码阶段发现需求存在歧义、多种互斥实现方案或缺失关键用户参数，必须在**修改任何文件前**调用 `ask_user_question` 确认方向；禁止“先根据猜测默认值修改代码，最后在任务收尾时才提问”的先斩后奏行为。
  - **优化执行恢复机制引导**：调整 `agentRunner.ts` 中的 `authorized_execution` 续写恢复提示词，指引模型在发现需求分歧或缺少必要输入时，在写文件前主动调用 `ask_user_question`，消除模型因过度担心被判定为“未完成执行”而被迫使用默认值强行改写代码的问题。
  - **增强自然语言澄清识别与容错**：扩充 `runnerPolicy.ts` 中的 `finalResponseRequiresUserInput` 正则匹配，覆盖更多中英文方案选择（如“您希望采用哪种方案”、“Which approach do you prefer”等），避免模型在中途停下沟通时被误判并强推写操作。
  - English: [Improvement] Interactive question timing & pre-write clarification — enforced pre-write clarification via `ask_user_question` in Build and General Coding mode prompt contracts when discovery reveals ambiguous requirements, conflicting implementations, or missing essential user parameters; strictly prohibited guessing default values and asking retrospective questions after file writes are completed; updated `authorized_execution` recovery reminder in `agentRunner.ts` to guide pre-mutation questions; expanded `finalResponseRequiresUserInput` regex patterns in `runnerPolicy.ts` for broader multi-option and clarification detection.

## [2.16.5] - 2026-08-31

### 权限与安全模型升级 / Security & Permissions Model Upgrade
- **[优化/重构] AI 权限体系升级为 Antigravity 模型（Upgrade AI Permissions Model to Antigravity Spec）**：
  - **只读权限全放开**：只读工具（`read_file`、`grep`、`list_directory`、`document_symbols` 等）全面放开对本地任意合法路径的读取支持，彻底消除跨目录、工坊 Mod、系统日志及外部文档访问时的 `Access denied: outside the workspace` 拦截。
  - **敏感凭据脱敏防护**：底层自动对 `.ssh/`、`.aws/`、`.gnupg/`、`id_rsa` 等系统敏感密钥与凭据路径进行阻断保护。
  - **工作区外部写入自动驳回与提权审批**：在自动审批模式（`auto` / `auto_review` / 无人值守）下自动驳回针对工作区外部路径的写入操作，杜绝静默篡改外部文件；在人工确认模式下触发提权确认弹窗，由用户显式授权。
  - **特殊开放路径全量保留**：主工作区、`.cwtools/` AI 项目存储、Topic Artifact 私有卡片、临时执行脚本、本地化 UTF-8 BOM 强制防护机制保持不变。
  - English: [Improvement/Refactoring] Upgraded AI permissions model to Antigravity specification — unlocked full local read access across any valid filesystem paths for read tools without restrictive directory whitelists while protecting sensitive credentials (`.ssh/`, `.aws/`, `id_rsa`); implemented escalation prompts for outside-workspace writes in confirmation mode with strict automated rejection in unattended auto/review modes; preserved all internal trusted paths (`.cwtools/`, topic artifacts, BOM enforcement).

## [2.16.4] - 2026-08-31

### 核心修复与重构 / Core Fixes & Refactoring
- **[修复/重构] 彻底移除有缺陷的规则二进制缓存（Permanent Removal of Flawed Rules Binary Cache）**：
  - 彻底移除了带有进程内动态自增 Token（`StringTokens`）的 `.cwdf` 规则与文档二进制序列化机制（`RulesCache.fs`）。
  - 彻底根除了因跨进程 Token 编号错位导致的 `has_building` 报 `War`、`AND` 报 `Species`、`NOT` 报 `Planet` 等作用域大面积错乱误报。
  - 规则与文档全面回归即时源码解析（全量冷启动解析仅 ~800ms），确保作用域与 Trigger/Effect 映射 100% 精准对应。
  - English: [Fix/Refactoring] Permanent removal of flawed rules binary cache — completely retired `.cwdf` binary AST serialization (`RulesCache.fs`) containing process-local dynamic `StringTokens` intern IDs; fundamentally resolved massive scope drift false positives where `has_building` required `War`, `AND` required `Species`, and `NOT` required `Planet` due to cross-session token ID mismatch; returned to direct source parsing (< 800ms) to ensure 100% deterministic and accurate token-to-scope bindings.

- **[修复] 本地化解析与校验容错增强（Localisation Parsing & Validation Enhancements）**：
  - 重构 `YAMLLocalisationParser.fs`，合法支持纯由 `#` 注释行或空白构成的本地化文件，消除 `CW001`（`Expecting: comment or key`）语法错误。
  - 在 `STLLocalisationString.fs` 中放行纯注释文件，不再报 `CW256`（缺少语言头）；修复原版 `languages.yml` 扩展名比对逻辑 Bug。
  - 将缺少语言后缀规则（`CW255`）由强制 Error 降级为建议性 Warning，更符合实际 Mod 开发容错需求。
  - English: [Fix] Localisation parsing and validation enhancements — updated `YAMLLocalisationParser.fs` to parse comment-only/empty localisation files cleanly without `CW001` syntax errors; allowed comment-only files without `CW256` missing header errors in `STLLocalisationString.fs` and fixed filename matching for vanilla `languages.yml`; downgraded missing language suffix diagnostic (`CW255`) from Error to Warning.

- **[重构] 原子暂存文件删除与增量本地化日志（Atomic Staged File Deletion & Revisioned Delta Journal）**：
  - 在底层存储中引入两阶段文件删除机制（`PrepareFileDeletion` / `CommitFileDeletion`），在删除前执行只读快照预检并保证多线程读写隔离。
  - 引入版本化的本地化增量日志（Localisation Delta Journal），保证本地化词条并发更新时的原子提交，消除词条覆盖与脏读。
  - English: [Refactoring] Atomic staged file deletion and revisioned localisation journal — implemented two-phase file deletion (`PrepareFileDeletion` / `CommitFileDeletion`) with preflight validation under read-lock snapshot isolation; introduced revisioned localisation delta journal for atomic state commits without dirty reads.

### 性能与并发基础设施 / Performance & Concurrency Infrastructure
- **[性能] 多阶段无锁发布协调器与读写锁分离（Multi-Phase Refresh Coordinator & Lock Separation）**：
  - 引入 `RefreshCoordinator.fs` 与 `RefreshLockPhases.fs`，将原本阻塞整个 LSP 线程的全局大粗锁重构为无锁准备阶段、短写锁发布（< 5ms）与无锁后处理阶段。
  - 废除 LSP 全局同步大写锁，全面提升高频保存与文件编辑时的响应速度。
  - English: [Performance] Multi-phase refresh coordinator and fine-grained locking — added `RefreshCoordinator.fs` and `RefreshLockPhases.fs` to decouple model refreshes into lock-free preparation, ultra-short write-lock commits (< 5ms), and lock-free post-processing, eliminating global LSP write-lock contention.

- **[性能] 精准诊断失效准入控制（Diagnostic Invalidation Admission Control）**：
  - 引入 `DiagnosticInvalidation.fs` 与多域失效纪元（Domain Epochs），精准追踪各个文件与其关联域的有效性，杜绝微小修改触发全工作区诊断闪烁与重复清空。
  - English: [Performance] Diagnostic invalidation admission control — introduced `DiagnosticInvalidation.fs` to track file-domain validity epochs, preventing full-workspace diagnostic wiping and gutter flicker on single-file edits.

- **[性能] 内存缓存生命周期上限与跨平台路径规范化（Bounded Cache Lifecycles & Path Identity）**：
  - 为后台分析缓存设置容量与生命周期边界（`Bound memory cache lifecycles`），彻底根除长时间运行内存暴涨至数 GB 的问题。
  - 新增 `PathIdentity.fs` 与 `SymbolIndex.fs`，统一 Windows/POSIX 规范化路径标识与符号快速检索；强化 Windows 大小写不敏感路径在删除与更新时的生命周期一致性。
  - 新增 `tools/perf/analyze-performance-log.mjs` 性能日志自动化分析工具。
  - English: [Performance] Bounded cache lifecycles and path identity — enforced memory bounds on background analysis caches to prevent memory leaks during long editing sessions; added `PathIdentity.fs` and `SymbolIndex.fs` for canonical Windows/POSIX path normalization and fast inverted symbol queries; added `analyze-performance-log.mjs` for automated LSP profiling.

### 规则与功能优化 / Rules & Feature Improvements
- **[优化] 作用域推断与 CWT 规则语法扩充（Scope Inference & CWT Syntax Expansion）**：
  - 在 `RulesParser.fs` 中完整支持 CWT 规则注释 `## scopes = { all }`、`## scope = all` 与 `any` 展开为全局所有作用域。
  - 在 `STLProcess.fs` 中完善复合控制流语句（`if`、`else_if`、`else`、`while`、`switch`、`random_list` 等）内部的作用域穿透与递归推断。
  - English: [Improvement] Scope inference and CWT syntax expansion — added full expansion for `## scopes = { all }`, `## scope = all`, and `any` annotations in `RulesParser.fs`; strengthened recursive scope inheritance across complex control blocks (`if`, `else_if`, `else`, `while`, `switch`, etc.) in `STLProcess.fs`.

- **[优化] 全流程启动与原版缓存生成进度通知（Full Lifecycle Loading Bar Progress Notifications）**：
  - 在工作区载入（`prepareWorkspace`）与原版缓存生成（`checkOrSetGameCache`）各入口补齐全流程 `loadingBar` 进度事件，消除启动静默等待。
  - 修复 `extension.ts` 中 `cwt-only` 升级监听器在切换编辑器 Tab 时反复重载工作区的 Bug，根治验证死循环与中断问题。
  - English: [Improvement] Full lifecycle loading bar progress notifications — injected visible progress events across project preparation (`prepareWorkspace`) and vanilla cache generation (`checkOrSetGameCache`); fixed reload storm in `extension.ts` caused by `cwt-only` upgrade handler firing repeatedly on tab switches.

- **[优化] 全量编译警告清零与代码健壮性（Zero Build Warnings & Hardened Stability）**：
  - 清理全部 `FS0066`（冗余向上转换）、`FS0760`（IDisposable 显式构造）与 `FS0104`（枚举未穷举匹配）编译器警告，达成 Release 编译 0 警告 0 错误。
  - English: [Improvement] Zero build warnings and hardened stability — eliminated all compiler warnings (`FS0066`, `FS0760`, `FS0104`) for a clean Release build with hardened resource disposals.

## [2.16.3] - 2026-08-29

### 修复与优化 / Fixes & Improvements
- **[优化] AI 沙箱辅助只读路径支持（Auxiliary Readable Sandbox Roots）**：
  - 允许 AI 工具在沙箱内安全读取 VSCode `globalStorage` 缓存的规则与数据文件（如 `.cwtools/stellaris/...`）、插件内嵌资源目录及用户配置的自定义规则文件夹（`rules_folder`）。
  - 严格维持对所有辅助只读路径（auxiliary read-only roots）的写入阻断（fail-closed），杜绝非预期的文件篡改。
  - 补充针对缓存目录只读与写入拦截的自动化单元测试。
  - English: [Improvement] Auxiliary readable sandbox roots in AI tools — enabled secure read access within AI sandboxes for VSCode `globalStorage` cached rules/definitions (e.g. `.cwtools/stellaris/...`), extension internal assets, and custom user rule directories (`rules_folder`); strictly maintained fail-closed write protection across all auxiliary read-only paths to prevent unauthorized modifications; added unit test coverage for sandbox path enforcement.

## [2.16.2] - 2026-08-29

### 新功能 / New Features
- **[新增] 计划模式工作区写入守卫与提示词规范加固（Plan Mode Guard & System Prompts）**：
  - 引入并强化计划模式工作区写入守卫（`planModeGuard.ts`），严格拦截规划阶段对工作区文件的修改，确保只读规划与结构化设计输出。
  - 完善基础系统提示词（`baseSystem.ts`），规范多语言交互与推理过程可见性约束。
  - 优化计划交接与执行机制（`executePlanHandoff.ts`）。
  - English: [New] Plan mode workspace write guard and system prompt compliance — introduced strict plan mode guard (`planModeGuard.ts`) blocking unauthorized workspace mutations during planning; enriched base system prompts (`baseSystem.ts`) for language compliance and reasoning visibility; hardened plan execution handoff (`executePlanHandoff.ts`).

- **[新增] 子 Agent 沙箱隔离与游戏根目录只读访问（Sub-Agent Sandbox & Game Root Access）**：
  - 增强子代理沙箱隔离（`subAgentSandbox.ts`）与证据门禁（`evidenceGate.ts`），实现精细化文件访问控制。
  - 允许只读子代理安全访问已配置的游戏原版目录（game roots），支持跨定义查阅与比对。
  - English: [New] Sub-agent sandbox isolation and game root read access — strengthened sub-agent sandbox isolation (`subAgentSandbox.ts`) and evidence gate (`evidenceGate.ts`) for granular file access control; allowed read-only sub-agents to access configured game roots for broad reference lookup.

- **[新增] Agent Manager 面板后台 Topic 隔离与指标对齐（Agent Manager & Background Topic Isolation）**：
  - 隔离后台 Topic 执行流，规范运行监控指标网格展示（`agentManager.ts`、`chatPanel.ts`、`topicViews.ts`）。
  - English: [New] Background topic isolation and metrics alignment in Agent Manager — isolated background topic execution and aligned manager run metrics grid (`agentManager.ts`, `chatPanel.ts`, `topicViews.ts`).

### 优化与修复 / Improvements & Fixes
- **[优化] 工具调用容错与 Paradox 符号查找增强（Tool Resilience & Symbol Fallbacks）**：
  - 优化 `read_file` 路径定位与参数自动修复逻辑（`argRepair.ts`），在子任务运行中妥善保留文件变更。
  - 增强 Paradox 文档符号索引与回退查找（`pdxDocumentSymbols.ts`）。
  - English: [Improvement] Tool resilience and Paradox symbol lookups — improved `read_file` locator handling and parameter auto-repair (`argRepair.ts`) while preserving child-run file modifications; added Paradox document symbol fallback resolution (`pdxDocumentSymbols.ts`).

- **[优化] Language Server 诊断时效性与语义图优化（Diagnostics Freshness & Semantic Graph）**：
  - 优化磁盘回读校验诊断合并（`DiagnosticMerge.fs`），解耦诊断模型纪元，避免过期验证循环。
  - 优化 F# `SemanticGraph.fs` 语义图分析。
  - English: [Improvement] Language Server diagnostic freshness and semantic graph — hardened disk-backed validation merge (`DiagnosticMerge.fs`), decoupled diagnostic model epochs to avoid stale validation loops; optimized F# semantic graph analysis (`SemanticGraph.fs`).

- **[优化] 跨平台构建与测试基础设施加固（Platform & CI Harness）**：
  - 客户端扩展适配 macOS arm64 服务端二进制自动解析，清理 rollup typescript 缓存。
  - 锁定 VS Code 测试套件版本至 1.93.1，修复跨平台路径去重断言与测试环境稳定性。
  - English: [Improvement] Platform compatibility and test harness — added macOS arm64 server binary resolution; cleaned Rollup TypeScript caches; pinned VS Code test harness to 1.93.1 for cross-platform stability.

## [2.16.1] - 2026-08-29

### 新功能 / New Features
- **[新增] 计划执行机制增强与散文计划支持（Planning & Execution Enhancements）**：
  - 优化计划交接与执行机制（`executePlanHandoff.ts`），放宽蓝图硬性约束，直接支持执行已批准的自然语言与散文计划（prose plans）。
  - 允许 Execute 模式在执行受限/有界变更前完整巡检仓库上下文与依赖，支持显式单任务分发。
  - 支持子代理向上级请求澄清（sub-agent clarification），妥善处理终端工具执行结果与挂起的会话交互。
  - English: [New] Planning and execution enhancements — relaxed blueprint constraints to execute approved prose plans (`executePlanHandoff.ts`); allowed Execute mode to inspect repository context and dependencies before bounded edits with explicit single-task dispatch; enabled sub-agent clarification and graceful terminal tool outcome handling.

- **[新增] Codex 服务层级配置与上下文压缩指标展示（Codex Service Tier & Compaction Telemetry）**：
  - 新增 Codex 服务层级（service tier）配置项及设置 UI。
  - 在 AI Chat Webview 中直观展示上下文压缩（Context Compaction）触发前后的 Token 预估与节省数据。
  - English: [New] Codex service tier and context compaction telemetry — added Codex service tier configuration and settings UI; introduced visual context compaction results with token estimates in the AI chat webview.

### 优化与安全加固 / Improvements & Security
- **[安全] AI 工作区读取沙箱安全加固（AI Read Sandbox Hardening）**：
  - 严格强化 AI 工具在工作区文件读取操作中的沙箱路径校验（`sandboxed paths`），杜绝符号链接逃逸与越界读取风险。
  - English: [Security] AI workspace read sandbox hardening — enforced strict sandboxed path containment for AI file read operations to eliminate symlink escapes and out-of-bounds reads.

- **[优化] 项目知识刷新与代码库精简（Project Knowledge Refresh & Cleanup）**：
  - 在 `projectKnowledge.ts` 中合并图级别的大范围文件变更，智能触发全量项目知识重构与刷新。
  - 清理多项废弃的旧版工具函数与中间件模块，进一步降低包体积并提升运行时效率。
  - 同步更新只读 MCP 服务端相关工具契约。
  - English: [Improvement] Project knowledge refresh optimization and codebase cleanup — coalesced graph-wide file changes into full project knowledge refreshes (`projectKnowledge.ts`); removed obsolete utility modules and legacy middleware; synced MCP tool schemas.

## [2.16.0] - 2026-08-28

### 新功能 / New Features
- **[新增] Inline Script 图依赖分析与传递扩展验证（Inline Script Graph Analysis & Verification）**：
  - 在 F# 服务端中实现内联脚本（Inline Script）的依赖图分析、传递扩展（transitive expansions）解析、索引与结构化诊断（`InlineGraph.fs` 与 `ProjectKnowledge.fs`）。
  - 支持对 inline script 调用关系进行拓扑分析与循环依赖检测，并在语言服务层输出精确的语法与语义诊断。
  - English: [New] Inline script graph analysis and transitive expansion verification — implemented dependency graph analysis, transitive expansion resolution, indexing, and structured diagnostics for inline scripts in the F# backend (`InlineGraph.fs` and `ProjectKnowledge.fs`), supporting topological analysis and cycle detection with precise language server diagnostics.

- **[新增] 全新 Agent Manager 面板与执行链路追踪（Agent Manager & Agent Trace Visualization）**：
  - 推出全新的 Agent Manager 面板（`agentManager.ts`、`agentManager.css`），提供运行中 Agent 的实时执行拓扑、事件时间线与决策链路可视化追踪（`agentTrace.ts`）。
  - 支持多 Agent 并行执行过程中的状态监控与详细检查卡片展示。
  - English: [New] Agent Manager and agent trace visualization — introduced a new Agent Manager UI (`agentManager.ts`, `agentManager.css`) providing real-time execution topology, event timeline, and decision trace visualization (`agentTrace.ts`) for active sub-agents.

- **[新增] Codex 配额展示与多 Provider 路由管理（Codex Quota Display & Multi-Provider Routing）**：
  - AI 聊天面板集成 Codex 配额与活动状态实时展示（`codexQuota.ts`）。
  - 模块化 Chat 设置，支持多 Provider 动态模型发现、请求超时隔离与灵活路由策略（`chatSettings.ts`、`aiService.ts`）。
  - English: [New] Codex quota display and multi-provider routing — integrated real-time Codex quota and activity indicators in the AI chat panel (`codexQuota.ts`); modularized chat settings with dynamic multi-provider model discovery, request timeout isolation, and configurable routing policies.

### 优化与重构 / Improvements & Refactoring
- **[重构] AI 控制循环与工具系统精简重构（Agent Control Loop & Tool System Simplification）**：
  - 大幅简化并解耦 AI 核心控制循环（`agentRunner.ts`），优化状态机流转与执行开销。
  - 统一与精简工具注册表（`definitions.ts`、`registry.ts`、`lspTools.ts`、`fileTools.ts`、`memoryTools.ts`），规范工具执行安全策略（`runnerPolicy.ts`）。
  - 强化死锁循环检测（`doomLoopDetector.ts`）与错误恢复协调（`recoveryCoordinator.ts`）。
  - 改进大型工具结果归档时的工具状态保持机制，优化长上下文基线性能。
  - English: [Improvement] Agent control loop simplification and tool system refactor — streamlined and modularized the core agent control loop (`agentRunner.ts`), reducing scheduling overhead; unified tool registries (`definitions.ts`, `registry.ts`, `lspTools.ts`, `fileTools.ts`, `memoryTools.ts`) and hardened runner policies (`runnerPolicy.ts`); strengthened doom loop detection (`doomLoopDetector.ts`) and recovery coordination (`recoveryCoordinator.ts`); preserved tool state during large result archiving.

- **[优化] Language Server 规则加载与缓存管理（Rule Loading & Cache Management）**：
  - 加固 `GameLoader.fs` 与 `Program.fs` 规则加载与版本探测逻辑，优化基于 Git 的规则缓存管理。
  - 修复 CI 环境下的 lint 检查与 F# 测试程序集引用。
  - English: [Improvement] Rule loading and cache management — hardened rule loading and version detection in `GameLoader.fs` and `Program.fs`; improved Git-based rule caching; resolved CI lint errors and F# test assembly references.

## [2.15.3] - 2026-08-25

### 新功能 / New Features
- **[优化] Language Server 规则更新热替换与启动性能大幅优化（In-Place Rules Swap & Startup Optimization）**：
  - 在 F# 服务端中重构规则重载流程（`GameLoader.fs` 与 `Program.fs`）：当规则更新（自动下载或本地切换）且已存在活跃的 Game Model 时，直接就地热替换规则定义（`game.ReplaceConfigRules` 及重载着色器 ABI 编目），避免了在服务启动及规则更新时重复完整解析和验证整个工作区所有文件的性能开销。
  - 重构了着色器 ABI 编目重载机制（`reloadStellarisShaderRuleCatalogs`），在重置旧数据后安全加载最新 ABI 编目、审计与渲染器契约，若版本不匹配则严格 fail-closed。
  - English: [Improvement] In-place rules swap and startup performance optimization in Language Server — refactored rule reloading in F# backend (`GameLoader.fs` and `Program.fs`) to hot-swap rule configs in place (`game.ReplaceConfigRules` and shader ABI catalogs) when an active game model exists, eliminating redundant full workspace re-parsing and re-validation on startup; hardened shader ABI catalog reload (`reloadStellarisShaderRuleCatalogs`) with strict fail-closed resets.

- **[修复] AI 编排器子任务生命周期与质量门禁状态对齐（Orchestrator Quality Gate & Subtask Reconciliation）**：
  - 新增父级自动修复通过后的挂起子任务状态对齐机制（`resolvePendingValidationResults`），向前端及事件流正确发射 `subtask_complete` 事件，确保 UI 状态严格一致。
  - 优化质量门禁自动修复子代理（`quality_gate_autofix_*`）的动态文件范围（放宽硬编码的 `plannedFiles` 约束，支持修复级联生成的契约依赖文件）。
  - 支持在修复子代理遇到阻塞需要父级决策（`needsClarification`）时立即停止冗余重试，向上透传阻塞原因与决策请求。
  - 修复保留失败节点在父级修复成功后的状态恢复和 UI 阶段推进。
  - English: [Fix] AI Orchestrator quality gate and subtask lifecycle reconciliation — added pending validation resolution (`resolvePendingValidationResults`) to emit `subtask_complete` events after parent validation succeeds; enabled dynamic repair scopes for quality-gate autofix sub-agents to handle dependent contract files; stopped redundant repair loops when child agents need parent clarification (`needsClarification`); fixed restored status handling for preserved failures.

- **[优化] AI 工具执行策略阶段推进与多文件本地化写入鉴权加固（Runner Policy & Multi-File Localisation Authorization）**：
  - 修复 `runnerPolicy.ts` 中的 `advanceToolStage`：当阶段化写入工具（如 `write_localisation`、`edit_file`）因参数或策略鉴权失败（`success: false`）时，保留在 `write` 阶段允许模型立即修复参数重试，而非错误地跳回 `validation` 阶段。
  - 加固 `writeLocalisation` 多文件批量本地化事务的预授权检查：在任何目标文件鉴权失败（如未先读取触发 ReadTracker 拦截）时立即终止并保留原始错误信息，杜绝部分写入或错误静默。
  - English: [Improvement] Runner policy tool stage advancement and multi-file localisation authorization — kept the tool stage in `write` on failed write attempts (`runnerPolicy.ts`) so the agent can repair arguments instead of falling back to validation prematurely; hardened pre-authorization in `writeLocalisation` multi-file transactions to fail closed and preserve error messages when any target fails ReadTracker checks.

- **[优化] MCP 子模块同步（MCP Submodule Sync）**：
  - 同步 `submodules/cwtools-mcp` 子模块指针至最新提交，保持外部工具契约最新。
  - English: [Improvement] Synced `submodules/cwtools-mcp` pointer to the latest commit.

## [2.15.2] - 2026-08-24

### 新功能 / New Features
- **[新增] 类型化 PDX 写入与安全候选事务系统（Typed Paradox Writes & Candidate Transactions）**：
  - 引入文件系统候选事务管理（`candidateTransaction.ts`），支持原子级快照、分步暂存、变更隔离与安全回滚；在事务异常中断或部分回滚时保留恢复状态。
  - 新增类型化 PDX 写入工具（`typedPdxWrite.ts`），针对 Paradox 脚本提供结构化修改能力，杜绝破坏性文本替换。
  - 引入精准的诊断快照比对（`diagnosticSnapshot.ts`），捕获修改前后的 LSP 诊断差异，在多次写入过程中持续追踪并阻断新引入的语法或语义错误。
  - English: [New] Typed Paradox writes and candidate transaction system — introduced transactional filesystem management (`candidateTransaction.ts`) with snapshotting, staged modifications, and safe rollback preserving recovery state; added structured Paradox write tool (`typedPdxWrite.ts`); introduced precise LSP diagnostic snapshot diffing (`diagnosticSnapshot.ts`) to track and block newly introduced diagnostic regressions across multiple edits.
- **[新增] 静态 Paradox 语义闭包、作用域桥接与插槽分析（Semantic Closure, Scope Bridging & Archetype Slots）**：
  - 新增多跳作用域桥接器（`scopeBridge.ts`），能够从相邻上下文与规则库中深度探索并校验复杂的作用域调用链路。
  - 新增 Archetype 插槽分析（`archetypeSlots.ts`）与语义工件绑定机制（`archetypeArtifacts.ts`），支持对游戏定义与槽位结构进行静态闭包推断与工件生成。
  - English: [New] Static Paradox semantic closure, scope bridging, and archetype slots — added multi-hop scope bridge resolution (`scopeBridge.ts`) for complex scope chains; introduced archetype slot analysis (`archetypeSlots.ts`) and semantic artifact bindings (`archetypeArtifacts.ts`) for static definition closures.
- **[新增] Detached Overlay 内存隔离验证与跨平台 E2E 测试**：
  - Language Server 引入 Detached Overlay 验证能力（`OverlayValidation.fs`），在不污染实际工作区文件的前提下提供纯内存的语法与全局语义校验，严密拦截符号链接逃逸。
  - 增加自动化端到端测试套件（`tools/run-overlay-e2e.cjs` 与 `.config/vscode-test.overlay-e2e.js`），支持 Windows、macOS 及 Linux（配置 Xvfb 虚拟显示）跨平台自动化验证。
  - English: [New] Detached overlay in-memory validation and cross-platform E2E — added Language Server detached overlay validation (`OverlayValidation.fs`) for in-memory diagnostics without modifying workspace files; introduced automated E2E test harness (`run-overlay-e2e.cjs`) supporting cross-platform CI (with Xvfb virtual display on Linux).

### 修复与优化 / Fixes & Improvements
- **[修复] 约束式 PDX 候选工作流与 detached overlay 验证加固**：
  - 修复事务回滚失败后的状态保持、跨写入诊断拦截一致性、多跳 scope bridge 候选收集以及取消信号的端到端传播。
  - English: [Fix] Hardened constrained PDX candidate workflows and detached overlay validation — preserved recovery state after rollback failures, maintained diagnostic blocker consistency across repeated writes, restored multi-hop scope bridge discovery, and ensured full cancellation signal propagation.
- **[优化] 发布版本与 MCP 契约同步**：
  - 扩展升级至 2.15.2，同步更新 `cwtools-mcp` 与 `cwtools-shared` 至 0.2.4，确保外部用户与 AI 宿主均可获得最新只读工具契约。
  - English: [Improvement] Release and MCP contract synchronization — bumped extension to 2.15.2 and synced `cwtools-mcp`/`cwtools-shared` to 0.2.4 for the latest read-only MCP tool contracts.

## [2.15.1] - 2026-08-22

### 新功能 / New Features
- **[新增] 提示词前缀缓存（Prompt Cache）增强与小米 MiMo 原生支持**：
  - 全面支持小米 MiMo 平台的提示词前缀缓存能力（`mimo` 与 `mimo-token-plan`），享受与 DeepSeek 相同的低成本前缀缓存水位（85% 触发 / 65% 目标水位）。
  - 支持 MiMo 流式请求 Usage 尾包（`stream_options: { include_usage: true }`）的自动解析与缓存命中 Token 统计。
  - English: [New] Prompt cache enhancements and native Xiaomi MiMo support — added full prefix caching support for Xiaomi MiMo (`mimo` and `mimo-token-plan`) with relaxed compaction watermarks (85% trigger / 65% target); enabled automatic parsing of MiMo streaming usage trailers (`stream_options: { include_usage: true }`) for cached token accounting.
- **[新增] 成本感知的早熟上下文压缩门控（Cost-Aware Compaction Gate）**：
  - 引入 `compactionCostGate` 性能配置项（`stellarisLanguageServices.ai.performance.compactionCostGate.enabled` 与 `maxUncachedCostCnyPerRequest`）。
  - 当大型 Prompt 的近期实测缓存命中率偏低（$< 70\%$）且单次请求预计未缓存输入成本超过阈值（默认 0.05 元）时，在准入阶段或循环中提前触发免费剪枝与总结压缩，显著降低高单价模型的长上下文使用成本。
  - 运行时内置基于 LRU 的缓存证据收集（`cacheEvidence`），至少采样 3 次真实调用后才进行成本门控判定，避免冷启动误触。
  - English: [New] Cost-aware early compaction gate — introduces `compactionCostGate` settings (`enabled` and `maxUncachedCostCnyPerRequest`); early-triggers compaction during admission or mid-loop when a large prompt suffers low empirical cache hits (< 70%) and projected uncached input cost exceeds the threshold (default 0.05 CNY); collects bounded LRU cache evidence requiring at least 3 samples before evaluation.

### 优化 / Improvements
- **[优化] 提示词前缀缓存字节级稳定性加固**：
  - 移除了活跃编辑器上下文（`liveContext.ts`）中每轮变化的 ISO 时间戳，并将挥发性的编辑器状态从头部注入改为在消息尾部作为 `<system-reminder>` user 消息追加，确保系统提示词与历史前缀严格不变。
  - 工具 Schema（`toolDisclosure.ts`）与参数定义在生成 Fingerprint 及下发模型时强制按字典序排序（`sortToolDefinitionsForStableRequest`），消除因异步加载或阶段变化导致的工具乱序引起的缓存击穿。
  - 提示词模板版本升级至 5（`PROMPT_TEMPLATE_VERSION = 5`）；为子代理 Slim Prompt 引入独立的冻结缓存（`_frozenSlimPromptCache`），并将运行时特定的委派范围（`DelegationScopeFacts`）抽离至尾部动态块。
  - 建立单一事实来源 `resolveEffectiveCacheCapability`，统一多 Provider、官方主机名正则匹配、网关（OpenRouter、SiliconFlow 等）及自定义中转端点的缓存能力判定与降级逻辑。
  - English: [Improvement] Byte-level prompt prefix cache stability hardening — removed volatile ISO timestamps from live editor context and moved context reminders to the tail as user `<system-reminder>` messages; sorted tool schemas deterministically (`sortToolDefinitionsForStableRequest`) to prevent cache misses from tool order drift; bumped `PROMPT_TEMPLATE_VERSION` to 5; introduced isolated `_frozenSlimPromptCache` for slim sub-agent prompts with scope moved to a tail block; unified cache capability resolution (`resolveEffectiveCacheCapability`) across official hosts, gateways, and custom endpoints.
- **[优化] 统一 Provider 缓存用量解析**：
  - 抽离统一的 `providerUsage.ts`（`getCachedInputTokens` 与 `getCacheCreationInputTokens`），归一化 OpenAI、DeepSeek、Anthropic、Gemini、MiMo 等各种接口格式的缓存字段，消除代码重复与潜在字段解析分歧。
  - English: [Improvement] Unified provider cache usage parsing — extracted `providerUsage.ts` (`getCachedInputTokens` and `getCacheCreationInputTokens`) to normalize cached and cache-creation token fields across OpenAI, DeepSeek, Anthropic, Gemini, and MiMo.

### 修复 / Fixes
- **[修复] 强制推理模型（Reasoning-Mandatory）测试连接 400 报错与 Token 溢出截断**：
  - 针对 OpenRouter `stealth/ox-alpha`、Kimi K2.7 Code 等不支持关闭思考的端点，测试连接时动态检测推理能力，不再下发非法的不支持参数 `{ reasoning: { enabled: false } }`；同时将不可禁用思考模型的测试预算提升至 2048 Tokens，防止因思考内容超限导致截断报错。
  - English: [Fix] Reasoning-mandatory endpoint connection test 400 error and token truncation — dynamically detects reasoning capability during connection tests for endpoints that reject disabling reasoning (e.g., OpenRouter `stealth/ox-alpha`, Kimi K2.7 Code) and avoids sending unsupported `{ reasoning: { enabled: false } }`; increases the test token budget to 2048 for reasoning models to prevent truncation.

## [2.15.0] - 2026-08-21

### 新功能 / New Features
- **[新增] 子 Agent 编排系统重构——并行执行、冲突检测与中止感知授权**：
  - 全面重构多 Agent 编排引擎，引入 DAG 委派深度预算（`delegationDepth.ts`）——委派深度改为显式且单调递增的预算（默认上限 1 层，可通过 `stellarisLanguageServices.ai.orchestrator.maxDelegationDepth` 调整，上限 4 层），恢复已持久化编排图时不会被重置为顶层而多获得额外委派权。
  - 新增编排目录（`orchestrationCatalog.ts`）统一管理任务图元数据、节点进度查询与可恢复性检查；并行执行器（`parallelExecutor.ts`）增强冲突检测与级联取消能力。
  - 统一改用带中止竞速的授权封装（`runner/permissionRequest.ts`），运行被中止即判定为拒绝（中止不等于同意），并同步清理解析器、卡片与运行时交互记录，消除授权请求长时间挂起与残留审批卡片问题。
  English: [New] Sub-agent orchestration system overhaul — parallel execution, conflict detection, and abort-aware permissions: introduces explicit monotone delegation-depth budgeting (`delegationDepth.ts`, default cap 1, configurable up to 4 via `maxDelegationDepth`); a unified orchestration catalog (`orchestrationCatalog.ts`) for graph metadata, node progress, and resumability queries; enhanced parallel executor with conflict detection and cascading cancellation; and one abort-racing permission wrapper (`runner/permissionRequest.ts`) that denies on abort and retires the resolver, card, and runtime interaction together.
- **[新增] 子 Agent 委派范围声明**：
  - 每个被派发的子 Agent 在自身系统提示中收到其固定权限范围（`delegationScope.ts`），包括可写作用域、用户保留作用域与被丢弃的越界目标，并被明确要求不重试宿主拒绝的操作、而是把限制写入交接报告的 `Unresolved` 段，减少无效重试与后续的恢复风暴。
  English: [New] Delegated sub-agent scope statement (`delegationScope.ts`) — each dispatched sub-agent's system prompt now declares its fixed permission scope (writable targets, user-retained scopes, rejected out-of-bounds targets) and instructs it to report scope limitations in the handoff `Unresolved` section instead of retrying denied operations.
- **[新增] Responses 原生图片生成与终端 Shell 选择**：
  - AI 聊天支持通过 OpenAI Responses API 原生生成图片，结果经受控标记持久化、大小限制与文件签名校验（PNG/JPEG/WebP）后存储，并在 Webview 中通过 `asWebviewUri` 安全展示。
  - 新增终端 Shell 选择能力，支持模型根据任务需求选择合适的执行 Shell。
  English: [New] Responses native image generation and shell selection — AI chat now generates images via the OpenAI Responses API with bounded/signature-checked storage and per-Webview `asWebviewUri` conversion; a shell-selection capability lets the model pick the appropriate execution shell.
- **[新增] Codex OAuth 服务与模型专属推理参数管理**：
  - 实现 Codex OAuth 服务、提供商使用量追踪增强与模型专属推理参数管理（reasoning effort/budget token 按模型 ID 动态配置）。
  English: [New] Codex OAuth service, provider usage tracking enhancements, and model-specific reasoning parameter management — reasoning effort and budget tokens are now configured dynamically per model ID.

### 优化 / Improvements
- **[优化] 子 Agent 澄清改为上下文恢复，不再整节点重跑**：
  - 子 Agent 通过 `BLOCKED_FOR_ORCHESTRATOR` 升级决策后，父级用 `dispatch_agents(answerClarifications=[...])` 回答时会恢复该子 Agent 已保留的工作上下文并只下发答复，不再从空历史重跑整个节点，避免重复消耗已完成的 CWT/LSP 证据收集。恢复失败时自动回退为全新重跑路径；恢复不得把只读执行的上下文带入可写执行。
  - `merge_results` 不带 `nodeIds` 调用时返回当前话题的编排图目录（图 ID、节点进度、待澄清项、是否可恢复），忘记 `graphId` 时不再只能重新派发。
  English: [Improvement] Clarification answers now resume a sub-agent instead of re-running it — answering with `dispatch_agents(answerClarifications=[...])` replays the child's preserved working context instead of paying for finished CWT/LSP evidence again; `merge_results` called without `nodeIds` returns the topic's orchestration graph catalog.
- **[优化] 后台子任务结算通知补齐停止原因与保留输出**：
  - `[BACKGROUND TASK RESULT]` 通知现在始终包含归一化的停止原因（如 `idle_timeout`、`provider_rate_limit`、`host_restart`、`cancelled_by_parent`）以及子 Agent 保留的最后一条内容（`backgroundTaskNotice.ts`）；两者都缺失时明确提示先检查产出再原样重派。
  English: [Improvement] Background settlement notices now always carry a normalized stop reason plus any preserved final sub-agent message, and explicitly discourage re-dispatching identical work when neither exists.
- **[优化] 编排图状态归一化**：
  - 新增 `resumeNormalization.ts`，恢复编排图时统一把 `failed/cancelled/running` 节点重新入队（`running` 在可恢复时刻必然是陈旧的），并保留澄清恢复所需的 `resumeContextRef` 与 `pendingClarification` 元数据，解决波中途异常后 `running` 节点永久死锁问题。
  English: [Improvement] Graph state normalization (`resumeNormalization.ts`) — resume re-queues `failed/cancelled/running` nodes alike (a `running` node is always stale at resume time) while preserving clarification-resume metadata, fixing permanent deadlock of `running` nodes after a mid-wave exception.
- **[优化] 编排存储与目录增强**：
  - `orchestrationStore` 重构增强持久化校验与损坏快照拒绝；`orchestrationCatalog` 提供统一的图元数据查询 API。
  English: [Improvement] Orchestration store and catalog enhancements — hardened persistence validation, corrupted snapshot rejection, and unified graph metadata query API.
- **[优化] Stellaris 本地化分词与语言配置**：
  - 新增自定义 `localisationWordPattern.ts` 为 Stellaris 本地化文件提供精准的双击选词边界（支持 `$parameter$`、`[scope.GetName]`、`mod_key.1.name` 等 Paradox 特有语法），不再覆盖全局 YAML word pattern。
  - `language-configuration-localisation.json` 配置更新完善引号、括号自动闭合规则。
  English: [Improvement] Custom word pattern for Stellaris localisation files — double-click selection now respects Paradox-specific tokens (`$parameter$`, `[scope.GetName]`, dotted keys) without overriding the global YAML word pattern.
- **[优化] AI 聊天面板与 Agent 运行时重构**：
  - `chatPanel.ts` 重构增强子 Agent 生命周期管理、权限请求路由与后台任务图取消；`agentRunner.ts` 简化运行策略与调度逻辑；`modePrompts.ts` 精简提示词模板；新增 `capabilityLease.ts` 能力租约机制。
  English: [Improvement] Chat panel and agent runtime refactoring — enhanced sub-agent lifecycle management, permission request routing, background graph cancellation, simplified runner policy and scheduling, streamlined mode prompts, and a new capability-lease mechanism.

### 修复 / Fixes
- **[修复] 授权请求可能长时间挂起并残留审批卡片**：
  - 策略引擎通用授权卡与证据门人工覆盖此前直接 `await` 宿主授权 Promise，子 Agent 可能在无人查看的卡片上阻塞直到 20 分钟看门狗介入。现统一改用带中止竞速的授权封装，运行中止即拒绝，同步清理解析器、卡片与运行时交互记录。
  English: [Fix] Approval requests could hang and leave residual cards — both the policy-engine approval card and the evidence-gate manual override now use one abort-racing wrapper that denies on abort and retires the resolver, card, and runtime interaction together.
- **[修复] 停止主 Agent 未停止其后台子 Agent 任务图**：
  - `dispatch_agents(background: true)` 启动的任务图中止链绑定在启动轮次的控制器上，后续轮次停止时该控制器已置空。现在停止主 Agent 与销毁面板都会取消当前话题的全部后台任务图。
  English: [Fix] Stopping the main agent now stops its background sub-agent graphs — stopping and disposing now cancel every background graph of the current topic.
- **[修复] 后台子 Agent 的授权事件可能记入错误的运行或话题**：
  - 运行 ID 不再回落到面板当前的 `currentRunId`，优先取子 Agent 自身的 `runRecord`/`parentRunId`；话题 ID 在请求时刻快照并在解析、取消、放弃三条路径统一使用。
  English: [Fix] Background sub-agent approval events recorded against the wrong run or topic — the run id now prefers the sub-agent's own record, and the topic id is snapshotted at request time.
- **[修复] 图片生成、编排结果合并、计费与持久化边界加固**：
  - Responses 图片写盘前限制大小并校验 PNG/JPEG/WebP 文件签名；`merge_results(graphId=...)` 自动合并全部可用节点结果；所有实时模型调用统一使用请求时刻的 DeepSeek 峰谷价格；损坏或字段非法的编排快照在读取边界被拒绝。
  English: [Fix] Hardened generated images, orchestration merging, pricing, and persistence boundaries — bounded/signature-checked image storage, automatic full-graph merging, time-of-request DeepSeek pricing, and corrupted snapshot rejection at load time.

## [2.14.9] - 2026-08-17

### 新功能 / New Features
- **[新增] 持久化目标执行进度与用户提示词排队队列**：
  - Webview 聊天面板支持实时展示当前多步长程目标的持久化执行进度条（Durable Goal Progress）与阶段步骤计数。
  - 支持在 Agent 忙碌运行期间将用户追加输入的 Prompt 自动加入排队队列，当前任务执行完毕后自动出队顺延执行，杜绝任务中断或指令丢失。
  - 聊天界面增加排队徽章计数与流畅的交互动效。
  English: [New] Durable goal progress and prompt queue — Webview chat panel displays persistent multi-step goal execution progress and stage counters; queues user prompts sent while the agent is running and consumes them sequentially upon task completion, preventing interrupted runs or lost instructions.

### 优化 / Improvements
- **[优化] `run_code` 批量工具执行引擎与编排调度增强**：
  - 重构并强化 `run_code` 代码沙箱与批量工具执行调度器，支持更可靠的复杂上下文预算管理与后置证据校验。
  - 增强 Policy 门禁与深度推理模型（如 DeepSeek V4）的适配与错误恢复机制。
  English: [Improvement] Enhanced `run_code` batched execution and orchestration — strengthens sandbox security, refines prompt budget allocation, and hardens evidence validation for long-output models such as DeepSeek V4.
- **[优化] Stellaris 本地化语法配置支持**：
  - 优化 `language-configuration-localisation.json`，完善引号、括号自动闭合与成对匹配规则，并增加本地化语法单元测试。
  English: [Improvement] Stellaris localisation language configuration — refines auto-closing pairs and quote matching for `.yml` localisation files.
- **[优化] 子 Agent 澄清改为上下文恢复，不再整节点重跑**：
  - 子 Agent 通过 `BLOCKED_FOR_ORCHESTRATOR` 升级决策后，父级用 `dispatch_agents(answerClarifications=[...])` 回答时会恢复该子 Agent 已保留的工作上下文并只下发答复，不再从空历史重跑整个节点，避免重复消耗已完成的 CWT/LSP 证据收集。恢复失败时自动回退为原有的全新重跑路径；恢复不得把只读执行的上下文带入可写执行。
  - `merge_results` 不带 `nodeIds` 调用时返回当前话题的编排图目录（图 ID、节点进度、待澄清项、是否可恢复），忘记 `graphId` 时不再只能重新派发一整批。
  English: [Improvement] Clarification answers now resume a sub-agent instead of re-running it — answering with `dispatch_agents(answerClarifications=[...])` replays the child's own preserved working context and sends only the decision, so finished CWT/LSP evidence work is not paid for twice; it falls back to a fresh run when that context is unavailable, and never carries a read-only context into a writable attempt. `merge_results` called without `nodeIds` now returns this topic's orchestration graph catalog (ids, node progress, pending clarifications, resumability).
- **[优化] 后台子任务结算通知补齐停止原因与保留输出**：
  - `[BACKGROUND TASK RESULT]` 通知现在始终包含归一化的停止原因（如 `idle_timeout`、`provider_rate_limit`、`host_restart`、`cancelled_by_parent`）以及子 Agent 保留的最后一条内容；两者都缺失时明确提示先检查产出再原样重派，避免把「超时/宿主重启」误读为可直接重试的失败。
  English: [Improvement] Background settlement notices now always carry a normalized stop reason (such as `idle_timeout`, `provider_rate_limit`, `host_restart`, `cancelled_by_parent`) plus any preserved final sub-agent message, and explicitly discourage re-dispatching identical work when neither exists.
- **[优化] 子 Agent 委派范围声明与显式委派深度预算**：
  - 每个被派发的子 Agent 在自身系统提示中收到其固定权限范围（可写作用域、用户保留作用域、被丢弃的越界目标），并被明确要求不重试宿主拒绝的操作、而是把限制写入交接报告的 `Unresolved` 段，减少无效重试与后续的恢复风暴。
  - 委派深度改为显式且单调的预算（默认上限 1 层，可通过 `stellarisLanguageServices.ai.orchestrator.maxDelegationDepth` 调整），恢复已持久化的编排图时不会被重新计为顶层而多获得一层委派权。
  English: [Improvement] Delegated sub-agents are told their own fixed permission scope and instructed to report out-of-scope needs in the handoff `Unresolved` section instead of retrying denied operations; delegation depth becomes an explicit monotone budget (default one level, configurable via `stellarisLanguageServices.ai.orchestrator.maxDelegationDepth`) that a resumed graph cannot reset to top level.

### 修复 / Fixes
- **[修复] 图片生成、编排结果合并、计费与持久化边界加固**：
  - Responses 原生图片生成结果改用受控标记持久化，并在每个 Webview 中转换为 `asWebviewUri`；图片目录纳入 `localResourceRoots`/CSP，且写盘前限制大小并校验 PNG/JPEG/WebP 文件签名。
  - `merge_results(graphId=...)` 现在会自动合并图中全部可用节点结果；空参数才返回图目录，目录同时列出节点 ID、状态与结果可用性。
  - 所有实时模型调用统一使用请求时刻的 DeepSeek 峰谷价格；Stellaris 本地化分词配置只作用于专用语言，不再覆盖全局 YAML；损坏或字段非法的编排快照会在读取边界被拒绝。
  English: [Fix] Hardened generated images, orchestration merging, pricing, and persistence boundaries — Responses images now flow through bounded/signature-checked storage and per-Webview `asWebviewUri` conversion with matching resource roots/CSP; `merge_results(graphId=...)` merges every available result while empty arguments return a node-aware catalog; all live model calls use time-of-request DeepSeek pricing, localisation word selection no longer overrides global YAML, and malformed orchestration snapshots are rejected at load time.
- **[修复] 授权请求可能长时间挂起并残留审批卡片**：
  - 策略引擎通用授权卡与证据门人工覆盖此前直接 `await` 宿主授权 Promise，而该 Promise 仅在用户点击时结算。子 Agent 因此可能在无人查看的卡片上阻塞整个推理循环，直到 20 分钟空闲看门狗介入，并遗留永不结算的 Promise 链、`pendingPermission*` 表项与会在每次视图恢复时重新出现的陈旧卡片。现统一改用带中止竞速的授权封装（`runner/permissionRequest.ts`），运行被中止即判定为拒绝（中止不等于同意），并同步清理解析器、卡片与运行时交互记录。
  English: [Fix] Approval requests could hang and leave residual cards — the policy-engine approval card and the evidence-gate manual override awaited the host approval promise directly, which only settles on a user click. A sub-agent could therefore block its whole reasoning loop on a card nobody was watching until the 20-minute idle watchdog intervened, leaking a never-settling promise chain, the pending-approval bookkeeping, and a stale card that reappeared on every view restore. Both paths now use one abort-racing wrapper (`runner/permissionRequest.ts`) that denies on abort (an abort is not consent) and retires the resolver, card, and runtime interaction together.
- **[修复] 停止主 Agent 未停止其后台子 Agent 任务图**：
  - `dispatch_agents(background: true)` 启动的任务图，其中止链绑定在**启动它那一轮**的控制器上；当用户在后续轮次点击停止时该控制器已被置空，任务图会继续运行（此前 `cancelAllForTopic` 有实现但无调用者）。现在停止主 Agent 与销毁面板都会取消当前话题的全部后台任务图，并提示可用 `dispatch_agents(resumeGraphId=...)` 恢复其部分状态。
  English: [Fix] Stopping the main agent now stops its background sub-agent graphs — a graph started by `dispatch_agents(background: true)` chained its abort to the controller of the turn that started it, which is already cleared when a later turn is stopped, so the graph kept running (`cancelAllForTopic` existed but had no callers). Stopping the main agent and disposing the panel now cancel every background graph of the current topic and report that their partial state stays resumable.
- **[修复] 后台子 Agent 的授权事件可能记入错误的运行或话题**：
  - 授权请求的运行 ID 此前会回落到面板当前的 `currentRunId`；对于在后续轮次弹卡的后台子 Agent，那是一个无关的运行。解析与取消时的话题 ID 也在点击时刻重新取值，导致跨话题切换后归属错误。现在运行 ID 优先取子 Agent 自身的 `runRecord`/`parentRunId`，话题 ID 在请求时刻快照并在解析、取消、放弃三条路径统一使用。
  English: [Fix] Background sub-agent approval events could be recorded against the wrong run or topic — the run id fell back to the panel's live `currentRunId` (an unrelated run for a card raised in a later turn), and the topic id was re-derived at click time. The run id now prefers the sub-agent's own `runRecord`/`parentRunId`, and the topic id is snapshotted at request time and used consistently by the resolve, cancel, and abandon paths.
- **[修复] 波中途异常后，恢复编排图时 `running` 节点不再死锁**：
  - 若执行波在运行中抛出异常，调度入口的兜底会把带活引用的图持久化下来，导致当时仍在执行的节点以 `running` 状态落盘；而恢复逻辑只重置 `failed/cancelled`，且就绪调度只认 `pending`，这些节点从此永远不会被调度，图永久处于未完成状态。现在恢复时统一把 `failed/cancelled/running` 节点重新入队（`running` 在可恢复时刻必然是陈旧的），并保留澄清恢复所需的 `resumeContextRef` 与 `pendingClarification` 元数据。
  English: [Fix] Resuming a graph whose wave threw mid-flight no longer deadlocks `running` nodes — the dispatch fallback persists the graph by live reference, so in-flight nodes landed on disk as `running`; resume only reset `failed/cancelled` while scheduling only accepts `pending`, leaving those nodes unschedulable forever. Resume now re-queues `failed/cancelled/running` alike (a `running` node is always stale at resume time) while preserving the clarification-resume metadata.

## [2.14.8] - 2026-08-16

### 优化 / Improvements
- **[优化] 工具超时控制与 LSP 诊断查询抗卡死加固**：
  - 语义写入类工具（`write_file`, `write_patch`, `write_localisation`, `multi_file_edit` 等）超时时间延长至 90 秒，保障大文件写入与后置校验充足运行时间。
  - 文件写入后 LSP 重新校验与诊断获取流程增加防超时与取消信号支持（`withAbortAndTimeout` 2.5s / 3s），当语言服务端诊断卡死或未响应时优雅降级为 `pending` 状态返回，避免写入工具挂起。
  - 增强 AgentRunner 故障降级与重试机制，对 `fetch failed`、`getaddrinfo EAI_AGAIN` 等网络异常支持自动重试与提供商降级。
  English: [Improvement] Hardened tool timeouts and resilient LSP diagnostics — semantic write tools now allow up to 90 seconds for large files and post-write validation; LSP diagnostic requests and disk revalidation add bounded 2.5s/3s timeouts with abort-signal propagation, gracefully degrading to `pending` instead of hanging the write tool; AgentRunner adds retry and provider fallback for `fetch failed` and `getaddrinfo EAI_AGAIN` network errors.
- **[优化] Webview UI 步骤结果紧凑化裁剪**：
  - 新增 `compactToolResultForUi` 工具函数，对流式传输至 Webview 的大尺寸工具输出（如超长 diff 或海量重复诊断）进行紧凑化压缩与截断，防止界面渲染卡顿与 DOM 内存无界增长。
  English: [Improvement] Compact oversized UI tool results — stream-compacts large tool outputs (such as massive diffs or dozens of diagnostics) before broadcasting to the Webview, preventing render freezes and unbounded DOM memory growth.

## [2.14.7] - 2026-08-16

### 优化 / Improvements
- **[优化] MCP 与 AI 工具支持点分多跳作用域链规则查询**：
  - `query_rules`（MCP / AI 工具）支持直接查询点分多跳作用域链（如 `ship.colony.owner`、`from.owner` 等）。
  - 自动从 `links.cwt` 构建合法的链式跃迁（hops）硬事实（`hardFacts`，含起点作用域、终点 `pushScope`）与语法示例（`ship.colony.owner = { ... }`），并生成各跳跃节点的语义提示（`semanticHints`），提升复杂链式作用域调用的分析与补全准确率。
  English: [Improvement] Dotted multi-hop scope chain rule query support for MCP and AI tools — `query_rules` resolves compound scope chains (such as `ship.colony.owner` or `from.owner`) against `links.cwt`, synthesizing verified multi-hop pushScope hard facts, syntax structures, and rich per-hop semantic hints for accurate chained scoping and autocomplete.

## [2.14.6] - 2026-08-16

### 新功能 / New Features
- **[新增] CWT 规则禁止加引号值校验指令 (`## forbid_quoted_values`)**：
  - 在 CWTools 规则引擎与解析器中新增 `## forbid_quoted_values = { ... }` 元指令支持，当规则匹配到指定被禁止加引号的标量值（如 `create_species` / `create_leader` 中的 `"from"`）时报告明确的语法错误并提示用户移除引号。
  - 禁止加引号列表规则支持在子作用域与 alias 展开块中自动向下继承传递。
  English: [New] `## forbid_quoted_values` CWT rule directive — adds support for the `## forbid_quoted_values = { ... }` directive to flag illegal quoted scalar values (such as `"from"` in `create_species` / `create_leader` effects) with actionable diagnostic messages suggesting unquoted usage; rule restrictions inherit automatically into child clauses and aliased blocks.

### 优化 / Improvements
- **[优化] 规则缓存优先与离线回退保活**：
  - 自动模式启动时若本地存在有效的远程规则缓存检出（Git checkout），优先同步使用该本地缓存加载规则，避免启动时先加载内置 ZIP 规则又因后台更新检测触发二次重载工作区。
  - 当远程网络规则更新失败时，若存在可用历史缓存则继续保留使用当前规则，不再强制降级重载内置备用规则。
  - 增强规则目录有效性校验（支持 LibGit2Sharp 仓库合法性检查与 `.cwt` 规则文件探测）。
  English: [Improvement] Cache-first rules startup and resilient offline fallback — automatic mode prefers an existing valid local remote-rules checkout on startup instead of loading bundled ZIP rules and triggering a second workspace reload after background checks; failed network updates retain usable cached checkouts instead of reloading bundled fallback rules; enhanced git repository validity checks and `.cwt` file detection.

## [2.14.5] - 2026-08-15

### 优化 / Improvements
- **[优化] 子任务失败保留改动并支持父级检查修复**：
  - 子 Agent 在触及或写入文件后发生异常时，不再执行破坏性硬回滚与文件删除，而是主动保留改动（`preservedAfterFailure`）交由父级检查与修复，避免丢失有效工作。
  - 多 Agent 并行调度器在子任务保留改动失败时自动停止无意义的盲目重试，将保留的文件清单回传并安全处理下游依赖。
  - 父级质量门禁（Quality Gate）在多任务汇总校验时纳入子任务保留的文件，支持跨任务代码质量与规则校验及后置修复。
  English: [Improvement] Preserve failed sub-agent changes for parent repair — when a sub-agent fails after writing or touching files, changes are preserved rather than rolled back or deleted (`preservedAfterFailure`), allowing the parent agent to inspect and repair partial work; parallel execution stops redundant retries and feeds touched files into the parent quality gate and post-write verification.
- **[优化] 终端校验与诊断状态处理精准化**：陈旧（stale）文件诊断保持 pending 状态，不再误判为即时 repair，避免未就绪的诊断提前触发错误的修复逻辑。
  English: [Improvement] Precise terminal validation state — stale diagnostics remain pending instead of triggering premature repair cycles before fresh results arrive.
- **[优化] Webview 多任务卡片与活动流状态展现**：子任务活动流及并发泳道卡片完整支持 `failed`、`cancelled`、`pending_validation` 与 `needs_clarification` 状态渲染与样式区分。
  English: [Improvement] Enhanced multi-agent card and activity status rendering — subtask activity streams and concurrent lane cards properly render and differentiate `failed`, `cancelled`, `pending_validation`, and `needs_clarification` states.

## [2.14.4] - 2026-08-15

### 优化 / Improvements
- **[优化] 内置规则包支持 ZIP 动态物化加载**：当以内置规则包（`stellaris-rules.zip`）启动时，语言服务端自动将规则解压并缓存至临时目录物化为实际文件加载，解决直接从流读取规则无法提供真实物理文件路径的问题。
  English: [Improvement] Materialize zipped bundled rules to disk — when starting from a zipped bundled rules package (`stellaris-rules.zip`), the language server unpacks and caches the rules in a temp directory, ensuring real on-disk file paths are available to file-based parsers.
- **[优化] CWT 规则发现与作用域链接解析增强**：
  - AI LSP 工具支持递归加载子目录（如 `common/`）中的嵌套 CWT 规则文件中的 alias 规则。
  - 支持解析 `links.cwt` 中的作用域链（scope links），将其作为 scope_change 的硬事实（hard facts）暴露并提供语义提示（semantic hints），增强前缀/点分符号匹配。
  - 优化分词器以更好地支持包含点或冒号的作用域与规则名称查询。
  English: [Improvement] Enhanced CWT rule discovery and scope link parsing — the AI LSP tools recursively load nested alias rules across subdirectories, parse `links.cwt` scope links as hard scope-change facts with rich semantic hints and dotted/prefixed query support, and expand scope tokens for better resolution.

### 稳定性与工程 / Stability & Engineering
- **[更新] 清理冗余项目配置**：更新 `cwtools-mcp` 子模块指针，移除未使用的配置文件。
  English: [Updated] Cleaned up unused project configuration files (bumped `cwtools-mcp` submodule pointer).

## [2.14.2] - 2026-08-15

### 修复 / Fixes
- **[修复] 本地化键悬停支持去除引号匹配**：修复了在事件或定义中使用带引号的本地化键（如 `"mod_event.1.name"`）时，悬停提示无法正确匹配并显示本地化文本的问题。
  English: [Fix] Normalize quoted localization keys for hover lookup — strips surrounding quotes from localization keys (e.g. `"mod_event.1.name"`) in symbol info and hover queries, ensuring hover tooltips correctly find and render localized text.

## [2.14.1] - 2026-08-14

### 修复 / Fixes
- **[修复] 健康片段不再被误判为无效**：括号扫描与语法恢复诊断仅在完整 CKParser 解析失败后才运行；此前每个健康的多根片段都会因 `CW001_STRUCTURAL_RECOVERY` 信息级诊断被标记为 `valid=false`。
  English: [Fix] Healthy fragments no longer report `valid=false` — bracket-scan and syntax-recovery diagnostics now run only after the complete CKParser parse fails; previously every healthy multi-root fragment was flagged invalid by the `CW001_STRUCTURAL_RECOVERY` info diagnostic.
- **[修复] 写入后校验信任最新全量诊断**：当全量文件诊断为 fresh 且无错误时，可覆盖证据门禁中过期的冲突声明（`syntax_shape`、`scope_compatibility`、`symbol_exists`、`reference_exists`），避免触发无谓的 repair 循环。
  English: [Fix] Post-write validation trusts fresh full-file diagnostics — when full-file diagnostics are fresh and clean, they supersede stale evidence conflicts (`syntax_shape`, `scope_compatibility`, `symbol_exists`, `reference_exists`) from the evidence gate, avoiding spurious repair loops.

### 优化 / Improvements
- **[升级] `run_code` 可编程 Code Mode**：原静态 `steps` 批处理升级为 QuickJS/WASM 隔离的 JavaScript async-function body；按当前 mode/domain/stage 生成类型化工具 SDK，支持基于 Paradox/CWTools 或通用工具结果分支、循环、筛选与有界 `Promise.all`。每个内部调用仍完整经过权限、策略、调度和写队列，只有显式日志与最终返回值进入模型上下文。
  English: [Upgraded] Programmable `run_code` Code Mode — the former static `steps` batch is now a JavaScript async-function body isolated in QuickJS/WASM; a typed SDK is generated from the current mode/domain/stage catalog for branching, loops, filtering, and bounded `Promise.all` across Paradox/CWTools or general tools. Every nested call still passes the complete permission, policy, scheduler, and write-queue path; only explicit logs and the final return value enter model context.
- **[优化] AI 实时步骤载荷受限**：Extension Host 先压缩再传输实时步骤、抑制噪声进度事件并保持回放缓冲同步；Webview 合并相邻文本/思考增量、裁剪超长流内容、固定卡片类步骤并限制 160 步窗口，避免长时间运行的 DOM 渲染输入与桥接消息无界增长。
  English: [Improvement] Bounded AI live-step payloads — the Extension Host compacts each live step before transport, suppresses noisy progress events, and keeps the replay buffer in sync; the Webview merges adjacent text/thinking deltas, clips oversized stream content, pins card steps, and caps the step window at 160, preventing unbounded DOM-render input and bridge congestion on long runs.

### 稳定性与工程 / Stability & Engineering
- **[更新] 移除已弃用的认证模块**：删除弃用的认证模块及相关配置文件（同步更新 `cwtools-mcp` 与 `cwtools-stellaris-config` 子模块指针）。
  English: [Updated] Removed the deprecated authentication module and its configuration files (submodule pointers bumped for `cwtools-mcp` and `cwtools-stellaris-config`).

## [2.14.0] - 2026-08-14

### 新功能 / New Features
- **[新增] 多 Agent 任务图引擎**：`dispatch_agents` 的子任务以 DAG 任务图编排——拓扑分层、就绪节点调度、完成/失败状态流转与下游级联取消、循环依赖检测；`produces`/`consumes` 实体契约自动推导数据流依赖。每个子任务可单独指定模型、提供商与推理强度（`reasoningEffort`），并支持优先级（`critical`/`normal`/`low`）。
  English: [New] Multi-agent task graph engine — `dispatch_agents` subtasks are orchestrated as a DAG with topological layering, ready-node scheduling, completion/failure transitions with cascading cancellation, and cycle detection; `produces`/`consumes` entity contracts derive data-flow dependencies automatically. Each subtask can override model, provider, and reasoning effort, and carries a priority (`critical`/`normal`/`low`).
- **[新增] `run_code` 批量工具步骤**：模型可在一次往返内串联执行一批普通工具步骤（最多 32 步），每步仍走与直接调用完全相同的权限、Plan 模式与安全检查，单步失败不中断后续步骤。面向长输出窗口模型（如 DeepSeek V4）显著减少轮次与输入重传。
  English: [New] `run_code` batched tool steps — a model chains a bounded sequence of ordinary tool steps (up to 32) in one round trip; every step passes the same permission, plan-mode, and safety checks as a direct call, and a failed step does not stop later steps. Built for long-output windows (e.g. DeepSeek V4), it cuts round trips and input resends.

### 优化 / Improvements
- **[优化] DeepSeek 模型感知的上下文管理**：DeepSeek 模型/提供商（含通过中继提供商托管的 DeepSeek，按模型 id 识别）使用更高的压缩水位（阈值 0.85 / 目标 0.65 / 中继 0.80）与翻倍的工具结果归档上限，减少计费的摘要调用与热路径归档。
  English: [Improvement] DeepSeek-aware context management — DeepSeek models/providers (including relay-hosted DeepSeek, recognized by model id) use higher compaction watermarks (threshold 0.85 / target 0.65 / mid-loop 0.80) and doubled tool-result archive limits, cutting billed summarizer calls and hot-path archiving.
- **[优化] Plan 模式产物写入当前主题私有存储**：当前主题的 Plan 卡片产物允许写入该主题的私有存储目录；仅做验证用途的操作允许空文件清单。
  English: [Improvement] Current-topic plan artifacts in private storage — plan-card artifacts for the active topic may be written into that topic's private storage; verification-only operations may carry an empty files list.

### 稳定性与工程 / Stability & Engineering
- **[更新] 清理未使用的配置与模块**：移除未使用的配置文件及相关资产、未使用的模块及其源文件（同步更新 `cwtools-stellaris-config` 与 `cwtools-mcp` 子模块指针）。
  English: [Updated] Removed unused configuration and modules — unused config files/assets and an unused module with its sources were dropped (submodule pointers bumped for `cwtools-stellaris-config` and `cwtools-mcp`).

## [2.13.0] - 2026-08-13

### 新增 / Added
- **[新增] `.cwt` 规则文件独立语言支持**：引入独立的 `cwt` language id，`.cwt` 不再归属于任何游戏语言。纯规则仓库以 CWT-only 模式启动语言服务（无需游戏安装），游戏工作区保持 full mode 并原地升级。
  English: [Added] First-class `.cwt` rule-file editing — a dedicated `cwt` language id; `.cwt` no longer belongs to any game language. Rules-only repositories start the language server in CWT-only mode (no game install required); game workspaces keep full mode and upgrade in place.
- **[新增] CWT 单文件与项目级诊断**：解析/结构 `CWT0xx`，根块与指令校验 `CWT1xx`，字段表达式 `CWT2xx`，未定义引用与重复类型 `CWT3xx`，inject 循环 `CWT4xx`；诊断消息支持中文。
  English: [Added] CWT single-file and project diagnostics — parser/structure `CWT0xx`, root-block and directive validation `CWT1xx`, field expressions `CWT2xx`, undefined references and duplicate types `CWT3xx`, inject cycles `CWT4xx`; messages localize to Chinese.
- **[新增] CWT 补全与导航**：根块、`##` 指令、字段表达式、声明括号内符号的上下文补全（合并项目符号），跨文件定义与引用跳转。
  English: [Added] CWT completion and navigation — root blocks, `##` directives, field expressions, and declaration-bracket symbols (merged with project symbols); cross-file definition and reference navigation.
- **[新增] 安全规则激活**：只有当前配置的手动规则目录会参与游戏模型热替换；候选中的任意 Error 都会阻止写锁内原子替换，损坏候选保留 last-known-good（`CWT900`/`CWT901`）并在修复后自动重试。CWT-only 规则工作区仅索引和验证，不激活游戏模型。
  English: [Added] Safe rule activation — only the currently configured manual rules root can hot-swap into the game model; any Error diagnostic blocks the atomic write-locked swap, broken candidates keep last-known-good (`CWT900`/`CWT901`) and retry after repair, and CWT-only rules workspaces index and validate without activating a game model.

## [2.12.3] - 2026-08-13

### 修复 / Fixes
- **[修复] Codex 上下文窗口钳制到服务实际上限**：ChatGPT Codex（OAuth）提供商不再沿用同名模型在公开 API 上的更大上下文窗口。保存设置时 `maxContextTokens` 会按服务目录声明的实际窗口钳制，设置面板同步显示生效值，避免因超出服务端上限导致请求失败。
  English: [Fix] Clamp Codex context limits to the service model windows — the ChatGPT Codex (OAuth) provider no longer inherits the larger public-API context window for the same model ID. Saving settings now clamps `maxContextTokens` to the service catalog's actual window (the settings panel shows the effective value), preventing request failures caused by exceeding the service-side limit.

## [2.12.2] - 2026-08-12

### 修复 / Fixes
- **[修复] LSP 本地化解析启动崩溃（根治）**：`YAMLLocalisationParser` 改用常规 FParsec 组合子实现，不再依赖仅限编译期内联的 `Inline.Many`。此前该 API 在 FSI/动态调用环境下会抛 `Dynamic invocation of Many is not supported`，导致语言服务器启动崩溃、补全/悬停等编辑功能不可用；`2.12.1` 中的 `PSeq→Seq` 调整只是收敛了崩溃形态，本版本彻底移除该隐患。
  English: [Fix] Localisation parsing startup crash (root cause) — `YAMLLocalisationParser` now uses a regular FParsec combinator instead of the inline-only `Inline.Many` API, which threw `Dynamic invocation of Many is not supported` under FSI/dynamic contexts and crashed the language server at startup, leaving completion/hover editing features unavailable. The `PSeq→Seq` change in 2.12.1 only narrowed the crash shape; this release removes the hazard entirely.

### 稳定性与工程 / Stability & Engineering
- **[更新] CWTools 子模块**：随上修复同步更新 cwtools 库。
  English: [Updated] CWTools submodule — bumped to include the localisation-parser fix above.

## [2.12.1] - 2026-08-12

### 修复 / Fixes
- **[修复] LSP 本地化启动崩溃**：本地化文件解析改为确定性顺序处理，不再并行枚举；修复了特定平台上语言服务器启动时 `YAMLLocalisationParser` 初始化崩溃、导致编辑功能（补全/悬停/诊断）不可用的问题。
  English: [Fix] Deterministic localisation startup — localisation files are now parsed sequentially instead of in parallel, fixing a language-server startup crash (`YAMLLocalisationParser` type-initializer failure on some platforms) that left editing features (completion/hover/diagnostics) unavailable.
- **[修复] 聊天 Markdown 渲染小修**：代码块提取变量改为不可变声明，消除 lint 告警。
  English: [Fix] Chat markdown rendering tidy-up — the code-block extraction variable is now immutable, clearing the lint warning.

### 稳定性与工程 / Stability & Engineering
- **[更新] CWTools 子模块**：cwtools 库更新（本地化启动确定性修复，见上）。
  English: [Updated] CWTools submodule — library refreshed with the deterministic localisation startup fix above.

## [2.12.0] - 2026-08-12

### 新功能 / New Features
- **[新增] AI 结构化澄清提问**：当 AI 需要你做出无法从仓库推断的决定时，运行会暂停并弹出结构化问题卡片（最多 3 问、每题 2–4 个选项 + 自定义输入，支持多选与取消），作答后同一轮自动继续。
  English: [New] Structured clarification questions — when the AI needs a decision it cannot infer from the repository, the run pauses and shows a structured question card (up to 3 questions, 2–4 options each plus custom input, multi-select and cancel supported); the run resumes automatically after you answer.

### 优化 / Improvements
- **[优化] AI 提问机制重做**：旧的 `:::question` 文本卡片机制移除，提问统一走结构化工具与专用向导卡片，回答通过交互协议返回、不再混入聊天文本流。
  English: [Improvement] Clarification cards were replaced by a structured question wizard — the old `:::question` text-card mechanism is gone, and answers travel through the interaction protocol instead of the chat text stream.
- **[优化] AI 提问更克制**：Build/Plan 模式提示词重写，AI 先查仓库证据，只问真正阻塞的用户决策。
  English: [Improvement] The AI now asks fewer questions — Build/Plan prompts were rewritten so the model checks repository evidence first and only asks about decisions it genuinely cannot make.

### 修复 / Fixes
- **[修复] 项目知识就绪轮询加上限**：语言服务器模型未就绪时，知识刷新改为指数退避轮询（最多 12 次、约 36 秒），不再无限轮询占用 CPU。
  English: [Fix] Project-knowledge readiness polling is now bounded — when the language server model is not ready, refresh polls with exponential backoff (at most 12 attempts, ~36s) instead of polling forever.
- **[修复] 兼容管道分隔的 inline usageKinds**：内联脚本参数知识的新导出格式（如 `generic_fragment|identifier`）现在可正常解析，相关查询不再报错。
  English: [Fix] Pipe-delimited inline `usageKinds` are now parsed — knowledge data exported in the new format (e.g. `generic_fragment|identifier`) reads correctly instead of failing to parse.

### 稳定性与工程 / Stability & Engineering
- **[更新] CWT 规则与 MCP 子模块**：捆绑的 Stellaris 规则随 cwtools-stellaris-config 更新并重新打包；cwtools-mcp 指针同步。
  English: [Updated] CWT rules and MCP submodules — bundled Stellaris rules refreshed from cwtools-stellaris-config; cwtools-mcp pointer bumped.

## [2.11.2] - 2026-08-10

### 新功能 / New Features
- **[新增] 实体预览视角操作提示**：画布右上角新增"?"帮助卡片，展示旋转/平移/缩放/聚焦的快捷键（中英双语）。
  English: [New] Entity preview view-control help — a "?" card in the canvas corner shows the orbit/pan/zoom/frame shortcuts.
- **[优化] 实体预览选择持久化**：编辑保存并重新渲染后，保持之前选中的实体（按名称恢复，不再因排序变化跳回第一个）。
  English: [Improvement] Entity selection persists across re-render — after saving an edit the previously selected entity is restored by name instead of resetting to the first one.

### 稳定性与工程 / Stability & Engineering
- **[更新] CWT 规则与 MCP 子模块**：捆绑的 Stellaris 规则随 cwtools-stellaris-config 更新并重新打包；cwtools-mcp 指针同步。
  English: [Updated] CWT rules and MCP submodules — bundled Stellaris rules refreshed from cwtools-stellaris-config; cwtools-mcp pointer bumped.
- **[清理] 移除误提交的调试日志**：`docs/message.txt`（内存诊断日志）不再随仓库分发。
  English: [Cleanup] Removed the accidentally committed debug log (`docs/message.txt`) from the repository.

## [2.11.1] - 2026-08-09

### 新功能 / New Features
- **[新增] 本地化诊断过滤设置**：`errors.localisationFilter` 可隐藏本地化诊断——`off` 不过滤，`problems` 仅从问题面板隐藏（AI 与服务器诊断查询仍可用），`all` 完全过滤。
  English: [New] Localisation diagnostic filtering — `errors.localisationFilter` hides localisation diagnostics: `off` keeps them, `problems` hides them only from the Problems panel (server and AI queries still see them), `all` suppresses them completely.

### 修复 / Fixes
- **[修复] 延迟动态重验证无限循环导致内存持续增长**：两个稳定的真实错误组会不断把对方重新排队，批次交替验证并每次分配数 GB 临时数据。现在携带动态诊断的文件与请求文件折叠进同一有界批次，一次验证完成，循环消除。
  English: [Fix] Deferred dynamic revalidation could loop forever and grow memory — two stable groups of real errors kept requeuing each other, so batches alternated and allocated gigabytes per pass. Files carrying dynamic diagnostics now fold into the same bounded batch as requested files and are validated in one pass.

## [2.11.0] - 2026-08-09

### 新功能 / New Features
- **[新增] 实体预览支持旗帜颜色遮罩**：舰船等实体预览按舰队/国家旗帜颜色渲染遮罩，旗帜颜色可实时影响模型外观。
  English: [New] Flag color masking in the entity preview — ship and entity models render with the fleet/country flag palette applied to masked surfaces.
- **[优化] AI 对话已完成的回合默认折叠**：活动流（工具调用、执行步骤）默认收起，只显示状态条与最终回答，展开即可查看过程；流式输出中的回合保持展开。
  English: [New] Completed AI turns collapse by default — the activity stream hides behind the status bar and final answer until expanded, while live turns stay open.

### 修复 / Fixes
- **[修复] 本地化悬停提示在某些环境下失效**：未配置本地化语言（英文界面常见）时，悬停在本地化键上不再显示对应文本——服务器现在始终按实际加载的游戏派生默认语言，本地化数据正常解析。
  English: [Fix] Localisation hover could show nothing — when no localisation language was configured the server parsed zero keys; it now derives the language set for the loaded game (with a default fallback), so hovers resolve everywhere.
- **[修复] 星系/舰船模型/GUI 预览可能完全无法打开或渲染**：共享文件扫描器在深层目录下会死锁（目录递归占满并发槽位后与排队任务互相等待），导致精灵索引和资产图永远构建不完。扫描器重构为"确定性发现 + 有界并发读取"，死锁消除。
  English: [Fix] Solar-system, ship-model, and GUI previews could hang — the shared file walker deadlocked on deep directories (slotted recursion waited on queued reads), so sprite/asset indexes never finished. The walker now uses a deterministic discovery pass plus bounded concurrent reads.
- **[变更] 远程规则渠道取消 stable，默认只使用 latest**：`rules_version` 设置仅保留 `latest` 与 `manual`；规则缓存始终跟踪远程默认分支，不再按 git tag 切换到"稳定版"。
  English: [Changed] Removed the stable remote-rules channel — `rules_version` now offers only `latest` and `manual`, and the rules cache always tracks the remote default branch instead of checking out tagged releases.

### 稳定性与工程 / Stability & Engineering
- **[新增] Stellaris 项目语言关联与降级**：`*.txt/gui/gfx/asset/cwt` 按 Stellaris 语言加载；缺少原版数据（未安装游戏或无缓存）时自动切换到通用模式，补全与悬停仍可用。
  English: [New] Stellaris file associations and graceful degradation — files load under the Stellaris language, and without vanilla data the server falls back to the generic game while completions and hovers keep working.
- **[加固] 预览面板消息运行时校验**：GUI/星系/实体/粒子/事件链五个面板的 Webview 消息全部经过边界校验（行号范围、数组结构、截图大小上限、路径逃逸拦截），非法输入被拒绝而非触发异常。
  English: [Hardening] Runtime validation for all preview-panel Webview messages — bounds, shapes, screenshot size caps, and workspace path escapes are rejected at the boundary.
- **[加固] AI 运行时资源清理与图像限制**：运行中止/异常路径不再泄漏进程与监听器；MiniMax 图像描述改为独立适配器（超时、取消、8 MiB 上限、临时文件清理）。
  English: [Hardening] AI runner cleanup and image limits — cancelled or failed runs release subprocesses and listeners; the MiniMax vision fallback gained timeouts, abort support, an 8 MiB cap, and temp-file cleanup.
- **[工程] 测试门禁与三平台 CI**：修复 43 处严格类型错误，全量类型检查 0 错误；2044 项单元测试 + 13 项服务器回归测试 + 4 套件集成测试全部纳入 CI（Linux + Windows + .NET），推送即自动验证。
  English: [Engineering] Test gates and three-platform CI — strict typecheck is clean, and 2044 unit tests, 13 F# regression scripts, and 4 Extension Host suites run automatically on every push.
- **[工程] 确定性文件扫描器**：预览面板共享的递归文件扫描改为排序遍历、并发有界、上限同步执行、支持取消，结果按发现顺序稳定输出。
  English: [Engineering] Deterministic file walker — sorted traversal, bounded concurrency, push-time limits, cancellation, and stable result ordering across the preview panels.

## [2.10.19] - 2026-08-08

### 性能与内存 / Performance & Memory
- **[优化] 串行化重型分析并降低峰值内存**：动态调用点校验与分阶段全局刷新共用同一信号量串行执行，本地编辑不再同时持有两份大规则图；动态校验改为可取消，批次被新编辑取代时自动重新排队。
  English: [Optimization] Serialized heavy analysis to cut peak memory — dynamic call-site validation and staged global refreshes share one gate so a local edit cannot retain two rule-graph snapshots; dynamic validation is cancellable and superseded batches re-queue automatically.
- **[优化] 按文件预热动态参数数据**：延迟批处理只预热本批文件，替代原先的全量预热，减少无效计算与内存压力。
  English: [Optimization] Per-file dynamic-parameter warm-up — deferred batches force computed data only for queued files instead of the whole workspace.

### 诊断刷新 / Diagnostics Refresh
- **[修复] 修复动态批处理发布缺口**：跨文件调用点诊断（如 inline script 调用方的展开报错）在错误修复后不再残留——仍持有动态展开诊断但未被本批校验的文件会自动进入后续批次重新校验，修复后旧报错被真正清除。
  English: [Fix] Closed the deferred-batch publish gap — files holding dynamic-expansion diagnostics (e.g. inline-script caller errors) that a batch did not revalidate are re-queued automatically, so a fixed error is actually cleared instead of lingering.
- **[修复] 修复打开/聚焦时跳过重新校验的问题**：模型版本（本地化/类型/规则）已变化但状态仍标记为最新（Fresh）的文件，打开或聚焦时会重新校验，不再显示过期报错。
  English: [Fix] Open/focus revalidation no longer skipped when the model epoch moved — files marked fresh under an outdated model epoch are re-linted on open or focus, so stale diagnostics are replaced.

## [2.10.18] - 2026-08-08

### 多 Agent 编排 / Multi-Agent Orchestration
- **[新增] 编排结果持久化与跨波次合并**：任务图、逐节点结果与黑板快照落盘持久化，`merge_results` 可跨波次、跨会话合并详细结果。
  English: [New] Durable orchestration records and cross-wave merging — task graphs, per-node results, and blackboard snapshots persist to disk; `merge_results` merges past waves across turns and sessions.
- **[新增] 可恢复多波次编排**：`dispatch_agents` 支持 `resumeGraphId` 续跑已持久化图、`appendTasks` 动态增补任务（Paradox 域限只读角色）、`answerClarifications` 回答子代理澄清后重跑对应节点。
  English: [New] Resumable waves — resume persisted graphs, append tasks (read-only roles only in the Paradox domain), and re-run nodes after parent clarification answers.
- **[新增] 后台子代理与取消**：`dispatch_agents(background: true)` 立即返回、图在后台继续执行，完成结果自动注入下一轮对话；新增 `cancel_dispatch` 取消后台图，取消后仍可恢复。
  English: [New] Background dispatch and cancellation — waves run off the tool call with next-turn result notifications; `cancel_dispatch` aborts a running graph for later resume.
- **[新增] 证据裁决持久化**：证据门的已验证裁决按证据版本落盘复用，减少跨会话重复验证（设置 `stellarisLanguageServices.ai.evidenceGate.persistLedger`，默认开启）。
  English: [New] Persistent evidence decisions — verified allow verdicts are reused across runs keyed by evidence revision (`persistLedger`, on by default).
- **[新增] 选项式澄清**：通用域子代理澄清可携带 2-4 个预设选项，父代理或用户直接选择回答。
  English: [New] Option-based clarifications — General-domain sub-agents may attach preset OPTIONS lists to clarifications.
- **[新增] 黑板写入校验与结构化查询**：按条目类型与键前缀校验黑板写入并拒绝畸形数据；`query_blackboard(structured: true)` 返回解析后的 JSON 值。
  English: [New] Blackboard write validation by entry type and key prefix, plus structured JSON queries.

## [2.10.17] - 2026-08-08

### 性能与后端 / Performance & Backend
- **[优化] 优化后端响应速度**：优化了后端服务响应处理流程，提升整体响应与执行速度。
  English: [Optimization] Optimized backend response performance and processing flow, improving overall speed and execution.

## [2.10.16] - 2026-08-07

### 版本打包与发布 / Packaging & Release
- **[打包] 重新升级版本号并打包发布至 GitHub Release**：更新发布配置并重新构建发布扩展包。
  English: [Package] Bumped version number and published updated release package to GitHub Release.

## [2.10.15] - 2026-08-07

### 实体预览与编辑器 / Entity Preview & Editor
- **[优化] 将实体预览撤销/重做路由至 VS Code 快捷键绑定**：优化了 Entity 预览中的撤销/重做操作响应机制，使其与全局快捷键（如 Ctrl+Z / Ctrl+Y）完全兼容。
  English: [Improvement] Routed entity preview undo/redo actions through VS Code keybindings for standard Ctrl+Z/Ctrl+Y handling.
- **[修复] 修复占位符 Token 拆分正则表达式**：修复了占位符格式化和文本拆分时的匹配处理。
  English: [Fix] Fixed the regex pattern for placeholder token splitting during localization formatting.

### MCP 服务端 / MCP Server Integration
- **[更新] 同步 cwtools-mcp 子模块与协议架构至 0.2.1**：升级只读 MCP 服务端及 Schema 协议文件。
  English: [Update] Bumped `cwtools-mcp` submodule pointer and synchronized MCP schema definition to version 0.2.1.

## [2.10.14] - 2026-08-07

### 模型预览与编辑 / Model Preview & Editing
- **[优化] 提升模型预览的编辑功能**：优化了模型预览面板交互与编辑体验，提供了更完善的编辑能力。
  English: [Improvement] Enhanced editing capabilities for the model preview panel, improving interaction and editing experience.

## [2.10.13] - 2026-08-07

### AI 数据库与知识解析 / AI Database and Knowledge Parsing
- **[优化] 提升 AI 数据库解析能力**：增强了项目数据库与 AI 知识库的结构化解析与上下文提取能力，提升了复杂工作区下的关联与检索精准度。
  English: [Optimization] Enhanced AI database parsing capabilities, improving structured parsing, context extraction, and retrieval accuracy across complex workspaces.

## [2.10.12] - 2026-08-06

### 项目数据库与知识库 / Project Database and Knowledge Base
- **[重要] 重构成项目数据库架构，不再兼容旧版数据库**：项目数据库格式进行了重构升级，旧版数据库不再支持。请在工作区中使用重新初始化命令以更新项目数据库。
  English: [Important] Refactored project database architecture; legacy databases are no longer supported. Please run the re-initialization command in your workspace to update the database.

### MCP 服务端同步与发布 / MCP Server Sync and Publishing
- **[发布] 升级只读 MCP 服务端并同步发布至 npm 仓库**：`cwtools-mcp` 与 `cwtools-shared` 升级至 `0.2.0` 版本并发布至 npm 官方注册表，支持 Shader 语义工具与项目知识库 (Project Knowledge) 索引能力。
  English: [Publish] Upgraded and published read-only MCP server packages (`cwtools-mcp` and `cwtools-shared`) to `0.2.0` on npm, introducing Shader semantic tools and Project Knowledge indexing capabilities.

## [2.10.11] - 2026-08-06

### 规则加载与离线可用性 / Rules Loading and Offline Availability
- **[优化] 优先载入本地规则再进行后台远程更新**：在后台异步检测和拉取远程规则更新之前，优先载入本地已有的规则缓存，提升初始加载性能与离线可用性。
  English: [Optimization] Load local rules before initiating background remote updates, improving startup performance and offline usability.

## [2.10.10] - 2026-08-04

### AI 对话与推理兼容性 / AI Chat and Reasoning Compatibility
- **[新增] OpenAI 兼容渠道支持自动探测和手动配置推理字段名**：可识别 `reasoning_content`、`reasoning`、`reasoning_text` 与 `thinking`，并在流式展示及多轮工具调用中按原字段回传思考内容，兼容使用非标准字段的网关与中转服务。
  English: [New] OpenAI-compatible channels can now auto-detect or explicitly configure the reasoning field name. `reasoning_content`, `reasoning`, `reasoning_text`, and `thinking` are preserved across streaming output and multi-turn tool calls for gateways and relays that use non-standard fields.
- **[改进] 推理参数路由统一为按 Provider、协议和模型匹配的规则表**：OpenAI、OpenRouter、Anthropic、Gemini、Qwen、SiliconFlow、GLM、DeepSeek、Together、DeepInfra、Ollama 及自定义渠道继续使用各自正确的思考参数，并更易扩展新模型。
  English: [Improvement] Reasoning parameters now use a centralized rule table keyed by provider, wire format, and model. OpenAI, OpenRouter, Anthropic, Gemini, Qwen, SiliconFlow, GLM, DeepSeek, Together, DeepInfra, Ollama, and custom channels retain their provider-specific request shapes while making new model support easier to extend.
- **[兼容] 移除 DeepSeek Beta 前缀续写的专用分支**，统一通过标准对话与 Agent 循环处理后续轮次，避免专有续写协议干扰工具调用或结构化消息状态。
  English: [Compatibility] Removed the dedicated DeepSeek Beta prefix-continuation path so subsequent turns consistently use the standard conversation and Agent loop without risking tool-call or structured-message state.

### 模型与规则数据 / Models and Rules Data
- **[新增] 更新内置模型与价格数据**：加入 GPT-5.6 系列、`qwen3.8-max` 与 `gemini-3.6-flash` 的模型或价格信息。
  English: [New] Updated built-in model and pricing data for the GPT-5.6 family, `qwen3.8-max`, and `gemini-3.6-flash`.
- **[更新] 刷新 Stellaris 规则配置与随包规则集**：修复触发船只角色的名称引用并移除冗余船只角色枚举。
  English: [Update] Refreshed the Stellaris rule configuration and bundled rules, fixing triggered ship-role name references and removing a redundant ship-role enumeration.
- **[更新] 升级 CWTools 规则信息服务并清理旧版 MCP 集成文件**，保持核心库、只读 MCP 服务与扩展所用子模块版本一致。
  English: [Update] Upgraded the CWTools rule-information service and removed legacy MCP integration files, keeping the core library, read-only MCP server, and extension submodules aligned.

### 质量 / Quality
- **[测试] 增加推理字段探测、Provider 能力、思考参数及新模型价格的回归覆盖。**
  English: [Tests] Added regression coverage for reasoning-field detection, provider capabilities, thinking parameters, and new model pricing.

## [2.10.9] - 2026-08-04

### 实体与粒子预览 / Entity and Particle Preview
- **[新增] Entity 状态现在会播放 `.asset` 中的 `event` 与 `start_event` 粒子事件**：粒子与动画共用状态时间轴，支持同一状态内动画与粒子同时播放、循环控制、时间跳转以及定位器/骨骼挂载。
  English: [New] Entity states now play particle `event` and `start_event` blocks from `.asset` files. Particles share the animation state timeline, including combined animation/particle playback, looping, seeking, and locator or bone attachment.
- **[兼容] 按 CWT 规则解析真实粒子引用链**：Entity 事件中的粒子名会先解析 `gfx` 下 `objectTypes.pdxparticle`，再沿 `type` 查找 `.asset` 中的 `particle`，同时应用别名 `scale`；模组资源优先，缺失内容自动回退原版 Stellaris 数据目录。
  English: [Compatibility] Particle references now follow the CWT-defined chain from Entity events through `objectTypes.pdxparticle` in `.gfx` files to `particle` definitions in `.asset` files, including alias scale, mod override priority, and vanilla Stellaris fallback.
- **[修复] 挂载粒子现在使用定位器或动画骨骼的完整方向矩阵**：尾喷粒子沿挂点本地后向轴发射，位置、拖尾、非公告牌朝向和缩放均随节点变换更新；缺少节点时会明确区分“效果未解析”和“效果已载入但挂点不存在”。
  English: [Fix] Attached particles now use the complete locator or animated-bone orientation matrix. Exhaust emits along the attachment's local backward axis, while positions, trails, non-billboard orientation, and scale follow node transforms; diagnostics distinguish unresolved effects from loaded effects with missing attachment nodes.

### 编辑器与工具 / Editor and Tooling
- **[改进] AI 连接测试设置使用独立校验路径**，避免连接测试被常规聊天设置的校验状态错误阻断。
  English: [Improvement] AI connection-test settings now use an independent validation path so regular chat-setting validation cannot incorrectly block connection tests.
- **[优化] Mermaid 高图预览限制在可视窗口高度内**，改善大型图表的浏览与滚动体验。
  English: [Optimization] Tall Mermaid previews are constrained to the viewport height for easier navigation and scrolling.
- **[维护] 增加 Stellaris Shader ABI 同步与自动化测试工具，拆分 Chat Webview 模块，并清理废弃服务与配置文件。**
  English: [Maintenance] Added Stellaris Shader ABI synchronization and automated test tooling, modularized the Chat Webview, and removed deprecated services and configuration files.

### 质量 / Quality
- **[测试] 增加 Entity 粒子事件、`pdxparticle` 别名链、原版/模组资源解析、挂点方向以及动画与粒子组合播放的回归覆盖。**
  English: [Tests] Added regressions for Entity particle events, `pdxparticle` alias chains, vanilla/mod resource resolution, attachment orientation, and combined animation/particle playback.

## [2.10.8] - 2026-08-02

### AI Agent 语义模式路由 / AI Agent Semantic Mode Routing
- **[修复] 自动任务模式现在完全由模型按对话语义判断**：执行、计划、探索、审查以及显式多 Agent 委派不再被关键词分类器覆盖；确定性文本规则仅在路由调用失败或超时时作为安全回退。
  English: [Fix] Automatic task modes are now selected entirely from model-level conversation semantics. Execute, Plan, Explore, Review, and explicit Multi-Agent delegation are no longer overridden by keyword classifiers; deterministic text rules remain only as the safe fallback when routing fails or times out.
- **[修复] 用户明确要求开始、继续或按已定方案执行时会进入执行模式**；如果仍存在会改变结果、范围或行为的关键选择，则保持在计划权限边界，待用户敲定后由下一轮语义判断正常进入执行。
  English: [Fix] Requests to start, continue, or carry out an agreed plan now enter Execute mode. Material unresolved choices remain behind the Plan authorization boundary, and the next semantic routing turn can enter Execute normally after the user decides.
- **[安全] 能力领域继续完全由用户控制**：Paradox / CWTools 与通用编码领域不会被模型或请求语义自动切换；路由也不会改变权限配置或审批策略。
  English: [Safety] Capability domains remain entirely user-owned. Model semantics cannot switch between Paradox/CWTools and General Coding, and routing never changes permission profiles or approval policy.

### 对话界面 / Conversation UI
- **[优化] 对话中显示语义路由进度与可展开判断摘要**：用户可以看到当前选择的任务模式、单/多 Agent、置信度和有界证据；路由失败时明确显示规则回退，不再呈现为无反馈等待。
  English: [Improvement] The conversation now shows semantic-routing progress and an expandable bounded decision summary with task mode, Agent strategy, confidence, and evidence. Rule fallback is shown explicitly when routing is unavailable.

### 测试 / Tests
- **[质量] 增加语义执行授权、显式只读、用户决策阻断、手动领域保持、路由协议和 Webview 展示回归测试。**
  English: [Quality] Added regressions for semantic execution authorization, explicit no-write requests, user-decision blocking, manual domain preservation, routing protocol validation, and Webview presentation.

## [2.10.7] - 2026-08-02

### AI Agent 方案确认边界 / AI Agent Plan Approval Boundary
- **[修复] 执行模式展示方案后不再自动进入写入阶段**：静默的内部规划仍可在同一轮继续执行；但一旦 Agent 将拟执行方案作为可审阅内容展示，就会生成交互式方案卡并停止，只有用户明确批准后才进入写入或多 Agent 调度。
  English: [Fix] Execute mode no longer proceeds automatically after presenting a reviewable implementation proposal. Silent internal planning may still continue in the same turn, but a user-facing plan now creates an interactive approval stop before writes or dispatch.
- **[安全] 同一模型响应中提交完整 `Implementation_Plan.md` 时，后续项目写入、命令和 Agent 调度会被运行时拦截**，防止模型在方案卡尚未经过用户确认时抢先执行；已批准方案的续跑不会重复请求批准。
  English: [Safety] When a complete `Implementation_Plan.md` is submitted, later project writes, commands, and Agent dispatches in the same model response are blocked by the runtime. Approved continuations do not reopen the approval boundary.

### 测试 / Tests
- **[质量] 增加执行模式无落盘方案、完整方案写入识别、批准后续跑和方案卡渲染边界的回归测试。**
  English: [Quality] Added regressions for unpersisted Execute-mode proposals, complete plan-write detection, approved continuations, and interactive plan rendering boundaries.

## [2.10.6] - 2026-08-02

### AI Agent 快照与结算 / AI Agent Snapshot and Finalization
- **[修复] DeepSeek 多轮长回复不再因思考流快照膨胀而停留在运行中**：`reasoning_content` 现在按有界批次持久化，不再为每个细粒度增量创建独立步骤；同等 4.5 万增量规模约缩减为二十余次转录写入。
  English: [Fix] DeepSeek multi-turn answers no longer remain running while fine-grained reasoning deltas inflate the snapshot. `reasoning_content` is now persisted in bounded batches instead of one durable step per provider delta.
- **[性能] 转录快照增加硬边界与自动收敛**：限制保留轮次、步骤、帧、文本及结构化载荷；旧的大型快照在恢复或下一次转录更新时自动压缩，避免序列化时间和磁盘占用随对话无限增长。
  English: [Performance] Durable transcripts now enforce hard limits for turns, steps, frames, text, and structured payloads. Existing oversized snapshots converge automatically during restore or the next transcript update.
- **[修复] 快照落盘不再阻塞前台回复结算**：域操作先写入可恢复日志，快照作为回放加速器在后台生成；重复快照请求会合并，慢磁盘或大历史不会继续占用停止按钮和“运行中”状态。
  English: [Fix] Snapshot materialization no longer blocks user-visible completion. Recoverable journal operations remain durable, snapshots are generated in the background, and duplicate checkpoint requests are coalesced.

### 测试 / Tests
- **[质量] 增加 4.5 万思考增量批处理、快照总量边界和活动流 append offset 保持的回归测试。**
  English: [Quality] Added regressions for batching 45,000 reasoning deltas, total snapshot bounds, and preserving append offsets for an active stream.

## [2.10.5] - 2026-08-02

### AI Agent 工具调用可见性 / AI Agent Tool-call Visibility
- **[修复] DeepSeek 输出正文后继续准备工具时不再呈现为假卡死**：OpenAI-compatible 流一旦提供稳定的工具调用 ID 与工具名，界面会立即显示运行中的工具步骤；完整参数与正式执行到达后在同一行原地更新，不重复生成工具栏。
  English: [Fix] DeepSeek no longer appears stuck while preparing tools after visible text has finished. OpenAI-compatible streams now show a running tool step as soon as a stable call ID and tool name are available, then upgrade that row in place when complete arguments and execution arrive.

### Stellaris 规则 / Stellaris Rules
- **[修复] 统一 `ordered_*` 效果中 `order_by = value[variable]` 的 cardinality 元数据缩进。**
  English: [Fix] Normalized cardinality metadata indentation for `order_by = value[variable]` across `ordered_*` effects.

### 测试 / Tests
- **[质量] 增加流式工具调用身份传递和预览行原地升级回归测试。**
  English: [Quality] Added regressions for streamed tool-call identity propagation and in-place preview-row upgrades.

## [2.10.4] - 2026-08-02

### AI Agent 多轮收尾 / AI Agent Multi-turn Finalization
- **[修复] 第二轮与编辑重发不再等待流连接自然关闭**：DeepSeek 官方 Provider 返回 `stream_options.include_usage` 的空 `choices` usage 尾帧时，即使缺少 `finish_reason` 和 `[DONE]`，也会将该协议尾帧识别为回合完成并主动释放流。
  English: [Fix] Second turns and edit-resend runs no longer wait for the stream connection to close. An empty-`choices` usage trailer from the official DeepSeek provider now completes the turn even when both `finish_reason` and `[DONE]` are absent.
- **[修复] 流式输出期间可正常展开工具步骤**：活动组在鼠标按下时立即切换，并在逐 token 重绘以及“思考”组增长为混合步骤组时保留展开状态。
  English: [Fix] Tool steps remain expandable during streaming. Live controls now react before token-driven DOM replacement and preserve expansion when a thinking group grows into a mixed activity group.

### 测试 / Tests
- **[质量] 增加 DeepSeek usage 尾帧保持 HTTP 连接开启，以及实时工具组跨重绘展开的回归测试。**
  English: [Quality] Added regressions for an open DeepSeek stream after its usage trailer and for live tool-group expansion across streaming redraws.

## [2.10.3] - 2026-08-02

### AI Agent 流式收尾 / AI Agent Stream Finalization
- **[修复] 兼容接口输出结论后会立即正确结束任务**：OpenAI Chat Completions 兼容流现在将 `[DONE]` 和 `finish_reason` 视为终止信号，不再依赖中转服务器关闭 HTTP 连接；DeepSeek 等 Provider 会在终止后短暂接收 usage 尾帧，随后主动释放流。
  English: [Fix] OpenAI-compatible streams now finish on `[DONE]` or `finish_reason` instead of waiting for relay servers to close the HTTP connection. DeepSeek-compatible streams briefly accept the trailing usage frame before releasing the stream.
- **[修复] 缓存命中统计不再漏掉终止后的 usage 数据**：保留并解析 DeepSeek `prompt_cache_hit_tokens` 尾帧，避免已命中的前缀缓存被误记为零命中。
  English: [Fix] Cache-hit metrics now retain trailing DeepSeek usage data, including `prompt_cache_hit_tokens`, instead of under-reporting successful prefix-cache hits as zero.

### 测试 / Tests
- **[质量] 增加中转连接保持开启、`[DONE]` 收尾及 DeepSeek usage 尾帧的流式回归测试。**
  English: [Quality] Added streaming regressions for relays that keep connections open, `[DONE]` termination, and DeepSeek usage trailers.

## [2.10.2] - 2026-08-02

### AI Agent 运行收尾 / AI Agent Turn Finalization
- **[修复] 多轮长回答完成后不再停留在运行状态**：流式回答的 transcript 增量改为有界批量持久化，并在工具步骤切换和回合结束时强制冲刷；避免大量细碎磁盘写入阻塞 `generationComplete`，尤其改善用户确认修改后的第二轮执行。
  English: [Fix] Multi-turn runs no longer remain active after a long answer finishes. Streamed transcript deltas are persisted in bounded batches and flushed at tool boundaries and turn completion, preventing thousands of tiny journal writes from delaying `generationComplete`, especially on the second turn after the user approves an edit.

### 测试 / Tests
- **[质量] 增加流式 transcript 批处理、连续 offset 与多回合隔离回归测试。**
  English: [Quality] Added regression coverage for streamed transcript batching, contiguous offsets, and per-turn isolation.

## [2.10.1] - 2026-08-01

### Agent 界面与任务可见性 / Agent UI & Task Visibility
- **[优化] 独立 Agent 界面采用紧凑的运行面板**：在输入区上方持续显示当前任务进度和权威改动文件统计，支持弹出查看任务清单、逐文件增删行数及一键进入审阅工作区。
  English: [Optimization] The standalone Agent view now keeps a compact run panel above the composer with live task progress and authoritative changed-file totals, plus popovers for task details, per-file line deltas, and direct review access.
- **[修复] 子 Agent 任务不再覆盖主 Agent 任务**：Todo 状态按 Agent/Run 隔离，子任务只在所属子 Agent 界面展示，根任务继续独立持久化。
  English: [Fix] Child-Agent todos no longer overwrite the root task. Todo state is scoped by Agent/Run, child tasks render only in their owning Agent view, and root tasks retain independent persistence.
- **[优化] 超长用户输入折叠显示**：达到 800 字符或 10 行的输入默认显示为带行数、字符数和五行预览的可展开卡片，完整原文仍用于模型请求、历史恢复和编辑重发。
  English: [Optimization] User inputs of at least 800 characters or 10 lines now collapse into an expandable card with line/character counts and a five-line preview, while the complete original text remains available to the model, history restore, and edit-resend flows.

### 运行恢复与缓存统计 / Execution Recovery & Cache Statistics
- **[修复] 避免写模式澄清回复重复续跑**：Runner 能识别普通中英文的缺少目标/需要补充信息回复并正常停下；自动恢复遥测不再泄漏到对话，历史记录中的旧提示也会被过滤。
  English: [Fix] Writable runs now recognize ordinary Chinese and English clarification responses that require more input, preventing repeated automatic continuation. Recovery telemetry stays internal, and legacy visible recovery notes are filtered from transcripts.
- **[优化] 重做 Token 缓存请求分组**：缓存请求、缓存输入、Token 命中和节省量改用指标卡；Provider、模型、Agent 模式和工具阶段显示命中次数与命中率，提示词指纹默认折叠缩写，零命中原因单独展示。
  English: [Optimization] Token cache statistics now use metric cards for request hits, cached input, token hit rate, and savings. Provider/model/Agent-mode/tool-stage groups show hit counts and rates, prompt fingerprints are compact and collapsed by default, and zero-hit reasons are separated for faster scanning.

### 编排与安全 / Orchestration & Safety
- **[可靠性] 收紧多 Agent 任务图依赖修复**：仅接受唯一的大小写、规范化或编辑距离匹配，修复后重新检测循环，避免模糊依赖被错误连接。
  English: [Reliability] Multi-Agent task-graph dependency healing now accepts only unique case-insensitive, normalized, or edit-distance matches and rechecks cycles after healing, preventing ambiguous dependencies from being linked incorrectly.
- **[安全] 加固命令与科技树 Webview 边界**：Git 命令周围的复杂 Shell 语法重新进入审批；科技树仅读取允许根目录内的真实文件，并对 PNG Data URI、大小和源行号进行边界验证。
  English: [Security] Complex shell syntax around Git commands now returns to approval, while the technology-tree Webview restricts source reads to real files under allowed roots and validates PNG data URIs, size limits, and source line numbers.
- **[安全] 多 Skill 权限取交集并在 Run 结束时清理**，避免连续加载 Skill 扩大当前运行的工具权限。
  English: [Security] Multiple Skill tool policies now intersect and are cleared when the Run finishes, preventing sequential Skill loads from widening the active tool boundary.

### 测试 / Tests
- **[质量] 新增 Agent 跨界面契约、任务隔离、恢复策略、缓存 UI、长输入、编排依赖、命令预检和科技树输入安全回归测试。**
  English: [Quality] Added regression coverage for cross-surface Agent contracts, task isolation, recovery policy, cache UI, long inputs, orchestration dependencies, command preflight, and technology-tree input safety.

## [2.10.0] - 2026-08-01

### AI Agent 可靠性 / AI Agent Reliability
- **[功能] 类型化、分级且有界的恢复机制**：区分取消、上下文溢出、限流、传输故障、沙箱不可用、权限拒绝、工具校验和 Provider 故障，分别执行有界恢复；Checkpoint 持久化经过校验的重试请求，并通过父级恢复风暴预算阻止跨子任务的无效重复修改。
  English: [Feature] Added typed, classified, and bounded recovery for cancellation, context overflow, rate limits, transport failures, sandbox unavailability, permission denial, tool validation, and provider failures. Checkpoints now persist validated retry requests, while a parent recovery-storm budget stops repeated unproductive mutations across child tasks.
- **[功能] 有界历史检索工具**：新增只读 `history` 工具，仅检索扩展私有的持久化对话记录；限制文件、消息、结果和字符规模，默认排除 system/tool 内容并脱敏本地路径。
  English: [Feature] Added a bounded read-only `history` tool for extension-private persisted transcripts, with file/message/result/character limits, system/tool exclusion by default, and local-path redaction.

### Provider 与上下文 / Providers & Context
- **[优化] Provider 能力按实际协议与端点判定**：不再仅按 Provider 名称推断能力；官方 DeepSeek Chat Completions 在纯文本或推理响应因长度截断时支持最多两次 Beta prefix continuation，并合并统计全部续写用量。
  English: [Optimization] Provider capabilities are now derived from the effective protocol and endpoint instead of provider names. Official DeepSeek Chat Completions can perform up to two Beta prefix continuations for length-truncated text/reasoning responses, with usage merged across all continuation calls.

### 记忆、Skill 与 Hook / Memory, Skills & Hooks
- **[功能] 加强持久记忆治理**：按 Topic 串行写入，增加单调版本、`expectedRevision` 乐观并发控制、可恢复归档、显式永久删除，以及不包含记忆正文的有界召回轨迹。
  English: [Feature] Strengthened persistent-memory governance with per-topic serialized writes, monotonic revisions, `expectedRevision` optimistic concurrency, recoverable archives, explicit permanent deletion, and bounded metadata-only recall traces.
- **[安全] 强制执行 Skill 与 Hook 权限边界**：Skill 的 `allowed-tools` 成为当前 Run 的真实工具上限；Hook 配置经过大小与结构校验，仅运行白名单 VS Code 命令，并支持有界超时与 ignore/block 失败模式。
  English: [Security] Skill `allowed-tools` now form an enforced per-run tool ceiling. Hook configuration is size/schema validated, limited to allowlisted VS Code commands, and supports bounded timeouts plus explicit ignore/block failure modes.

### Shell 审批安全 / Shell Approval Safety
- **[安全] 不透明命令逐次审查**：`python -c`、`node -e`、`eval`、`xargs`、复杂 Shell 语法及嵌套等价形式不能复用历史放行规则。自动审核模式会先由模型检查安全性、用户意图和权限范围，无法确定时转人工；用户明确选择当前会话的完全放行模式后则直接执行。
  English: [Security] Opaque commands such as `python -c`, `node -e`, `eval`, `xargs`, complex shell syntax, and nested equivalents cannot reuse learned approvals. Auto Review sends each invocation to the reviewer model for safety, user-intent, and permission-scope checks, falling back to the user when uncertain; explicit session Full Access executes directly.

### 测试与文档 / Tests & Documentation
- **[质量] 补充恢复、Provider、历史、记忆、Hook、命令预检与权限路由回归测试，并同步更新架构和交付文档。**
  English: [Quality] Added regression coverage for recovery, providers, history, memory, hooks, command preflight, and permission routing, with synchronized architecture and delivery documentation.

## [2.9.7] - 2026-07-30

### 功能与优化 / Features & Optimizations
- **[优化] 优化项目索引和Agent运行**
  English: [Optimization] Optimize project indexing and agent execution.

## [2.9.6] - 2026-07-29

### 版本更新与打包 / Version Update & Packaging
- **[打包] 升级版本号并打包**
  English: [Package] Update version number and package.

## [2.9.5] - 2026-07-29

### 功能与优化 / Features & Optimizations
- **[优化] 增加异常崩溃监控**：增加异常崩溃监控。
  English: [Optimization] Added crash monitoring.

### 修复 / Fixes
- **[修复] 修复多个补全和跳转问题**：修复多个补全和跳转问题。
  English: [Fix] Fixed multiple completion and navigation issues.

## [2.9.3] - 2026-07-28

### 功能与优化 / Features & Optimizations
- **[优化] 优化项目知识库的更新延迟**：降低了项目知识库更新检测的延迟，提升 AI 对项目最新状态与语境的理解时效。
  English: [Optimization] Optimized the update latency of the project knowledge base, improving AI responsiveness to recent project changes.


## [2.9.0] - 2026-07-26

### 功能与优化 / Features & Optimizations
- **[优化] 增强性能和Shader语言和Agent支持**：增强了语言服务性能、Shader 语言服务与 Agent 运行协同体验。
  English: [Optimization] Enhanced performance, Shader language services, and Agent support.
- **[优化] Steam 创意工坊工作区默认不自动启用**：检测到工作区位于 `steamapps/workshop/content/` 时会先询问，用户确认后才启动 CWTools；同时改用工坊路径中的 Steam App ID 识别游戏，修复工坊 Mod 被误判为其他游戏（如 EU4/EU5）并写入设置的问题。
  English: [Optimization] Steam Workshop workspaces no longer auto-activate: folders under `steamapps/workshop/content/` now require user confirmation before CWTools starts. The game is now identified from the Steam App ID in the workshop path, fixing workshop mods being misdetected as other games (e.g. EU4/EU5) and having settings written into them.
- **[修复] 游戏识别不再"猜测"**：当工作区证据不足时，不再回退为用户唯一配置过路径的游戏（会把其他游戏的 Mod 误判为该游戏并写入错误设置）；无法确定游戏时弹出列表让用户选择，并按工作区记住选择。
  English: [Fix] Game detection no longer guesses: when workspace evidence is inconclusive, detection no longer falls back to the one game with a configured path (which mislabelled mods for other games and wrote wrong settings into them). Undetermined workspaces now ask the user to pick the game from a list, remembered per workspace.

## [2.8.39] - 2026-07-26

### 功能与优化 / Features & Optimizations
- **[优化] 增强性能和Shader语言和Agent支持**：增强了语言服务性能、Shader 语言支持与 Agent 运行协同体验。
  English: [Optimization] Enhanced performance, Shader language services, and Agent support.
- **[优化] Steam 创意工坊工作区默认不自动启用**：检测到工作区位于 `steamapps/workshop/content/` 时会先询问，用户确认后才启动 CWTools；同时改用工坊路径中的 Steam App ID 识别游戏，修复工坊 Mod 被误判为其他游戏（如 EU4/EU5）并写入设置的问题。
  English: [Optimization] Steam Workshop workspaces no longer auto-activate: folders under `steamapps/workshop/content/` now require user confirmation before CWTools starts. The game is now identified from the Steam App ID in the workshop path, fixing workshop mods being misdetected as other games (e.g. EU4/EU5) and having settings written into them.
- **[修复] 游戏识别不再"猜测"**：当工作区证据不足时，不再回退为用户唯一配置过路径的游戏（会把其他游戏的 Mod 误判为该游戏并写入错误设置）；无法确定游戏时弹出列表让用户选择，并按工作区记住选择。
  English: [Fix] Game detection no longer guesses: when workspace evidence is inconclusive, detection no longer falls back to the one game with a configured path (which mislabelled mods for other games and wrote wrong settings into them). Undetermined workspaces now ask the user to pick the game from a list, remembered per workspace.

## [2.8.36] - 2026-07-24

### 功能与优化 / Features & Optimizations
- **[优化] 优化内存消耗和补全验证性能**
  English: [Optimization] Optimize memory consumption and completion/validation performance.
- **[修复] 静态银河预览的 Y 轴方向**：使 Y 坐标与游戏地图的屏幕方向一致，并同步修正节点拖拽、画布平移、鼠标锚点缩放和网格绘制的逆变换。
  English: [Fix] Static galaxy preview Y-axis orientation now matches the in-game map, with node dragging, canvas panning, cursor-anchored zoom, and grid rendering using the same inverse transform.

## [2.8.30] - 2026-07-22

### 功能与优化 / Features & Optimizations
- **[优化] 优化Agent运行和使用体验**
  English: [Optimization] Optimize agent execution and user experience.

## [2.8.29] - 2026-07-21

### 功能与优化 / Features & Optimizations
- **[功能] 静态银河预览与位置编辑**：为 `map/setup_scenarios/*.txt` 中的 `static_galaxy_scenario` 提供 Canvas2D 银河地图预览（系统、坐标范围、星云、显式超空间航道）；编辑模式支持拖动系统与星云回写 X/Y、精确编辑或补充 Z，以及添加/断开显式航道（范围宽度保持、最小跨度写回、原生撤销），并提供反向范围、重复 ID、悬空航道等可视化诊断与 Steam Workshop 编辑风险确认。标题栏改用独立的地图图标，避免与翻译命令混淆。
  English: [Feature] Static galaxy preview & position editor: Canvas2D galaxy map for `static_galaxy_scenario` in `map/setup_scenarios/*.txt` (systems, coordinate ranges, nebulas, explicit hyperlanes). Edit Mode can drag systems and nebulas to write X/Y, edit or add Z, and add/disconnect explicit lanes with minimal span-precise edits (range width preserved, native undo), plus visual diagnostics for reversed ranges, duplicate ids and dangling lanes, Steam Workshop edit-risk confirmation, and a distinct map toolbar icon.
- **[优化] 优化了载入和运行性能**
  English: [Optimization] Optimized loading and runtime performance.

## [2.8.28] - 2026-07-20

### 功能与优化 / Features & Optimizations
- **[功能] 支持GPT PLUS会员登陆**
  English: Supported GPT PLUS member login.

## [2.8.27] - 2026-07-19

### 修复 / Fixes
- **[修复] 修复Openai等协议的支持**
  English: Fixed support for OpenAI and other protocols.

## [2.8.26] - 2026-07-19

### 功能与优化 / Features & Optimizations
- **[优化] 优化验证系统的更新速度**
  English: [Optimization] Optimize the update speed of the validation system.

## [2.8.25] - 2026-07-18

### 修复 / Fixes
- **[修复] inline_script 全局事件目标作用域关联**：展开模板时复用具体保存点已经计算出的作用域，避免模板坐标被重新解析为调用事件的 Country 作用域。
  English: Fixed inline-script global event-target scope association by reusing the concrete save site's computed scope instead of reinterpreting duplicated template coordinates as the caller event's Country scope.

## [2.8.22] - 2026-07-16

### 功能与优化 / Features & Optimizations
- **[优化] 优化域解析**：优化了针对脚本文件的域解析机制。
  English: [Optimization] Optimize domain/scope resolution.

## [2.8.21] - 2026-07-16

### 版本更新与打包 / Version Update & Packaging
- **[打包] 升级版本号并打包**
  English: [Package] Update version number and package.

## [2.8.20] - 2026-07-16

### 功能与优化 / Features & Optimizations
- **[优化] 优化域解析**：优化了针对脚本文件的域解析机制。
  English: [Optimization] Optimize domain/scope resolution.

## [2.8.19] - 2026-07-16

### 功能与优化 / Features & Optimizations
- **[功能] 实现了事件链解析器与 Paradox 脚本项目知识分析工具**：为 Paradox 脚本文件引入了事件链解析以及项目知识库的抽取和分析支持，提升了 AI 对项目结构的全局理解能力。
  English: Implemented Event Chain Parser and Project Knowledge extraction/analysis tools for Paradox script files, improving AI's global understanding of project structure.
- **[功能] 增强作用域解析能力并新增 `event_target` 等解析支持**：强化了对脚本中作用域的整体解析能力，并特别增加了对 `event_target` 等动态作用域的解析支持。
  English: Enhanced scope resolution capabilities and added parsing support for dynamic scopes such as `event_target`.
- **[功能] 实现 Stellaris 规则同步的作用域契约提取和验证工具**：支持在 Stellaris 规则同步流程中进行作用域契约（Scope Contracts）的自动提取和校验。
  English: Implemented scope contract extraction and validation utilities for Stellaris rules sync pipeline.
- **[重构] 清理废弃和未使用的服务接口与文件**：删除了子模块和主项目中已废弃及未使用的服务接口、实现文件，简化了核心后端系统结构。
  English: Removed deprecated and unused service interfaces and implementation files to clean up backend architecture.

### 依赖与配置 / Dependencies & Configuration
- **[配置] 更新 Stellaris 规则包与子模块**：更新了 `cwtools` 和 `cwtools-stellaris-config` 子模块，并同步更新了内置的 `stellaris-rules.zip` 规则压缩包和对应的版本元数据。
  English: Updated `cwtools` and `cwtools-stellaris-config` submodules, and generated the latest `stellaris-rules.zip` rules bundle alongside version metadata.

## [2.8.18] - 2026-07-14

### 功能与优化 / Features & Optimizations
- **[AI] 接入 OpenAI Responses 极速流式集成**：实现了 OpenAI Responses 的流式输出、Token 规格化和工具调用管理。
  English: [AI] Implemented OpenAI Responses fast-path integration with streaming, token normalization, and tool call management.
- **[AI] 优化编排器逻辑与对话面板样式**：重构了多 Agent 编排器核心逻辑，并美化了聊天面板的 Webview 样式。
  English: [AI] Implemented orchestrator logic and webview styling for chat panel.
- **[功能] 新增科技树可视化预览与解析器**：新增科技树预览面板与解析逻辑，支持查看依赖关系。
  English: Implemented Technology Tree visualizer webview and parser support.
- **[本地化] 重构本地化解析与富文本分词**：将本地化解析与富文本分词提取到独立的、可测试的工具模块中。
  English: Extracted localisation parsing and rich text tokenization into a pure, testable utility module.
- **[功能] 新增 GUI 预览面板与实时编辑**：实现了 GUI 文件的实时可视化预览与编辑支持。
  English: Implemented GUI preview panel for real-time visualization and editing of GUI files.
- **[功能] 新增星系预览与 Webview 编辑**：新增星系可视化预览面板，并支持在 Webview 中编辑天体。
  English: Added solar system visualization panel and webview editing support.
- **[AI] 新增 Agent 管理器 Webview**：实现了 Agent 管理器页面与相关的单元测试。
  English: Implemented agent manager webview and associated unit tests.
- **[AI] 完善 AI 助手集成**：整合了 AI 助手与对话面板、工具注册表和工作流管理。
  English: Implemented AI Assistant integration with chat panel, tool registry, and workflow management.
- **[AI] 实现外部工具处理器与指令预检**：支持外部工具调用、命令预检验证以及更完善的本地化支持。
  English: Implemented external tool handler, command preflight validation, and localization support.
- **[AI] 实现 Agent 运行器与断点恢复**：实现带检查点和 Token 预估的 Agent 运行器。
  English: Implemented agent runner module with checkpointing and token estimation.
- **[AI] 实现 AI 自动审查机制**：引入自动安全策略审查，防止 Agent 越权或执行高风险命令。
  English: Implemented AI auto-reviewer for safe, policy-driven authorization of agent tool actions.
- **[功能] 支持游戏 data 序列化与配置**：实现了游戏数据序列化工具，并初始化项目配置。
  English: Implemented game data serialization utilities and initialize project configuration.
- **[AI] 补充 AI 对话基础架构与 PDX 语法**：增加了 AI 聊天 UI 组件、设置管理与 Paradox 语法高亮支持。
  English: Added AI chat infrastructure including UI components, settings management, and Paradox grammar support.
- **[AI] 实现事件驱动的运行状态追踪**：引入事件驱动的 Agent 运行 reducers，支持细粒度追踪运行状态、工具调用和子 Agent 拓扑关系。
  English: Implemented event-driven agent run reducers and infrastructure for tracking state, tools, and sub-agent topologies.

### 依赖与配置 / Dependencies & Configuration
- **[配置] 更新子模块配置**：更新了 `cwtools-stellaris-config` 子模块至最新版本。
  English: Updated `cwtools-stellaris-config` submodule.

## [2.8.17] - 2026-07-12

### 功能与优化 / Features & Optimizations
- **[优化] 优化AI审批边界**：优化了 AI 在执行任务时的自动审批与权限判定边界，降低了对低风险工具和常用查询命令的误拦截，同时细化并收紧了核心高危及敏感操作的安全校验。
  English: [Optimization] Optimized AI approval boundaries and policy enforcement, reducing false blocks on low-risk tools and common query commands while refining security verification for critical sensitive operations.

## [2.8.16] - 2026-07-11

### 功能与优化 / Features & Optimizations
- **[优化] 提升了Agent的项目理解能力，建议使用/init**
  English: [Optimization] Improved Agent's project understanding, recommend using /init.

## [2.8.15] - 2026-07-11

### 功能与优化 / Features & Optimizations
- **[优化] 优化Agent运行**
  English: [Optimization] Optimize agent execution.

## [2.8.14] - 2026-07-09

### 功能与优化 / Features & Optimizations
- **[优化] 支持Opencode Go套餐**
  English: [Optimization] Support Opencode Go package.

## [2.8.13] - 2026-07-09

### 修复 / Fixes
- **[修复] 修复Meshscale的应用问题**
  English: [Fix] Fix application issues of Meshscale.

## [2.8.12] - 2026-07-08

### 功能与优化 / Features & Optimizations
- **[功能] 新增注释翻译预览命令**：新增 `cwtools.ai.previewSelectionTranslation` 命令，支持在右键菜单或编辑器标题栏中对选中的注释文本快速进行翻译预览，而无需直接修改/覆盖原文件。
  English: Added `cwtools.ai.previewSelectionTranslation` command to preview translation of the selected text in a hover/preview pane from the context menu or editor title bar, without directly overwriting files.

## [2.8.11] - 2026-07-07

### 改善用户体验 / Improve User Experience
- **[优化] 改善用户体验**
  English: Improve user experience.

## [2.8.10] - 2026-07-06

### 功能与优化 / Features & Optimizations
- **[优化] 动态合成辅助槽枚举扩展**：在群星游戏模式下，自动扫描 Mod 舰船区块定义的 `large_utility_slots` 等的最大数值，并动态扩展 `utility_component_slots` 的静态枚举范围，从而彻底根治由于 Mod 超大槽位数目导致的高插槽校验误报。
  English: Dynamically synthesise utility component slots: In Stellaris mode, automatically scans Mod ship section definitions for values like `large_utility_slots`, and extends the static `utility_component_slots` enum accordingly, preventing false positives from extremely large slot counts.

## [2.8.8] - 2026-07-05

### AI 规则语义与 LSP 证据 / AI Rule Semantics & LSP Evidence
- **[AI] 规则查询语义增强**：`query_rules` 现在会从 CWT 规则、`scope_changes.cwt`、`trigger_docs.log`、`scopes.cwt`、CWT 注释与 `modifiers.log` 中返回结构化 `hardFacts` 与 `semanticHints`，让 AI 区分“合法语法/作用域事实”和“文档语义提示”。
  English: `query_rules` now returns structured `hardFacts` and `semanticHints` from CWT rules, `scope_changes.cwt`, `trigger_docs.log`, `scopes.cwt`, CWT comments, and `modifiers.log`, so AI can separate legality facts from documentation hints.
- **[AI] 新增规则能力发现工具**：新增 `search_rule_capabilities`、`explain_scope`、`parse_pdx_fragment`，支持按意图、当前作用域和目标作用域查找合法 trigger/effect/scope_change；例如“舰队中遍历舰船”会优先定位到 `every_owned_ship`。
  English: Added `search_rule_capabilities`, `explain_scope`, and `parse_pdx_fragment` to discover legal trigger/effect/scope_change rules by intent and scope; for example, iterating ships from fleet scope now ranks `every_owned_ship` correctly.
- **[AI] 静态知识优先级修正**：静态知识库现在只作为背景指导；当它与 `query_rules.hardFacts`、LSP completion/diagnostics 或当前规则库证据冲突时，AI 应优先采用本地可验证规则证据。
  English: Static knowledge is now explicitly background guidance; when it conflicts with `query_rules.hardFacts`, LSP completion/diagnostics, or current rule evidence, AI should prefer verified local evidence.
- **[MCP] 多游戏规则源对齐**：MCP 与内置 AI 工具现在会优先读取当前游戏的规则目录，并支持显式规则目录、项目 profile、当前 game 的 `.cwtools`/release/submodule 规则源，避免非 Stellaris 项目误用 Stellaris fallback。
  English: MCP and built-in AI tools now prefer the active game's rules source, including explicit rules folders, project profiles, and current-game `.cwtools`/release/submodule rules, preventing non-Stellaris projects from accidentally using Stellaris fallback rules.
- **[修复] 规则源为空时不再误判作用域非法**：当没有加载到 `scopes.cwt` 或 CWT 规则文件时，`explain_scope`、`query_rules`、`search_rule_capabilities` 会返回明确的规则源缺失提示，而不是声称 `Fleet` 等作用域不存在。
  English: When no `scopes.cwt` or CWT rule files are loaded, `explain_scope`, `query_rules`, and `search_rule_capabilities` now report an empty rules source instead of claiming scopes such as `Fleet` are invalid.
- **[修复] 规则获取只使用主扩展来源**：AI/MCP 规则与缓存发现现在只读取 `ForeverSkywalker.foreverskywalker-stellaris-cwtools`，不再从旧的 `eddy-stellaris-cwt`、`tboby.cwtools-vscode` 或 `cwtools.cwtools-vscode` 目录获取过期规则。
  English: AI/MCP rule and cache discovery now uses only `ForeverSkywalker.foreverskywalker-stellaris-cwtools`, avoiding stale rules from legacy `eddy-stellaris-cwt`, `tboby.cwtools-vscode`, or `cwtools.cwtools-vscode` directories.

## [2.8.5] - 2026-07-03

### 功能与修复 / Features & Fixes
- **[功能] 新增默认主题**。
  English: [Feature] Added a new default theme.
- **[修复] 修复了 inline 的验证顺序**。
  English: [Fix] Fixed validation order for inline elements.

## [2.8.3] - 2026-07-02

### 修复 / Fixes
- **[修复] 修复 AI 卡片的错误**。
  English: [Fix] Fixed errors with AI cards.

## [2.8.2] - 2026-07-02

### 优化与更新 / Optimization & Updates
- **[修复] `@` 变量补全作用域与退格重拉问题**：改为服务端逐键前缀过滤；候选严格区分全局（`common/scripted_variables/`）与当前文件局部变量；支持退格删除自动重拉补全列表。
  English: Fixed `@` variable completion scope & backspacing issues: Implemented per-keystroke server-side filtering; restricted candidates to globals (`common/scripted_variables/`) and current file's locals; auto-trigger completion on backspace.
- **[优化] 减少编辑正文时的类型索引重建**：仅在编辑/增删顶层定义时触发索引刷新，普通正文编辑连续打字不再触发缓存清空。
  English: Avoid redundant type index rebuilds while typing: Skips the incremental refresh pipeline for body-only edits; saves or definition updates still refresh immediately.
- **[功能] 支持脚本与 inline_script 参数值的智能补全**：调用参数时自动根据定义中的使用位置代理补全其合法取值；`=` 加入补全触发字符、`= ` 后输空格自动拉起列表，无需 Ctrl+Space。
  English: Smart value completion for scripted/inline_script parameters: Proxies parameter values to their definition usage context to provide valid candidates; `=` is now a trigger character and typing the space after `=` pulls the list up automatically, no Ctrl+Space needed.
- **[优化] 加快补全弹出速度并缩短保存写锁**：缓存类型片段补全的 snippet 主体；增量保存首轮更新降级为浅层更新。
  English: Faster completion popup and shorter save locks: Cached snippet bodies for clause completions; optimized incremental save updates to be shallow initially.
- **[修复] 连续编辑后补全列表卡顿数秒的问题**：使用弱表缓存复用补全列表；预热本地化映射并把重算和深度校验移出写锁。
  English: 1s+ completion stall after continuous edits: Reused completion lists via weak-table caches; moved localisation pre-warming and deep validation off the write lock.
- **[优化] 避免全量类型刷新阻塞补全与悬停**：在读锁下重建 Lookup 克隆体并在写锁中快速交换引用，使刷新期间相关服务依然可用。
  English: Avoid blocking completions during full type refreshes: Rebuilt lookup indices under a read lock and performed reference swaps under the write lock to keep completion/hover responsive.
- **[优化] 降低连续保存时的补全延迟**：按引用缓存并复用变量和规则结构；对补全列表与校验倒排表进行惰性构建。
  English: Lower completion latency on frequent saves: Reused cached variable and rule structures; lazily built completion lists and validation maps.
- **[优化] 懒加载并自动回收工作区符号文件监视器**：减少保存时主机的多余唤醒。
  English: Lazily create and reclaim the workspace symbol file watcher to reduce redundant extension-host wakeups on save.
- **[优化] 提升参数解析器性能并降低内存占用**。
  English: Improved parameter parser performance and optimized memory usage.



## [2.8.1] - 2026-07-01

### 修复 / Fixes
- **[修复] 优化语言服务启动条件**：仅在检测到 Paradox 游戏或 Mod 项目证据时启动，其余工作区延迟至打开相关文件或手动引导时加载。
  English: [Fix] Optimize language server startup conditions: Starts only in workspaces with Paradox/mod evidence; defers loading for other workspaces until a game file is opened or manually triggered.
- **[修复] 限制安装配置页自动弹出**：整机仅在 Paradox 工作区自动打开一次，依然支持手动命令打开。
  English: [Fix] Restrict auto-popup of setup page: Opens automatically only once per machine in Paradox workspaces; manual open remains available.

  

## [2.7.9] - 2026-07-01

### 解析器更新 / Parser Updates
- **[解析器] 支持了 inline_scipt 路径上的表达式识别**
  English: Supported parser functionality for inline_scipt expressions on the path.

## [2.7.8] - 2026-07-01

### 解析器更新 / Parser Updates
- **[解析器] 支持了EU5和VIC3的解析器功能**
  English: Supported parser functionality for EU5 and VIC3.

### Local VS Code Tooling / 本地 VS Code 工具
- **[CSV]** Added Paradox CSV language support, row/column edit commands, diagnostics, and quick fixes for malformed row widths.
  中文：新增 Paradox CSV 语言支持、行列编辑命令、诊断，以及行列数异常的快速修复。
- **[Navigation]** Added related localisation, definition, and image lookup commands backed by the workspace index/local files.
  中文：新增关联本地化、定义与图片跳转命令，基于工作区索引和本地文件实现。
- **[Rules]** Added rules source management for remote rules, a user-specified local rules folder, and bundled fallback rules. Remote rules can use a custom Git URL; manual mode reads only the selected local folder; bundled fallback is used only when remote update fails and the cache is older than the bundled rules.
  中文：新增规则来源管理：远程规则、用户指定的本地规则目录、内置备用规则。远程规则支持自定义 Git 链接；manual 模式只读取选定的本地目录；内置备用仅在远程更新失败且缓存落后于内置规则时使用。
- **[Assets & AI]** Added local image conversion helpers, local path/Steam helpers, AI localisation translate/polish commands, and a VS Code-native inspection overview. Stellaris validation rules remain sourced from this project's own local CWTools rules.
  中文：新增本地图片转换、本地路径/Steam 辅助入口、AI 本地化翻译/润色命令，以及 VS Code 原生检查概览；Stellaris 校验规则仍以本项目自己的本地 CWTools 规则为准。
- **[UX]** Added setup-page and editor-title entry buttons for rules, local paths, inspection overview, image conversion/editing, and selected localisation AI actions.
  中文：为规则、本地路径、检查概览、图片转换/编辑，以及选中本地化文本的 AI 操作补充安装页与编辑器标题栏入口按钮。

## [2.7.7] - 2026-06-30

### MCP
- **[MCP] 严格且动态的工作区匹配 (Strict dynamic workspace matching)**：桥接模式现在会从 MCP roots、会话环境变量或 cwd 动态发现客户端工作区，并要求它与扩展宿主 bridge 暴露的 `workspaceRoot` 一致；不一致时返回 `bridge_unavailable`，避免误用另一个项目的诊断、索引和定义。`--workspace` 仅作为无法暴露按项目 root 的客户端的可选覆盖项。
  English: Bridge mode now discovers the client workspace dynamically from MCP roots, session environment variables, or cwd, and requires it to match the extension bridge `workspaceRoot`; mismatches return `bridge_unavailable` to avoid answering from another project. `--workspace` is only an optional override for clients that cannot expose a per-project root.

## [2.7.6] - 2026-06-30

### MCP
- **[MCP] 扩展宿主桥接模式 (Extension-host bridge mode)**：`cwtools-mcp` 现在默认采用轻量级代理模式，通过 `globalStorage/mcp/bridge-manifest.json` 连接到当前活跃的、与 VS Code 兼容的扩展宿主，复用 IDE 语言客户端和“问题”面板诊断信息（Problems diagnostics），从而避免启动第二个 CWTools 服务端（CWTools Server）。传统的自托管 LSP 模式仍可通过 `--standalone` 参数使用。
  English: `cwtools-mcp` now defaults to a lightweight proxy that connects to the active VS Code-compatible extension host through `globalStorage/mcp/bridge-manifest.json`, reusing the IDE language client and Problems diagnostics instead of starting a second CWTools Server. Legacy self-hosted LSP mode is still available with `--standalone`.
- **[文档 / Docs]** `packages/cwtools-mcp/README.md` 现在已支持双语，并包含了 Codex、Claude Code 和 Antigravity 的配置示例。
  English: `packages/cwtools-mcp/README.md` is now bilingual and includes setup examples for Codex, Claude Code, and Antigravity.

## [2.7.5] - 2026-06-30

### ⚙️ 框架升级
- **[迁移] 迁移至NET10**。

## [2.7.4] - 2026-06-30

### 📦 粒子编辑器优化
- **[粒子编辑器] 重力模拟微调**：对粒子编辑器的重力模拟进行了微调。

## [2.7.3] - 2026-06-29

### Marketplace identity
- **[Publish]** Changed the Marketplace extension name to `foreverskywalker-stellaris-cwtools` and added first-run globalStorage migration from legacy IDs (`foreverskywalker.eddy-stellaris-cwt`, `eddy.eddy-stellaris-cwt`).

### 📦 本地化更新
- **[本地化] 中英文本地化支持**：添加了项目主要文档（README.md、CONTRIBUTING.md、ARCHITECTURE.md）的英文版本。

## [2.7.0] - 2026-06-28

### 📦 功能更新
- **[功能] 粒子编辑器**：近似蠢驴粒子编辑器实现效果。

## [2.6.7] - 2026-06-26

### 📦 版本更新与打包
- **[Fix]**: 修复安装更新异常。
- **[功能] Stellaris 粒子特效预览与编辑器**：新增 `cwtools.previewParticle` 命令，可打开 `particle={...}` `.asset` 文件进行 Three.js 实时近似模拟、曲线编辑、子系统/力/属性编辑、贴图预览与写回；Vanilla 文件编辑时会先引导另存为 mod 副本。

## [2.6.6] - 2026-06-26

### Update Fixes
- **[Fix]**: 修复安装更新异常。

### 🛠️ 验证提示
- **[验证] 收紧 Stellaris `scripted_action` 字段顺序检查**：`user_scope` 必须是第一项，`scope` 必须是第二项，并提供中英文诊断提示。

### 📦 功能更新
- **[功能] 支持了修正和node key 的内联文本显示**
- **[功能] 内置 DDS/TGA 贴图预览**：双击 `.dds` / `.tga` 文件可直接在 VS Code 内查看，支持滚轮缩放、黑/白/灰背景切换，`.gfx` 中的贴图路径 Ctrl+Click 也会打开预览。

## [2.6.5] - 2026-06-25

### 🛠️ 验证提示
- **[验证] 收紧 Stellaris `scripted_action` 字段顺序检查**：`user_scope` 必须是第一项，`scope` 必须是第二项，并提供中英文诊断提示。

### 📦 功能更新
- **[功能] 支持了修正和node key 的内联文本显示**
- **[功能] 内置 DDS/TGA 贴图预览**：双击 `.dds` / `.tga` 文件可直接在 VS Code 内查看，支持滚轮缩放、黑/白/灰背景切换，`.gfx` 中的贴图路径 Ctrl+Click 也会打开预览。

## [2.6.4] - 2026-06-23

### 📦 错误修复
- **[修复] 修复了HOI4的本地化载入**

## [2.6.3] - 2026-06-22

### 📦 优化上下文压缩
- **[优化] 优化上下文压缩**

## [2.6.2] - 2026-06-21

### 📦 支持中文路径与中文 Key
- **[优化] 支持中文路径，中文 key**

## [2.6.1] - 2026-06-21

### 📦 版本更新与打包
- **[版本] 升级版本号至 2.6.1**：日常维护与打包

## [2.6.0] - 2026-06-20

### 📦 版本更新与打包
- **[版本] 升级版本号至 2.6.0**：优化升级了模型预览和编辑体验

## [2.5.9] - 2026-06-19

### 📦 版本更新与打包
- **[版本] 升级版本号至 2.5.9**：优化验证功能

## [2.5.8] - 2026-06-18

### 📦 版本更新与打包
- **[版本] 升级版本号至 2.5.8**：冲突检测

## [2.5.7] - 2026-06-18

### 📦 版本更新与打包
- **[版本] 升级版本号至 2.5.7**：优化了 `on_action` 的报错提示

## [2.5.6] - 2026-06-17

### 📦 版本更新与打包
- **[版本] 升级版本号至 2.5.6**：降低了部分情况下参数警告的严重性。

## [2.5.5] - 2026-06-16

### ⚡ events 等脚本目录补全性能优化
- **[优化] 解决采纳/退格时补全无法连续弹出的卡顿问题**：通过将语义 Token 的“延迟性”计算优化推广到所有类型定义的脚本路径（如 `/events/`、`/common/` 等）。在打字和补全激活期间，语义 Token 不再被频繁清空重算，而是由 VS Code 自行平移缓存，从而消除了主线程 CPU 锁竞争与 150ms 读锁超时降级的问题。

## [2.5.4] - 2026-06-16

### 🐞 MCP 规则源修复
- **[修复] `--rules` 自定义规则现在真正生效**：此前 `--rules` 只写入被忽略的 initOption，而 `rules_version: manual` 下 server 实际只读 `rules_folder`（之前硬编码为 globalStorage 公开规则），导致自定义规则被旧公开规则覆盖。现统一解析一次规则路径并同时用于 `bundledRulesPath` 与 `rules_folder`，优先级 `--rules` > 已装插件解压 > dev 目录 > 打包 zip。实测空规则目录→0 类型、真实目录→全类型，证明 `--rules` 为唯一规则源。

## [2.5.2] - 2026-06-14

### 🔌 MCP 易用性与覆盖
- **[功能] Server 自描述指令**：MCP 在连接时下发工作流 `instructions`，引导 Agent 在 Paradox/群星项目中优先用工具验证 ID、查语法、查诊断，而非凭记忆。
- **[功能] 规则源可选**：新增 `--rules <dir|zip>` 显式指定 CWT 规则（zip 自动解压）；优先级 `--rules` > 已装插件解压 > dev 目录 > 打包 zip。
- **[功能] 版本无关稳定路径**：插件激活时把 MCP 同步到 `globalStorage/mcp/cwtools-mcp.cjs`，外部 Agent 指向该稳定路径即自动跟随插件更新，无需随版本号改配置。

## [2.5.1] - 2026-06-14

### 🔌 通用 MCP 服务（随插件分发）
- **[功能] MCP 打包进插件**：`bin/mcp/cwtools-mcp.cjs` 单文件自包含，供 Codex / Claude Code 等外部 Agent 调用，自动探测已安装插件的 LSP server、解压规则与 globalStorage 原版缓存。
- **[功能] 全项目诊断**：新增 `cwtools.ai.getAllDiagnostics` LSP 命令，MCP 的 `get_diagnostics`（不带文件）现返回全工作区真实诊断，而非仅 freshness。
- **[功能] 深层语义工具**：MCP 暴露 `query_scripted_effects`/`query_scripted_triggers`/`query_enums`/`query_static_modifiers`/`query_variables`/`get_entity_info`。
- **[安全] 纯只读面**：MCP 不再暴露写工具，文件写入交由宿主 Agent 环境；非白名单工具一律拒绝。
- **[修复] `getCompletionContext` 只读分类**：补入 `LanguageServer.fs` 的 `isReadCmd`，避免只读补全查询被当成写命令做锁路由。

## [2.5.0] - 2026-06-13
> 本条目汇总自 2.2.3 以来的主要能力演进（按主题归并，非逐提交流水）。

### ⚡ 自定义 scripted 类型增量刷新（本版核心）
- **[功能] 保存即时生效**：编辑并保存 `common/scripted_triggers/`、`common/scripted_effects/`、`common/script_values/` 下的定义文件时，不再触发整库全量 `RefreshCaches`，而是仅增量重建受影响的类型索引并复用同一构造逻辑重建补全/校验/Info 三服务，使自定义触发器、效果、脚本值在其它文件中**保存后近乎瞬时**可补全、可跨文件校验，告别"必须重载项目"。
- **[功能] 删除只更新关联**：删除上述定义文件时按来源文件精确移除其类型条目，并借助类型引用反向索引（`TypeReferenceIndex` / `FindAllRefsByType`）只重新校验真正引用了被删定义的文件。
- **[增强] 关联调用方重校验**：增量成功后会把当前打开的其它文件排入重校验队列，覆盖"新增定义后旧的未定义诊断不清除"的场景。
- **[安全] 全量回退守卫**：增量在游戏状态写锁内执行；遇到异常、非白名单类型或连续 25 次增量后自动回退到全量刷新做校正。`inline_scripts` 等非"叶子类型"仍走全量 + 调用方重校验路径。功能由 `experimental` 开关控制。

### 🤖 AI 多 Agent 编排
- **[功能] Orchestrator 协作框架**：引入 DAG 任务图、拓扑调度、跨 Agent 共享黑板、写意图/实体注册冲突检测和审查-自动修复质量门。
- **[安全] 子 Agent 沙盒**：`enforceSubAgentSafety` 在宿主层拦截越权工具与越界写入，本地化 `.yml` 子任务自动收敛为 `loc_writer` 且只允许 `write_localisation`。
- **[功能] 可选 worktree 隔离**：支持按 Agent 创建独立 git worktree 做并行写入隔离。
- **[增强] 多 Agent 工具集**：统一为 `dispatch_agents` / `query_blackboard` / `merge_results`。

### ⚙️ Runner 执行管线
- **[功能] V2 断点恢复**：为孤儿 `tool_call` 注入合成中断回复，结构化压缩摘要前置，支持中断续跑。
- **[功能] 运行账本与回放**：每次运行落盘为 `AgentRunEvent` JSONL，配套纯函数事件投影 reducer（run 状态 / 工具时间线 / Agent 拓扑 / 缓存统计）与 recorded-tool 回放。
- **[增强] 流式与防循环**：细粒度步骤/Token 增量流式广播；doom-loop 语义检测防止重复无效循环。

### 🛡️ 权限与安全边界
- **[安全] 分层权限引擎**：`policyEngine` 以分层 profile 解析权限（当前 shadow 模式只记录不强制），仅 user/approvals 层可放宽，mode/workflow/role/task 只能收紧。
- **[功能] 自动审查与写模式梯**：只读式 `autoReviewer` 从结构化元数据审批、风险 3 与升级一律转交用户；写模式快速梯 confirm / auto / auto_review / full。
- **[安全] 命令与环境收口**：`run_command` 经 preflight 分词与风险分级，高危/升级命令必须授权；shell 环境变量 allowlist；MCP 工具经 `executeMcpTool` 单点权限收口。

### 🧰 工具系统重构
- **[增强] 模糊编辑原语**：`edit_file` 采用 10 策略递进式模糊替换；`read_file` 行号前缀可被自动剥离回退匹配。
- **[功能] 弱工具调用兼容**：`schemaFlatten` 自动展平深层 schema、`argRepair` 修复参数漂移。
- **[变更] 退役旧写工具**：`apply_patch` / `multi_replace_file_content` / `ast_mutate` 退出模型可见工具集，统一引导至 `edit_file` / `replace_lines` / `edit_pdx_block` / `write_localisation`。
- **[增强] 结构化读取**：`get_pdx_block` / `get_file_context` / `document_symbols` 优先于原始扫描，并接入 ReadTracker 读后写完整性校验。

### 🔌 多 Provider 与成本
- **[功能] Custom 四种线协议**：`customApiFormat` 支持 `openai-chat-completions` / `openai-responses` / `anthropic-messages` / `gemini-generate-content`；endpoint 按 Provider 存储并自动迁移旧全局配置。
- **[功能] 前缀缓存度量**：嗅探多厂商缓存计量字段，应用差异化打折精算省钱金额，前端以"命中/新建/穿透"三柱微图与会话仪表盘高保真呈现。
- **[增强] 作用域定价**：定价与上下文窗口支持 `providerId:model` 作用域键。

### 🧠 项目智能
- **[功能] `/init` 项目档案**：扫描工作区构建 `ProjectProfile`，生成 `CWTOOLS.md` 规则并注入系统提示词。
- **[功能] 多游戏知识与技能**：为 9 款 Paradox 游戏提供 PDXScript 知识块；`SKILL.md` 技能系统按需经 `run_skill` 加载正文；topic 级长期记忆与自动裁剪。

### 🌐 诊断中文化与服务端加固
- **[功能] 诊断增强**：`diagnosticI18n` 在 LSP middleware 中提供中文翻译 + 修复建议，诊断码 `codeDescription` 链接到 `docs/diagnostic-codes.md`，动态参数诊断可延迟预热重发。
- **[增强] 格式化与降级**：服务端实现 `.yml`/PDX 文档格式化；补全请求读锁超时回退 stale-cache 降级结果。
- **[功能] 三平台发布与 fallback 规则**：服务端三平台产物，规则缺失时从内置 `stellaris-rules.zip` 内存读取回退；`rules-sync` 提供 scan/check/update/report。
- **[修复] 脚本效果紧凑可选块误报**：`[[PARAM] … $PARAM$]` 紧凑写法中粘连在值末尾的闭合 `]`（如 `$NAME$]`）会被并入值 token，导致展开后出现 `值]` 形态的假 token，误报 CW100/CW240/CW244。现在 `applyBracketConditionals` 会正确识别并剥离这种粘连闭合，保留真实值继续参与替换与校验。
- **[修复] 本地化引号与不可见/多语言字符误报 (CW268/CW275)**：loc 值解析改为接受任意**非控制字符**(外加 TAB)替代原先总会漏块的 Unicode 白名单——希腊/西里尔/阿拉伯字母、各类符号、全角标点、零宽格式字符、emoji、以及引号后的 TAB/空白不再把值截断而误报 CW275；引号校验改为"外层必须用英文 ASCII 双引号正确开合"——内层引号(全角/半角)自由，而尾随内容、缺失闭合、完全无引号仍正确报告(CW268)。
- **[功能] 本地化全局变量引用**：支持 loc 文本中 `$@scripted_variable$` 形式引用全局 `@` 脚本变量，并按已收集的全局脚本变量集做存在性校验——已定义则通过，未定义才报告（CW225），不再一律误报为未定义本地化键。

### 🪐 可视化预览
- **[功能] 多面板预览**：实体 3D（Three.js）、`.gui` Canvas 预览与拖拽编辑、星系/行星、事件链图、科技依赖图。

## [2.2.3] - 2026-05-26
### 🛠️ 启动机制加固与预备回退机制增强
- **[功能] 启动状态主动自检**：
  - 在插件激活阶段引入完整的语言服务及 LSP 自检机制，能主动验证宿主和沙盒依赖的完整性，极大提升了黑屏或卡死状态下的容错度。
- **[功能] 预置规则回退守卫 (Built-in Fallback Rules)**：
  - 新增内置 Fallback 降级解析规则。当项目缺少完整的游戏解析环境（如未初始化项目 profile 或工作区缺少 CWT 配置规则集）时，自动触发高安全性的内置语义级语法和断言回退，保障基础语言解析能力的连续性。

## [2.2.2] - 2026-05-24
### 🛠️ 服务端三平台发布加固与 vanillaCompare 重塑
- **[功能] 原版文件 Git 风格物理对比强化**：
  - 重塑 `vanillaCompare.ts` 的核心物理对比机制。对存在原版副本的文件，全面引入 Git 风格的物理文件直达比对，彻底解决了长文本与复杂结构直接做块比对解析报错的历史问题。
  - 为无原版副本的纯新增自定义文件保留了安全的 AST 块级级联对比回退机制，确保插件逻辑无盲区。

## [2.2.1] - 2026-05-22
### ⚡ 原版比对迁移性能突破与 QuickPick 交互打磨
- **[功能] 一键批量/选择性还原原版 (`migrateChangedFromVanilla`)**：
  - 在文件级 Diff 或普通编辑界面的标题栏右上角增设绿色对齐勾号按钮。一键自动搜集并比对当前文件所有与原版存在不一致的匹配代码块。
  - 引入 VS Code 交互式 `QuickPick` （`canPickMany`）多选面板，默认**全选**（按 Enter 即可一键完成批量还原），亦支持按需局部挑选块，兼顾效率与细粒度控制。
  - **安全防呆网**：当一次性还原的代码块 $\ge 10$ 个时，会强制弹出模态确认弹窗，严防误读写覆盖大片逻辑。
  - **极速零顿挫**：底层采用 WorkspaceEdit 合并全部变更并在写入前将目标块行号进行**降序（倒序）重排**。保证无论还原多少个块，VS Code 内部都仅重算**一次**全量 Diff，从物理层根治了 VS Code 内置 Diff 编辑器“每点一下卡一下”的卡顿顽疾。
- **[功能] 块级右键定点迁移 (`migrateBlockFromVanilla`)**：
  - 将命令挂载至编辑器右键上下文菜单。允许用户在光标所在代码块内右键一键将其精准变更为原版。
  - 移除了不可达的冗余空校验，引入 TypeScript 的非空断言（`!`）收敛参数类型，实现极致清爽的代码架构。

## [2.2.0] - 2026-05-21
### 🛡️ 安全沙盒机制升级与本地化模式效率重构
- **[安全] Orchestrator 子代理沙盒强效加固**：重构了子代理安全沙盒模型 `subAgentSandbox.ts`，将敏感特权工具 `'run_command'` 正式加入全局工具黑名单，直接物理阻断子代理未经提权直接在终端执行任意脚本的行为。如遇到文件修改需求强制引导其使用带有脏检测的并发写队列结构，或上报 `BLOCKED_FOR_ORCHESTRATOR` 由父级统筹器提权，显著增强了多 Agent 协同任务执行时的系统级环境防护能力。
- **[特权] 本地化与翻译代理模式特权修复**：在工具注册表 `registry.ts` 的本地化运行模式（`LOC_MODES`，包含 `loc_writer` / `loc_translator`）所授权调用的工具集中，显式增设了 `'write_file'` 的运行许可。彻底突破了此前翻译代理只能使用局部逐条 `write_localisation` 覆盖的低效局限，支持其在沙盒限定目录的写约束保障下，对大型本地化翻译文件进行更高效的整块落盘重构与直接生成。
- **[交互] AI 搜索去重调优与时间轴防重纠偏**：
  - **LSP 搜索级联优化**：重塑了 `lspTools.ts` 级联多层搜索算法，增加了零索引跳转精确校准器 `normalizeSearchLine` 并合并了单文件结果去重上限，在保障不同版本 VS Code API 结果高度对齐的前提下，大幅削减了多源级联检索时的冗余 Token 损耗。
  - **分栏与下钻滑入物理阻断**：精修了 `.subagent-fullscreen-view` 在双 Agent 极速分栏滑入时的视觉和手势交互体验，添加了 `overscroll-behavior: contain` 覆盖以在并排模式下彻底阻断背景滚动串透；重构时间轴加载函数 `loadTopic`，过滤丢弃了无用或已处理的异步任务恢复快照，彻底消除了由卡片叠加引发的伪误报。

## [2.1.26] - 2026-05-20
### 🌐 AI 设置本地化与 VSIX 构建链优化
- **[本地化] AI 提供商设置汉化适配**：将 `package.json` 中的新增 AI 服务提供商（谷歌 Gemini、小米 MiMo、MiniMax 额度套餐、OpenCode 等）描述从硬编码文本拆分迁移至 `package.nls.zh.json`，确保 VS Code 配置页面在多语言环境下获得一致的 premium 显示体验。
- **[修复] VSIX 打包构建链加固**：针对部分 Node.js 执行环境下 vsce 在打包阶段可能出现的 ESM 模块引导加载死锁错误，对构建命令进行了分步执行隔离，大幅提升了打包流水线和自动化发布的稳定性。

## [2.1.25] - 2026-05-19
### 🎨 UI 与机制体验优化
- **[界面] 探索过程 UI**：优化了 Agent 执行界面的“探索过程”样式，调整了 CSS 细节与中文本地化。
- **[机制] Diff Summary**：为多文件变更摘要（`diffSummary`）补充了唯一的 `summaryId` 标识，便于后端追踪溯源。
- **[提示词] 内置指令优化**：更新了 `PromptBuilder` 中有关工具调用的约束细则。

## [2.1.24] - 2026-05-18
### 🎨 UI 交互与模型设置调整
- **[界面] 对话框交互**：进一步调整了 ChatPanel 界面的输入框布局与模型快捷选择器的事件机制。
- **[优化] Artifact 控制台模型支持**：增加了对更多后端 AI 模型配置参数集的读取与隔离。

## [2.1.23] - 2026-05-17
### 🛠️ 诊断验证机制加固
- **[优化] 局部文件诊断状态清空**：在修复 LSP 错误时，引入了深层验证缓存强制清除和空诊断补发机制，彻底解决了“修改代码后问题面板仍然残留旧错误”的顽疾。
- **[修复] 新鲜度检测一致性**：对后台服务端相关的缓存结构清空进行了进一步的隔离与加固，保障了多文件并发写入时的准确性。

## [2.1.22] - 2026-05-16
### 🤖 代理模式优化
- **[增强]** 增加了泛用模式，替代问答模式

## [2.1.21] - 2026-05-16
### 🤖 AI Agent 资源校验与协作体验修复
- **[功能] Sprite 资源候选查找**：质量门检测现在会针对 `Expected value of type sprite` 等图片引用错误检索项目与原版 `.gfx` 精灵图定义，并要求 Agent 使用真实候选项完成修复，避免凭空编造 sprite 名称。
- **[功能] Sound 资源候选查找**：新增对 `show_sound`、`sound` 等音效引用的 `.asset` 候选检索能力，AI 修复阶段会先定位可用声音资源再写入脚本。
- **[增强] GUI 专家资源约束**：GUI 子 Agent 现在同样会按 GFX sprite 候选进行资源调用，降低界面文件修复时的贴图引用错误。
- **[优化] 全局任务 Walkthrough**：任务完成后的 walkthrough 报告改为总结本轮用户请求的完整任务，而不再只描述最后一次局部修复。
- **[修复] Artifact 计划/验证筛选**：Artifact 抽屉中的“计划”和“验证”入口恢复可点击筛选，并支持无文件预览卡片展示。

## [2.1.20] - 2026-05-15
### 🌌 星系预览可视化大更
- **[功能] 动态星球类别支持**：现已支持实时解析并引入自定义 Mod 中的动态星球类别（Planet Classes），并在预览面板中正确渲染适配图标和模型预留口。
- **[优化] 分组与智能右键菜单**：星系预览右键菜单及搜索框新增了智能分组逻辑（如：恒星、宜居星球、环世界等），大幅提升了寻找和放置特定天体时的操作体验。
- **[底层] 预加载框架搭建**：为即将到来的 3D 贴图材质与自定义肖像打下基础，在底层渲染管线中添加了图像与材质智能缓存调度（Cache Queue）。

## [2.1.19] - 2026-05-14
### 🤖 AI Agent 架构与工具链重构
- **[重构] 统一文件修改工具**：全面弃用并移除了过时的 `edit_file`、`multiedit` 和 `replace_lines` 工具，统一整合为 `multi_replace_file_content`。这大幅提升了 AI 在处理多块代码编辑时的原子性、稳定性和执行效率，避免了中间状态错误。
- **[功能] 文件级上下文引用支持**：聊天面板及附带上下文机制（Context References）现已正式支持全文件引用（`FileContext`）。用户现在可以将完整文件直接作为上下文附带给大模型，而不再局限于局部代码片段。

## [2.1.18] - 2026-05-14
### ✨ InlayHints 增强与数学表达式求值
- **[功能] 嵌套本地化解析**：增强了悬浮提示与内联提示（InlayHints）功能，现在能够递归解析并显示嵌套的本地化引用（如 `$SOME_KEY$`）。
- **[功能] 脚本变量数学运算求值**：现在内联提示能够直接计算并显示 `@[]` 结构体中的数学运算结果（例如 `@[@base_value * 2]`），极大提升了编写复杂修饰符时的体验。
- **[优化] 提示位置修正**：修复了在行尾有空格或换行时内联提示位置偏移的问题，现在提示会精准贴合在变量或词条的末尾。

## [2.1.17] - 2026-05-14
### ⚡ F# 服务端性能极速优化
- **[性能] 极致消除 GC 压力与内存分配爆炸**：对 F# 后端服务进行了深层改造，通过在 `Program.fs` 中实现原生的 `cachedLocMap` 静态缓存并在悬浮提示(Hover)与内联提示(InlayHints)功能中共享引用，彻底消除了此前每次 LSP 交互时重新实例化数万条本地化词条所导致的高频垃圾回收(GC)卡顿，带来丝滑顺畅的大型 Mod 编写体验。
- **[核心] 更新子模块依赖**：同步升级了底层 CWTools 解析器核心子模块引擎代码。

## [2.1.16] - 2026-05-13
### 🧱 架构重构与稳定性增强
- **[系统] 统一多模型 AI 编排**：完全重构了 `aiService.ts` 与 `orchestrator.ts`，实现了支持多供应商（如 OpenAI, Anthropic, Gemini, DeepSeek 等）底层模型的统一聊天集成。
- **[机制] 增强并行任务稳定性**：增加了针对超大型工程文件的 `MAX_CONTEXT_LENGTH` (50,000 字符) 强截断保护以及 15 分钟级的绝对沙盒超时终结器。

## [2.1.15] - 2026-05-13
### ⚡ 性能优化与网络中断完善
- **[性能] 优化模糊匹配算法性能**：为 `replacerSuite` 中的模糊匹配和替换算法加入了迭代次数上限与快速剪枝策略，有效防止在编辑超大文件（数万行）时导致 Extension Host 死锁卡顿。
- **[系统] 完善外部工具中断链路**：将 `abortSignal` 底层打断机制进一步集成覆盖到所有的外围 Web 搜索工具中（`web_fetch`、`search_web`），确保统筹器发出取消指令时网络资源能够被立刻释放。
- **[机制] 进一步收紧子代权限**：在 Orchestrator 的子代理排除名单中追加了 `codesearch` 工具，确保大规模的本地代码图谱搜索只由核心主控代理完成，降低子代理的推理干扰。

## [2.1.14] - 2026-05-13
### ⚙️ 子代代理 (Sub-Agent) 行为修正与取消机制修复
- **[机制] 禁用子代理网络检索工具**：在 Orchestrator 派发子任务时，通过新增的 `excludeTools` 配置强行移除了 `web_fetch` 和 `search_web` 权限。这彻底切断了子 Agent 在遇到不确定问题时陷入无意义的网络搜索“死亡循环”的可能；如需外部网络资料，现在强制要求主控代理在派发前完成搜索并通过上下文注入。
- **[修复] 彻底修复子代任务无法强制终止的漏洞**：修复了底层模型请求丢失 `abortSignal` 传递的致命 Bug。现在，当用户点击中断或父级统筹器因为超时/错误强制剥夺子节点的执行权时，请求中断信号将直接穿透并终结底层的流式 HTTP 链路，杜绝了 UI 上显示已取消但后台仍在疯狂拉取 Token 扣费的现象。

## [2.1.13] - 2026-05-13
### 🌐 网络请求安全熔断机制升级
- **[系统] 修复 Web 检索导致的事件循环冻结**：为 `web_fetch` 与 `search_web` 工具添加了强制性的响应体积上限防御。在处理超大（如数MB）且缺乏分块的纯文本或异常网页时，原有的 HTML 正则清洗管道会导致 Node.js 主线程事件循环进入长达数十秒的死锁（连超时熔断器都无法触发），现已在执行清洗前强行截断超限内容以保护 Extension Host 的稳定性。

## [2.1.12] - 2026-05-13
### ✨ 语言服务新特性与清理
- **[特性] Semantic Token 支持**：实现了基于 LSP 的高级语义词元提供程序 (Semantic Token Provider)，全面提升了编辑器中各类脚本关键字、变量名与自定义类型的高亮准确度与渲染层级。
- **[系统] 强化 LSP 日志监控**：增强了 F# 服务端核心组件 (`Program.fs`) 的底层诊断日志输出，为今后的通讯链路调试提供更详尽的上下文支持。
- **[维护] 移除诊断文件遗留**：移除了开发阶段残存的 `MemDiag.txt` 与相关任务清单，保持项目根目录的整洁。

## [2.1.11] - 2026-05-13
### 🌐 网络调度防护与检索规范
- **[稳定性] 网络请求超时熔断机制**：为所有的外部 Web 检索工具（`web_fetch`、`search_web`、`codesearch`）增加了硬性的底层 15 秒超时熔断器（AbortController）。彻底解决了当外部网络环境不佳或搜索引擎 API 响应阻塞时，导致整个 Agent 执行主线程被无限期挂起（Hang）的致命死锁问题。
- **[规范] 抑制大模型的外网搜索冲动**：针对部分 LLM 遇到未知代码时不优先查阅本地 CWTools AST 规则，反而试图“走捷径”直接去外网搜索的偷懒行为，在 System Prompt 层级增加了严厉的禁用警告，强制要求 Agent 将本地代码上下文与缓存引擎验证作为依赖分析的绝对第一顺位。

## [2.1.10] - 2026-05-12
### ✨ AST 编辑器与上下文截断升级
- **[新工具] 结构化区块编辑 (Edit PDX Block)**：为 Agent 引入了原生的 `edit_pdx_block` 结构化编辑工具。AI 现在可以直接利用 CWTools 提供的 AST（抽象语法树）精准替换指定的脚本块，彻底摆脱了 `edit_file` 和 `multi_edit_file` 工具频繁因为“多重匹配或字符串上下文不完全对齐”而修改失败的顽疾。
- **[防护] 激进的文件截断警告**：针对大模型喜欢滥用 `read_file` 一次性读取整份几千行代码的低效行为，大幅降低了单次读取行数阈值（YAML 等文件降至 50 行），并在截断信息中加入了强烈的防御性警告（🛑 STOP!），硬性引导 AI 转向使用 `grep` 或 `get_pdx_block` 工具进行精准检索。
- **[体验] 符号未定义自助纠错提示**：当 AI 尝试使用 `query_definition` 查找一个不存在的符号时，系统不再仅仅抛出找不到的错误，而是会将当前文件内真实存在的有效 AST 符号层级树（扁平化前 30 个）直接附在报错信息里，极大提升了 AI 自我修正拼写错误的效率。
- **[系统] 精简 Token 消耗**：全量修剪了 System Prompt 工具定义中的冗长解释说明，在不影响 AI 理解功能的前提下，显著压缩了调度器的固定 Token 占用。

## [2.1.9] - 2026-05-12
### ⚙️ 编排引擎与上下文流转强化
- **[机制] 子代自动上下文注入 (Context Files)**：为 Orchestrator 的 `dispatch_agents` 下发结构引入了全新的 `contextFiles` 数组参数。现在，主控代理不再需要在 JSON 的 `prompt` 字段中硬塞超长的设计蓝图或文件内容（极易导致 JSON 截断失败），只需传入 Blackboard 引用键或目标文件路径，底层引擎会在拉起子 Agent 前自动读取并注入至该子代的上下文顶部，大幅增强了巨型架构规划向下传导的稳定性。

## [2.1.8] - 2026-05-12
### ⚙️ 核心并发引擎修复
- **[稳定性] 修复任务追踪导致的多 Agent 死锁**：将 `todo_write` 工具从文件全局锁（`PartitionedWriteQueue`）拦截列表中剥离为纯内存级只读操作，并为其触发的前端 UI 防抖渲染回调追加了严格的异常隔离沙盒。彻底解决了在 Orchestrator 调度多 Agent 并行执行时，因底层工具锁竞争而引发的进程意外挂起或死锁现象，使得多子代执行环境真正达到生产级稳定。

## [2.1.7] - 2026-05-12
### 🛡️ 代码生成质量防御强化
- **[机制] 逻辑冲突检测与质量门增强**：对底层指令构建器（`PromptBuilder`）和自动审查机制（`QualityGate`）进行了深入强化。Agent 现在不仅会被要求消灭所有的语法和 LSP 报错，还被硬性强制拦截诸如“在一个事件内同时使用 `hide_window = yes` 和 `option` 分支”等自相矛盾的**逻辑冲突**。
- **[规范] 禁止删减逻辑的作弊修复**：针对 AI 过去在修复复杂报错时偶尔会采用“直接掏空出错区块（Gutting）”或“删减逻辑分支”来换取通过验证的不良倾向，现已明确下发了严厉的约束禁令。系统强制 AI 在原有的结构骨架和代码上下文内进行定点修复，坚决保障最终生成代码的业务完整性（Structural Completeness）。

## [2.1.6] - 2026-05-12
### 🪄 对话界面交互增强
- **[交互] 悬浮向导提问卡片 (Question Wizard)**：对 Chat 面板中的交互式提问卡片（Question Cards）进行了重构。现在当 AI 一次性抛出多个连续提问或确认选项时，它们将被自动剥离出对话流并集中提取至全局屏幕悬浮层（Floating Card Queue）中，通过一种类似向导（Wizard）的序列化弹窗逐个呈现，以确保用户的注意力不被长对话历史淹没。

## [2.1.5] - 2026-05-12
### ⚙️ 稳定性与本地化修复
- **[机制] 编排器 Token 防洪与参数阻断**：针对 Orchestrator 在下发子任务时偶尔将超长文件流直接塞入 `prompt` 导致 JSON 截断失败的顽疾，在底层调度器签名中追加了强硬警告，强制其改用 `set_memory` 共享引用传递巨型数据，显著提升多 Agent 调度的存活率。
- **[界面] 补全语言本地化**：为“发送选中内容到对话面板”等新命令补齐了缺失的简体中文本地化映射。

## [2.1.4] - 2026-05-12
### ✨ 编辑器交互与搜索能力升级
- **[新功能] 快捷发送选中代码至 Chat**：新增快捷键绑定（`Ctrl+L` / `Cmd+L`），允许用户在编辑器中选中一段代码后一键将其作为上下文发送至 AI 对话面板，大幅提升交互效率。
- **[新能力] 全局 Grep 搜索工具**：为 Agent 引入了原生的 `grep` 工具支持，补全了底层正则检索能力。Agent 现可对工作区执行自由文本及正则表达式搜索。
- **[增强] 交叉引用查询 (Query References)**：重构了 `queryReferences` 引擎，优先通过 VS Code LSP 的原生工作区符号表及引用解析器（`executeReferenceProvider`）进行高速精准查找，仅在失败时平滑降级至全量文本匹配，极大地提升了重构规划与文件依赖检索的准确性。
- **[增强] 图片元数据读取**：`read_file` 的底层扩展现在能够智能识别并拦截 `.dds` 和 `.tga` 等二进制贴图，转而以 JSON 形式返回图像的基本元数据（宽、高、像素格式、Mipmap 层级），防止乱码文本污染 LLM 上下文。

## [2.1.3] - 2026-05-12
### 🤖 编排器防抖与并发上限保护
- **[机制] 并发任务防爆池**：为防止 `dispatch_agents` 一次性触发过量并发请求导致服务提供商限流甚至 API 超时崩盘，引入了硬性保护逻辑：**一次最多仅允许分派 4 个并行子任务**。超过该数量时系统会果断拦截并建议降级拆分调度策略。
- **[机制] 子代执行生命周期**：补齐了 Orchestrator 与子 Agent 运行图之间的通讯闭环。新增发送 `subtask_complete` 生命周期事件，在失败/异常终止和正常终了三种情况下准确传递至前端界面状态进行标识。
- **[界面] 隔离与状态防误导**：重构了完成态的 UI 构建逻辑，现在子代理运行结束后将保持原有的折叠视图界面而不会错误地融合至主视图，同时移除了最终历史消息中带有误导性的“动态呼吸”思考小球（`think-pulse`），更准确地反映已完成状态。

## [2.1.2] - 2026-05-12

### 🤖 编排器与代理 UI 优化
- **[优化] 黑板储存引导词修正**：为应对部分子 Agent 将超长数据（文件表、AST等）存入 `Blackboard` 后直接卡死在后续步骤的现象，在 `set_memory` 成功截断返回后添加了强制性系统提示（"You MUST now output your final text response to complete your sub-task."），督促 Agent 继续完成任务生命周期。
- **[界面] 代理日志前缀净化**：在 ChatPanel 端对提取自多并发子代的日志渲染进行了优化，自动抹除并隐藏形如 `[explorer_01] ` 的冗余前缀标识，保持对话流界面的清爽与原生感。

## [2.1.1] - 2026-05-12

### 💾 代理间数据流优化
- **[优化] 黑板内存防爆 (Blackboard Auto-Spill)**：由于大容量数据的传递极易撑爆 Prompt Token Budget，`set_memory` 工具现在会对超过 500 个字符的数据实施自动溢出保护，即自动转存到 `.cwtools-ai` 的隐藏本地文件中，而黑板上仅保留其物理路径引用（`file://...`）。
- **[优化] 黑板读取透明解包**：当其它 Agent 或流程通过 `get_memory` 抑或 `query_blackboard` 获取数据时，系统在底层会自动追踪并无缝重组位于外部文件的超长文本，同时出于安全拦截的考虑对其附加 3000 字符的软截断，保护上下文完整。

## [2.1.0] - 2026-05-12

### 🤖 多 Agent 编排器 (Orchestrator) 强化与性能优化
- **[重大特性] 编排器进度可视泳道 (Agent Lane UI)**
  - 新增了详细的编排阶段状态同步（`orchestratorProgress` 载荷），使 Chat 面板能够对并发的各个 Agent 显示清晰的运行泳道和状态（pending / running / done）。
- **[架构级重构] 并发状态线程安全隔离**
  - 全新抽象了 `AgentToolContext` 作为每个工具调用的生命周期执行上下文，避免了并发运行子 Agent 时因状态交叉（特别是 token 累计、事件通知流）导致的数据串扰。
  - 引入了强类型共享黑板结构（`Blackboard`），提供线程安全的多 Agent 信息共享与缓存存取，彻底抛弃了易产生读写冲突的旧版全局 Map 内存实现。
- **[性能与稳定性优化]**
  - 将关键调度器入口工具 `dispatch_agents` 的执行超时宽限值由先前的 30 秒暴增至 **10 分钟 (600,000ms)**，全面适配高并发长耗时的深度思考（Reasoning）子模型的挂机调度。
  - 全面清除了 `package.json` 中的泛型全游戏语言加载占位符（遗留 `activationEvents`），改用精确的文件探测绑定机制以**消除扩展的不必要冷启动时间惩罚**。
  - 为协调器追加了全局的任务清单同步回调挂钩（`onTodoUpdate`），令所有下发至子任务的分工事项均能映射回主视图的待办面板。

## [2.0.1] - 2026-05-11

### 🛠️ 预览增强与界面抛光
- **[优化]** `entityPreview.ts` 中的过滤工具按钮启用了原生纯净 CSS 悬停效果控制。
- **[优化]** 进一步重构了 `chatPanel.ts` 的部分特殊步骤标记，将日志中的系统节点渲染改为清爽的颜色加图标方案。
- **[优化]** 支持通过 `cwtools.ai.orchestrator.agentModels` 分配独立覆盖特定子 Agent 任务的推理模型。

## [2.0.0] - 2026-05-09


### 🎉 2.0 重大更新 (Major Release 2.0)
- **[重大特性] 3D 模型与动画可视化体系全面落成**
  - 完成了对游戏底层模型资产（`.asset`、`.mesh`）的深度解析与 WebGL 3D 可视化渲染。
  - 支持骨骼层级解析与**模型动画可视化**播放，提供沉浸式的实体资产预览体验。
- **[架构重构] 彻底解决中文路径与权限导致的“静默瘫痪”漏洞**
  - 弃用不稳定的扩展目录缓存机制，全面迁移 CWTools 缓存至用户专有的 `globalStorage`。
  - 根治了在中文系统用户名或非管理员权限下，因底层 Git 连环抛错导致的“加载秒完成但无任何规则校验”的恶性 Bug。
  - 增强后台的容灾与主动错误预警机制，不再对 I/O 报错进行静默吞咽。


## [1.9.9] - 2026-05-08

### ✨ 新特性 (Features)
- **[新功能] 3D 实体模型可视化预览 (3D Entity Viewer)**
  - 全新支持 Paradox `.asset` 与 `.mesh` 文件的 3D 可视化预览
  - 点击编辑器标题栏的图标即可直接在 Webview 中渲染实体（Entity）及其关联的 Mesh 模型
  - 支持多光源配置、相机漫游、拖拽旋转缩放等 3D 交互功能
  - 内置 PDX Mesh 专用解析器和 Web Worker 异步加载，确保主线程不阻塞

## [1.9.8] - 2026-05-07

### 🐛 Bug 修复与体验优化 (Bug Fixes & UX Improvements)
- **[修复] `inline_script` 深度补全与跳转导航 (Inline Script Completion & Navigation)**
  - 修复了控制流节点（如 `switch` / `if`）导致深层级（如 `trigger` / `desc`）中调用的 `inline_script` 补全类型降级到根级事件的问题。采用 "Best-of-Both" 双轨解析策略，智能应用最深层精准补全。
  - 修复了从一个 `inline_script` 内部调用另一个 `inline_script` 时上下文丢失的问题，新增级联调用栈追溯（Rule Path Chaining）支持无限嵌套深度的规则解析。
  - 修复了所有文件中 Ctrl+Click 点击 `inline_script = { script = path }` 无法跳转到对应脚本文件定义的问题。通过绕过 AST 展开后的空节点，引入文本感知回退策略重构了代码导航锚点映射。

## [1.9.7] - 2026-05-06

### 🛡️ AI 代理核心逻辑加固与安全提权 (Agent Core & Security Escalation)
- **[新特性] 终端执行沙盒提权机制 (Security Sandbox Escalation)**
  - `run_command` 新增 `requestEscalation` 提权申请参数
  - AI 在触发沙盒拦截（如破坏性指令、管道符、越权目录访问）时不会被硬中断，而是可以向用户发起单次高危操作的授权申请
  - 用户确认后即可一次性越过沙盒完成特定操作
- **[修复] 内部文件写入权限释放**
  - 修复了 `write_file` 会被自身创建的缓存文件阻断的问题
  - 现在 AI 可以无缝地对自己在此轮会话中新建的 `.txt` / 代码文件进行完整重写（覆写）而无需回退到 `edit_file`
- **[机制强化] 错误修复防退化协议 (Anti-Simplification Protocol)**
  - 在 Prompt 级的 Error Fix Protocol 中增加强制规定：禁止 AI 以“简化代码结构”为手段来消除报错
  - 要求 AI 必须在现存结构（如 `on_monthly`, `weight_modifier`, `trigger` 等）内部进行精准修复，保持代码的结构深度和完整逻辑功能
- **[优化] 工具执行超时动态提升**
  - 将 `spawn_sub_agents`（子代理解析）的超时提升至 10 分钟
  - 动态注册的 `mcp_call` 及 MCP Server 工具默认超时时长提升至 120 秒，避免长耗时的网路请求/外部调用被过早截断

## [1.9.6] - 2026-05-06

### 🔄 时间线交织修复 (Chronological Interleaving)
- **[P0 修复] 完成消息丢失交织布局**
  - 修复了 AI 输出时正常交织显示（think→text→tool→think→tool→text），但完成后变为分组排列的 Bug
  - 根因：`flushText()` 把中间文本追加到 `content` 变量延迟到底部渲染，而非在当前位置创建 `msg-bubble`
  - 现在完成消息与流式消息保持一致的时间线交织顺序

### 📁 工具文件名保留 (Tool Args Preservation)
- **[修复] tool_result 更新时丢失文件名**
  - 修复了流式渲染中 `tool_result` 回调创建 `fakeCall` 时使用空 `toolArgs: {}` 导致文件名丢失的问题
  - 新方案：将 `toolArgs` 序列化存储到 `data-call-args` 属性中，`tool_result` 到达时反序列化恢复
  - `read_file`、`edit_file` 等工具现在在结果返回后仍能正确显示操作的文件名

### ❓ 问题卡片重设计 (Question Card Redesign)
- **[UI] Claude Code 风格问题决策卡**
  - 问题卡片使用蓝色边框替代金色，配合脉冲动画吸引注意力
  - 新增「⏳ 等待你的选择…」提示标签
  - 选项按钮增大触控区域和 hover 微动画，提升交互反馈
  - 选项描述增加缩进对齐

## [1.9.5] - 2026-05-05

### 🎨 AI 代理 UI/UX 架构重构 (Agent UI Refactoring)
- **[P0 修复] Thinking/text_delta 路由混淆 Bug**
  - 修复了 `text_delta`（最终回复流）被错误路由到 Thinking 折叠块的严重显示 Bug
  - AI 的推理过程与最终回复现在正确分离显示
- **[新架构] 纯函数渲染模块 `messageRenderer.ts`**
  - 从 167KB 的 `chatPanel.ts` 单体中提取 8 个可测试纯函数
  - 新增 54 个单元测试（`messageRenderer.test.ts`），总测试 85 个全部通过
- **[新特性] Claude Code 风格线性工具时间线**
  - 工具执行从折叠式列表改为线性时间线，每步显示 `1. 2. 3.` 编号
  - 实时显示工具执行耗时（45ms / 2.5s / 2m 5s）
  - `edit_file` 工具显示参数摘要（old/new 内容预览）
- **[新特性] 内联 Diff 预览**
  - 工具执行结果中的代码变更直接内联显示（最多 20 行，超出折叠）
  - 绿色高亮新增行、红色高亮删除行，附带行号
- **[新特性] 权限确认内联化**
  - 权限请求按钮（允许/拒绝/始终允许）直接嵌入工具时间线步骤中
  - 使用事件委托模式，无需为每个按钮单独绑定事件
- **[优化] 进度指示元数据**
  - `AgentStep` 新增 `stepIndex`、`durationMs`、`iterationInfo` 字段
  - `agentRunner` 全局计数器跨迭代跟踪工具调用序号
- **[优化] 空间利用**
  - Todo 面板改为折叠式 `<details>` 元素，默认收起
  - 聊天区域间距紧凑化（gap 20→14px, padding 16→12px）

## [1.9.4] - 2026-05-04

### ✨ 新特性 (Features)
- **[新功能] 原版代码智能对比 (Vanilla Code Comparison)**
  - 支持跨平台解析游戏原版文件（通过 `cwtools.cache.*` 路径设定）
  - 引入 CodeLens 内联提示，直观显示代码块与原版的匹配及修改状态
  - 支持块级差异查看（通过 CodeLens 或右键菜单触发单个代码块 Diff）
  - 支持文件级差异查看（自动搜集并组合所有被修改的代码块展开 Diff）
  - 采用 LRU 高速缓存与基于 tokenizer 的花括号深度解析，保障性能与鲁棒性
  - （可选）新增行级 Gutter Decorations 高亮显示

### 🐛 Bug 修复与体验优化 (Bug Fixes & UX)
- **[修复] 原版对比的跨对象错乱匹配 Bug**（通过严格鉴权提取 `id` 和 `name` 属性，彻底消除无 ID 事件导致的错误合并 Diff）

## [1.9.3] - 2026-05-04

### 🐛 Bug 修复与 UI 重构 (Bug Fixes & UI Refactoring)
- **[重构] 全面迁移 UI 图标至 SVG 系统 (Emoji to SVG Migration)**，解决在不同平台与字体下的渲染不一致问题
- **[修复] `guiPanel` 与 `solarSystemPanel` 编辑模式静默失效 (Maximum call stack size exceeded) 的严重漏洞**（修复了因 `_saveSnapshot` 无限递归导致的编辑器崩溃问题）


## [1.9.2] - 2026-05-02

### ✨ AI Agent Skills 管理系统本地化隔离 (Local Agent Skills Isolation)
- **[重构] 本地化技能存储**
- **[新功能] 技能可视化 UI 面板**

## [1.9.1] - 2026-05-02

### ✨ 体验优化 (UX Improvements)
- **[修复] AI 提供商注册引导链接 (Provider Hint)**

## [1.9.0] - 2026-05-02

### 🛡️ AI 补全系统硬核重构 (Completion Architecture Refactor)
- **[安全升级] FIM 能力白名单严格过滤**
- **[架构重组] 抛弃聊天模拟 FIM (Legacy Chat Fallback Removal)**

## [1.8.9] - 2026-05-02

### 🐛 Bug 修复与体验优化 (Bug Fixes & UX Improvements)
- **[修复] Minimax 模型内联补全被误拦截**
- **[优化] 内联补全的错误诊断体验**

## [1.8.8] - 2026-05-02

### 🛡️ AI 代理可靠性与技术债务修复 (Audit Hardening)
- **[修复] Claude SSE Thinking Token 路由错误**
- **[清理] AI 核心工具流代码净化**
- **[优化] 代理资源池配置隔离**
- **[完善] 上下文预算池单元测试**

## [1.8.7] - 2026-04-30

### ✨ 用户体验与性能优化 (UX & Performance)
- **精准的 AI 报错白名单审查机制**
- **智能报错隐匿报告 (Smart Negatives Reversal)**

## [1.8.6] - 2026-04-30

### ✨ 新特性 (Features)
- **行级 Diff 可视化**
- **快速修复与代码解释 (CodeActionProvider)**
- **跨会话持久记忆 (Persistent Memory)**

### 🐛 Bug 修复与清理
- **移除上游遗留流水线**
- **修复 Gitee 同步发布 Bug**

## [1.8.5] - 2026-04-29

### ✨ 新特性 (Features)
- **科技树与事件链全景可视化**
  - **新增科技树可视化（Tech Tree Visualizer）**
  - **事件链系统大成**

### 🐛 Bug 修复与体验优化
- **[重大修复] 星系轨道漂移 Bug**

## [1.8.4] - 2026-04-29

### ✨ 新特性 (Features)
- **强化事件链解析能力**
## [1.8.3] - 2026-04-29

### ✨ 新特性 (Features)
- **新增了事件预览相关内容**
## [1.8.2] — 2026-04-28

### 🐛 Bug 修复与体验优化

- **[修复] 预缓存界面持续挂起 Bug**

## [1.8.1] — 2026-04-28

### ⚡ 性能优化 (Performance)

- **[重大优化] CodeLens 零阻塞零 I/O 预加载**

## [1.8.0] — 2026-04-28

### ⚡ 性能优化与 LSP 增量流 (Performance & LSP Delta)

- **[重大优化] SemanticTokens 增量解析下发 (`full/delta`)**
- **[重大优化] F# 后端无锁安全并发**
- **[系统升级] 自适应智能内存防溢出淘汰策略**
- **[架构级重构] 后端数据驱动流路由**

## [1.7.0] — 2026-04-28

### ✨ 用户体验与稳定性优化 (UX & Stability)

- **[重大优化] Chat 滚动条体验升级**
- **[重大优化] 交互卡片生命周期管束**
- **[安全扩容] 写入工具降级授权**
- **[系统升级] 执行守卫系统提示**

## [1.6.9] — 2026-04-27

### 🤖 多智能体架构加固与原子化事务 (Multi-Agent Concurrency Hardening)

- **[重大更新] 挂载 VFS 事务管理器**
- **[重大更新] VFS 异步互斥锁逻辑**
- **[增强] 子任务自愈机制 (Node-Level Self-Healing)**
- **[新功能] 语义化 Blackboard 内存检索**
- **[修复] `ExternalToolContext` 类型对齐**

## [1.6.8] — 2026-04-27

### 🛡️ 核心工具层隐患排除与体验优化 (Agent Resilience & Quality of Life)

- **[P0 安全] 封禁 `write_file` 覆写越权**
- **[P1 安全] 阻断动态 SSRF 内网穿透**
- **[P1 修复] 毁灭震荡打断 (Doom-Loop)**
- **[优化] 搜寻爆破硬截断机制**
- **[优化] `astMutate` 智能排版融合**
- **[优化] LSP 污染警报器降噪处理**

## 1.6.7
- **架构与修复**
  - 重构了 `AgentRunner` 执行管线，解决由于写入队列错误引发的重复执行和丢失子代理快照的漏洞。
  - 修复 `fileTools.ts` 中的局域文件读取缓存脏污染漏洞，禁止对被指定 `endLine` 裁剪的内容进行错误全局缓存。
  - 在 `promptBuilder.ts` 中恢复了 Paradox Namespace、Entity IDs 的强制压缩保护层，防止因为多轮对话长记忆被遗忘。
  - 下载和更新链接中的镜像代理域名升级为最新的 `gh-proxy.org` 及相关加速网络。

## 1.6.6
  - 通过将服务可释放物绑定到 VSCode 扩展垃圾回收生命周期，消除了 MCP 客户端状态持久性问题，确保在编辑器重新加载时优雅地拆除模型上下文协议。
  - 重新调整了多代理循环的内部调度模式子类型边界，以便正确路由 `build` 命令。

## [1.6.5] — 2026-04-26

### 🛡️ 安全加固与缺陷修复 (Audit Hardening)

- **[P0 修复] `multiEdit` TOCTOU 竞态消除**
- **[P0 修复] 9-Slice Canvas DOM 泄漏**
- **[P1 修复] LSP 超时定时器泄漏**
- **[P1 修复] `retractMessage` 硬编码 `-2` 偏移**
- **[P1 修复] `applyPatch` 快照时机**
- **[P1 修复] `contentToString` 去重**

### ⚡ 性能优化

- **Levenshtein 滚动数组**
- **CJK 自适应 Token 估算**

### 🔧 改进

- **命令安全白名单 (P2-11)**
- **增量验证 (C3)**
- **子代理任务隔离 (C5)**


### 🐛 Bug 修复与体验优化

- **[修复] AI 模型列表界面空白**
- **[修复] AI 设置强制刷新导致的代码冻结**
- **[优化] 模块编译可视化提示**
- **[优化] 版本更新进度条显示**
- **[修复] Token 数据防呆清空阻断**

## [1.6.2] — 2026-04-26

### 🤖 Agentic 2.0 架构升级与新特性

- **[重大升级] 引入 AST Mutator 前端修饰器**
- **[重大升级] 并发子代理 (Sub-Agent Orchestration)**
- **[修复] UI 上下文满血解封 (L9)**
- **[修复] 上下文压缩条显示对齐 (UI)**
- **[优化] 启动规则与更新校验提前**

## [1.6.1] — 2026-04-25

### 🏗️ 架构与维护性优化 (Architecture & Maintainability)

- **[重构] F# LSP 后端多态重构**
- **[重构] AI Agent 调度器拆解**

## [1.6.0] — 2026-04-23

### 🤖 AI Agent — 新功能与深度集成

- **[新功能] 会话 JSON 完整导出/导入 (Feature 1)**
- **[新功能] 多文件 Diff 预览 (Feature 2)**
- **[新功能] MCP (Model Context Protocol) 客户端 (Feature 3)**
- **[增强] Sub-Agent 并行编排 (Feature 4)**
- **[增强] 全项目本地化索引 (Feature 5)**
- **[新功能] Review Mode 代码审查 (Feature 6)**
- **[新功能] 性能监控 Dashboard (Feature 7)**
- **[新功能] 多游戏 AI 知识库与 Prompt 支持**
- **[新功能] 上下文窗口智能化 (Smart Windowing)**
- **[增强] 打字机流式输出体验**
- **[增强] AI 对话全文快速检索引擎**
- **[增强] AI 常用命令全局快捷键**
- **[增强] 子任务 (Sub-Task) 执行进度投屏**
## [1.5.0] — 2026-04-21

### 🔒 LSP 服务端 — 稳定性与并发

- **[修复] Tokenizer CRLF 安全性**
- **[修复] Tokenizer Content-Length 守卫**
- **[修复] LanguageServer 进程队列无界化**
- **[修复] LanguageServer ReaderWriterLockSlim 并发**
- **[修复] LanguageServer 请求 ID 原子递增**
- **[修复] LanguageServer 响应通道泄漏**
- **[修复] Program.fs UNC/符号链接路径**
- **[修复] Program.fs 孤儿命令响应**
- **[修复] Program.fs GC 压力**
- **[性能] DocumentStore O(n)→O(1) 范围查找**

### 🤖 AI Agent — 可靠性与正确性

- **[修复] AbortController 并发安全 (C1)**
- **[修复] 并行 tool_call 索引碰撞 (M1)**
- **[修复] 默认 max_tokens 提升至 8192 (M5)**
- **[新功能] Claude SSE 流式传输 (L4)**
- **[修复] Doom-loop 检测 (M2)**
- **[修复] 最终 API 调用前中止信号检查 (C2)**
- **[修复] `validate_code` 串行执行 (M6)**
- **[修复] 子 Agent token 用量传播 (L8)**
- **[修复] 压缩过滤系统消息 (L3)**
- **[修复] 压缩截断限制 (M4)**
- **[修复] PDXScript 启发式假阳性 (L2)**
- **[修复] Fence 模式去重 (L1)**
- **[修复] `multiedit`/`patch` 纳入写工具集 (L6)**
- **[修复] Claude ContentPart[] 系统提示序列化 (L5)**
- **[修复] 动态 provider 导入移除 (M3)**

### 1.4.0
#### 新功能
* **AI 助手 Agent 架构升级** — 工具栏与 Chat Panel 完成双模式升级与深层 Agent 增强体验：
  - **Build / Plan 双模式**
  - **上下文智能压缩**
  - **任务看板工具 (TodoWrite)**
  - **工作区深层检索**
* **模型与性能体验** — 参数配置面板迎来全面革新：
  - **Ollama 本地接入**
  - **自定义上下文上限**

### 1.3.0
#### 新功能
* **星系可视化预览** — 在 `solar_system_initializers/` 下的 `.txt` 文件中，点击编辑器标题栏的望远镜图标打开星系可视化预览面板。
  - 支持 3D 透视投影渲染恒星、行星、卫星及其轨道
  - 支持递归层级：行星 → 卫星 → 子卫星（任意嵌套深度）
  - 环形世界（Ring World）完整支持：分段渲染、弧形显示、拖拽扩缩
  - 累积轨道系统正确解析 `orbit_distance`、`change_orbit`、`orbit_angle`
* **星系可视化编辑** — 在编辑模式下直接拖拽天体修改其轨道参数，修改实时同步到脚本文件。
  - 右键菜单创建：恒星、行星、卫星、环形世界、同轨道兄弟天体
  - 拖拽编辑轨道距离和角度，支持跨轨道重排序
  - 同轨道天体（orbit_distance=0）沿轨道圈拖拽、锁定半径
  - 环形世界拖拽缩放自动吸附到有效分段数（360的因子）
  - 删除天体、撤销操作（Ctrl+Z）
  - 双列网格右键菜单，紧凑高效
* **视图控制** — 鼠标滚轮缩放、右键拖拽平移、Alt+拖拽旋转视角（水平360°、垂直5°-175°）。

### 1.2.0
#### 新功能
* **GUI Preview 多分辨率切换** — 工具栏新增分辨率选择器（自适应 / 1920×1080 / 2560×1440 / 3840×2160），可在不同分辨率下预览 GUI 布局效果。
* **GUI Preview 动画预览** — 支持多帧 Sprite 自动循环播放，工具栏可控制播放/暂停，帧间隔 200ms。
* **本地化装饰增强** — 代码行内本地化文本显示支持切换开关，可通过编辑器标题栏按钮快速启用/禁用。
* **安全重命名** — 重命名操作移除了回车直接确认机制，改为预览后手动确认，避免误操作。

#### 移除
* **事件流程图** — 移除了基于 Cytoscape.js 的事件链可视化功能（`showGraph`、`setGraphDepth`、`graphFromJson` 等命令），简化插件体积与维护成本。
* **性能分析器** — 移除了冗余的 AND/OR 性能提示功能。

#### 修复
* **编译流程修正** — 修复了仅运行 TSC 而未执行 Rollup 导致 Webview 脚本未正确打包的部署问题。
* **构建产物清理** — 清理了已移除功能的残留编译产物，避免部署目录中存在过时文件。

### 1.1.5
#### 修复
* **Event Target 验证降噪** — 系统性扩展了 Event Target 扫描边界，包含工作区所有 `save_event_target_as` 的目标名称，防止局部分析时在别处设置但此事件链未检测到导致的假阳性报错引发满屏红色警报。
* **解析器增强** — 将 `+` 号添加入允许字符（idCharArray），修复例如 `xxx_+1m_button` 等名称含有 `+` 的标识符被截断导致的异常语法报错（CW001）。
* **UI 面板解析容错** — 修复了从本地读取 GUI 文件时诸如 `center_up` 等非全大写的对齐方式（Orientation），由于属性面板匹配严格大小写导致页面选项显示空白 `(无)` 的问题。
* **拖拽坐标偏移问题修复** — 修复了对具有额外中心点原点偏移（Orientation 或 Origo 设置不位于左上角）的元素调整位置拖拽时产生的坐标计算偏差机制。新基准剥离了 DOM 内实时拖拽相对于父窗口的 `Left/Top` 渲染和回推入 AST 代码（相对 `x/y`）保存的系统隔离绑定，解决任意异型控件设置好缩放且保存后重新加载时位置错断、乱窜飞天的问题。

### 1.1.4
#### 修复
* **缩放处理机制重构** — 彻底抛弃使用 CSS `transform` 进行引擎组件（Button, Icon 等子控件）属性可视缩放的方案，换为其原生同步计算视觉宽高的算法（解决原先因子组件拖拽棒跟随缩放导致过小无法使用的问题）。
* **规模尺寸架构统一** — 增强创建新子组件流程和判定体系。限制 `size` 类型只服务于特定全屏和容器组合层类型（`containerWindowType`系列），剥除 `IconType` 和按钮元素受限于错误 `Size` 参数导致的不正常拉动生效并强行转化只使用 `Scale` 输出。
* **连贯性二次缩放** — 修复二次缩放后使用原始宽高直接累进缩放值导致的不准弹跳缩放回初始实际大小时错误的视觉刷新重渲染回源的问题。

### 1.1.3
#### 新功能
* **更多的创建按钮支持** — 在右键菜单中新增了创建 `effectButtonType` 和 `guiButtonType` 类型的选项

#### 修复
* 修复在连续调整属性（如多次缩放同时触发 `position` 和 `scale` 变化）时，由于异步处理延迟导致旧属性找不到从而错误生成重复属性代码的问题（加入了操作队列串行处理与就近扫描替换策略）
* 修复编辑任意内容后 `_loadAndRender` 会导致预览画布重置到中心的问题，现在仅在首次加载时应用自适应居中，之后的修改将保留用户的平移/缩放视角

### 1.1.2
#### 修复
* 修复多选元素时拖拽缩放边界（resize）无效的问题，现在所有选中的元素会同步改变大小
* 修复由于 `size` 导致重复插入代码的 bug，将其从实时事件触发改为失去焦点后触发
* 修复多元素操作时撤回（undo）导致的状态快照重复问题，添加了操作防抖处理
* 修复无显式 `size`（自动采用纹理大小）的控件（如 `iconType`）缩放时应使用 `scale` 进行调整的问题

### 1.1.1
#### 新功能
* **贴图选择器** — 属性面板中的贴图属性支持搜索式下拉补全，数据来源于工作区和游戏目录的 `.gfx` 文件
* **Effect 属性编辑** — effectButtonType 类型新增 effect 属性输入框，支持 `common/button_effects/` 中定义的效果名称补全
* **多选可见性切换** — 图层面板中多选元素后，点击眼睛图标可批量切换可见性
* **属性修改撤销** — 属性面板中的所有修改（帧、贴图、位置、大小等）均支持 Ctrl+Z 撤销

#### 修复
* 修复帧属性修改在单行格式元素上会重复插入 `frame` 代码的 bug
* 修复帧属性 spinner 点击触发两次更新的问题（移除冗余 input 事件）
* 修复单行格式元素属性编辑现在正确使用行内正则替换而非插入新行
* 修复贴图选择器下拉框被属性面板 overflow 裁剪导致不可见
* 修复输入框中按方向键会同时移动画布元素的键盘冲突
* 修复图层面板多选时高亮状态不同步

### 1.1.0
#### 新功能
* **GUI 预览** — 在 VS Code 中实时预览 `.gui` 文件渲染效果
  - 支持所有主要控件类型（containerWindowType、iconType、buttonType、effectButtonType 等）
  - DDS 纹理解码（BC1/BC2/BC3/BC7、未压缩 BGRA/BGR）
  - TGA 纹理解码（未压缩、RLE 压缩，24/32bpp）
  - corneredTileSpriteType 的 Canvas 9-切片渲染
  - 多帧精灵裁切（noOfFrames）
  - 百分比尺寸继承（`width = 100%`）
  - PDX 布局系统支持（orientation、origo、centerPosition）
  - 图层面板、元素搜索（Ctrl+F）、缩放/平移
  - 离屏元素自动过滤（坐标 > 5000）
* **CodeLens 本地化文本** — 在代码上方显示对应的本地化文本
* **Inline Script 导航** — Ctrl+Click 跳转到 inline_script 文件定义
* **文件悬浮预览** — 鼠标悬浮显示 inline_script 引用文件的内容
* **算术表达式求值** — 悬浮显示 `value:xxx|` 表达式的计算结果

#### 修复
* 修复 scale 属性的双重缩放 bug（同时在布局和 CSS transform 中应用）
* 修复 scale 不应对 containerWindowType/windowType 生效
* 修复 centerPosition + scale 的变换原点应为 center
* 修复 corneredTileSpriteType 在 Webview 中无法渲染的问题
* 修复 portraitType 的 masking_texture 字段未被索引
* 修复百分比尺寸（`100%`）被错误转为数字的解析 bug
* 修复无显式 size 的容器应继承父容器尺寸而非自动收缩
* 修复 background 中 spriteType 应使用原始纹理尺寸显示

#### 性能
* 纹理缓存添加 50MB LRU 上限，防止内存无限增长
* 插件重载时正确停止 Language Server 并清理资源
* 离屏元素和 size=0 容器从渲染和图层面板中过滤

### 1.0.0
* Stellaris: Allow "(", ")" as values, to allow parsing (but not proper support for) `@[()]`
* Fix a bug with document symbols
