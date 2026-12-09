# Agent Note: Stellaris v4.6.2 规则同步与增量补全

Status: implemented

## Problem

本机 Stellaris 由 `v4.6.1` 升级至 `v4.6.2` 后，`rules-sync report` 检出新的脚本契约漂移：

- Trigger 新增 `has_pop_category`，`count_species_on_council` 描述补充了“including the ruler”；
- Effect 新增 `switch_to_ideology`；`change_government` 新增 `add_civic` 形式，`convert_to_ideology` 新增 `percentage` 并与 `amount` 二选一；
- 新增 7 个按 ethic 生成的殖民地修饰符 `colony_<ethic>_ideological_reach_add`；
- `ai_budget`、`defines`、`on_actions`、`starbase_levels` 存在未覆盖字段或子类型；
- Shader ABI 目录仍锚定 `4.6.1`，游戏可执行文件指纹已变化。

这些差异已在 4.6.2 原版脚本中实际使用。若不补齐，会产生 `CW262`/`CW263` 未知字段或命令误报。

## Decision

延续 [Stellaris v4.6.1 规则同步](./2026-12-03-stellaris-v4.6.1-rules-sync.md) 的增量路径，只同步本次检出的差异：

1. **文档日志基线**：在 `config/logs/trigger_docs.log` 的正确 Trigger/Effect 分区补入 `has_pop_category` 与 `switch_to_ideology`，更新 `count_species_on_council` 描述、`change_government` 的 `add_civic` 形式和 `convert_to_ideology` 的 `amount OR percentage` 参数。
2. **命令强类型**：
   - `triggers.cwt` 将 `has_pop_category` 声明为 `bool`；
   - `effects.cwt` 将 `switch_to_ideology.from/to` 绑定为 `scope[ideology]`，`amount` 绑定为 `int_value_field`，`percentage` 绑定为 `value_field[0.0..1.0]`；
   - `convert_to_ideology` 同步采用可选 `amount`/`percentage`；`change_government.add_civic` 绑定为 `<civic_or_origin.civic>`。
3. **动态修饰符边界**：7 个 `colony_<ethic>_ideological_reach_add` 由 `common/ethics.cwt` 的 `colony_$_ideological_reach_add` 模式生成，不向裁剪基线 `modifiers.log` 追加 7 条静态条目。
4. **Common 字段与作用域**：
   - `ai_budget.require_usable_edict` 声明为可选 `bool`；
   - `defines.cwt` 补齐 1 个 policy flag、1 个 `value[war_flag]` 和 4 个 AI market 数值/列表 define；
   - `starbase_level.prevents_army_landing` 声明为可选 `bool`；
   - `on_actions.cwt` 补齐 `on_forced_species_integration` 与 3 个 Horizon Needle on_action 的 `replace_scope`，并将已移除的两个 Cosmogenesis on_action 改为 `obsolete_keys` 迁移提示。
5. **Shader ABI**：接受 `shader-abi-sync` 的自动重锚，仅更新版本戳、启动器与可执行文件指纹；479 条目全部 carried，13 条 renderer contract 全部保留，零新增、零删除。
6. **验证闭环**：先采集未改规则的原版全量 CSV，再复跑并逐条审计差集；所有新增诊断必须为零。

## Alternatives considered

1. **用 `scalar` 或整量覆盖日志快速清零**：否决。7 个修饰符具有明确的 ethic 动态模式，命令参数也都有原版文档和调用现场可核实；强类型与裁剪日志边界不应为同步速度让步。
2. **继续把两个已移除的 Cosmogenesis on_action 保留为有效 subtype**：否决。4.6.2 原版已不再定义它们；改为 `obsolete_keys` 可让旧 Mod 得到明确迁移提示，同时不再把它们推荐为有效引擎 on_action。
3. **对 Horizon Needle on_action 使用宽泛的 planet/fleet 联合作用域**：否决。`scripted_actions/00_paragons.txt` 明确给出两个 planet action 与一个 fleet action，且对应事件分别使用 `carrier_event`/`fleet_event`；按实际 `scope` 与 `from = triggering fleet` 声明更精确。
4. **修改 `submodules/cwtools` 解析器或验证引擎**：不采用。原版全量差集为纯消减且新增为零，本次没有需要归因为解析器/引擎缺陷的诊断。

## Consequences

- `rules-sync report` 恢复为 `trigger +0 -0 ~0`、`effect +0 -0 ~0`、`modifier +0 -0 ~0`、`scope +0 -0 ~0`，参数漂移均为 `~0`，`folders with findings: 0`，`scope contracts missing: 0`。
- GUI 审计为 `uncovered_types=0`、`uncovered_props=0`，7 个追踪窗口 `(+0 -0)`；陈旧字段审计为 `removed_from_engine=0`。
- 原版全量校验诊断由 3984 条降至 3955 条，净消 29 条；非本地化 Error 由 203 条降至 174 条，非 `CW100` Warning 保持 260 条，`CW274` 与 `CW268` 均为 0。
- Before/After 差集为移除 29 条、新增 0 条。移除项全部是本次补齐的 AI budget、defines、starbase、命令参数或新命令规则所消除的 `CW262`/`CW263`，没有新增回归。
- `CwtLanguageSemantics.Tests.fsx` 92/92、`StellarisConfigLogs.Tests.fsx` 8/8、`npm run test:rules-sync` 63/63 通过；`npm run compile`、`npm run typecheck:test`、`gui --ci`、`stale-fields --ci` 均退出码 0。
- 本次未改动 `submodules/cwtools`，因此没有新的解析器/验证引擎行为需要纳入 `CWToolsTests` 回归套件。
