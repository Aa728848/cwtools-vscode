# 2026-12-29：Stellaris 4.6 / 4.6.2 规则与 `override_modes.cwt` 核查修复

## 核查基准

- 反编译源码：`C:\Users\A\Documents\ChatGPT\anti_stellaris\stellaris_4.6_source.cpp`（4.6.0）
- 本地游戏本体：`D:\Steam\steamapps\common\Stellaris`（`Corona Borealis v4.6.2 (9281)`）
- 规则仓库：`submodules/cwtools-stellaris-config/config/`
- 原则：**谨慎确认**；凡仅 4.6.0 源码未见而 4.6.2 本体或近期同步提交存在的条目一律保留；无法 100% 实锤覆盖策略的保留 `UNKNOWN`。

## 核心引擎机制结论

1. **VFS 枚举与加载顺序**：`VFSEnumerateFiles` 对相对路径执行 `std::__stable_sort`（字典升序），同名相对路径文件由 Mod 覆盖原版；通用加载器 `FUN_00c2d320` + `FUN_00c2d3f0` 按索引从 `0` 正序遍历调用 `ReadFile`（`00_` 先加载，`99_`/`zz_` 后加载）。
2. **`TSingleObjectGameDatabase` 默认策略**：基类 `game_singleobjectdatabase.h:0xac` 在发现同名键时输出 `"Object with key: %s already exists, using the one at %s"`，随后析构旧对象、`memset` 清零、重新构造并读取新定义，即 **`LIOS`**。
3. **全文件反向扫描确认重写 `OnDuplicateObject` 的 6 个 `MERGE` 数据库**：
   - `common/governments/authorities`（`FUN_00da4d20`, `CGovernmentAuthorityType`）— 原误标 `FIOS`
   - `common/species_classes`（`FUN_011e6160`, `CSpeciesClass`）— 原误标 `LIOS`
   - `common/economic_plans`（`FUN_01988230`, `CAIEconomicPlan`；注：顶层计划合并，子计划重复报警告并取较后结束者）— 原误标 `LIOS`
   - `common/country_limits/ownership_limits`（`FUN_010148a0`）— 原已是 `MERGE`
   - `common/portrait_categories`（`FUN_011f0d00`, `CSpeciesPortraitCategory`）— 原缺失
   - `common/portrait_sets`（`FUN_011f8be0`, `CPortraitSet`）— 原缺失
4. **tag-only `MERGE`（3 个）**：`common/component_tags`（`SComponentTag::RegisterTag`）、`common/job_tags`（`param_3=1`）、`common/trait_tags`（`param_3=1`）。
5. **自定义 `ReadFile` / 查找行为确认**：
   - `FIOS`：`events`（`eventmanager.cpp:0x1b6`）、`common/solar_system_initializers`（`prescripted_systems.cpp:0x3a6`）、`common/scripted_variables`（`RegisterVariableInList` + 顺序查找）、`common/scripted_loc`（`std::_Hashtable::_M_emplace`）、`common/component_sets`（`FUN_01d74180`）、`common/component_templates`（`FUN_01d74770`）、`common/global_ship_designs`（`FindEventShipDesign` 从索引 `0` 正序查找返回首条）。
   - `DUPL`：`common/terraform`（`FUN_012dda80`）、`common/ambient_objects`（`FUN_01a96230`）、`common/diplo_phrases`（`FUN_016e2070`）、`common/precursor_civilizations`（`FUN_010c3d20`）。
   - `MERGE`（无查重追加 / 按名合并）：`common/on_actions`（`FUN_00fcbca0` + `COnActionList::ReadEvents`）、`common/colors`（`CColorsDatabase::Init`）、`common/gamesetup_settings`（`FUN_020f46c0`）、`common/random_names`、`common/random_names/base`、`common/species_names`（`ReadNameCollection`）。

## 已修复文件

1. `submodules/cwtools-stellaris-config/config/override_modes.cwt`（保持 CRLF、无 BOM）：
   - 修正 `common/governments/authorities`、`common/species_classes`、`common/economic_plans` 为 `MERGE`；
   - 将旧拼写 `common/diplomatic_economy` 更新为 4.6/4.6.2 实际目录名 `common/diplomacy_economy`（`LIOS`），为 4.6 已移除的 `common/mandates`、`common/subjects`、`common/trade_conversions` 添加注释说明；
   - 将 41 个 `UNKNOWN` 中的 39 个补齐为源码实锤策略（5 `MERGE` + 3 `DUPL` + 31 `LIOS`）；保留 `common/message_types`（独立 `CMessageSystem` 哈希表，本次未确认插入体）与 `common/missions`（纯容器目录）为 `UNKNOWN`；
   - 补齐本地 4.6.2 实际存在但原规则缺失的 43 个非容器、`inline_scripts` 子目录以外的目录（2 `MERGE` + 41 `LIOS`；`common/game_concepts` 与 `common/timeline_events` 注明 `0x1bc` 动态创建分支保留首项、常规同名键走 `0xac` 覆盖）。
2. `submodules/cwtools-stellaris-config/config/localisation.cwt`（LF、无 BOM）：
   - 去掉 `GetRulerName` 重复的 `army` 与重复定义的 `GetGovernmentName`；
   - 合并重复两行的 `GetOwnerName` / `GetControllerName` 为 `{ planet colony }`；
   - 对照 `config/logs/localizations.log` 补齐 `GetClassAdj`（`colony`）、`GetNamePersistent`（`ideology`）、`GetType`（`pop_faction`，保留 `cosmic_storm`）、`GetDescription`（`debris`，保留 `situation`）；
   - 补齐经本地 4.6.2 `localisation/english` 实测使用的 `GetLastTenetName`（`country`）与 `GetAssociatedEthicName`（`ideology`）；
   - 为 `localisation_links` 中的死条目 `Job` 添加说明注释（`UtilityParser.fs:getLocLinks` 要求 `input_scopes`/`output_scope` 块，当前静默忽略）。
3. `submodules/cwtools-stellaris-config/config/scopes.cwt`（LF、无 BOM）：
   - 去掉 `scope_groups.target_planet` 中重复的 `planet`；
   - 保留 `"Thrid Damage Country"` 不动（与 `submodules/cwtools/CWTools/Common/STLConstants.fs:50` 保持一致）。
4. `submodules/cwtools-stellaris-config/config/scope_changes.cwt`（CRLF、无 BOM）：
   - `count_bypass_in_system`：去掉重复 `count = value[variable]`，修正 `limit` 的 `push_scope` 为 `bypass`（源码 `BypassInSystem = 0x1000`）；
   - `any_bypass_in_system`：修正 `push_scope` 为 `bypass`（`0x1000`）；
   - `every_owned_leader`：修正注释笔误（`"a random leader"` → `"each leader"`）；
   - `every/ordered/random/any/count_system_planet_colony`：`push_scope` 修正为 `colony`（`SystemPlanetColony = 0x10000000000`）；
   - `count_system_ship_colony`：`limit` 的 `push_scope` 修正为 `colony`（`SystemShipColony = 0x10000000000`）。

## 谨慎保留未改、待用户确认的差异项

- `common/section_templates`（现标 `NO`）：4.6 源码 `FUN_01d73b00` 实际在正常加载遇到同名时打印重复警告并跳过新条目（等效 `FIOS`）。
- `common/traits`（现标 `NO`）、`common/name_lists`（现标 `DUPL`）、`common/strategic_resources`（现标 `DUPL`）、`common/event_chains` / `common/ship_behaviors` / `common/start_screen_messages`（现标 `FIOS`）：4.6 源码均仅见 `TSingleObjectGameDatabase` 默认 `0xac` 覆盖分支，未发现额外拦截函数；`common/special_projects`（现标 `FIOS`）为自定义 `ReadFile` 无查重直接入数组。因属于长期社区保守标记，未擅自改写。
- `localizations.log` 中其余 9 个缺失命令（`GetPreCommunicationName` 因 `Patron Relation` 作用域未入 `scopes.cwt`，其余 8 个未在 4.6.2 英文文本中命中直接用法）本次未强行补入。

## 未覆盖边界

- 未进入 VS Code 实机与《群星》本体运行游戏验证上述目录覆盖及脚本诊断表现（特别是 `common/governments/authorities`、`common/species_classes`、`common/economic_plans` 与 `common/portrait_*` 的实际合并行为）。
