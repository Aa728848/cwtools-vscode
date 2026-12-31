# Agent Note: 模型 3D 资产查询、animsm 结构与 MCP Model 能力

Status: implemented

## Problem

上一轮覆盖审计发现模型链虽然已有共享 Entity/Gfx 解析器和 WebView 二进制解析器，但：

- `.mesh`/`.anim` 解析器位于 `client/webview`，MCP Standalone 无法读取二进制资产，也不存在独立的模型资产查询工具。
- Entity/Gfx 解析结果只能通过 IDE 预览器间接使用，Agent 不能直接查询 entity、pdxmesh、动画映射或网格/骨骼/材质摘要。
- `gfx/animation_state_machines/*.animsm`（101 个文本文件）没有解析模型；其中包含 behavior state、timeline layer、timeline animation 和 transition，但 4.6.2 游戏脚本和当前预览器都不引用该目录，属于编辑器 sidecar。
- 没有专门覆盖 model/entity/二进制资产链的内置 Skill。

## Decision

1. **共享二进制实现。** 将纯 TypeScript 的 `pdxMeshParser.ts` 从 `client/webview` 移到 `packages/cwtools-shared/src/editors/`，客户端文件改为兼容 re-export；共享层继续使用同一 `parsePdxMesh` / `parsePdxAnim`，不复制格式解析。
2. **新增 `animationStateMachineParser.ts`。** 解析 `.animsm` 的 `global_variables`、`local_variables`、`behavioral_states`（list_layer/timeline_layer）、顶层与状态内 `behavioral_state_transition`、`timelines`（animation/duration/boundary_behavior/events）和 `starting_timeline`。文件是编辑器文本格式，不执行状态机；当前游戏脚本和预览器不消费该目录，因此只提供结构与引用查询，不伪装成运行期动画状态图。
3. **新增 `modelQuery.ts`。** `queryModelAssetText` 解析模型 `.asset`（entity/挂点/状态/动画映射）、`.gfx`（pdxmesh）和 `.animsm`；二进制查询返回有界安全摘要：Mesh 的 shape/submesh/三角面/顶点/骨骼/locator/材质 shader，Anim 的 fps/采样/骨骼/通道，不返回巨大的原始顶点缓冲。`name` 精确过滤，`limit` 默认 25、最大 50。
4. **新增本地只读 MCP 工具 `query_model_asset`。** Text 路径经 `host.filesystem.readTextFile`，限制 4 MiB；`.mesh`/`.anim` 需要 `readBinaryFile`，限制 128 MiB 并复制到独立 ArrayBuffer；无二进制能力的 IDE bridge 返回 unavailable，Standalone Node host 可正常使用。返回结构与截断标志，不调用 LSP。
5. **新增 `stellaris-model-asset-editing` 内置 Skill。** 覆盖 `.asset`→`pdxmesh`→`.mesh`/`.anim`→entity/挂点/状态/粒子引用链，说明二进制不应用文本编辑、`.animsm` 为编辑器 sidecar、如何用 `query_model_asset`/CWT 诊断/IDE 预览验收。登记到 `tools/sync-mcp-skills.cjs` 并生成第七项 bundled skill。

## Validation

- 原版模型语料实测：365 个 `.asset` + 308 个 `.gfx`，8690 个 entity、3356 个 pdxmesh 定义，7048/7048 个带网格 entity 均有定义；3064/3064 个 `.mesh`、2766/2766 个 `.anim` 由共享二进制解析器成功解码。
- 101/101 个 `.animsm` 解析成功：341 个 behavioral states、442 个 timelines、341 个 transition events、341 个 timeline animation 引用、0 warning。
- 模型文本/二进制查询 7 项（含原有 Particle 4 项中的新工具相关）共享契约测试通过；完整 shared/node/MCP 契约在最终门禁复验。

## Alternatives considered

- **只在 WebView 保留 Mesh/Anim 解析器**：否决。Standalone MCP 和 DSH 需要同一二进制解析事实，共享层可复用到 CLI/Skill。
- **把原始顶点/骨骼矩阵全部塞进 MCP 输出**：否决。上下文和序列化成本不可控；查询只返回统计、材质、locator、骨骼名和动画通道摘要，详细渲染仍交给预览器。
- **执行 `.animsm` 状态图或接入预览器**：否决。4.6.2 脚本/当前预览没有该入口；在没有引擎证据前把它称为运行期状态机是错误事实。解析结构可供审计和未来接入。
- **为 `.mesh` 重写 TypeScript 解析器**：否决。沿用经运行时使用的 pdxMeshParser，移动实现并保留客户端兼容 API 即可。

## Consequences

- Agent 现在可在 Standalone MCP 中直接查询模型文本和二进制摘要，不再只能依赖 IDE 视觉面板。
- `.animsm` 从“完全未解析”变为可结构化审计；它仍不是运行期状态机，Skill 明确区分结构查询与预览行为。
- 二进制读取能力取决于宿主；缺少 `readBinaryFile` 的 IDE bridge 会明确返回 unavailable，而不是空成功。
- 后续修改 Mesh/Anim 格式需同步共享 parser、客户端 shim 与查询摘要测试，避免三处漂移。