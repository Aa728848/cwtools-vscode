---
name: stellaris-inline-script-templating
description: >-
  Stellaris `inline_script` 模板化重构、分层整理与校验工程规范。用于为 mod 批量抽离或整合 `common/inline_scripts/` 模板、判断是否值得模板化、用主模板与 `*_yes`/`*_no` 空占位子模板模拟可选参数、按 `sub/` 目录分层、控制工程建议嵌套深度 ≤ 4 层（并严守 `scripted_effect` 5 / `scripted_trigger` 10 / `script_value` 10 / 本地化 `$KEY$` 98 层引擎硬上限）、处理引号参数规则（`CW294`/`CW295`）、消除自引用与循环依赖（`CW296`）、隔离非全局 `@变量`（`CW297`），以及通过递归展开 AST 等价校验保障重构零行为漂移。
allowed-tools: read_file, write_file, edit_file, run_command, query_cwt_schema, query_rules, get_diagnostics
capability-domain: paradox
---

# Stellaris `inline_script` 模板化与整理规范

本技能沉淀自大型 Stellaris mod 的全量 `inline_script` 重构实战经验，适用于任何涉及新建、合并、参数化、分层整理或审查 `common/inline_scripts/` 的任务。

> **核心原则**：模板化的目标是**整合共性、留出未来维护与调平衡的修改空间、保持零行为漂移**，而不是把小块或固定内容硬拆成碎文件。

### 标准重构流程与处理目标

1. **先判引擎红线，再定重构范围**：先对照 `CW292`（15 个顶层禁 `inline_script` 目录）与 `CW293`（10 个纯字符串列表禁内部 `inline_script` 字段）；仅在源码实锤支持的目录做**完整顶层定义块**模板化，跳过定位器与零碎模块化拆分。
2. **先合并前后数字关系（新旧模板全覆盖）**：审计**全仓**（含已提交旧模板与未收口的孤立中间态如 `*_1_2`），凡存在等级/档位数字关系（`1/2/3`、`t1/t2`、天幕/环世界两档等）且有明确规律的，统一收口为单模板 + 单一阶数参数（`$MOD_TIER$` / `$MOD_LEVEL$`）+ `@[...]` 自动算值，消除重复手填数字与冗余拆分文件。
3. **保真处理非线性特例与对齐源码算式规则**：群星 4.6 `NMathParser` 完整支持 `+ - * / %`、任意嵌套 `(...)` 与绝对值 `|...|`（嵌套须用圆括号提升层级如 `|(|a| - b)|`；详见 `stellaris-expression-patterns` §1.1），放心按最直观可读的方式编写公式，不要人为禁用括号/取模/绝对值。仅避开 4.6 源码真实边界（无 `^`/函数、无一元 `+`、`-(...)`/`--5` 不会取反须写 `0 - (...)` 或 `* -1`、不认 `@\[...]`、变量首字符 `[A-Za-z]`）；真正非线性、封顶或个别异常值须保留显式参数/基准值参数并注释说明，绝不强行拟合或抹平差异。
4. **严格闭环校验与工具同步**：每次重构必须执行“展开 AST 语义与数值级等价校验”+“全仓健康体检（孤儿/循环/深度/括号/残留参数/`CW292`/`CW293`/`CW294`/`CW296`/`CW297`/非法算式全部归零，顺查 `CW295` 冗余引号）”；若同步改动了 `cwtools` 规则或本技能，须同步中英文诊断、文档、单测、决策记录与 `cwtools-mcp` 技能快照。

---

## 1. 适用边界：先做减法再抽模板

| 决策 | 典型场景 | 原因 |
| :--- | :--- | :--- |
| **推荐模板化** | 大段重复的通用骨架（`ship_sizes` 公共属性/修正/建造条件、`megastructures` 多阶段建筑与选址、`decisions` 同构改造决议、`situations` 同构局势与方案、`global_ship_designs` 必备核心组件、`technology` 解锁门禁与成组科技、`buildings` 同构产出建筑组） | 改一处即可同步大批实例，收益显著 |
| **可保留/按需模板化（维护与扩展导向）** | 多处共用且可能随游戏大版本统一调整的标签/配置块（如统一 `building_sets`、舰级 `size_restriction`），或虽当前仅 1 处调用但已按 `$PARAM$` 参数化、便于后续扩展或集中管理的模板 | 降低大版本适配与后续扩展成本，**不要**一刀切建议收回直写 |
| **保持直写（不要新抽）** | 仅 1–7 行、内容固定写死且无统一调整需求的小块（如 `country_types` 的 `faction`/`modules`、`button_effects` 的 `allow = { hidden_trigger = { always = yes } }`、`special_projects` 的 4 行 `requirements`、单行 `has_global_flag`） | 抽模板反而增加跳转与误改其他条目的风险 |
| **保持直写（已有变量）** | 已经使用 `@变量` 管理的单行资源造价（如 `alloys = @kuat_section_cost`） | 套一层 `inline_script` 纯属多余 |
| **严禁过度拆分** | 为每艘船/每个建筑单独建一个 `kuat_design_*.txt` 等无参数复用价值的“一物一文件”碎片 | 徒增文件数量，违背整合初衷 |
| **少数异构特例保持直写** | 同类文件中仅 1–2 个且含大量独有字段/修正/事件链的条目（如带独特修正的建筑、独立事件链 `approach`、含额外 `ship_armor_add` 的个别舰船 `modifier`） | 硬合会迫使其他调用处填大量无意义的 `none` 假参数 |

---

## 2. 模板架构设计

### 2.1 参数化与默认值的划分
- **共享默认值**留在模板内（例如全体舰船共用的再生率、基础隐身、初始经验、统一生态城改造造价），未来全局调平衡只需改 1 处。
- **实例差异值**参数化为 `$PARAM$`，避免起 `*_19`、`*_100`、`*_5_5`、`*_2_10` 这类写死数值的模板名。
- 若多处结构完全相同但只有少数数值/名称/作用域/背景色不同，合并为 1 个参数化模板。

### 2.2 用“主模板 + 开关/类型子模板”模拟可选参数
Clausewitz `inline_script` 只做纯文本 `$PARAM$` 替换，**不支持**默认参数、`for` 循环或条件分支。可选块的惯用实现是动态路径拼接配合空占位文件：

```pdx
# 主模板
inline_script = {
	script = decisions/sub/kuat_decision_eternal_city_effect_$TYPE$
	DISTRICT3 = $DISTRICT3$
}

# 可选开关：_no.txt 为空文件，_yes.txt 输出完整块
inline_script = {
	script = buildings/sub/kuat_building_auto_icon_$HAS_ICON$
	ICON = $ICON$
}
```

- 尽量保持每个调用处只传真正需要的参数；若同族主模板强行合并会引入 7–8 个无意义的 `none` 假参数，应保留各自清晰的主模板。
- 对于同文件内成组且完全对称的顶层定义（如 AI / 玩家各自 7 个自动产出建筑、巨舰的 1–8 阶段），可提供**顶层整块模板**（`$NAME$ = { ... }`），必要时再提供一个**组级汇总模板**一次联出整组顶层块——但必须先核验栈深度（见 §3.1）。

### 2.3 `sub/` 子文件夹分层规则
- **根目录 `common/inline_scripts/<dir>/`**：仅保留被业务文件（`common/`、`events/`、`interface/` 等）或其他 `inline_scripts/` 子目录**直接调用的主模板**（含同时被外部和内部调用的模板）。
- **子目录 `common/inline_scripts/<dir>/sub/`**：放置**仅被本目录内部模板嵌套调用的纯子模板**。
- **必须全仓库扫描外部引用**：划分前须扫描 `common/`、`events/`、`interface/` 等全部代码目录以及跨 `inline_scripts/` 目录的动态 `$PARAM$` 引用，避免把被事件或跨目录调用的模板误移入 `sub/`。
- 移动已被 Git 追踪的文件时使用 `git mv`，保留重命名历史。
- 不要让同一个动态前缀（如 `foo_$MODE$`）同时匹配根目录主模板与 `sub/` 子模板。

### 2.4 Mod 标识前缀与通用化命名
- **`inline_scripts/` 为全局虚拟文件系统合并**：新建目录（如 `<mod>_buildings/`、`<mod>_events/`、`<mod>_component/`、`<mod>_tech/`）、新建模板文件名（含 `sub/` 子模板）及新增参数名（如 `<MOD>_TIER`、`<MOD>_COST_MINERALS`）**必须具备 mod 标识前缀**，禁止直接放在无前缀通用路径（如 `events/picture_event_data.txt`、`buildings/potential_branch_office.txt`），以免与原版或其他 mod 撞名互相覆盖。
- **既有路径与接口兼容**：不要擅自重命名 `HEAD` 已存在的旧模板路径或既有对外参数名（避免破坏外部拓展 mod 引用）；新建与迁入模板统一归入带前缀的新目录。
- **动态路径前缀映射须显式排除原版路径**：批量加前缀时（如 `trait/sub/potential_extra_` → `wsg_trait/sub/wsg_potential_extra_`），绝不能误碰原版 Stellaris 模板路径（如 `trait/subtitle/council_$PARAM$`）。
- **模板通用化命名**：避免保留写死角色/阵营/事件名或 `_1`/`_2` 编号的专属模板名，按行为抽象为通用参数模板（如用 `<mod>_option_open_country_event` 合并多个角色对话/返回选项，用 `<mod>_placement_non_star` 合并 `_1`/`_2` 选址判定）；同时尊重游戏原生后缀约定（如特质 1 级无后缀、2/3 级 `_2`/`_3` 不要强行改 key）。

### 2.5 `scripted_effects` / `scripted_triggers` 参数化薄壳重构
- 对外部 mod 或多处调用的既有函数/触发器，抽取参数化 `*_base` 核心函数时应**保留原名薄壳**及原有对外参数名，避免破坏外部调用。
- 新核心函数自身参数同样加 mod 前缀（如 `<MOD>_*`），并使用 `[[PARAM] ... ]` 保留少数条目独有的可选字段（如高稀有度领袖独有的 `tier`、招募计数 `COUNT_VAR`），切忌漏项。

---

## 3. Clausewitz 引擎红线与安全约束

### 3.1 嵌套栈深度（工程建议 ≤ 4 层 & 各机制 4.6 硬上限）
- **4.6 反编译源码实锤的堆栈深度上限表**（对应 CWTools **`CW296`** Error）：

| 机制 | 4.6 硬编码上限 | 说明 |
| :--- | :---: | :--- |
| **`inline_script`** | **无硬编码上限** | 读取期纯文本展开后压入新 `CReader` 递归，仅受 OS 栈限制，**不占** `PostInit` 预算 |
| **`scripted_effect`** | **`5` 层** | `CEffectDatabase::PostInit`，超限打 `CRITICAL` 且部分效果未初始化 |
| **`scripted_trigger`** | **`10` 层** | `CTriggerDatabase::PostInit`，超限打 `CRITICAL` |
| **`script_value`** | **`10` 层** | `CScriptableLookupValueDatabase::PostInit`，超限打 `CRITICAL` |
| **本地化 `$KEY$`** | **`98` 层**（`0x62`） | `LocalizeAndReplaceInStringInternal`，超限输出 `MAX_RECURSIVE_DEPTH`（`CW259`） |

- 从所有非 `inline_scripts/` 业务文件出发，静态 + 动态 `$PARAM$` 通配计算完整调用链深度（`业务文件 → 模板1 → … → 模板N`）。
- 尽管 `inline_script` 本身没有 5 层硬上限，工程上仍建议控制在 **`≤ 4` 层** 以降低加载耗时与栈开销；一旦涉及 `scripted_effect`（`≤ 5`）、`scripted_trigger`（`≤ 10`）、`script_value`（`≤ 10`），**必须**严守硬上限，超限时将固定且简短的公共块内联回上级或下沉为 `inline_script`。

### 3.2 严禁自引用与循环依赖
- 每次重构后对 `common/inline_scripts/` 执行有向图 DFS 环检测（含动态 `$PARAM$` 通配展开），确保：
  - **直接自引用（`A → A`）= `0`**；
  - **间接循环依赖（`A → … → A`）= `0`**。

### 3.3 引号参数精确规则与替换机制（4.6 源码核实，`CW294`/`CW295`）
- **替换机制实证**：`inline_script` 调用方实参先经词法器剥离外层双引号；模板文件按**原始字节流**读取（**不过词法器，注释内的 `$PARAM$` 也会被替换**），展开时按参数顺序串行调用 `ReplaceAll("$PARAM$", val)` 后重新词法解析。因此：
  - 若模板里写 `"$PARAM$"` 且调用方实参内部含未转义 `"`，会直接破坏引号边界引发解析错位；
  - 前一个参数的替换结果若含 `$OTHER$`，可能被后续参数二次替换。
- **必须保留引号**：含空白或分隔符（`! " # ( ) , ; < = > { }`）的值（如代码片段参数 `"limit = { ... }"`）、空字符串 `""`、需要保留字面量 `@` 的显示文本、含 `\\` / `\"` 转义的文本。
- **禁止加引号（`CW294` Error）**：非 `log` 字段的 `"@[ ... ]"`、非文本字段的 `"@var"` / `"@$PARAM$"`、`@var = "123"`（存为字符串 `0xf` 导致 `@[...]` 报错回退 `0`）、以及 `script_value` 管道内 `value:fn|ARG|"val"|`（管道不剥离双引号）。
- **冗余引号提示（`CW295` Info）**：模板内非文本/非可空字段（排除 `log`/`desc`/`title`/`text`/`custom_tooltip`/`name`/`fail_text` 等）的纯 `"$PARAM$"` 建议去引号，避免展开后强制变为 `isQuoted = 1`（`0xf`）而破坏 `@var`、`@[...]`、数字 token（`0xc`）校验或多值展开：
  - `name = $NAME$`（若仅传无空格标识符；若可能传空串或含空格文本则保留引号）、`required_component = $REACTOR$`
  - `@kuat_boss_max_hitpoints_$TIER$`
  - `$SCOPE$.value:kuat_pop_amount`
  - `sub/kuat_situation_resources_$HAS_RESOURCES$_$HAS_ALLOYS$_$STAGE_CHECK$`
- 普通拼接标识符（如 `"wg_crisis$CURRENT$.5.name"`）只要不触发 `CW294`，在引擎中仍合法有效。

### 3.4 `inline_script` 嵌套位置（风格偏好，非引擎红线）
- **修正块与深层子块内嵌套并不违规**：在 `modifier = { ... }`、`ship_modifier = { ... }`、`triggered_country_modifier = { ... }` 等修正块内或 `depth ≥ 2` 的子块内调用 `inline_script`，在 Stellaris 中可以正常运行，**不是违规项**，审查现有代码时不要误报为红线错误。
- **新模板可读性偏好**：新建或整顿模板时，为减少阅读跳转、方便整块分发，可**优先考虑**将 `inline_script` 放在文件根部（`depth = 0`）或顶层实体一级（`depth = 1`），以及将 `potential = { ... }`、`allow = { ... }`、`resources = { ... }`、`modifier = { ... }` 等作为完整块放入 `sub/`；但遇到像组件/修正开关等已稳定运行的写法时，保持原样即可。
- **既有代码边界**：对仓库原本已稳定运行的既有模板与写法（如 `modifier`/`ship_modifier` 内嵌、`components/` 下既有写法），不要擅自改动或扩大重构范围。

### 3.5 顶层与列表内部 `inline_script` 的引擎支持边界（4.6 源码实锤红线）
- **不要假设所有目录都支持顶层 `inline_script`**：群星 4.6 反编译源码中，`CReader` 并非自动在顶层展开 `inline_script`（token `0x438`），而是由各数据库加载器自行判断并调用 `CreateInlineScriptReader`。
- **已确认支持顶层 `inline_script` 的典型目录**：`common/buildings/`、`common/districts/`、`common/ship_sizes/`、`common/armies/`、`events/` 等（其数据库构造传 `param_3 = 0`，启动加载走完整读取分支并识别 `0x438`）。
- **已确认不支持顶层 `inline_script` 的 15 个目录**（CWTools 已加入 **`CW292`** Error 报错；定义块**内部**仍支持嵌套展开）：
  - `common/component_templates`（顶层仅认武器/通用/舰载机三类，其余直接 `ReportUnexpected`！）
  - `common/component_sets`、`common/section_templates`、`common/global_ship_designs`
  - `common/game_rules`、`common/colors`、`common/random_names`、`common/random_names/base`、`common/species_names`
  - `common/start_screen_messages`、`common/scripted_loc`、`common/on_actions`、`common/solar_system_initializers`
  - `common/scripted_variables`、`common/defines`
- 在上述不支持目录中，必须把外层定义块（如 `utility_component_template = { ... }`、`ship_design = { ... }`）留在业务文件顶层，仅在其内部调用 `inline_script`。
- **纯字符串列表内部禁止写 `inline_script`**（CWTools 已加入 **`CW293`** Error 报错）：经 4.6 源码 `CReader::ReadUniform<CString>` 与 `CDistrictType::ReadMember`（`convert_to`）核实，以下列表循环不处理 `0x438`，写在列表 `{ ... }` 内部不会被展开，还会把 `inline_script` 当成非法 ID 报错：`convert_to`、`building_sets`、`upgrades`、`prerequisites`、`zone_slots`、`size_restriction`、`class_restriction`、`tags`、`ai_tags`、`point_defence_targets`。正确做法是在其**外层一级**整块输出 `<字段> = { ... }`（例如 `inline_script = "buildings/wg_building_sets_all"`）。
- **避免无效的 `t1`/`t2` 拆分模板，并收口所有带前后数字关系的模板（含已提交模板与区划档位）**：只要同族多等级/多档位实体（如 1/2/3 级建筑、天幕世界/环世界两档区划）存在前后数字关系（线性、等差、等比或规则递增），**新旧模板都应统一合为一个通用模板**，通过单一阶数参数（如 `$MOD_TIER$` / `$MOD_LEVEL$`）配合 `@[...]` 内联算式自动推导数值，严禁拆成冗余的 `*_t1`/`*_t2` 或让调用方重复手填派生数字。审计同族时也应顺带检查遗留未模板化的中间态变体（如 `*_1_2`），避免散落在主模板之外。
  - **算式源码边界**：`@[...]` 完整支持 `+ - * / %`、嵌套圆括号 `(...)`、绝对值 `|...|`（嵌套绝对值写成 `|(|a| - b)|`）及全部空白字符（详规见 [stellaris-expression-patterns](../stellaris-expression-patterns/SKILL.md) §1.1）；避开 4.6 源码真实不支持的写法：`^` 幂与函数、一元 `+`、`-(...)`/`--5`/`- 5`（改写为 `0 - (...)` 或 `* -1`）、`@\[...]`、同层直接嵌套 `||a||`、变量 `_` 开头以及把 `@[...]` 拼进键名/本地化 ID（标识符变化改用 `sub/*_$TIER$`）。
  - **规律辨识与保真**：对于只有 2–3 阶的数据，先区分“真实策划规律（如等差/翻倍/同档位比例）”与“偶合波动”；真正非线性、封顶或个别特例数值须保留显式参数或基准值参数（如 `$MOD_BONUS_BASE$`）并在注释中写明，禁止强行插值抹平差异；若涉及 2 的幂（如 `tooltip_1/2/4/8`），优先用 `sub/*_$LEVEL$` 映射键名并在注释注明适用阶数。
- **定位器与零碎模块化边界**：`ship_sizes` 的 `section_slots` 定位器属于每艘船各自独立定义的字段，不要强行抽模板；也不要把 1–4 行的通用子块强行拆成大量碎片模板（优先做真正的完整顶层定义块模板化）。
- **递归深度说明**：详见 §3.1 表格。群星 4.6 的 `CreateInlineScriptReader` 以纯文本 `ReplaceAll("$PARAM$", value)` 后压入新的子 `CReader` 读取，源码本身没有硬编码的 5 层递归上限（仅 `scripted_effect` 5 / `scripted_trigger` 10 / `script_value` 10 / 本地化 `$KEY$` 98 有硬上限）；`inline_script` 的 `≤ 4` 层作为工程维护与性能规范保留。

### 3.6 非全局 `@变量` 作用域隔离（4.6 源码实锤，`CW297`）
- **引擎机制**：群星 4.6 `CreateInlineScriptReader` → `InternalCreateReader` 每次展开都会新建 `CReader::CReader(lexer, true)`，其局部 `SReaderVariable` 列表（`this + 0x3a8`）**初始化为空**，**绝不继承**调用方宿主文件或外层父模板定义的非全局 `@var`（含 `@[ ... ]` 内引用的变量及 `@prefix_$PARAM$` 拼接后的变量名）。
- **单向隔离**：模板自身定义的 `@var = val` 仅写入该次子 `CReader` 自己的局部表，**不会**回传给调用方宿主文件，也**不会**传给该模板再嵌套调用的子 `inline_script`。
- **正确做法**（触发 **`CW297`** Error 时二选一）：
  1. 将模板引用或共享的 `@var` 提升至全局 `common/scripted_variables/*.txt`（推荐用于跨文件/跨模板复用常量与 `@prefix_$PARAM$` 表）；
  2. 由调用方通过 `inline_script` 参数显式传入（如 `TIME = @local_time`），实参会在调用方 `CReader` 中先求值展开为字面量再替换进模板。
- **避免在模板顶部留置打算共享的局部 `@var = ...`**：抽取模板时应同步清理模板内及调用方顶部遗留的同名局部定义，防止误以为模板可继承宿主文件变量。

---

## 4. 格式与编辑安全规范

1. **换行与调用格式（风格建议，非红线）**：
   - **带参数的 `inline_script = { ... }`** 建议展开为标准多行（`script = ...` 独占一行，每参数一行，Tab 缩进），便于 diff 与阅读。
   - **无参数的调用** 建议写单行 `inline_script = dir/name`；若既有代码写成 `inline_script = { script = dir/name }` **同样合法、不属违规**，审查时无需作为缺陷报出。
2. **还原旧模板保持原排版**：撤回或展开旧模板时，恢复 `HEAD` 原先的多行竖排格式（如 `building_sets`），不要把模板中曾压成单行的列表展开回业务文件。
3. **编码与行尾**：保留原有 CRLF/LF；本地化 `.yml` 文件必须保留 UTF-8 BOM（`EF BB BF`）。
4. **新增参数风格与对齐中文注释**：
   - 新增参数名须与所在模板/模块既有风格一致（既有小写前缀如 `wsg_component_weapon_*` 延续原风格；新建通用模板统一 `MOD_UPPER_SNAKE`）。
   - 模板头部写 `# 参数说明：` 块（全角冒号对齐列宽），调用块参数行尾加简短中文注释（`#` 距最长代码至少 4 空格并按 4 列取整垂直对齐）。
   - 批量对齐头部注释时**严禁吞掉末尾换行符**，避免把首行代码或函数头（如 `foo_base = {`）粘进注释行引发 `CW001` 与连锁 `CW263`；改后必须扫描全部受影响文件确认无注释粘连代码。
5. **防范编辑器旧缓冲区覆盖**：脚本批量改写用户正在打开的文件后，提醒用户从磁盘重载（Reload / Revert）；若发现重复行或格式回退，立刻用 `git diff` 排查全量修改文件。
6. **原版疑点与数据特例先保留再汇报**：重构期间发现的疑似原版笔误或非规律数值特例（如 `weight_modifier` 中 `has_technology` 与 `prerequisites` 不同、事件 `limit` 漏写后缀、`PROD_SCOPE` 在同类条目间混用 `owner`/`target`、`convert_to` 指向错误建筑、模板漏传参数、某 L 槽 `DEF_TIER_L` 与 S/M 不同、某 2 级建筑加成与同族不同等），**必须通过参数原样保留**以保证 100% 等价，并在汇报中单独列出交由用户拍板，禁止被 `@[...]` 公式悄悄抚平。
7. **顶层整块模板与工具链/联动诊断区分**：Stellaris 引擎原生支持顶层 `inline_script` 展开完整定义（如 `$MOD_BUILDING_KEY$ = { ... }`、`utility_component_template = { ... }`）。若旧版 CWTools 出现以下现象，应先用递归 AST 展开核实语法合法性，再决定是否调整或修复工具链，切勿盲目拆回：
   - 顶层 `$KEY$ = {` 未按调用方文件归属索引导致跨文件引用误报（已在新版源码修复）；
   - `convert_to` 等字段中原本就存在的外部联动 mod 未定义 ID（原 `CW264`）被两层模板包装成 `CW274` 挂在模板调用行，或在多个调用方共享同一模板行时重复计数。
   - 模板批量迁移目录后，LSP 可能因缓存未刷新临时报 `Missing inline_script`，先等待刷新或核对磁盘真实路径后再下结论；若当前 VS Code 窗口运行的是旧版打包的 `release/bin/server/`，则新修复的 `CW274` 去重及 `CW292`/`CW293` 规则须重新打包或启动调试后才会生效。

---

## 5. 强制校验闭环（每次改动必跑）

CWTools 索引在批量重构后可能处于 `pending`/`stale`，**不可替代**以下离线脚本校验：

1. **递归展开 AST 语义等价校验（vs `HEAD`）**
   - 仅展开本轮涉及的 `inline_scripts/<dir>/` 前缀，剥离注释、替换 `$PARAM$`（先替换再递归，确保动态路径被解析）、支持顶层 `$NAME$ = { ... }` 与 `@[...]` 算式 token；
   - 按块级无序键值对或逐定义 canonical 比较，**并对 `@[...]` 纯字面量四则运算做安全求值与数字归一化（如 `0.1 == 0.10`）**，确保相对 `HEAD`/重构前快照 **零字段差异、零数值漂移、零误删键**（实战曾捕获漏写 `is_event_design = yes`、漏 `encamped` 图标、`weight_modifier` 写错 `tech_plasma_3`、`add_modifier` 漏 `multiplier = 2/3`、少 `\n` 导致 `}` 被注释吞掉等真实问题）。
2. **静态完整性检查**
   - 模板目录与全仓库交叉扫描（**硬性**）：**零孤儿模板、零断链引用、花括号配平、零未解析 `$PARAM$`**。
   - 引擎红线与算式边界扫描（**硬性**）：**`CW292` 顶层不支持目录命中 = `0`、`CW293` 纯字符串列表内 `inline_script` 命中 = `0`、`CW294` 破坏求值的引号写法命中 = `0`、`CW296` 递归深度超限/循环命中 = `0`、`CW297` `inline_script` 引用非全局 `@变量`（含展开后 `@prefix_$PARAM$`）命中 = `0`、`@[...]` 含 `^`/未闭合 `(`/未闭合 `|`/`-(...)`/`--5`/同层 `||...||`/除零或取模零 = `0`**（`+ - * / % () |...|` 全部合法）。
   - 调用图安全（**硬性**）：**`scripted_effect ≤ 5`、`scripted_trigger ≤ 10`、`script_value ≤ 10`（`CW296`）**；**直接自引用与间接循环依赖 = `0`**；**`inline_script` 工程建议深度 `≤ 4`**。
   - 提示检查（按需处理）：`CW295` 模板内非文本字段纯 `"$PARAM$"` 建议去引号；单行/多行排版统一、`depth = 0/1` 整块封装偏好。
3. **Git 状态清理**
   - 删除已被 `git add` 的旧模板后执行 `git rm --cached` 清除 `AD` 暂存残留。
   - 还原展开后仅剩 CRLF/LF 差异的文件用 `git checkout HEAD -- <file>` 恢复干净。

---

## 6. 工具与脚本踩坑速查

- **Windows PowerShell 5.1**：不要使用 `&&` / `||` 或 POSIX 工具；复杂 Python 校验脚本统一用单引号 here-string 或写入临时 `scratch/*.py` 后执行。
- **Python 正则误跨行**：匹配单行 `inline_script = { ... }` 时使用 `[ \t]+` 而非 `\s+`（后者会吞掉换行，误命中多行块）；嵌套局部计数函数写在 `main()` 内避免顶层 `nonlocal` 报错；读取带 BOM 脚本用 `encoding='utf-8-sig'`。
- **动态前缀匹配校验**：匹配中间含变量的模式（如 `kuat_$TYPE$_cost`）时，将 `$[A-Za-z0-9_]+$` 转换为 `.+` 做正则全匹配，不要只按 `$` 前截断前缀判断。
- **文件行数统计**：若把单行展开成多行或做了组级汇总，汇报时同时给出业务文件净减行数与主/子模板文件总数，避免口径混淆。
- **单文件多处替换防偏移错位**：同一文件内须一次性收集全部不重叠替换 span 后倒序写入，删除旧文件与重写引用串行执行（避免并发竞态）。
- **同行多参数调用解析**：遇到 `KEY1 = V1 KEY2 = V2` 写在同行的 `inline_script` 调用，须用 token 级解析仅改 depth-0 左侧参数键名，切忌用正则把后几个参数当作行尾文本丢弃；顺手展开为多行更易维护与对齐注释。
- **迁移脚本必须加 `__main__` 保护**：不要在顶层直接执行写入逻辑，防止被后续脚本 `import` 复用辅助函数时意外重跑导致文件二次套壳。
- **基准集合与薄壳校验细节**：批量 `git mv`/`git rm` 后校验基准读取须用 `git ls-tree -r --name-only HEAD` 而非 `git ls-files`；校验 `@[...]` 算式重构时可在比较器中安全求值纯字面量四则运算并展开已知常量映射；校验脚本函数薄壳等价展开时**不要剥离 `optimize_memory`**，以免制造大面积伪差异或漏检缺失项。
- **区分暂存与未暂存改动口径**：汇报改动规模时若仓库同时存在已暂存与未暂存变更，应以 `git diff HEAD --shortstat` 为准或分别列明，避免误读文件数。
- **跨目录范围审计与汇报口径**：扫描“其他还有哪些可算式化/模板化目标”时，须覆盖 `common/buildings/`、`common/districts/`、`common/component_templates/` 等全量业务目录（不要只看 `common/inline_scripts/`），并在汇报中区分“已支持顶层整块模板化（如建筑/区划）”与“受 `CW292` 限制只能内嵌/查表（如武器/组件）”。
- **同步 `cwtools-mcp` 内置技能快照**：每次修改 `.agents/skills/` 后，必须运行 `npm run sync:mcp-skills` 并用 `npm run check:mcp-skills` 校验通过。
