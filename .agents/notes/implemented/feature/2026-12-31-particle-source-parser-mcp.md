# Agent Note: Stellaris 4.6.2 Particle 解析、CWT 约束与 MCP 能力补齐

Status: implemented

## Problem

以 `C:/Users/A/Documents/ChatGPT/anti_stellaris/stellaris4.6.2.cpp` 重新核对 Particle 读取链后，确认现有共享文本解析器对原版语料没有未知字段，但仍有以下维护与 Agent 能力缺口：

- `gfx/particles/particles.cwt` 的 `childsystem` 是手工复制的字段块，漏了引擎同一 `SSubsystemReader` 支持的 `mass` 与 `rotation_speed_yaw`；动画 `curve` 被限制为至少 4 个数值，而引擎允许单个 timestamp/value 对。
- 引擎 `SCurveAnimationReader::ReadMember`（4.6.2 dump L7432934）记录“曲线必须是成对值”与“时间戳必须大于前一个”的日志；共享 `parseParticleFile` 只把数组切成点对，无法通过 `diagnostics` 暴露这两类非法曲线。
- `.gfx` 的 `pdxparticle` 别名解析只存在于扩展客户端，MCP 共享包只能解析 `.asset` 的 `particle` 定义；Standalone MCP 没有直接查询 Particle 文本的本地工具，也没有指导 Agent 取证与编辑的专用技能。

## Decision

1. **先修正 CWT 的可声明约束。** [config/gfx/particles.cwt](submodules/cwtools-stellaris-config/config/gfx/particles.cwt) 给 `childsystem` 补齐 `mass`（标量或双值区间）与 `rotation_speed_yaw`（标量或双值范围），与顶层子系统字段及引擎同一读取器对齐；`animation.curve` 改为 `cardinality = 2..inf` 并删除失效的 `TODO handle "4.00,grow"`（解析器已支持 `NumberStyle` 与逗号后缀曲线）。
2. **共享解析器增加引擎结构语义诊断。** [particleAssetParser.ts](submodules/cwtools-mcp/packages/cwtools-shared/src/editors/particleAssetParser.ts) 在 `curve` 为空或数值个数为奇数时给出 warning，在任一对的 timestamp 不严格递增时给出 warning；不把继续可加载的警告升级成 error，也不替代 CWT 校验。
3. **别名解析迁入共享层并保留兼容 API。** 新增 `particleAliasParser.ts`，解析 `.gfx` 嵌套 `objectTypes` 中的 `pdxparticle = { name type scale }`，提供乘法缩放链解析，并在共享层保留 `resolvePdxParticleEffect`。旧的 `client/extension/particleObjectTypeParser.ts` 改为 re-export shim，消除扩展与 MCP 两份解析实现。
4. **新增本地只读 MCP 工具 `query_particle_asset`。** 输入单个 `file`（`.asset`/`.particle`/`.gfx`），可选精确 `name` 和 1..50 的 `limit`；通过 `host.filesystem.readTextFile` 读取，不调用 LSP。返回 Particle 定义、递归子系统、动画/力场、别名、原始 spans、解析告警以及总数量与截断标志；缺失文件返回 `file_not_found`，读取失败返回 `file_unreadable`，不制造空成功。
5. **新增 `stellaris-particle-editing` 技能。** 说明 `.asset` 定义与 `.gfx` 别名分层、`.asset`/`.gfx` 证据路径、CWT 与共享解析的职责、曲线 pair/timestamp 约束、逗号后缀与数值样式、排序与精灵动画等已核实语义，以及修改前后用 `query_particle_asset`、`get_diagnostics` 和可选视觉预览验证的流程。技能登记在 `tools/sync-mcp-skills.cjs`，随 MCP bundled skills 发布。

## Evidence and validation

- 读取 4.6.2 dump：`SParticleSystemReader::ReadMember`（L7359676）、`SForceReader::ReadMember`（L7359094）、`SCurveAnimationReader::ReadMember`（L7432934）、`SParticleTextureReader::ReadMember`（L7362601）；`SSubsystemReader` 构造初始化在 L7354795。
- 递归全量真实原版扫描（含 `combat`、`cosmic_storms_assets`、`misc`、`ships`、`stars_and_planets` 子目录）：`gfx/particles` 下 1091 个 `.asset`、1090 个 `particle` 定义、5125 个子系统、4871 个动画、1321 个力场，共享解析器未知字段 0、新曲线告警 0；40 个 `.gfx` 文件解析出 1742 个 `pdxparticle` 别名。模型实体的 33587 个 state particle 引用全部可经别名链解析到 1090 个定义之一。
- 共享契约测试 166 项通过（含新增 4 项 Particle 曲线/别名/查询/本地路由）；Node 79 项、MCP 29 项通过；根仓 Particle CWT 与旧解析器兼容测试 12 项通过；`npm run compile`、`npm run typecheck:test`、文档与 release 检查通过。

## Alternatives considered

- **在 MCP 工具里重新写一套 Particle 解析器**：否决。复用 `cwtools-shared` 的唯一解析器，把仅存在于客户端的别名解析迁入共享层并保留 shim，避免字段支持和 bug 修复漂移。
- **把曲线错误当 Error 并拒绝加载文件**：否决。引擎读取器记录日志后仍可能继续加载，文本工具应暴露 warning 而不改变预览/工具的可用性；是否阻断交给 CWT/项目诊断策略。
- **在本地 MCP 工具内复制 CWT 字段/枚举校验**：否决。CWT 字段约束由后端规则诊断负责，工具只做结构解析；否则会再次产生两份可能不一致的规则。
- **只扩展 `open_in_visual_editor` 的摘要**：否决。该入口依赖 IDE Host/预览器，Standalone MCP 无法使用；独立文本查询可在没有 LSP 的工作区工作，视觉预览仍保留为可选验收层。

## Consequences

- Agent 可在无 LSP 时直接查询 Particle 文件的结构、行范围和解析告警，再结合 `get_diagnostics` 判断 CWT 语义问题；不会把截断页或缺失文件误认为资产为空。
- CWT 的 `childsystem` 不再因手工复制漏字段；CWT 仍不表达“偶数个曲线数值/严格递增时间戳”这类关系约束，这部分由共享解析器负责。
- 客户端和 MCP 的 `pdxparticle` 解析共用一份实现；以后修改 alias 语法必须先更新共享层及旧 API 兼容测试。
- 不改变 CWTools 粒子运行时语义；与排序、精灵交叉淡化、局部空间等原运行时修正互补。