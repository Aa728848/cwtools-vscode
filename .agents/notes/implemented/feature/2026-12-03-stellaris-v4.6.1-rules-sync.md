# Agent Note: Stellaris v4.6.1 规则同步与增量补全

Status: implemented

## Problem

本机 Stellaris 升级至 `v4.6.1` 后，`rules-sync report` 显示脚本文档与 CWT 规则基线仍有增量漂移：

- Trigger 新增 4 条：`any_ideological_rival_country`、`count_ideological_rival_country`、`combined_emitter_reach_score`、`has_free_slot_for_building`；
- Effect 新增 3 条：`every_ideological_rival_country`、`ordered_ideological_rival_country`、`random_ideological_rival_country`；
- Modifier `ideological_push_mult` 的分类由 `Countries` 变为 `Megastructures, Starbases`；
- `config/shader/` 三份 ABI 目录仍标记 `4.6.0`。

这些命令并非只存在于文档：原版 `common/scripted_triggers/00_scripted_triggers.txt`、`10_scripted_triggers_forceofwill.txt` 与 `common/script_values/09_script_values_forceofwill.txt` 已实际调用，未补规则会产生 `CW262`、`CW263`、`CW267` 误报。

## Decision

按既有两阶段流程只同步本次检测到的差异项，不做整量覆盖：

1. **日志基线**：将 4 条 Trigger 与 3 条 Effect 的原始文档块追加到 `config/logs/trigger_docs.log` 对应章节；将 `config/logs/modifiers.log` 中 `ideological_push_mult` 的分类精确改为 `Megastructures, Starbases`。
2. **CWT 强类型**：
   - `scope_changes.cwt` 按现有 `rival_country` 模式补齐 `any_`、`count_`、`every_`、`ordered_`、`random_` 五个意识形态宿敌迭代器，均声明 `push_scope = country`，`count` 支持整数、变量和 `all`；
   - `triggers.cwt` 将 `has_free_slot_for_building` 绑定为 `<building>`；
   - `combined_emitter_reach_score` 复用 `combined_emitter_reach` 的 `ideology` / `limit` 结构，但按原版调用现场把 `limit` 的 `push_scope` 设为 `colony`（调用方以 `is_scope_type = colony` 与 `is_planet_class = pc_ark` 过滤 arkship），数值字段使用 `float_value_field`。
3. **Shader ABI**：接受 `shader-abi-sync` 的自动重锚，仅更新 `config/shader/` 中的版本戳、可执行文件指纹与条目版本字段；479 条条目全部 carried，13 条 renderer contract 全部保留。
4. **验证闭环**：先以未修改规则跑原版全量 CSV 基线，再复跑差集审计，确认没有新增诊断。

## Alternatives considered

1. **直接复用 `combined_emitter_reach` 的 `## push_scope = galactic_object`**：否决。原版 `combined_emitter_reach_score` 的 `limit` 内使用 `is_scope_type = colony` 和 `is_planet_class = pc_ark`，若把 limit 推入 galactic object 会与调用现场不一致。
2. **为通过扫描使用 `scalar` 或 `value_field` 兜底**：否决。`has_free_slot_for_building` 只接受建筑 ID，必须绑定 `<building>`；score 是有小数语义的数值字段，使用 `float_value_field` 保留数值约束。
3. **用本机 `script_documentation/modifiers.log` 整量覆盖裁剪基线**：否决。会重新引入动态 modifier 与无关日志噪音，违反既有“动态模式归 CWT、静态基线精确裁剪”边界。
4. **改动解析器或放宽校验以消除原版诊断**：不采用。本次新增项都能由规则/日志补齐，原版全量复跑差集为纯消减，没有需要修改 `submodules/cwtools` 的引擎缺陷。

## Consequences

- `rules-sync report` 恢复为 `trigger +0 -0 ~0`、`effect +0 -0 ~0`、`modifier +0 -0 ~0`、`scope +0 -0 ~0`，`folders with findings: 0`，`scope contracts missing: 0`。
- 原版全量校验诊断由 3930 条降至 3917 条；非本地化 Error 由 146 条降至 133 条。差集为移除 13 条、新增 0 条，移除项全部是未注册命令导致的 `CW262`/`CW263`/`CW267`。
- `CwtLanguageSemantics.Tests.fsx` 92/92、`StellarisConfigLogs.Tests.fsx` 8/8、`npm run test:rules-sync` 60/60 通过；`gui --ci`、`stale-fields --ci` 退出码为 0。
- 后续若 4.6.1 的 `combined_emitter_reach` 也有原版调用，应使用与 score 相同的 colony limit 契约，而不是沿用旧的 galactic object 标注。
