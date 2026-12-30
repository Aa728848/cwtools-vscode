---
name: stellaris-expression-patterns
description: >-
  Stellaris / Clausewitz 脚本表达式实战手册（实测总结自 Kuat Ancient Empire 与 Ancient Empire 2389589691）。涵盖 `@[...]` 内联算术、`script_values` 顺序流水线（`add`/`mult`/`divide`/`pow`/`square_root`/`abs`/`floor`/`ceiling`/`round`/`min`/`max`/`set`/`factor`/`modifier`）、`complex_trigger_modifier` 复杂触发器聚合、变量算术与 `check_variable_arithmetic`、`check_modifier_value`、四大 `export_*_to_variable`、多级作用域链与 `?=`, 以及 `NOR`/`NAND`/`calc_true_if`/`count_*`/`switch`/`while` 等逻辑与控制流表达式。凡涉及编写或调试 Stellaris 数值公式、触发条件、权重计算或算术比较表达式时加载本技能。
allowed-tools: read_file, write_file, edit_file, query_cwt_schema, query_rules, explain_scope, get_diagnostics
capability-domain: paradox
---

# Stellaris 脚本表达式实战技能

本技能总结自 **Kuat Ancient Empire** 与 **Ancient Empire (`2389589691`)** 两个大型 mod 的一手实测统计，聚焦 **表达式怎么写、怎么算、怎么避坑**。参数与变量传递机制见 [stellaris-parameter-patterns](../stellaris-parameter-patterns/SKILL.md)，`inline_script` 模板化规范见 [stellaris-inline-script-templating](../stellaris-inline-script-templating/SKILL.md)。

---

## 1. 算术表达式三层分工

| 层次 | 语法 | 求值时机 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **内联静态算术** | `@[ 800 / 20 ]`、`@[ ( 8 * ag_ship_size_factor ) % 10 ]`、`@[ |a - b| ]` | 加载/解析期 | 常量派生、武器缩放、UI 常量 |
| **声明式流水线** | `common/script_values/`（`base`/`add`/`mult`/`pow`/`floor`…） | 运行期按需实时计算 | 修正倍率、战损模型、动态数量统计、AI 权重 |
| **指令式变量算术** | `change_variable` / `subtract_variable` / `multiply_variable` / `divide_variable` / `floor_variable` / `ceiling_variable` / `round_variable` | 运行期修改存档状态 | 累计计数、持久配置、数组下标拆位 |

### 1.1 `@[ ... ]` 内联算术完整规范（基于 Stellaris 4.6 反编译 `NMathParser`）

不要对 `@[ ... ]` 施加源码之外的人工限制；直接对照群星 4.6 `CReader::ParseAdvancedStatementWithVariables` 与 `NMathParser::SolveExpression<CFixedPoint>`：

- **完整支持的能力**：
  - **二元运算符**：`+`、`-`、`*`、`/`、`%`（取模，标准左结合与优先级：`* / %` 高于 `+ -`）。
  - **分组括号**：任意嵌套的圆括号 `(...)`（不要再限制写扁平式子）。
  - **绝对值 `|...|`**：支持 `|-5|`、`|3 - 10|`、同层并列 `|-3| + |2 - 7|` 以及跨圆括号层嵌套 **`|(|-3| - 5)|`**。
  - **空白与数字**：跳过全部空白（空格、Tab、换行等）；支持小数与前导小数点（如 `.5`、`-.5`）。
  - **数字负号前缀**：在开头、运算符后、`(` 后、左 `|` 后可紧跟负数字面量（如 `-5`、`3 * -1`、`2 + -4`、`base - neg`、`-var` 当 `var` 展开为正数时）。
- **源码真实边界（写错会失效或算错）**：
  1. **入口仅认 `@[ ... ]`**：4.6 源码不识别 `@\[ ... ]`，从 `@[` 读取到第一个 `]` 结束；空内容 `@[]` 原样返回 token。
  2. **无幂运算与内置函数**：不存在 `^` 幂运算及 `sin`/`cos`/`sqrt`/`floor`/`ceil`/`round`/`min`/`max` 等函数。
  3. **变量名与查找顺序**：变量名不带 `@` 前缀、**区分大小写**，首字符仅限 ASCII 字母 `[A-Za-z]`（不能以 `_` 开头），后续 `[A-Za-z0-9_]`（不含 `.`、`:`、`@`）；先查当前 `CReader` 局部表，再查 `common/scripted_variables/`。**注意**：`inline_script` 展开时新建独立 `CReader`，局部表初始为空，**不会继承**宿主文件或父模板定义的非全局 `@变量`（`CW297`），共享常量须放在 `common/scripted_variables/` 或通过参数传入。未找到打日志 `unknown variable` 并跳过该词，非数字打日志 `Variable ... is not a number` 并补 `0`。
  4. **绝对值同层直接嵌套会失败**：4.6 的 `parenDepth` 栈规则会把同一圆括号层级的第 2 个 `|` 一律判为右 `|`，因此 `||-3| - 5|` 失败，嵌套时必须用圆括号包裹内层：`|( |-3| - 5 )|`。
  5. **负号 `-` 的精确规则**：仅当前一个 token 为数字、`)` 或右 `|` 时，`-` 才是二元减号；其余位置 `-` 仅粘连**紧随其后**的数字/小数点（不跳空格）。因此 `-(1 + 2)`、`--5`、`-|-3|`、`+5`（无一元加号）、`- 5` 以及当 `neg` 为负数时的 `-neg`（展开为 `--5`）均不会按期望取反，应改写为 `0 - (1 + 2)`、`(1 + 2) * -1` 或 `0 - neg`。
  6. **精度与除零行为**：底层为 `CFixedPoint`（5 位小数，`× 100000`），字面量转换经 `float`；除零返回 `-0.00001`，取模 `% 0` 无保护，务必避免除数为 0。
  7. **同文件自引用限制**：`common/scripted_variables/` 内同一文件中的变量定义不能在 `@[ ... ]` 中引用同文件定义的 `@变量`。
  8. **引号会直接中断求值（`CW294`）**：禁止写 `"@[ ... ]"`（`log` 除外）、非文本 `"@var"` / `"@$PARAM$"`，以及 `@var = "123"`（带引号 token 标为 `isQuoted = 1` / `0xf` 而非数字 `0xc`，`@[...]` 引用时会报错并回退为 `0`）。

---

## 2. `script_values` 顺序流水线表达式

`script_values` **从上到下按书写顺序依次求值**（非传统四则运算符优先级），务必注意 `add` 与 `mult`/`divide` 的顺序：

### 2.1 高频算子速查（基于两项目实测）
- **初始化/重置**：`base = 0`（或 `$ag_base|1$`）、`set = 0`（强行覆写当前值）
- **基础四则**：`add`、`subtract`、`mult`、`divide`
- **幂与根**：`square = yes`、`square_root = yes`、`pow = 0.5`（或 `pow = value:...`）、`abs = yes`
- **取整与夹紧**：`floor = yes`、`ceiling = yes`、`round = yes`、`min = 0`、`max = 100`
- **条件修正块**：`modifier = { add/mult/max/factor = ... <triggers> }`
- **零乘法/清零**：`factor = 0`（常见于权重覆盖 `weight_modifier` / `z_ag_overwrite_script_values.txt`）

### 2.2 复杂数学公式实测范例（古代帝国 `ag_exploration_values.txt`）
用顺序流水线拼接 $e^{\sqrt{a \cdot b}}$ 与 $|x_1 - x_2| e^k$：

```pdx
# 归一化平方根项（含除零保护 min = 1）
ag_exploration_combat_calculate_6 = {
    base = 0
    add = ag_exploration_$ag_key_1$_armament
    min = 1
    divide = @ag_exploration_combat_damage_factor
    divide = value:ag_exploration_$ag_key_2$_integrity
    square_root = yes
}

# 自然指数 exp(k)
ag_exploration_combat_calculate_3 = {
    base = 0
    add = 2.7182818
    pow = value:ag_exploration_combat_calculate_2|ag_mult|$ag_mult$|
}

# 差值绝对值乘指数
ag_exploration_combat_calculate_5 = {
    base = 0
    add = value:ag_exploration_combat_calculate_1|ag_key_1|total|ag_key_2|hostile|
    subtract = value:ag_exploration_combat_calculate_1|ag_key_1|hostile|ag_key_2|total|
    abs = yes
    mult = value:ag_exploration_combat_calculate_3|ag_mult|1|
}
```

---

## 3. `complex_trigger_modifier` 复杂触发器聚合

在 `script_values` 与 `weight_modifier`（如 `colony_types`）中，直接把带参数的触发器计数或修正值并入当前算式（古代帝国 `136` 处、Kuat `8` 处）：

### 3.1 作用域保护 + 过滤计数（Kuat `exe_kuat_value.txt`）
先用 `potential` 校验作用域类型与存在性，防止错作用域报错：

```pdx
complex_trigger_modifier = {
    potential = {
        is_scope_type = country
        any_owned_ship = { is_ship_size = Annihilator }
    }
    trigger = count_owned_ship
    trigger_scope = this
    parameters = {
        limit = { is_ship_size = Annihilator }
    }
    mode = add
}
```

### 3.2 `AND = { always = $flag|yes$ ... }` 动态开关分支（古代帝国 `ag_ancient_ship_values.txt`）
在 `parameters > limit` 内部用 `always = $P|yes$` 实现可裁剪计数条件：

```pdx
complex_trigger_modifier = {
    trigger = count_owned_megastructure
    trigger_scope = this
    parameters = { limit = { OR = {
        AND = { always = $ag_stage_0|yes$ is_megastructure_type = ag_alpha_titan_megastructure_0 }
        AND = { always = $ag_stage_1|yes$ is_megastructure_type = ag_alpha_titan_megastructure_1 }
    } } }
    mode = add
}
```

### 3.3 权重块内放大修正值（古代帝国 `colony_types`）
```pdx
weight_modifier = {
    modifier = { add = 1000 check_modifier_value = { modifier = ag_planet_research_colony_type_weight_factor value > 0 } }
    complex_trigger_modifier = {
        trigger = check_modifier_value
        parameters = { modifier = ag_planet_research_colony_type_weight_factor }
        mode = add
        mult = 1000
    }
}
```

---

## 4. 比较、算术断言与导出表达式

### 4.1 比较运算符
支持 `=`、`!=`、`<`、`>`、`<=`、`>=`（如 `has_hp_percentage >= 1.000000`、`min_distance >= 30 max_distance <= 45`、`resource_stockpile_compare = { resource = ... value >= 1 }`）。

### 4.2 `check_variable_arithmetic`（免临时变量的 inline 算术比较）
无需先 `change_variable` 改状态再判断（古代帝国 `997` 处、Kuat `47` 处）：

```pdx
# 直接在触发条件里做加法再比较（古代帝国 ag_auto_starbase_settings_buttons.txt）
check_variable_arithmetic = {
    which = ag_auto_starbase_dp_starbase_use
    add = 8
    value <= ag_auto_starbase_dp_starbase_max
}

# 左侧直接放 script_value，右侧放 @var（Kuat exe_helldiver_buttons.txt）
check_variable_arithmetic = {
    which = value:kuat_helldiver_stratagem_code_check_pos
    value = @kuat_helldiver_stratagem_code_up
}
```

### 4.3 `check_modifier_value`
判断当前作用域某项修正值（古代帝国 `828` 处、Kuat `59` 处）：
```pdx
check_modifier_value = { modifier = ship_armor_hardening_add value > 0 }
```

### 4.4 四大 `export_*_to_variable` 表达式
| 效果 | 示例 |
| :--- | :--- |
| `export_trigger_value_to_variable` | `{ trigger = num_districts parameters = { type = any } variable = ag_num_districts }` |
| `export_modifier_to_variable` | `{ modifier = megastructures_$ag_resource_1$_cost_mult variable = ag_tmp }` |
| `export_resource_income_to_variable` | `{ resource = physics_research variable = ag_income }` |
| `export_resource_stockpile_to_variable` | `{ resource = energy variable = country_energy_tax_amount }` |

---

## 5. 作用域链表达式

两项目高频使用多级点号作用域链（古代帝国 `594` 处、Kuat `43` 处）：

```pdx
mult = root.planet.planet_production_array
from.owner.species = { OR = { ... } }
allow = { root.owner.overlord = { ... } }
mult = event_target:kuat_station_player.owner.value:kuat_modifier_mult_add|kuat_modifier|kuat_support_battle_mult|
check_variable = { which = tmp value < carrier.trigger:planet_size }
```

- 可在链尾直接接变量名、`value:`、`trigger:` 或 `modifier:`。
- 链中若某一环可能为空，使用 `owner? = { ... }` / `controller? = { ... }` / `space_owner? = { ... }` 安全导航（见 [stellaris-parameter-patterns](../stellaris-parameter-patterns/SKILL.md) §5.4）。

---

## 6. 逻辑组合与控制流表达式

| 表达式 | 两项目用量 | 关键用法与注意 |
| :--- | :--- | :--- |
| `NOR = { ... }` | Kuat 195 / 古代帝国 2,660 | “全都不满足”，优先于 `NOT = { OR = { ... } }`，可读性更高 |
| `NAND = { ... }` | Kuat 22 / 古代帝国 660 | “不同时满足”，等价于 `NOT = { AND = { ... } }` |
| `calc_true_if = { amount >= N ... }` | 古代帝国 37 | 统计块内有至少 `N` 条子触发器为真 |
| `count_* = { limit = { ... } count >= N }` | Kuat 112 / 古代帝国 106 | 数量判断，优于手写嵌套 `any_*`（如 `count_owned_planet`、`count_country`） |
| `switch = { trigger = ... val = { ... } default = { ... } }` | Kuat 13 / 古代帝国 123 | 多分支分发，比长串 `if / else_if` 清晰 |
| `while = { count = N ... }` / `{ limit = { ... } ... }` | Kuat 184 / 古代帝国 1,182 | 定次或条件循环（如清障 `while = { limit = { has_deposit = ... } remove_deposit = ... }`） |

---

## 7. 表达式与参数组合使用（高频实战模式）

在大型 Stellaris mod 中，表达式与参数很少单独出现，而是组合形成可复用的动态公式：

| 组合方式 | 实测写法示例 | 关键约束 |
| :--- | :--- | :--- |
| **`inline_script` 传 `@[...]` 算式** | `FIRING_ARC = @[ 800 / 20 ]`、`kuat_cost = @[ kuat_$kuat_index$_cost * kuat_global_resource_factor ]` | 只在解析期求值，不能放入运行期变量 |
| **`script_values` 默认值 + 拼接键** | `base = $ag_base|1$` + `add = modifier:ag_country_max_$ag_index$s_add` | `script_values` 原生支持 `$P|default$` 与复合键 |
| **`value:` 管道透传 `$PARAM$`** | `mult = owner.value:ag_alpha_psionic_conduit_produce_jobs_bonus|ag_resource|$ag_resource$|` | 末尾必须保留 `|`；内层**禁止**加引号如 `|ARG|"val"|`（`CW294`，4.6 管道不剥离引号） |
| **`complex_trigger_modifier` + 可选开关** | `AND = { always = $ag_stage_0|yes$ is_megastructure_type = ag_alpha_titan_megastructure_0 }` | 在 `parameters > limit` 内按布尔参数裁剪计数分支 |
| **`[[P]...]` 包裹公式/比较/导出** | `[[kuat_min] min = $kuat_min$ ]`、`[[!ag_disable_type] change_variable = { ... } ]` | **仅限** `scripted_effects`/`scripted_triggers`/`script_values`，禁止放进 `inline_script` |
| **`check_variable_arithmetic` + `value:` + `@var`** | `which = value:kuat_helldiver_stratagem_code_check_pos` / `value = @kuat_helldiver_stratagem_code_up` | 免临时变量直接比较动态算式与常量 |
| **动态 `export_*` + 参数拼接** | `export_modifier_to_variable = { modifier = megastructures_$ag_resource_1$_cost_mult variable = ag_tmp }` | 参数值须无引号、无空格 |
| **关系旗标 + 默认作用域 + 变量** | `remove_fleet_flag = kuat_super_flagship_$ID$_enough_support_@$SCOPE|prev$` | 在旗标末尾同时组合参数与默认作用域 |
| **复合键 + 数学函数流水线** | `add = ag_exploration_$ag_key_1$_armament` → `min = 1` → `divide = value:ag_exploration_$ag_key_2$_integrity` → `square_root = yes` | 传参前确保除数/被开方项有 `min = 1` 或 `abs = yes` |

> **编码补充**：配合表达式与参数使用的本地化 `.yml` 文件（含 `$KEY$` 与 `[Scope.GetCmd]` 动态表达式）**必须保存为 UTF-8 with BOM（文件头 `EF BB BF`）**；写入时使用 `write_localisation` 或显式补回 BOM，防止游戏内乱码或解析失败。

---

## 8. 常见易错点

1. **误把 `script_values` 当四则优先级运算**：它是严格的**自上而下流水线**；`base = 1 add = 2 mult = 3` 的结果是 `(1 + 2) * 3 = 9`，不是 `7`。
2. **`divide` 除零 / 负数开方风险**：在 `divide` 或 `square_root` 之前显式加 `min = 1` 或 `abs = yes` 保护（参考 `ag_exploration_combat_calculate_6`）。
3. **在 `while = { limit = { ... } }` 里忘记修改终止条件**：会引发死循环或引擎强制中断；清障/删舰前务必确认循环体确实会移除匹配条件。
4. **忽略 `complex_trigger_modifier` 的 `trigger_scope` / `potential`**：跨作用域调用时明确指定 `trigger_scope = this/owner/root`，并在异构调用入口加 `potential = { is_scope_type = ... }`。
5. **用 `NOT = { ... }` 写多条件**：Stellaris 中 `NOT = { a = yes b = yes }` 容易混淆语义，多条件否定一律显式用 `NOR`（都不）或 `NAND`（不同时）。
6. **`export_trigger_value_to_variable` 漏写 `parameters`**：对于 `num_districts` 等带参数触发器，必须把参数包进 `parameters = { ... }`。
7. **改用 `@[ ... ]` 自动公式时悄悄抹平非规律特例**：将同类条目统一推导为 `@[ a + b * $TIER$ ]` 前，须逐条与原值比对（如个别 2 级建筑为 `0.02/-0.02` 而同族为 `0.015/-0.015`）；差异项应保留原值表达式并单独交由用户拍板，禁止被公式无声覆盖。
8. **复用既有公式时盲加 `min = 1` 保护**：并非所有旧公式都能随意夹紧下限（例如 `< 100` 人口或小数值会被错误抬升为 `1`），复用前必须确认边界语义。
9. **按 4.6 源码规则使用 `@[ ... ]`（不额外设限）**：凡加载期数值字段（含 `cost`、`planet_modifier`、`resources`、`base_buildtime`、`random_list` 权重、武器数值等）均可直接使用 `@[ ... ]` 及完整 `+ - * / %`、`(...)`、`|...|`（详规见 §1.1）。仅避开源码真实不支持的写法：`^` 幂/内置函数、同层直接嵌套 `||a||`（须写 `|(|a|)|`）、`-(...)`/`--5`/`+5`（须写 `0 - (...)` 或 `* -1`）、`@\[...]`、以及把 `@[...]` 拼进键名或本地化 ID（标识符随等级变化改用 `sub/*_$TIER$`）。
10. **引号破坏求值与 `script_value` 递归上限（`CW294` / `CW296`）**：禁止对 `@[...]`、`@var`（非文本）、`@var = "123"` 或 `value:fn|ARG|"val"|` 内层参数加引号（`CW294`）；`script_value` 的 `PostInit` 递归嵌套硬上限为 **`10` 层**（超限或循环报 `CW296`），`scripted_trigger` 同为 `10` 层、`scripted_effect` 为 `5` 层。
