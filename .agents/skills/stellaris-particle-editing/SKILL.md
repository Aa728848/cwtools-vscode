---
name: stellaris-particle-editing
description: >-
  Stellaris 4.6.2 Particle 资产（gfx/particles 下 `.asset` 粒子定义与 `.gfx` `pdxparticle` 别名）核对、修改与验收工作流。用于查看子系统/childsystem、动画曲线、力场、纹理与粒子引用链，定位源码约束与 CWT 诊断，并通过 MCP 的 `query_particle_asset` 工具和视觉编辑器建立可复核证据。
allowed-tools: read_file, edit_file, grep, query_particle_asset, get_diagnostics, query_cwt_schema, query_workspace_index, get_pdx_block, open_in_visual_editor, get_ide_context
capability-domain: paradox
---

# Stellaris Particle 资产编辑与审计

Particle 资产分两层：`gfx/particles/*.asset` 定义 `particle = { ... }` 效果，`gfx/particles/*.gfx` 的 `objectTypes` 内定义 `pdxparticle = { name type scale }` 别名。先确认目标属于哪一层，不要把别名当作效果定义，也不要把 `.gfx` 中的同名字段当成 `.asset` 的子系统字段。

## 取证工具

1. 用 `query_particle_asset` 读取单个文件。它直接在 MCP 进程解析文本，不依赖 LSP：
   - 指定 `file`；`name` 按大小写不敏感的名称精确过滤；`limit` 默认 25、最大 50。
   - `.asset` 结果在 `effects`：每个效果包含 `subsystems`（含递归 `childsystems`）、`animations`、`forces`、`textures`、源文件行范围和 `unknown` 字段。
   - `.gfx` 结果在 `aliases`：包含 `name`、`type`、`scale`。别名链的缩放逐级相乘；循环别名没有合法解析终点，不能据此删除或猜测目标。
   - `diagnostics` 是共享解析器的结构告警；`effectsTruncated` / `aliasesTruncated` 为 true 时缩小名称或分多次查询，不能把截断结果当作全集。
2. 结构解析不等于 CWT 校验。字段名、枚举、数值与基数约束以 `submodules/cwtools-stellaris-config/config/gfx/particles.cwt` 为准；用 `query_cwt_schema` 查看规则，用 `get_diagnostics` 验证当前文件（或项目健康检查）。
3. 需要确认实际画面时，在可用的 CWTools IDE 宿主中用 `open_in_visual_editor` 打开 `particle` 预览，并结合 `get_ide_context` 核对当前文件和面板；Standalone MCP 不能伪造视觉验收结果。

## 4.6.2 解析约束

- 引擎读取器把 `.asset` 顶层 `particle` 分发给 `SParticleSystemReader`：`subsystem`、`animation`、`force` 分别是子系统、曲线动画和力场集合；定义名/别名与引用名称决定能否解析。
- 子系统由 `SSubsystemReader` 读取；`childsystem` 使用同类子系统字段并可继续嵌套，不能只检查最外层。共享解析器递归解析全部层级。
- 力场由 `SForceReader` 读取；`animation.curve` 由 `SCurveAnimationReader` 校验为成对的 timestamp/value，时间戳必须严格递增。共享解析器对空/奇数个数值或非递增时间戳给出 warning；引擎记录警告后可能仍继续加载，所以应修数据而不是忽略诊断。
- 动画 `op` 与 `time`、发射器/力场/排序枚举及字段类型由 CWT 约束；不要凭旧 Wiki 扩充枚举。
- 标量支持单值、`{ min max }` 区间，以及原版 `.asset` 常见的 `值,curve[,curve]` 后缀写法（例如 `size = 4.00,grow`）。数值样式会写入 `numberStyles`，编辑时保留原始小数位和注释，避免无意改变引擎读取的格式。
- 排序语义：`sort = depth|age|distance` 才触发排序，`invert` 翻转方向；缺省不排序。`spritesheet_animation` 缺省不是按生命周期自动播放；`spritesheet_animation_loop` 是每个粒子生命周期的循环次数。运行时视觉细节不能只由字段存在性推断。
- `slave_particles` 在原版 4.6 资产中均为 0，且没有独立运行分支；保留解析兼容不代表应随意增加其值。

## 修改流程

1. 确认文件与引用：搜索 `.asset` 中的目标 `particle` 名称、实体/武器 `.gfx` 中的 `pdxparticle` 别名和 `particle` 事件引用；分清定义、别名和调用点。
2. 调用 `query_particle_asset` 读取定义或别名，记录 `span`/`line`、子系统层级、动画曲线和诊断。不要只看渲染预览。
3. 对照 CWT schema 与诊断修改字段；不要顺手重命名 particle/alias，因为名称由 `pdxparticle.type`、实体状态和其它脚本按字符串引用。
4. 修改后重新查询同一文件，确认 `diagnosticCount` 没有增加、曲线仍为成对且递增、别名类型/缩放链仍可解析；再跑项目诊断。
5. 如进行视觉验收，明确区分静态结构通过、CWT 诊断通过和实际预览/游戏内效果；后两者不可互相替代。

## 不要越界

- `query_particle_asset` 只解析文本，不验证 GPU 着色器、不运行粒子模拟、不保证模拟参数闭环。
- 空结果可能是名称拼写问题、过滤范围问题或文件路径不在工作区；先核对存在性与过滤条件，不推断资产可以删除。
- 不要在 TypeScript/MCP 再维护一份 particle 字段/枚举表；规则改动写 CWT，源解析和受控诊断留在共享解析器。
