---
name: stellaris-model-asset-editing
description: >-
  Stellaris 4.6.2 三维模型资产链（`.asset` entity、`.gfx` pdxmesh、二进制 `.mesh`/`.anim`、编辑器 `.animsm` 状态机）的核对、引用追踪与修改工作流。用于通过 MCP 的 `query_model_asset` 查看实体/挂点/动画/网格摘要，结合 CWT 诊断、IDE 预览和 Blender/pdxflow 边界验收。
allowed-tools: read_file, edit_file, grep, query_model_asset, get_diagnostics, query_cwt_schema, query_workspace_index, open_in_visual_editor, get_ide_context
capability-domain: paradox
---

# Stellaris Model 资产编辑与审计

本技能处理从模型定义到可见实体的 3D 链，不替代 Blender 建模流水线。先分清输入层：`.asset` 定义 `entity`/动画映射，`.gfx` 定义 `pdxmesh` 到 `.mesh` 的映射，`.mesh`/`.anim` 是引擎二进制，`.animsm` 是动画编辑器文本状态机。

## 查询工具

`query_model_asset` 是本地只读工具，不依赖 LSP：

- `.asset`：返回 entity、子节点 `states`、`locators`、`attaches`、`mesh_settings`、`game_data`、状态粒子事件、动画映射及原始行范围。
- `.gfx`：返回 `pdxmesh` 定义、对应的 `.mesh` 路径、`animations` 映射和 `meshsettings`。
- `.animsm`：返回 `behavioral_states`、`timelines`、顶层 `events`、`starting_timeline`、行为时间线引用与转换事件；这是编辑器状态机结构，不是当前预览器会执行的运行期状态机。
- `.mesh`：返回 shape/submesh 数量、三角面/顶点/locator/骨骼统计、各子网格材质 shader 与贴图引用、locator 位置和骨骼名摘要。
- `.anim`：返回帧率、采样数、骨骼数、每根骨骼的动画通道和名称摘要。
- `name` 为大小写不敏感精确过滤；`limit` 默认 25、最大 50。`truncated` 为 true 时必须缩小范围，不能当作全集。

二进制 `.mesh`/`.anim` 需要宿主提供 `readBinaryFile`；没有该能力的 IDE bridge 会返回不可用，而文本 `.asset`/`.gfx`/`.animsm` 仍可查询。

## 引用链与修改边界

1. 用 `query_model_asset` 读取 `.gfx`，确认 `pdxmesh.name -> file` 与 `animations` 表；再用 `.asset` 查 entity 的 `pdxmesh`、状态 `animation`、挂点粒子名称。
2. `.mesh` 的 locator、骨骼与材质名是实体挂点/着色器匹配依据。修改或重命名前同时查相关 `.asset`/`.gfx` 与 CWT 规则；不要只根据渲染树就改名。
3. 文本定义编辑用普通文本工具；二进制 `.mesh`/`.anim` 不做文本修补，应通过 Blender/`pdxflow` 的导入、验证、导出流程重建，再用 `query_model_asset` 复核摘要。
4. `.animsm` 中的行为状态 → timeline 层 → animation 名称是动画编辑器语义；现有预览直接走 entity 状态的 animation 与 pdxmesh 动画定义链，不执行该状态机。需要完整状态机行为时不要声称 `.animsm` 已覆盖运行期。
5. 修改后用 `query_model_asset` 复核引用和摘要，再用 `get_diagnostics` 检查 CWT 字段规则；可用的 IDE 宿主中可用 `open_in_visual_editor` 检查实体预览，但预览不是游戏内验收。

## 4.6.2 已验证边界

- `gfx/models` 下 365 个 `.asset`、308 个 `.gfx` 可解析出 8690 个 entity 与 3356 个 mesh 定义；7048 个带网格的 entity 均能解析到 mesh 定义。
- 3064 个 `.mesh` 与 2766 个 `.anim` 可由共享二进制解析器解码；共享查询只返回安全摘要，不暴露/修改完整顶点缓冲。
- `.animsm` 为纯文本编辑器 sidecar；`global_variables`/`local_variables`、行为状态、timeline、事件转换目前只做结构检查，不参与 Entity Preview 的动画驱动。
- 不执行 GPU 着色器、蒙皮、动画状态图或物理/粒子模拟；统计成功不代表在游戏内视觉正确。

## 常见修改示例

- 给已有模型新增挂点粒子：改 `.asset` 状态下的 `event = { time = ... node = ... particle = ... }`；用 `query_particle_asset` 验证粒子名称/别名，用 `query_model_asset` 验证 locator 与 particle 名称仍在。
- 改材质或 shader：先在 `.mesh` 摘要中查看 submesh/material.shader，再查相关 Shader 工具与原版 `.gfx` 材质字段；不要猜 shader Effect 名。
- 新增 LOD 或动画：保证 `.gfx` 的 `pdxmesh.file` 与 `animations` 表指向真实文件；二进制内容用 Blender/pdxflow 生成，不手改二进制。
