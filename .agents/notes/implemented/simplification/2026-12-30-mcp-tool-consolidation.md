# Agent Note: MCP 工具目录精简：按动态证据合并入口

Status: implemented

## Problem

cwtools-mcp 的工具按底层命令逐个暴露：六个游戏定义查询各占一个入口，精灵与声音候选也各占一个；同时还有把内部缓存、编辑器补全和关键词建议包装成 Agent 工具的低层入口。Agent 已经从 CWTools 解析器、项目语义图和技能中获得权威事实，重复入口增加选择成本，却不增加可靠证据。

## Decision

- 六个游戏定义查询合并为 `query_game_definitions`，以必填 `kind` 选择 type、scripted_effect、scripted_trigger、enum、static_modifier 或 variable。它保留各底层命令的原有参数和默认上限，只暴露一个 schema；type 缺少 `typeName` 或其他未知 kind 会在调用 LSP 前返回 `invalid_arguments`。
- `find_sprite_candidates` 与 `find_sound_candidates` 合并为 `find_asset_candidates`，必填 `kind` 为 sprite 或 sound；两者共用同一宿主实现和候选排序，只保留一个模型入口。
- 删除 `analyze_diagnostic_error`：它只按错误文本子串猜分类并返回固定的工具建议，不是 CWTools 诊断结论。诊断事实由 `get_diagnostics`、具体文件和技能直接提供。
- 删除 `get_lsp_status`：每个依赖加载的结果已携带 readiness，独立健康快照没有新的任务证据。
- 删除 `get_completion_at` 及仅由它使用的 cwtools-shared 补全函数：补全候选属于编辑器交互，Agent 应使用规则、schema 和定义查询；后端的 `cwtools.ai.getCompletionContext` 也不再是必需命令。
- 删除 `get_entity_info`：单文件缓存摘要与 `explore_pdx_project` 的实时语义图重复，后端 `cwtools.ai.getEntityInfo` 不再是必需命令。
- 删除 `convert_image_to_dds`、`convert_audio`、`deploy_mod_asset`：它们分别封装外部转换程序和普通文件复制，不提供 CWTools 解析证据，也没有技能依赖；只适用于某一主机的便利封装不应占用通用 Agent 工具面。对应实现、测试、宿主命令端口与扩展的媒体路径设置一并删除。
- 删除 `remove_ignored_diagnostic`：它修改用户诊断忽略项而非 Mod 内容，保留只读的 `get_ignored_diagnostics` 用于核对被隐藏的诊断，忽略项由用户自行管理。
- 撤下 `typed_pdx_write` 与 `candidate_transaction` 两个公开工具：模型可直接读取和编辑脚本，再由 CWTools 诊断与规则核对；结构化写入器和独立事务入口对当前 Agent 工作流的边际收益不足以支撑其选择成本和 schema 体积。删除 typed writer 的工具级实现；草稿事务仍作为 GUI、舰船和静态星系编辑器的内部机制保留，必须携带所属草稿工具授权，旧名称在写入授权边界返回 `unknown_write_tool`。
- 保留 `get_semantic_catalog`：独立 dsh-cwtools 工作台的 Event 视图用它构建跨文件事件图，它仍有非 Agent 的结构化消费方；本轮不把它误删成无效能力。
- 保留 `query_interface_knowledge`、`query_targeting_weight` 等结构化知识或计算入口，因为对应技能把它们当作事实来源或计算原语；知识本身已在技能中，不代表可计算查询也是冗余。

## Alternatives considered

- 依靠运行时按需披露来减少上下文：只能改变工具何时进入模型上下文，不能删除低价值入口，也无法减少下游消费者对旧名称的依赖，因此不作为替代。
- 删除所有知识型工具，只留技能：界面和索敌技能显式依赖结构化记录与计算，让模型每次重算会降低确定性，因此不采用。
- 把所有查询合并为一个通用 `query` 工具：会让参数验证、错误提示和安全边界依赖字符串分派，模型也失去清楚的意图单位；本轮只合并真正同源的查询族。

## Consequences

- 工具目录从 62 个入口降为 46 个，工具定义文本从约 87,252 字符降为约 48,236 字符；八个旧查询入口收为两个新的族入口。
- 写入/初始化工具保留五个：`gui_draft`、`ship_design_draft`、`static_galaxy_draft`、`write_localisation`、`initialize_project`。候选事务仅供这些草稿编辑器内部使用。
- 旧名称不再是可调用或可披露的工具；扩展桥、dsh-cwtools 设置页与提示、工作台 UI、内置技能和回归测试都已改用新入口。
- cwtools-shared 不再要求后端实现 `cwtools.ai.getEntityInfo` 或 `cwtools.ai.getCompletionContext`。
- 相关改动在 cwtools-mcp 通过完整契约测试；dsh-cwtools 的 143 项测试与类型检查通过；主扩展类型检查及受影响的设置、桥接与知识测试通过。未声称运行主扩展完整单测或真实游戏项目写入验证。
