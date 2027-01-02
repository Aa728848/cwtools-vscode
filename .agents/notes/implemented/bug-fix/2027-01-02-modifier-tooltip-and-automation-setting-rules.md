# Agent Note: Modifier 内嵌 tooltip 字段与 automation_setting 动态值规则修正

Status: implemented

## Problem

用户反馈 Ancient Empire 2.3（Workshop 2389589691）的两类 CWTools 报错：

- `triggered_planet_modifier = { modifier = { custom_tooltip = ... show_only_custom_tooltip = yes ... } }` 与 `triggered_country_modifier = { modifier = { custom_tooltip = ... show_only_custom_tooltip = yes ... } }` 被报 `CW262` / `CW274`，提示 `custom_tooltip is unexpected in modifier`、`show_only_custom_tooltip is unexpected in modifier`；
- `automation_setting = ag_survey_priority_megastructure` 与 `has_automation_setting = ag_survey_priority_megastructure` 被报 `Expecting a "automation_settings" value, e.g. "unsurveyed_targets"`。

对照 `C:\Users\A\Documents\ChatGPT\anti_stellaris\stellaris4.6.2.cpp` 后确认两者都是规则误报：

- `CModifier::TryReadMember` 在 `L1079843` 统一读取 modifier 键；`FUN_01555eb0`（`L2166601`）与 `FUN_0128c470`（`L1636290`）先消费 modifier 的 tooltip 元数据，其余键才回落到 `CModifier::ReadMember`。`CTriggeredModifierBase<CStaticModifier>::ReadMember`（`L1776019`）所在的 triggered-modifier 路径复用同一套解析器，因此内嵌 `modifier = { ... }` 同样接受这些字段。原版脚本本身也在 `modifier = { ... }` 内使用它们，例如 `common/council_agendas/05_council_agendas_nomads_dlc.txt:16-19` 与 `common/edicts/00_edicts.txt:557-561`。
- `CHasAutomationSettingTrigger::Assign`（`L7023357`）把任意字符串存入 setting；`PostValidate`（`L7023387`）只检查非空。`scripted_action.cpp` 的 automation 选项加载也只对空的 `automation_setting` 报错（`L1386110` 附近），没有枚举限制。setting 名由脚本 `option` 自行定义，也可只在 trigger 中出现。

因此 Mod 中 `custom_tooltip` / `show_only_custom_tooltip` 写在 `modifier = {}` 内、以及自定义 `automation_setting` 名都符合 4.6.2 引擎行为，问题在 CWT 规则把共享 modifier alias 限定得过窄，并把可扩展的 setting 名绑定到封闭枚举。

## Decision

只修 CWT 规则，不改 Mod 源文件：

- `submodules/cwtools-stellaris-config/config/modifier.cwt` 的共享 `alias[modifier]` 增加 `custom_tooltip = localisation` 与 `show_only_custom_tooltip = bool`。这样所有通过 `alias_name[modifier]` 展开的 modifier 块（含 triggered_planet_modifier、triggered_country_modifier 的内嵌 `modifier = { ... }`）都接受这两个字段；类型仍分别绑定 `localisation` / `bool`。
- `config/triggers.cwt` 中 `alias[trigger:has_automation_setting]` 从 `enum[automation_settings]` 改为 `value_set[automation_setting]`。
- `config/common/00_small_types_consolidated.cwt` 中脚本动作 `option` 的 `automation_setting` 字段从 `enum[automation_settings]` 改为 `value_set[automation_setting]`，使其成为 setting 名的主要声明位置。

使用 `value_set[automation_setting]` 而不是 `value[automation_setting]` 作为 trigger 的右值：引擎只比较字符串、不要求该 setting 在某个 option 中声明；Mod 中 `ag_avoid_hostile_fleet` 就只在 `common/scripted_triggers/ag_scripted_action_triggers.txt` 的 trigger 里出现，用 `value[...]` 会重新产生 `CW240` 误报。

## Alternatives considered

- **修改 Mod，把 `custom_tooltip` / `show_only_custom_tooltip` 移到 triggered modifier 顶层或删除**：否决。原版和反编译源码都证明共享 modifier 解析器读取这两个字段，移动会改变 Mod 的 tooltip 行为，且无法解释原版同类写法。
- **把缺失字段声明为 `scalar`**：否决。`custom_tooltip` 是本地化键、`show_only_custom_tooltip` 是布尔，保留强类型可继续获得补全和引用校验。
- **把 `has_automation_setting` 保持为枚举，仅给 Mod 增加枚举项**：否决。setting 名是 Mod 可扩展值，写死在规则枚举中会让后续 Mod 继续误报；`value_set` 与 flag 等动态值使用同一模型。
- **修改 `submodules/cwtools` 验证引擎**：未采用。原版全量校验差集为零，问题完全属于规则层。

## Consequences

- Mod 目录作为独立根运行修复前 CWToolsCLI：`custom_tooltip is unexpected` 70 条、`show_only_custom_tooltip is unexpected` 52 条、`automation_settings` 相关 39 条；修复后三类均为 0。该次验证只加载 Mod 根目录，缺少原版交叉引用仍会产生其它噪声，诊断行数 243274 → 243224（净减 50）。
- 原版 Stellaris 4.6.2 全量 `CWToolsCLI validate all` 在修复前后 CSV 完全相同（10850 行，新增 0 条、移除 0 条），说明放宽共享 `alias[modifier]` 未引入重复匹配或其它原版回归。
- `CwtLanguageSemantics.Tests.fsx` 92/92、`StellarisConfigLogs.Tests.fsx` 8/8、`npm run test:rules-sync` 65/65 通过。
- 未进入游戏做实机验证；结论基于 4.6.2 反编译源码、原版脚本现场与 CWToolsCLI 诊断。
