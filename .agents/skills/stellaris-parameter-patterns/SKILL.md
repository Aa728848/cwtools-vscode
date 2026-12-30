---
name: stellaris-parameter-patterns
description: >-
  Stellaris / Clausewitz 全机制参数化与传参模式知识库（实测总结自 Kuat Ancient Empire 与 Ancient Empire 2389589691）。涵盖 `@var` / `@[...]` 内联算式、`inline_script` `$PARAM$`、`scripted_effects`/`scripted_triggers` 默认值 `$PARAM|default$` 与条件块 `[[PARAM]...]` / `[[!PARAM]...]`、`script_values` 管道传参 `value:fn|ARG|val|`、`variable` 模拟数组、`trigger:`/`modifier:` 直读、`export_trigger_value_to_variable`、`event_target`/`global_event_target`、关系旗标 `@scope`、定时旗标、安全作用域 `?=` 及本地化 `$KEY$`/`[Scope.Cmd]`。凡涉及 Stellaris 脚本传参选型、默认值、动态拼接或跨作用域取值时加载本技能。
allowed-tools: read_file, write_file, edit_file, query_cwt_schema, query_rules, explain_scope, get_diagnostics
capability-domain: paradox
---

# Stellaris 参数化与传参模式技能

本技能汇总自 **Kuat Ancient Empire** 与 **Ancient Empire (`2389589691`)** 两个大型 mod 的一手实测语法与用法统计，覆盖 Stellaris 脚本体系中除 `inline_script` 之外的**全部主要参数与动态传递机制**。`inline_script` 目录分层与重构闭环详规见姊妹技能 [stellaris-inline-script-templating](../stellaris-inline-script-templating/SKILL.md)。

---

## 1. 参数机制能力总表（先选型再动手）

| 机制 | 求值时机 | 支持 `$P\|default$` | 支持 `[[P]...]` / `[[!P]...]` | 动态作用域/运行期状态 | 典型用途 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `@var` / `@[ expr ]` | 解析期（静态） | — | — | ❌ | 常量、造价、冷却天数、缩放系数算式 |
| `inline_script` (`$P$`) | 解析期（文本替换） | ❌（实测 0 处） | ❌（实测 0 处） | ❌ | 跨文件复用结构块、动态选择 `sub/` 子模板 |
| `scripted_effects` / `scripted_triggers` | 调用展开期 | ✅ | ✅ | 配合作用域/变量 | 可选参数效果函数、触发器函数、变长参数构造 |
| `script_values` (`value:fn\|K\|V\|`) | 运行期动态求值 | ✅ | ✅ | ✅ | 数值公式、倍率修正、条件封顶、跨作用域取值 |
| `variable` | 运行期持久状态 | — | — | ✅ | 计数器、UI 配置、十进制模拟数组 |
| `trigger:` / `modifier:` 直读 | 运行期动态读取 | — | — | ✅ | `mult = trigger:planet_size`、`owner.modifier:...` |
| `export_trigger_value_to_variable` | 运行期写入变量 | — | — | ✅ | 带 `parameters = { ... }` 的触发器数值导出 |
| `event_target:` / `global_event_target:` | 运行期对象引用 | — | — | ✅ | 跨事件/跨效果传递国家、星球、星系、舰船 |
| `flag@<scope>` / `target_@<scope>` | 运行期关系标识 | — | — | ✅ | 绑定两个实体间的状态标记或关联对象 |
| `set_timed_*_flag` | 运行期带过期时间 | — | — | ✅ | 冷却锁、互斥锁（常配 `days = @var`） |
| `<scope>? = { ... }` | 运行期安全导航 | — | — | ✅ | 4.x 安全访问可能不存在的作用域 |
| `.yml` `$KEY$` / `[Scope.Cmd]` | 本地化渲染期 | — | — | `[Scope.Cmd]` ✅ | 文本复用、动态名字、带状态 tooltip |

> **关键实证**：两个大型 mod 的 `common/inline_scripts/` 中 `$P|default$` 与 `[[P]...]` 出现次数均为 **`0`**；它们仅用于 `scripted_effects` / `scripted_triggers` / `script_values`。在 `inline_script` 里请改用 `sub/*_yes.txt` 与空文件 `sub/*_no.txt` 模拟可选参数。

---

## 2. 解析期静态参数

### 2.1 `@var` 常量与 `@[ ... ]` 内联算式
- **全局常量**：`common/scripted_variables/*.txt`（跨文件可用，如 `@building_the_VSDD_cost = 120000`、`@ag_ancient_ringworld_jumpdrive_cooldown`）。
- **文件级常量**：写在单个 `.txt` 顶部，仅本文件**自身 `CReader`** 生效（如 `@entity_x = 0`、`@subsidy_multiplier_basic = 0.15`）；**不会**被该文件调用的 `inline_script` 继承，也**不会**在模板与调用方/子模板之间双向传播（`CW297`）。被 `inline_script` 直接引用的常量必须放在 `common/scripted_variables/*.txt`，或改为由调用方以 `PARAM = @local_var` 传参（实参会在调用方 `CReader` 中先求值再替换）。
- **内联算式 `@[ ... ]`**：加载期求值，适合基于基础变量派生缩放值：
  ```pdx
  subtract_variable = {
      which = ag_auto_starbase_dp_starbase_use
      value = @[ 8 * ag_ship_size_factor ]
  }
  power = @[ kuat_$kuat_index$_$kuat_weapon_type$_$kuat_weapon_name$_power * kuat_$kuat_index$_power_multiplier * kuat_component_$kuat_size$_power_factor ]
  ```
- **注意**：`@[ ... ]` 中只能引用解析期 `@变量`（不带 `@` 前缀，区分大小写，首字符 `[A-Za-z]`）或宏替换后的字面量，不能直接放运行期变量（如星球人口数）；完整支持 `+ - * / %`、`(...)` 与 `|...|` 绝对值，详规与 4.6 源码真实边界见 [stellaris-expression-patterns](../stellaris-expression-patterns/SKILL.md) §1.1。

### 2.2 复合键拼接（`@prefix_$PARAM$_suffix`）
本项目 `components/` 与古代帝国 `buildings/`、`script_values/` 大量使用参数拼接常量名、变量名或修正名，使一份模板驱动一整族数值表：

```pdx
# inline_script / 武器属性表
hull_damage = @kuat_$kuat_index$_$kuat_weapon_type$_$kuat_weapon_name$_hull_damage

# script_values / 资源公式（古代帝国 ag_alpha_values.txt）
mult = ag_alpha_psionic_conduit_$ag_resource$_percent
mult = @ag_alpha_psionic_conduit_$ag_resource$_produce
add = modifier:country_$ag_resource$_produces_mult
```

- **引号与拼接说明**：引号内参数（如 `"wg_crisis$CURRENT$.5.name"`、`name = "$NAME$"`）在 Stellaris 引擎中合法有效、**并非违规**。当目标字段不需要引号且传入值不含空格时，新建模板可优先采用无引号拼接（如 `@prefix_$TIER$`、`$SCOPE$.value:foo`、`<dir>/sub/foo_$MODE$`），更简洁且不易被旧工具误判。

### 2.3 群星 4.6 引号允许 / 禁止 / 冗余矩阵（`CW294` / `CW295`）

- **词法层实证**：双引号 token `"..."` 会剥离外层引号、强制设为字符串类型 `0xf` 且 `isQuoted = 1`；引号内仅支持 `\\` 和 `\"` 两种转义。无引号 token 遇空白或 `! " # ( ) , ; < = > { }` 截断（`.`、`:`、`/`、`@`、`-`、`$`、`|`、`[`、`]` 均非分隔符），纯数字标记为数字类型 `0xc` 且 `isQuoted = 0`。

| 分类 | 典型写法 | 行为 / 诊断 |
| :--- | :--- | :--- |
| **必须加引号** | 含空白或分隔符 `! " # ( ) , ; < = > { }` 的值（如 `"limit = { ... }"`、`log` 文本）、空字符串 `""`、要保留字面量 `@` 的显示文本、含 `\\`/`\"` 转义的文本、`.yml` 本地化值 | 缺引号会截断、报缺值或误展开（`.yml` 报 `CW268`） |
| **禁止加引号** | 非 `log` 的 `"@[ ... ]"`、非文本字段的 `"@var"`/`"@$PARAM$"`、`@var = "123"`、`value:fn\|ARG\|"val"\|` | **`CW294` Error**：跳过展开、存为字符串 `0xf` 导致 `@[...]` 回退 `0`，或管道保留字面量双引号 |
| **冗余可去引号** | 模板（`inline_scripts`/`scripted_effects`/`scripted_triggers`/`script_values`）内非文本/非可空字段的纯 `"$PARAM$"` | **`CW295` Info**：调用方实参已剥离外层引号，模板再包引号可能破坏 `@var`/`@[...]`、严格 `0xc` 数字校验或多值展开 |
| **合法注意项** | `"wg_crisis$CURRENT$.5.name"`、整个 `"value:fn\|ARG\|val\|"` | 引擎正常处理；但模板写 `"$P$"` 且实参含未转义 `"` 会破坏引号边界；`inline_script` 按原始字节流读取，**注释内 `$PARAM$` 也会被替换**，并按参数顺序串行替换 |

### 2.4 参数化堆栈递归深度上限总表（4.6 源码核实，`CW296`）

| 机制 | 4.6 硬上限 | 超限日志 / 后果 |
| :--- | :---: | :--- |
| `inline_script` | **无硬编码上限** | 读取期纯 C++ 调用栈递归，不占 `PostInit` 预算（工程建议 `≤ 4` 层） |
| `scripted_effect` | **`5` 层** | `CRITICAL: Max effects post init recursive depth of 5 reached...`（`CW296`） |
| `scripted_trigger` | **`10` 层** | `CRITICAL: Max triggers post init recursive depth of 10 reached...`（`CW296`） |
| `script_value` | **`10` 层** | `CRITICAL: Max script values post init recursive depth of 10 reached...`（`CW296`） |
| 本地化 `$KEY$` | **`98` 层**（`0x62`） | `Max recursive depth hit in string %s...`，输出 `MAX_RECURSIVE_DEPTH`（`CW259`） |

---

## 3. 脚本函数参数（`scripted_effects` / `scripted_triggers` / `script_values`）

### 3.1 默认值语法 `$PARAM|default$`
在 `scripted_effects`、`scripted_triggers` 和 `script_values` 中，参数未传时自动回退默认值：

```pdx
# 布尔开关默认 no（古代帝国 ag__scripted_effects.txt）
AND = { always = $ag_requires_no_wormhole|no$ has_natural_wormhole = yes }
always = $ag_avoid_colonies|no$

# 数值默认 25（Kuat）
[[Location] set_location = { target = $Location$ distance = $DISTANCE|25$ angle = random }]

# 作用域默认 prev，并直接拼入关系旗标（Kuat）
remove_fleet_flag = kuat_super_flagship_$ID$_enough_support_@$SCOPE|prev$

# 调用下游函数时透传默认值
ESDD = $ESDD|no$

# script_values 中配合 modifier（古代帝国 ag_alpha_values.txt）
modifier = { max = 100 always = $ag_capped|no$ }
```

### 3.2 可选参数块 `[[PARAM] ... ]` 与否定块 `[[!PARAM] ... ]`
只有传入 `PARAM` 时才保留括号内脚本；加 `!` 表示未传 `PARAM` 时才保留：

```pdx
# 1. 可选条件块（script_values，Kuat exe_kuat_value.txt）
[[kuat_min] min = $kuat_min$ ]

# 2. 变长参数构造函数（Kuat kuat_array_standard_effects.txt）
kuat_new_array = {
    optimize_memory
    set_variable = { which = $ARRAY$ value = $SIZE$ }
    [[i0] set_variable = { which = $ARRAY$_0 value = $i0$ }]
    [[i1] set_variable = { which = $ARRAY$_1 value = $i1$ }]
    # ... 最多 i9
}

# 3. 否定可选块（古代帝国 ag__scripted_effects.txt）
[[!ag_disable_type] change_variable = { which = ag_disable_common value = 1 } ]

# 4. 可选前缀拼接进日志字符串（古代帝国）
spy_network = { log = "[[ag_prifix]$ag_prifix$: ]spy_network scope\n" }
```

### 3.3 `script_values` 管道传参 `value:fn|ARG1|val1|ARG2|val2|`
向 `common/script_values/` 传入命名参数（末尾**必须带收尾 `|`**），可前置作用域链：

```pdx
# 单参数修正倍率（古代帝国）
mult = value:ag_modifier_mult_multiplier|ag_modifier|ag_ancient_building_base_produce_mult|

# 多参数嵌套（Kuat exe_kuat_value.txt）
divide = value:kuat_modifier_mult_add|kuat_modifier|$kuat_modifier$|kuat_min|1|

# 前置作用域链 + 管道传参
mult = owner.value:ag_alpha_psionic_conduit_produce_jobs_bonus|ag_resource|$ag_resource$|
mult = event_target:kuat_station_player.owner.value:kuat_modifier_mult_add|kuat_modifier|kuat_support_battle_mult|

# 直接写入变量
change_variable = {
    which = ag_alpha_psionic_conduit_stability
    value = value:ag_alpha_psionic_conduit_unstability|ag_resource|$ag_index$|
}
```

---

## 4. 运行期数值读取与变量模拟数组

### 4.1 变量操作与模拟数组
- 写入变量前先用 `is_variable_set` 判空保护，避免未初始化报警或逻辑错误：
  ```pdx
  if = { limit = { NOT = { is_variable_set = ag_alpha_psionic_conduit_$ag_index$_percent } }
      set_variable = { which = ag_alpha_psionic_conduit_$ag_index$_percent value = 0 }
  }
  ```
- **十进制拆位数组模式**（Kuat `common/scripted_effects/kuat_array_standard_effects.txt`）：
  - 以 `$ARRAY$` 存长度，`$ARRAY$_0` .. `$ARRAY$_9` 存元素；
  - 用 `kuat_get_digits` 将动态变量值拆成个/十/百/千位，配合 `inline_scripts/kuat_reasearch_event/*_Configs/`（4 阶 `S2 → S3 → S4` 展开，控制栈深 `≤ 4`）实现 `0~9999` 动态索引读写与清除。
  - **重要约束**：所有数组变量必须处于同一作用域（scope）内，否则无法读取。

### 4.2 `trigger:` / `modifier:` 直读表达式
无需提前 `export` 到变量即可直接参与 `mult`、`add`、`set_variable`、`check_variable`：

```pdx
mult = trigger:planet_size
check_variable = { which = ag_num_tmp value < carrier.trigger:planet_size }
root = { change_variable = { which = destroyed_fleet value = prev.trigger:num_ships } }

mult = owner.modifier:ag_bonus_automated_workforce_mult_effect
set_variable = { which = weapon_type_$TYPE$_weapon_fire_rate_mult_value value = modifier:weapon_type_$TYPE$_weapon_fire_rate_mult }
```

### 4.3 `export_trigger_value_to_variable`
当触发器需要传入 `parameters = { ... }` 子参数时，用导出效果写入变量（古代帝国 `160` 处）：

```pdx
export_trigger_value_to_variable = {
    trigger = num_districts
    parameters = { type = any }
    variable = ag_num_districts
}
```

---

## 5. 动态对象、关系旗标与安全作用域

### 5.1 `event_target:` vs `global_event_target:`
- **`save_event_target_as`**：仅在当前事件链/效果调用栈内有效，适合临时引用（如 `copy_ship`、轰炸目标、建造者），不会污染全局命名空间。
- **`save_global_event_target_as`**：全局持久，适合跨事件、跨 UI 或唯一实体（如 `Kuat_structure_5`、`ag_riikinak_colony_planet`），但务必加 mod 专属前缀防冲突。

### 5.2 关系旗标与关系目标 `@<scope>`
将对象引用拼到旗标名或 `event_target` 名末尾，用于“A 对 B”的成对绑定（古代帝国 `935` 处、Kuat `86` 处）：

```pdx
# 旗标绑定对象
set_ambient_object_flag = kuat_planet_shield_effect_object_@root
has_country_flag = ag_fallen_empire_capital_site@from.planet

# 配合默认参数
remove_fleet_flag = kuat_super_flagship_$ID$_enough_support_@$SCOPE|prev$

# event_target 绑定对象
limit = { NOT = { exists = event_target:kuat_battle_disable_ship_at_health_ship_copy_@prev } }
```

### 5.3 定时旗标（带 `@var` 冷却）
```pdx
set_timed_global_flag = { flag = kuat_mutex_flag days = 1 }
set_timed_star_flag = { flag = ag_ancient_ringworld_system_jumpdrive_cooldown days = @ag_ancient_ringworld_jumpdrive_cooldown }
```

### 5.4 安全可选作用域 `?=`（Stellaris 4.x）
在对象可能缺失时避免触发错误日志（Kuat `2,193` 处）：

```pdx
owner? = { is_ai = no }
space_owner? = { NOT = { is_same_value = from.owner } }
controller? = { NOR = { ... } }
```

- **注意语义差异**：`owner? = { ... }` 与 `exists = owner owner = { ... }` 在工具检查与旧块结构上写法不同；批量模板化时不要把 `owner? =` 与 `exists = owner` 强行等同替换。

---

## 6. 文本、脚本动态名与本地化参数

- **`.yml` 宏引用 `$KEY$`**：复用其他本地化键（如 `"§HUnlocked Ship Type:§! $ag_alpha_psionic_container$"`）。
- **`.yml` 作用域命令 `[Scope.GetCmd]`**：渲染期读取实体名/变量/scripted_loc（如 `[From.GetName]`、`[Root.GetName]`、`[kuat_galatic_empire_e_area_system.GetName]`）。
- **脚本内动态文本**：
  ```pdx
  custom_tooltip = "[From.GetShroudCooldownDesc]"
  set_name = { key = "NAME_ag_observation_station_fleet" variable_string = "[Root.GetName]" }
  ```
- **编码铁律**：所有 `.yml` 文件必须保存并保留 **UTF-8 with BOM（`EF BB BF`）**，写入时优先使用 `write_localisation` 或显式保留 BOM。
- **表达式 × 参数组合**：当 `$PARAM$` 与 `@[...]`、`value:fn|ARG|$PARAM$|`、`complex_trigger_modifier`、`check_variable_arithmetic`、`[[P]...]` 或 `export_*_to_variable` 联合使用时，详见 [stellaris-expression-patterns](../stellaris-expression-patterns/SKILL.md) §7。

---

## 7. 常见反模式与避坑清单

1. **在 `inline_script` 里写 `[[PARAM]...]` 或 `$PARAM|default$`**：引擎行为不支持（两个项目实测均为 0 处）；请用 `sub/*_yes` / 空文件 `sub/*_no` 或改为 `scripted_effects`/`script_values`。
2. **引号参数误用（`CW294` / `CW295`）**：禁止写 `"@[...]"`、非文本 `"@var"`/`"@$PARAM$"`、`@var = "123"` 和管道内 `value:fn|ARG|"val"|`（`CW294` Error，详见 §2.3）；模板内非文本/非可空字段的纯 `"$PARAM$"` 建议去掉引号（`CW295` Info），仅在需要空格、空串或字面量 `@` 时保留。
3. **`value:fn|ARG|val` 漏写末尾 `|`** 或把运行期变量塞进 `@[...]` 算式。
4. **混用 `event_target` 与 `global_event_target`**：短期临时对象用全局目标会造成跨局/多实例串台与命名污染。
5. **变量运算前未 `is_variable_set` 判空**，或跨作用域读写同名模拟数组。
6. **把 `owner? =` 误当作普通 `exists = owner` 无脑合并**，或修改 `.yml` 时丢失 UTF-8 BOM。
7. **新增通用参数缺少 mod 前缀导致撞名**：新建模板与新增基础核心函数的参数应统一加 mod 标识前缀（如 `WSG_TIER`、`WSG_RESOURCE`），与所在模块既有大小写风格一致；但不要擅自改动 `HEAD` 既有模板的老参数或对外薄壳函数的原有参数名。
8. **嵌套模板批量改参串改或注释误伤**：批量重命名参数时须分两步——先按**目标子模板**的映射表只改调用块中的 `script` 路径和左侧参数键（绝不改右侧值或原版路径如 `trait/subtitle/council_*`），再按**父模板**映射表改自身的 `$P$`/`[[P]`；头部 `# 参数说明：` 块只替换明确的 `$OLD$` 引用，不要全文盲替换备注里的散落英文单词（如 `GFX ID` 中的 `ID`），且必须严格保留行尾换行符。
9. **纯字符串列表字段内部禁用 `inline_script`（`CW293`）**：`convert_to`、`building_sets`、`upgrades`、`prerequisites`、`zone_slots`、`size_restriction`、`class_restriction`、`tags`、`ai_tags`、`point_defence_targets` 在群星 4.6 源码中只逐项读取字面量字符串，不能在其 `{ ... }` 内写 `inline_script`；如需模板化，必须从外层定义块一级整块输出整个字段。
10. **超出 `PostInit` 递归深度上限或引入循环依赖（`CW296`）**：`scripted_effect` 严守 `≤ 5` 层、`scripted_trigger` 与 `script_value` 严守 `≤ 10` 层（本地化 `$KEY$` 上限 `98` 层）；`inline_script` 虽无硬编码上限，仍建议控制在 `≤ 4` 层。
11. **在 `inline_script` 中直接引用非全局 `@变量`（`CW297`）**：群星 4.6 `CreateInlineScriptReader` 为每次展开创建全新的 `CReader`（局部 `SReaderVariable` 表初始为空），**无法继承**调用方宿主文件或父模板定义的非全局 `@var`（含 `@[...]` 内引用的变量和动态拼接的 `@prefix_$PARAM$`）；模板自身定义的 `@var` 也不会回传调用方或传给子模板。须提升至 `common/scripted_variables/*.txt`，或通过调用参数 `PARAM = @local_var` 传入。
