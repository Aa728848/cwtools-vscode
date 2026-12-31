# CWTools Diagnostic Codes / CWTools 诊断码

[Project Overview / 项目介绍](../README.md) | [Contribution Guide / 贡献指南](../CONTRIBUTING.md) | [Architecture / 架构文档](../ARCHITECTURE.md) | [CWT Rule Guide / CWT 规则指南](cwt-rule-config.md)

This is the reference for `CWxxx` script/localisation validation codes, `CWFXxxx`
Shader codes, and `CWTxxx` rule-language codes. The code link in VS Code's
Problems panel opens the matching section. If you arrived here directly, use the
page search to jump to a code.

本页收录 `CWxxx` 脚本与本地化校验诊断、`CWFXxxx` Shader 诊断和 `CWTxxx` CWT 规则语言诊断。VS Code 问题面板中的错误码链接会直接打开对应小节；如果从文档首页进入，可以用页面搜索查找编号。

Severity / 严重度：**E** Error，**W** Warning，**I** Information，**H** Hint。

Fix syntax and parse errors before investigating later semantic diagnostics in
the same file. Parser recovery can make follow-up messages incomplete.

同一文件中应先修复语法和解析错误，再处理后续语义诊断；解析恢复期间，后续消息
可能不完整。

---

## CW001

**Syntax / parse error (E)** — the file could not be parsed. Variants:
`CW001_UNCLOSED_STRING` (a quoted string is never closed, swallowing later
braces and blocks), `CW001_MISSING_CLOSE_BRACE` (an opened `{` is never
closed), `CW001_UNMATCHED_CLOSE_BRACE` (a `}` has no matching `{`),
`CW001_EVENT_BLOCK_UNCLOSED` (an event block is not closed before the next
event starts, pointing to the outer event, swallowed event, and first
indentation mismatch when available), `CW001_EVENT_BLOCK_PREMATURE_CLOSE` (an
extra `}` closed an event early, leaving clauses such as `option` or
`immediate` at top level), `CW001_RECOVERY_SKIPPED_BLOCK` /
`CW001_STRUCTURAL_RECOVERY` (the parser skipped broken top-level blocks; other
diagnostics may be incomplete until fixed).

语法/解析错误:文件无法解析。常见变体包括：`CW001_UNCLOSED_STRING`（双引号字符串未闭合，后续花括号与块都被吞掉）、`CW001_MISSING_CLOSE_BRACE`（漏写 `}`）、`CW001_UNMATCHED_CLOSE_BRACE`（多写 `}`）、`CW001_EVENT_BLOCK_UNCLOSED`（事件块未闭合吞并后续事件，并通过相关信息指向外层事件、被吞并事件与首个缩进错位行）、`CW001_EVENT_BLOCK_PREMATURE_CLOSE`（多余 `}` 把事件提前闭合，导致 `option`/`immediate` 等子句掉到顶层）、`CW001_RECOVERY_SKIPPED_BLOCK` / `CW001_STRUCTURAL_RECOVERY`（解析恢复跳过了损坏的顶层块）。
出现此错误时,本文件其余规则报错可能不完整或失真——**永远先修语法错误**。

## CW002

**Mixed block (E)** — a block contains both `key = value` pairs and bare
values, usually a missing `=` on one line.

块内同时混有 `键 = 值` 和裸值,通常是某行漏写了等号 `=`。

## CW100

**Missing localisation (W)** — a referenced localisation key is not defined
for the listed language. Add the key to the corresponding `.yml` file under
`localisation/`.

引用的本地化键在该语言下未定义。在 `localisation/` 对应语言的 `.yml` 文件中补上该键。

## CW101

**Undefined variable (W)** — the referenced variable is never defined.

引用的变量从未被定义。检查拼写，或先用 `set_variable` 等方式定义它。

## CW102

**Unknown trigger (E)** — the name is not a known trigger in this context.
Check spelling; it may be an effect misplaced in a trigger block, a scripted
trigger that isn't loaded, or content from a missing DLC/dependency mod.

未知触发条件(trigger)。检查拼写;也可能是把效果(effect)写进了触发块,
或者它是未加载的 scripted_trigger / 缺失前置模组提供的内容。

## CW103

**Unknown effect (E)** — the name is not a known effect in this context.
Check spelling; it may be a trigger misplaced in an effect block, a scripted
effect that isn't loaded, or content from a missing DLC/dependency mod.

未知效果(effect)。检查拼写;也可能是把触发条件写进了效果块,
或者它是未加载的 scripted_effect / 缺失前置模组提供的内容。

## CW104

**Trigger in wrong scope (E)** — the trigger exists but is not valid in the
current scope. Use a scope change (`owner`, `from`, `prev`, `any_*` ...) to
reach the expected scope, or move the line into the right block.

触发条件用在了错误的作用域。用作用域切换(`owner`、`from`、`prev`、`any_*` 等)
进入报错中给出的预期作用域,或把这一行移到正确的块里。

## CW105

**Effect in wrong scope (E)** — same as CW104 but for effects (use
`every_*` / `random_*` and scope transitions to reach the expected scope).

效果用在了错误的作用域,处理方式同 CW104(常用 `every_*`、`random_*` 进入目标作用域)。

## CW106

**Scope command in wrong scope (E)** — the scope-change command itself is not
valid from the current scope.

作用域切换命令本身不能从当前作用域使用。

## CW107

**Event runs every tick (I)** — the event has no trigger limiter and is
evaluated constantly, which hurts performance. Add `is_triggered_only = yes`,
`fire_only_once = yes`, or `mean_time_to_happen`.

事件没有触发限制,每个 tick 都会被评估,影响性能。
加上 `is_triggered_only = yes`、`fire_only_once = yes` 或 `mean_time_to_happen`。

## CW108

**research_leader missing area (E)** — the `research_leader` trigger requires
an `area` field.

`research_leader` 缺少必填的 `area` 字段。

## CW109

**research_leader area mismatch (I)** — the `research_leader` area differs
from the technology's area.

`research_leader` 的 `area` 与科技本身的 `area` 不一致。

## CW110

**Technology missing category (E)** — the technology has no `category`.

科技缺少 `category` 字段。

## CW111

**Button effect not found (E)** — the GUI button references an effect that is
not defined.

界面按钮引用的效果未定义。

## CW112

**Sprite not found (E)** — the `GFX_` sprite is not defined. Define it in a
`spriteTypes` block in an `interface/*.gfx` file, or fix the name.

图标(sprite)未定义。在 `interface/*.gfx` 的 `spriteTypes` 块中定义,或修正 `GFX_` 名称拼写。

## CW113

**File not found (E)** — the referenced file path does not exist. Paths are
case sensitive.

引用的文件不存在。注意路径**大小写敏感**,检查目录、文件名和扩展名是否完全一致。

## CW114

**Unknown static modifier (E)** — the static modifier is not defined in
`common/static_modifiers`.

未知静态修正:未在 `common/static_modifiers` 中定义。

## CW115

**Static modifier scope (W)** — the static modifier is possibly used in the
wrong scope (experimental check).

静态修正可能用在了错误的作用域(实验性检查)。

## CW116

**Scope command as leaf (E)** — a scope command was used as `scope = value`;
the message suggests the intended block form (`did you mean ...`).

作用域命令被写成了 `作用域 = 值` 的形式,按报错给出的 `did you mean` 提示改为块形式。

## CW117

**Variable never defined (E)** — the script variable (`@var`) is never defined.

脚本变量(`@var`)从未定义。在文件顶部定义它,或检查拼写。

## CW118

**Unknown modifier (E)** — the modifier is not recognized (experimental check).

未知修正(实验性检查)。检查拼写或确认对应修正类型存在。

## CW119

**Modifier in wrong scope (E)** — the modifier is not valid in the current
scope (experimental check).

修正用在了错误的作用域(实验性检查)。

## CW120

**Possible pretrigger (I)** — this trigger could be moved to the pretrigger
block for better performance.

该触发条件可以移到 pretrigger(预触发)以提升性能,可用代码操作自动修复。

## CW121

**Empty if (W)** — the `if` block contains no effects.

这个 `if` 块没有任何效果内容,是空的;补充内容或删除它。

## CW122

**Quoted inline loc key (I)** — localisation keys should not be quoted when
used inline.

内联使用本地化键时不要加引号,否则可能出现意外行为。

## CW220

**Event target never saved (E)** — the event (or events it calls) uses an
`event_target:` that is not saved by any event leading here. Save it with
`save_event_target_as` first.

事件链中使用的 `event_target:` 从未被保存。先用 `save_event_target_as` 保存,
并确保所有能到达此处的事件路径都设置了它。

## CW221

**Event target may not be saved (W)** — like CW220, but the target is only
set on some paths leading to this event.

同 CW220,但目标只在部分事件路径上被设置——存在未设置就使用的可能。

## CW222

**Event id not defined (W)** — the referenced event id does not exist. Check
the namespace and number, and that the event file is loaded. When a broken
event file under `events/` declares the same event id or namespace, the message
and Related Information point directly to the parse/structure root cause and
declaration line.

引用的事件 ID 不存在。检查 `namespace` 与编号,确认事件文件在 `events/` 目录且已加载。如果 `events/` 下存在声明了该事件 ID 或命名空间但解析/结构失败的事件文件，报错消息与“相关信息”会直接指向出错行与原事件声明位置。

## CW223

**NOT with multiple children (I)** — `NOT` with several conditions is
ambiguous; use `NOR` (none may be true) or `NAND` (not all true).

`NOT` 带多个子条件有歧义:想"全部为假"用 `NOR`,想"并非全部为真"用 `NAND`。

## CW224

**Redundant boolean operator (I)** — the logic operator wraps a single child
and can be removed.

这个逻辑运算符是多余的(只包了一个子条件),可以直接去掉。

## CW225

**Loc reference doesn't exist (I)** — the localisation string references
(`$KEY$`) another key that doesn't exist in that language.

本地化文本中 `$KEY$` 引用的键在该语言中不存在。

## CW226

**Invalid loc command (I)** — the localisation string uses a `[Command]` that
doesn't exist.

本地化文本中使用的 `[命令]` 不存在,检查拼写。

## CW227

**Section template not found (E)** — the ship section template is not defined.

舰船区段模板未定义。

## CW228

**Section slot not found (E)** — the section template has no slot with this name.

区段模板上不存在该名称的插槽。

## CW229

**Component template not found (E)** — the component template is not defined.

组件模板未定义。

## CW230

**Component/slot size mismatch (W)** — the component size does not match the
slot size.

组件尺寸与插槽尺寸不匹配。

## CW231

**Unused technology (W)** — the technology is not referenced anywhere.

该科技没有被任何地方引用。

## CW232

**Mesh not defined (E)** — the referenced PDX mesh does not exist.

引用的模型网格(mesh)未定义,检查 `.gfx` 中的 entity/mesh 定义。

## CW233

**Entity not defined (E)** — the referenced entity (or its culture fallback)
does not exist in the `.asset` files.

引用的实体(entity)在 `.asset` 文件中未定义(或对应 culture 的回退也不存在)。

## CW234

**Placeholder localisation (I)** — the localisation key still has the
REPLACE_ME placeholder for this language.

该本地化键在此语言中还是占位符(REPLACE_ME),记得填入正式文本。

## CW235

**Modifier value 0 (W)** — modifiers are additive, so a value of 0 does nothing.

修正值为 0:修正是加法叠加的,写 0 没有任何效果。

## CW236

**Deprecated nested if/else (W)** — nested if/else in effects was deprecated
in Stellaris 2.1; use `else_if`.

效果中嵌套 if/else 的旧写法已废弃(2.1 起),改用 `else_if`。

## CW237

**Ambiguous if/else (I)** — 2.1 changed nested `if = { if else }` behaviour;
verify this still works as intended.

2.1 改变了嵌套 `if = { if else }` 的行为,确认这段逻辑仍符合预期。

## CW238

**else without if (E)** — an `else`/`else_if` has no preceding `if`.

`else`/`else_if` 前面缺少对应的 `if`。

## CW239

**Unused definition (rule severity)** — the definition is expected to be
referenced somewhere but is not used. Severity is configured by the CWT type
rule.

该定义应当被引用但没有任何地方使用它（严重度由对应 CWT 类型规则配置）。

## CW240

**Unexpected value (rule check)** — the value doesn't match the CWT rule:
wrong type (`Expecting an integer/float/yes or no/date, got ...`), out of
range (`Expecting a value between ...`), wrong enum (`Expecting a "..."
value, e.g. ...`), or an undefined reference (`Expected value of type ...,
got '...'`). When a similarly-named definition exists, the message appends
`(did you mean '...'?)`.

值不符合规则:类型错误(需要整数/小数/yes或no/日期)、超出取值范围、
不在枚举列表中,或引用了不存在的定义(`Expected value of type X` 表示
此处需要一个已定义的 X,检查拼写或先创建该定义)。
如果存在相近名称,报错会附带 `did you mean '...'?` 建议,通常直接采纳即可。

When an `event` / `event.*` reference fails because an event file under
`events/` failed to parse or had broken event-block structure, the message and
Related Information point directly to the failing file's root-cause line and
the event's declaration line.

当 `event` / `event.*` 引用因 `events/` 下某个事件文件解析或结构损坏而失败时，报错消息与“相关信息”会直接指向出错文件的根因行与原事件声明行。

## CW241

**Unexpected property (rule check)** — the key is not valid here per the CWT
rules; usually a typo or a field placed in the wrong block.

该键不应出现在这里:通常是键名拼写错误,或字段放错了块。对照 vanilla 同类定义检查。

## CW242

**Wrong number of fields (rule check)** — `Missing X, expecting at least N`
means a required field is absent; `Too many X, expecting at most N` means a
field appears too often.

If the reported field is optional in the game's own script documentation
(`(optional)`, `if not specified…`, `(default)…`), the rule is missing an
explicit `## cardinality = 0..1`; see
[Documented-Optional Fields](cwt-rule-config.md#documented-optional-fields) and
`npm run rules:stellaris:optional-fields`.

字段数量不符:`Missing X` 表示缺少必填字段;`Too many X` 表示字段重复次数超限,删除多余项。

如果报错字段在原版脚本文档里本身就是可选的(`(optional)`、`if not specified…`、
`(default)…`),说明规则漏写了 `## cardinality = 0..1`;参见
[文档标注的可选字段](cwt-rule-config.md#文档标注的可选字段)与
`npm run rules:stellaris:optional-fields`。

## CW243

**Target wrong scope (E)** — the referenced target exists but is in the wrong
scope for this usage.

引用的目标存在,但其作用域与此处要求不符。

## CW244

**Invalid target (E)** — the value is not a valid scope target here.

该值不是有效的作用域目标(需要事件目标、变量或作用域链接)。

## CW245

**Error in target link (E)** — a link inside the target chain was used from
the wrong scope.

目标链中的某个作用域链接不能从当前作用域使用。

## CW246

**Variable not set (I)** — the variable is read but never set; it evaluates
as 0 at runtime.

变量从未被 `set_variable` 设置,运行时按 0 处理。

## CW247

**Trigger/effect/modifier wrong scope (E)** — per the CWT rules, this name is
not valid in the current scope.

按规则,该触发/效果/修正不能用于当前作用域,用作用域切换进入预期作用域。

## CW248

**Invalid scope command (E)** — the scope-change command is not recognized.

无效的作用域命令。

## CW249

**Expecting variable or number (I)** — the value must be a variable or a number.

此处需要变量或数字。

## CW250

**Planet killer fields missing (E)** — a planet-killer weapon is missing
required supporting definitions.

行星毁灭武器缺少必需的配套定义(见报错原文)。

## CW251

**Unnecessary boolean operator (W)** — `AND`/`OR` wrapping a single condition
can be removed.

`AND`/`OR` 只包了一个条件,是多余的,可以去掉。

## CW252

**Retired (H)** — this check no longer exists; the diagnostic can be ignored.

已退役的检查项,可忽略。

## CW253

**Deprecated set_name variant (I)** — use `set_name` for consistency.

建议统一使用 `set_name`。

## CW254

**Wrong localisation encoding (E)** — localisation `.yml` files must be
UTF-8 with BOM. Use VS Code's "Save with Encoding → UTF-8 with BOM".

本地化文件必须是 **UTF-8 with BOM** 编码。用 VS Code 状态栏编码菜单
"通过编码保存 → UTF-8 with BOM" 重新保存。

## CW255

**Loc file name missing language (W)** — the file name must contain (ideally
end with) `l_<language>.yml`, e.g. `my_mod_l_english.yml`.

本地化文件名需要包含语言后缀,例如 `my_mod_l_english.yml`、`my_mod_l_simp_chinese.yml`。

## CW256

**Loc file missing language header (E)** — the first line must be the
language header, e.g. `l_english:`.

本地化文件第一行必须是语言头,例如 `l_english:` 或 `l_simp_chinese:`。

## CW257

**Loc file language mismatch (E)** — the language in the file name differs
from the header language.

文件名里的语言与文件头声明的语言不一致,两者必须相同。

## CW258

**Loc file name position (I)** — the file name should end with
`l_<language>.yml`.

建议本地化文件名以 `l_<语言>.yml` 结尾。

## CW259

**Recursive loc reference (E)** — the localisation string references itself.
Verified against Stellaris 4.6 `LocalizeAndReplaceInStringInternal`
(`localize.cpp:0x290`), localisation `$KEY$` expansion enforces a hard recursion
limit of **98 levels** (`depth < 0x62`); deeper chains log
`Max recursive depth hit in string %s...` and render `MAX_RECURSIVE_DEPTH`.

本地化文本引用了它自己,会造成无限递归。经群星 4.6 反编译源码
`LocalizeAndReplaceInStringInternal`（`localize.cpp:0x290`）核实，本地化 `$KEY$`
嵌套展开硬上限为 **98 层**（`depth < 0x62`），超限会记录
`Max recursive depth hit in string %s...` 并输出 `MAX_RECURSIVE_DEPTH`。

## CW260

**Loc command wrong scope (E)** — the `[Command]` in the localisation string
is used from the wrong scope.

本地化文本中的 `[命令]` 作用域错误。

## CW261

**Duplicate definition (E)** — the key is defined multiple times for a type
that does not allow overrides. Search the workspace for the other definition
and remove or rename one.

同名定义重复,且该类型不允许覆盖。全局搜索该名称,删除或重命名其中一份。
注意不同目录的覆盖规则不同(FIOS/LIOS/DUPL)。

## CW262

**Unexpected property — node (rule check)** — see CW241; this variant is
reported on a block. When a similarly-named key is valid here, the message
appends `(did you mean '...'?)`.

同 CW241(报在块上):该块不应出现在这里,检查键名拼写与所属块。
如果存在相近的合法键名,报错会附带 `did you mean '...'?` 建议。

## CW263

**Unexpected property — leaf (rule check)** — see CW241; this variant is
reported on a `key = value` line. When a similarly-named key is valid here,
the message appends `(did you mean '...'?)`.

同 CW241(报在 `键 = 值` 行上)。如果存在相近的合法键名,
报错会附带 `did you mean '...'?` 建议。

## CW264

**Unexpected property — leaf value (rule check)** — see CW241; this variant
is reported on a bare value.

同 CW241(报在裸值上)。

## CW265

**Unexpected property — value clause (rule check)** — see CW241; this
variant is reported on a value block.

同 CW241(报在值块上)。

## CW266

**Loc command not in data type (E/W)** — the `[Command]` does not exist on
the data type at that position in the chain.

本地化命令链中,该 `[命令]` 在对应数据类型上不存在。

## CW267

**Unexpected alias value (rule check)** — the value does not match the alias
key's expectation.

值不符合别名键的要求(见报错原文中的期望值)。

## CW268

**Loc text missing quotes (W)** — the localisation text should start and end
with double quotes: `key:0 "text"`.

本地化文本需要用英文双引号包裹:`key:0 "文本"`。

## CW269

**Optimisation hint (H)** — the trigger list can be merged into the suggested
form for better performance.

性能优化建议:可按提示合并触发条件列表。

## CW270

**Too many decimal places (W)** — only 3 decimal places are supported here.

数值精度过高,此处最多支持 3 位小数。

## CW271

**Integer expected (W)** — the value must be an integer.

此处需要整数。

## CW272

**Rule-defined custom error** — a custom error message defined by the CWT
rules; follow the message text.

由 CWT 规则自定义的错误,按报错原文处理。

## CW273

**Modifier type not defined (W)** — the modifier's type is used but not defined.

修正类型未定义但被使用。

## CW274

**inline_script error (E/W)** — expanding this `inline_script` produces an
error. Check the related-information entries for the real location inside the
script file.

`inline_script` 展开后产生错误。查看诊断的"相关信息"定位脚本文件内部的实际出错位置。

## CW274D

**Definition causes call-site error (I)** — this scripted definition
(`scripted_trigger` / `scripted_effect` / script value / `inline_script`)
expands cleanly on its own, but produces an error when expanded at a call site.
This informational hint is placed on the definition; see the related-information
entry for the call site, and `CW274` for the error reported there.

该脚本定义(`scripted_trigger` / `scripted_effect` / 脚本值 / `inline_script`)
本身没有问题,但在某个调用点展开后会报错。此提示标在定义处,
查看诊断的"相关信息"定位出错的调用点,实际错误见 `CW274`。

## CW275

**Loc key unexpected characters (W)** — the localisation key contains
characters that may not render correctly.

本地化键含有异常字符(如全角符号、不可见字符),可能无法正常显示。

## CW276

**Unknown type key (rule check)** — the CWT rules reference a type key that is
not defined. Follow the message text; this is usually a CWT rules file problem
rather than your script.

CWT 规则引用了未定义的类型键(type key)。按报错原文处理,
通常是 CWT 规则文件的问题而非脚本本身。

## CW277

**Obsolete type key (rule check)** — the referenced type key is obsolete and
should no longer be used. Follow the message text for the replacement.

引用的类型键(type key)已过时,不应再使用。按报错原文中的提示改用新写法。

## CW278

**Same-file scripted-variable arithmetic (E)** — a variable declared in
`common/scripted_variables` uses another variable from the same file inside an
`@[ ... ]` arithmetic expression. Stellaris does not evaluate that derived
constant. Move the referenced constant to a different scripted-variable file or
replace the expression with a literal value. Cross-file arithmetic references
remain valid.

**同文件封装常量算术 (E)** — `common/scripted_variables` 中的常量在
`@[ ... ]` 算术表达式里引用了同一文件中的另一个常量。Stellaris 不会计算
这个派生常量；请把被引用常量移到另一个封装常量文件，或改用字面量。跨文件
算术引用仍然合法。

## CW279

**Expensive command in a hot block (I)** — a command with high engine cost
(rule `## cost` metadata: `o(n)_galaxy` / `o(n^2)` / `combat` / `script_eval`)
appears in a block the engine evaluates frequently: job `weight` / `possible` /
triggered modifiers (`common/pop_jobs`), decision `potential` / `allow`, casus
belli `potential`, triggered modifier blocks on buildings/districts/zones
(`common/zones`), `mean_time_to_happen` modifier blocks, faction membership
triggers (`common/pop_faction_types`), edicts (`common/edicts`), special
projects/situations, archaeological sites, technology weights, colony
automation, or uncached `common/game_rules`. Check the command's `## engine`
note for a cheaper alternative, or move the check to a lower-frequency context.

命令的引擎开销较高（规则 `## cost` 元数据：`o(n)_galaxy` / `o(n^2)` /
`combat` / `script_eval`），而所在块会被引擎高频求值：岗位 `weight` /
`possible` 与 triggered modifier（`common/pop_jobs`）、决议 `potential` /
`allow`、宣战理由 `potential`、建筑/区划/区域（`common/zones`）的 triggered
modifier 块、`mean_time_to_happen` 的 modifier 块、派系条件
（`common/pop_faction_types`）、法令（`common/edicts`）、特殊项目/局势、
考古遗址、科技权重、星球自动化，或不缓存的 `common/game_rules`。请查看该
命令的 `## engine` 说明换用更便宜的替代写法，或把检查移到更低频的位置。

## CW280

**MTTH with modifier blocks (I)** — the event's `mean_time_to_happen` has
`modifier` blocks, so the engine evaluates the whole trigger before rolling the
dice. Consider `is_triggered_only = yes` plus a periodic `on_action` pulse
instead.

事件的 `mean_time_to_happen` 带 `modifier` 块：引擎会在掷骰之前先完整求值
整个 trigger。考虑改用 `is_triggered_only = yes` 加周期性 `on_action`
pulse。

## CW281

**Dynamic name ends with a digit (W)** — a dynamic flag, event-target,
variable, or point-of-interest name ends with a digit. Since Stellaris 4.6
variables also share `ProcessDynamicFlag` and the 65,535 `CPdxIntegerFlags`
table, dynamic names are formed as `base + decimal ID` with no separator
(`name@123`), so a trailing digit can collide: `a1@23` and `a12@3` produce the
same name. Rename so the base part does not end in a digit.

动态 flag/事件目标/变量/POI 名以数字结尾：Stellaris 4.6 起变量名也已并入
`ProcessDynamicFlag` 与全局 65535 `CPdxIntegerFlags` 表，动态名是「基础名 +
十进制 ID」无分隔符拼接（`name@123`），结尾数字会撞名——`a1@23` 与 `a12@3`
生成同一个名字。请改名，让基础名部分不以数字结尾。

## CW282

**Pop job sync effect in loop (I)** — an effect that synchronously triggers
the planet pop job re-assignment pipeline (`EnsurePopJobsAreUpToDate`, such as
`add_building`, `remove_building`, `disable_building`, `ruin_building`,
`repair_building`, `repair_all_buildings`, `add_holding`, `remove_holding`,
`add_district`, `remove_district`, `remove_all_districts`, `set_controller`,
`create_pop_group`, or species rights setters) appears inside an iteration loop
(`every_owned_planet`, `while`, `for_each_*`). This causes severe frame lag.
Avoid calling these effects inside frequent loops or batch them outside.

同步重排岗位的 effect 出现在循环体内：建筑/控股/区划变更（`add_building`、
`remove_building`、`disable_building`、`ruin_building`、`repair_building`、
`repair_all_buildings`、`add_holding`、`remove_holding`、`add_district`、
`remove_district`、`remove_all_districts`）、`set_controller`、
`create_pop_group` 以及物种权利变更（`set_citizenship_type` 等）每次调用都会
同步重跑整星球（甚至全帝国殖民地）的岗位分配流程（`EnsurePopJobsAreUpToDate`）。
在循环内（如 `every_owned_planet`、`while` 等）高频调用会导致严重掉帧。

## CW283

**create_country in loop (I/W)** — `create_country` is the heaviest single
effect in the engine (synchronously contacts all galactic countries and updates
database arrays). Calling it inside a loop causes severe game freezes; nested
loops escalate this to a warning (W).

`create_country` 出现在循环体内：`create_country` 是引擎中最沉重的单个 effect
（新建国家时同步与全银河所有国家建立外交联络并强制重建数据库数组）。在循环中
调用会导致游戏极度卡顿甚至冻结。两层及以上嵌套循环内调用将升级为警告（W）。

## CW284

**Nested scope iteration (I)** — iterating over owned pop groups or planets
inside another iteration via an upward scope hop (`owner`, `overlord`, etc.)
creates quadratic scaling ($O(N^2)$) and deep-copies scope frames on each step.
Consolidate the check or cache references first.

嵌套迭代器：在人口组或星球级迭代器内通过 `owner` 等上行作用域切换再次嵌套同族
迭代器，会产生 $O(N^2)$ 级别的计算开销与重复作用域深拷贝。建议在外层提取或缓存。

## CW285

**factor = 0 in weight modifier does not early-exit (I)** — inside a weight or
weight_modifier block, a modifier clause with `factor = 0` does not abort
evaluating remaining modifiers. Hard exclusions should be placed in `potential`,
`allow`, or `limit` blocks instead.

权重 modifier 中的 factor = 0 不会提前退出：在权重或几率块中，`factor = 0`
并不会提前中断求值，引擎仍会完整求值后续所有的 modifier。硬性排除应放进
`potential`、`allow` 或 `limit` 块。

## CW286

**Cross-scope variable read in loop (I)** — reading variables across scopes
(such as `owner.variable`) inside a loop triggers a deep copy of the event
scope container on every iteration. Cache the variable outside the loop.

高频循环内跨作用域读变量：在循环体内通过 `owner.var` 等跨作用域读取变量，
引擎在每次求值时都会深拷贝整个事件作用域。建议在循环外先存入局部变量。

## CW287

**Duplicate chained scope transition in block (I)** — identical multi-step
scope transitions (e.g. `prev.prev.from`) appear multiple times in the same
block, repeatedly constructing and copying 1.8KB scope frames. Consolidate into
a single nested block.

同一块内重复链式作用域跳转：在同一个块内多次写出完全相同的多段作用域跳转
（如 `prev.prev.from = { ... }` 出现多次），每次都会重复构造并递归深拷贝
1.8KB 栈帧。建议合并为一个嵌套块。

## CW288

**Unsafe scope switch in hot context (I)** — a scope switch in a hot context
(jobs, decisions, triggered modifiers) does not use the `?` safe navigation
operator (e.g. `owner = { ... }` instead of `owner? = { ... }`). If the target
is invalid, the entire scope is serialized into the error log on every tick.

高频上下文中可能失败的作用域切换未加 `?`：在岗位、决议等极高频求值的块内，
若切换目标不存在且未加 `?`（例如写了 `owner = {` 而不是 `owner? = {`），
每次求值都会把整个作用域序列化并记录进错误日志。

## CW289

**High inline_script usage count (I)** — the inline script is invoked many
times. Every inline script call point duplicates the full AST and re-parses it
without instance sharing. Consider parameterized scripted triggers/effects or
reducing argument variants.

inline_script 高复用次数提示：`inline_script` 每个调用点都会完整复制并重新解析
整棵语法树且不去重。当复用次数较多时会显著增加游戏加载耗时与内存，建议改用带参数
的 scripted_trigger/effect。

## CW290

**Weapon component field out of engine range (W)** — a weapon component
template's `accuracy` and `tracking` are read by the engine as probabilities in
[0, 1] (`p = clamp(accuracy - clamp(target_evasion - tracking, 0, 1), 0, 1)`),
and `size_damage_factor` must be non-negative (`>= 0.0`); out-of-range values
only get logged by the engine ("Accuracy / Tracking should be between 0.0 and
1.0" / "Size Damage Factor should not be less than 0.0").

武器组件字段越界（W）：引擎将 `accuracy` / `tracking` 作为 [0, 1] 概率读入
命中率公式，并将 `size_damage_factor` 校验为非负数（`>= 0.0`），越界值仅会
在游戏日志中记录报错。请保持 `accuracy`/`tracking` 在 [0, 1] 且
`size_damage_factor >= 0`。

## CW291

**Nested conditional parameter block (E)** — a Stellaris scripted effect,
trigger, or script value gates content on a boolean parameter with
`[[PARAM] ... ]` / `[[!PARAM] ... ]` (documented in vanilla
`common/scripted_effects/99_advanced_documentation.txt`). One conditional block
cannot contain another: the outer block is resolved against the parameters the
caller passed, so an inner block never receives a parameter context of its own
and the game does not evaluate it as written. Move the inner block out of the
outer block, or branch on a single parameter instead.

条件参数块不能嵌套（E）：Stellaris 的 scripted effect / trigger / script value 可用
`[[PARAM] ... ]` / `[[!PARAM] ... ]` 按布尔参数开关一段内容（原版文档见
`common/scripted_effects/99_advanced_documentation.txt`）。外层块按调用方传入的参数
求值，内层块拿不到自己的参数上下文，游戏不会按写法执行。请把内层块移到外层块之外，
或改为只用单个参数分支。

Only PDX script text (`.txt`) is scanned; localisation `.yml` (`[[` escapes a
literal bracket), `.gui`, `.csv`, and shader files keep their own `[[`
meanings. Comments and double-quoted strings are skipped.

只扫描 PDX 脚本文本（`.txt`）；本地化 `.yml`（`[[` 表示转义的字面量中括号）、
`.gui`、`.csv` 和 Shader 文件中的 `[[` 含义不同，不在此列。`#` 注释与双引号字符串
内的 `[[` 会被跳过。

## CW292

**Top-level `inline_script` not supported in folder (E)** — verified against
Stellaris 4.6 loader implementations, the following folders do not check
`inline_script` (token `0x438` / `CreateInlineScriptReader`) in their
root-level `CReader` loop:
`common/component_templates`, `common/component_sets`,
`common/section_templates`, `common/global_ship_designs`, `common/game_rules`,
`common/colors`, `common/random_names`, `common/random_names/base`,
`common/species_names`, `common/start_screen_messages`, `common/scripted_loc`,
`common/on_actions`, `common/solar_system_initializers`,
`common/scripted_variables`, and `common/defines`. Keep the outer definition
block in the file and use `inline_script` inside it (nested expansion inside
definition blocks continues to work).

该目录顶层不支持 `inline_script`（E）：经群星 4.6 加载器源码核实，以下目录的
根作用域 `CReader` 循环未处理 `inline_script`（token `0x438` /
`CreateInlineScriptReader`）：`common/component_templates`、
`common/component_sets`、`common/section_templates`、
`common/global_ship_designs`、`common/game_rules`、`common/colors`、
`common/random_names`、`common/random_names/base`、`common/species_names`、
`common/start_screen_messages`、`common/scripted_loc`、`common/on_actions`、
`common/solar_system_initializers`、`common/scripted_variables`、
`common/defines`。请将外层实体定义块留在当前文件顶层，仅在其内部使用
`inline_script`（定义块内部嵌套展开依然受支持）。

## CW293

**`inline_script` not supported inside string-list field (E)** — verified
against Stellaris 4.6 loader implementations, `CReader::ReadUniform<CString>`
and the `CDistrictType::ReadMember` `convert_to` loop read literal `CString`
items directly without checking `inline_script` (token `0x438` /
`CreateInlineScriptReader`). Placing `inline_script` directly inside
`convert_to`, `building_sets`, `upgrades`, `prerequisites`, `zone_slots`,
`size_restriction`, `class_restriction`, `tags`, `ai_tags`, or
`point_defence_targets` causes the game to treat it as a literal ID error.
This rule also checks inside `common/inline_scripts/` templates. Replace the
entire field block from its parent definition via `inline_script` instead (for
example `inline_script = "buildings/wg_building_sets_all"`).

纯字符串列表字段内部不支持 `inline_script`（E）：经群星 4.6 加载器源码核实，
`CReader::ReadUniform<CString>` 与 `CDistrictType::ReadMember` 的 `convert_to`
读取循环直接按字面量读取 `CString`，不会识别 `inline_script`（token `0x438` /
`CreateInlineScriptReader`）。在 `convert_to`、`building_sets`、`upgrades`、
`prerequisites`、`zone_slots`、`size_restriction`、`class_restriction`、
`tags`、`ai_tags`、`point_defence_targets` 列表内部直接编写 `inline_script`
会被游戏当成字面量 ID 报错。本规则同样检查 `common/inline_scripts/` 模板自身。
如需复用，请从外层定义块一级用 `inline_script` 整块输出整个字段（例如
`inline_script = "buildings/wg_building_sets_all"`）。

## CW294

**Quotes break evaluation or remain inside `script_value` pipe (E)** — verified
against Stellaris 4.6 lexer and parser implementations
(`CTextLexer::GetTok`, `CReader::RegisterVariableInList`,
`CReader::ParseAdvancedStatementWithVariables`, and
`CVariableValue::ReadTriggerModifierOrScriptValue`):

- **`"@[ ... ]"`** (except `log`) and **`"@var"` / `"@$PARAM$"`** (outside
  display/text fields): quoted tokens carry `isQuoted = 1` (`type = 0xf`), so
  `ParseAdvancedStatementWithVariables` skips expansion and treats them as
  literal strings.
- **`@var = "123"`**: `RegisterVariableInList` stores the token type `0xf`
  (string) instead of `0xc` (number); later `@[ var ]` fails with
  `Variable ... is not a number` and falls back to `0`.
- **`value:fn|ARG|"val"|`**: `ReadTriggerModifierOrScriptValue` splits on `|`
  without running a second quote-stripping lexer pass, so inner quotes stay
  literally inside the expanded template. Wrap the whole `value:...` token in
  outer quotes instead when spaces are required, or place quotes inside the
  template.

Quotes are **required** only for: values containing whitespace or lexer
delimiters (`! " # ( ) , ; < = > { }`), empty strings `""`, display text that
must keep a literal `@`, strings using `\\` / `\"` escapes, and localisation
`.yml` values (see `CW268`).

引号破坏求值或残留在 `script_value` 管道参数中（E）：经群星 4.6 词法/解析源码核实，
以下写法会直接破坏求值或产生字面量污染：

- **`"@[ ... ]"`**（`log` 除外）以及非文本字段的 **`"@var"` / `"@$PARAM$"`**：
  带引号 token 会被标记为 `isQuoted = 1`（字符串类型 `0xf`），变量与算式展开阶段会直接跳过，
  仅当普通字符串处理。
- **`@var = "123"`**：脚本变量定义会原样保存为字符串类型 `0xf` 而非数字类型 `0xc`，
  后续在 `@[ var ]` 中引用时必报 `Variable ... is not a number` 并回退为 `0`。
- **`value:fn|ARG|"val"|`**：`script_value` 管道参数直接按 `|` 切分，不会再次剥离双引号，
  内层引号会原样拼进模板（若模板又包了一层引号会变成 `""val""`）。如需传入含空格的值，
  请给整个 `value:...` 加外层引号或将引号留在模板内。

**必须加引号的场景**：含空白或分隔符（`! " # ( ) , ; < = > { }`）的值、空字符串 `""`、
需要保留字面量 `@` 的显示文本、含 `\\` / `\"` 转义的文本，以及本地化 `.yml` 文本（见 `CW268`）。

## CW295

**Unnecessary quotes around template parameter (I)** — inside template files
(`common/inline_scripts/`, `common/scripted_effects/`,
`common/scripted_triggers/`, `common/script_values/`), a pure quoted parameter
like `"$PARAM$"` on a non-text, non-nullable field is redundant. Stellaris 4.6
strips outer quotes from caller arguments before macro substitution; leaving
quotes around `"$PARAM$"` forces `isQuoted = 1` (`0xf`) after expansion, which
can break `@var` / `@[ ... ]` expansion, strict numeric token (`0xc`) checks,
or multi-value expansions. Keep quotes only for spaced text, empty values, or
literal `@` strings.

模板参数引号冗余提示（I）：在 `common/inline_scripts/`、`common/scripted_effects/`、
`common/scripted_triggers/`、`common/script_values/` 模板内，非文本/非可空字段的纯
`"$PARAM$"` 属于冗余引号。群星 4.6 会先剥离调用方实参的外层引号再做文本替换；
在模板中多加引号会让展开结果强制成为字符串 token（`isQuoted = 1`、`0xf`），一旦传入
`@var`、`@[ ... ]`、数字或代码片段就可能失效。仅在目标字段需要空格、空字符串或字面量
`@` 文本时保留引号。

## CW296

**Scripted recursion depth limit exceeded or cycle detected (E)** — verified
against Stellaris 4.6 decompiled `PostInit` implementations, each mechanism has
its own stack limit:

| Mechanism / 机制 | 4.6 Source / 源码位置 | Hard Cap / 硬上限 | Over-limit behavior / 超限后果 |
| :--- | :--- | :---: | :--- |
| `inline_script` | `CreateInlineScriptReader` | None / 无硬上限 | C++ call-stack recursion only (does **not** consume `PostInit` depth); keep `≤ 4` for maintainability. / 纯 C++ 递归，不占 `PostInit` 层数；工程上建议 `≤ 4` 层。 |
| `scripted_effect` | `CEffectDatabase::PostInit` (`effect.cpp:0x49`) | **5** | `CRITICAL: Max effects post init recursive depth of 5 reached...` |
| `scripted_trigger` | `CTriggerDatabase::PostInit` (`trigger.cpp:0x62`) | **10** | `CRITICAL: Max triggers post init recursive depth of 10 reached...` |
| `script_value` | `CScriptableLookupValueDatabase::PostInit` (`scriptvalue.cpp:0xe6`) | **10** | `CRITICAL: Max script values post init recursive depth of 10 reached...` |
| Localisation `$KEY$` | `LocalizeAndReplaceInStringInternal` (`localize.cpp:0x290`) | **98** (`0x62`) | `MAX_RECURSIVE_DEPTH` (see `CW259`). |

`CW296` checks `scripted_effect` (`> 5`), `scripted_trigger` (`> 10`),
`script_value` (`> 10`), and direct/indirect recursive cycles across their
expanded ASTs. Note that `scripted_effect` skips trigger sub-blocks
(`limit`, `trigger`, `potential`, `allow`, `show_if`, `visible`, `enabled`) so
same-named triggers do not create false cycles or depth inflation.

脚本递归深度超限或存在循环依赖（E）：经群星 4.6 反编译源码核实，各机制的堆栈深度硬上限见上表。
`CW296` 在展开 `inline_script` 后的语法树上检查 `scripted_effect`（上限 **5**）、
`scripted_trigger`（上限 **10**）、`script_value`（上限 **10**）及循环依赖；
检查 `scripted_effect` 时会跳过 `limit`/`trigger`/`potential`/`allow`/`show_if`/`visible`/`enabled`
条件子块，避免同名触发器误连成环或虚增深度。`inline_script` 本身无硬编码深度上限，
不计入上述 `PostInit` 预算，但工程上仍建议控制在 `≤ 4` 层。

## CW297

**`inline_script` references non-global scripted variable (E)** — verified
against Stellaris 4.6 decompiled `CreateInlineScriptReader` /
`InternalCreateReader` (`CReader::CReader(CLexer*, bool)` initializes a fresh,
empty local `SReaderVariable` list at `this + 0x3a8`), an `inline_script`
cannot inherit local `@variables` defined in its caller file or parent
`inline_script`. Likewise, `@variables` defined inside an `inline_script`
stay scoped to that isolated child `CReader` and never propagate back to the
caller or down to nested child templates.

- Fix 1: move shared `@variable` definitions to `common/scripted_variables/*.txt`.
- Fix 2: pass a caller-local `@variable` through an `inline_script` parameter
  (`inline_script = { script = ... PARAM = @local_var }`), which the caller's
  `CReader` evaluates before text substitution.

`inline_script` 引用了非全局脚本变量（E）：经群星 4.6 反编译源码核实，
`CreateInlineScriptReader` → `InternalCreateReader` 会构造全新的子 `CReader`，其局部
`SReaderVariable` 列表（`this + 0x3a8`）初始化为空，**不会继承**调用方宿主文件或父模板
中定义的非全局 `@变量`；同理，模板内部定义的 `@变量` 也仅在该子 `CReader` 自身后续语句
可见，不会回传给调用方或传给再嵌套的子模板。

- 修复方式 1：将共享常量提升至全局 `common/scripted_variables/*.txt`。
- 修复方式 2：改由调用方通过 `inline_script` 参数传入（如 `PARAM = @local_var`），
  实参会在调用方 `CReader` 中先求值后再替换进模板。

---

# Shader diagnostics (CWFX) / Shader 诊断

`CWFX` codes are reported by the PDX shader (`.shader` / `.fxh`) language
features. Lossless-front-end failures (`CWFX101`–`CWFX104`) default to
**Error**; reference, Include, stage, and binding findings default to
**Warning**.

`CWFX` 错误码由 PDX Shader(`.shader` / `.fxh`)语言功能报告。
无损前端失败(`CWFX101`–`CWFX104`)默认严重度为 **Error**；引用、Include、
阶段和资源绑定类诊断默认严重度为 **Warning**。

## CWFX001

**Undefined MainCode reference (W)** — an `Effect` references a `VertexShader`,
`PixelShader`, or `GeometryShader` MainCode that is not defined in the effect's
compile unit (the root `.shader` file plus its transitive `Includes`). Check the
MainCode name, or add the file that defines it to `Includes`.

Effect 引用了未定义的 `VertexShader` / `PixelShader` / `GeometryShader` MainCode（解析范围是当前编译单元：根 `.shader` 文件及其 `Includes` 传递闭包）。检查名称拼写，或把定义该 MainCode 的文件加入 `Includes`。

Note: vanilla Stellaris 4.6.2 ships a few such references
(`PixelLineLegacy`, `VertexPdxMeshShieldHitEffectSkinned`) that resolve to
nothing on disk — they are engine-provided or legacy entry points, recorded as
pending-classification compatibility samples. Do not auto-fix them.

注意:原版 Stellaris 4.6.2 中存在少量此类引用(`PixelLineLegacy`、
`VertexPdxMeshShieldHitEffectSkinned`),在磁盘上没有对应定义,可能是引擎内置
或遗留入口,已记录为待分类兼容样本。**不要**对它们应用自动修复。

## CWFX002

**Undefined ConstantBuffer reference (W)** — a MainCode references a
`ConstantBuffer` that is not defined in the current compile unit.

MainCode 引用了当前编译单元中未定义的 `ConstantBuffer`。

## CWFX003

**Undefined render state reference (W)** — an `Effect` references a
`BlendState`, `DepthStencilState`, or `RasterizerState` that is not defined in
the current compile unit.

Effect 引用了当前编译单元中未定义的渲染状态
(`BlendState` / `DepthStencilState` / `RasterizerState`)。

## CWFX004

**Include problem (W)** — an `Includes` entry cannot be resolved: the file is
not loaded (missing), matches more than one file (ambiguous, never silently
resolved), forms an include cycle, or exceeds the hard depth/member analysis
budget. Budget exhaustion returns a bounded partial compile unit and is never
treated as successful complete analysis.

`Includes` 条目无法解析:文件未加载(缺失)、匹配到多个文件(歧义,绝不静默
任选其一)、构成 include 循环，或超过深度/成员硬预算。预算耗尽时返回有界
partial 编译单元，绝不会伪装成完整分析成功。

## CWFX101

**Unterminated Shader string (E)** — the outer FX DSL or HLSL token stream
reached end-of-file before a quoted string closed. The parser preserves the
remaining source for recovery, but semantic edits are blocked until the quote
is repaired. No automatic fix is offered because the intended closing point is
ambiguous.

**Shader 字符串未闭合 (E)** — 外层 FX DSL 或 HLSL token 流在引号闭合前到达
文件末尾。parser 会保留剩余源码用于恢复，但修复引号前会阻止语义编辑；由于
无法证明正确的闭合位置，不提供自动修复。

## CWFX102

**Unterminated comment or preprocessor condition (E)** — a block comment or
one or more `#if/#ifdef/#ifndef` frames are not closed. The diagnostic is
variant-sensitive. Close the comment or add the matching `#endif`; automatic
Agent edits require an unambiguous matching opener.

**注释或预处理条件未闭合 (E)** — 块注释或一个以上
`#if/#ifdef/#ifndef` frame 未闭合。该诊断区分条件变体；请闭合注释或补充匹配
的 `#endif`，Agent 只有在 opener 唯一明确时才允许自动修改。

## CWFX103

**Unterminated block/HLSL region or unmatched conditional directive (E)** —
an FX/HLSL delimiter is missing, or `#elif`, `#else`, or `#endif` has no active
matching conditional. Repair the delimiter/directive structure before relying
on symbols after this point. No broad brace-insertion quick fix is allowed.

**块/HLSL 区域未闭合或条件指令不匹配 (E)** — FX/HLSL delimiter 缺失，或
`#elif`、`#else`、`#endif` 没有活动的匹配条件。依赖后续符号前必须先修复
delimiter/指令结构；禁止提供大范围自动补括号 quick fix。

## CWFX104

**Malformed declaration/delimiter/macro name (E)** — a declaration or macro
is missing its required name, or a closing delimiter appears without a matching
opener. This is a local syntax failure; fixes may only replace an explicitly
selected malformed token and must not guess an engine identifier.

**声明、delimiter 或宏名称格式错误 (E)** — 声明/宏缺少必需名称，或 closing
delimiter 没有匹配 opener。该错误属于局部语法失败；修复只能替换明确选中的
错误 token，不得猜测引擎标识符。

## CWFX401

**Invalid Shader state/Sampler enum value (W)** — a BlendState, DepthStencilState,
RasterizerState, or Sampler field contains a literal outside the set accepted by
the Stellaris 4.6.2 parser. Field names, enum members, scalar kinds, and the
WriteMask literal regex come from `config/shader/state_constraints.cwt`; changing
that CWT data updates both validation and completion without a backend rebuild. Filters, address modes, texture types, blend
factors/operations, write masks, comparisons, stencil operations, cull modes, and
fill modes are checked from `GfxStringToFilterType`, `GfxStringToTextureType`,
`GfxStringToBlendMode`, `GfxStringToWriteMask`, and the depth/fill/cull converters.
Write masks are `ALL` or `|` combinations of `RED`/`GREEN`/`BLUE`/`ALPHA`; numeric
masks such as `0x0F` are not accepted. Compile-time expressions and macros are
intentionally skipped. No automatic rewrite is offered because changing state
semantics is an art-direction/engine-behavior decision.

**Shader 渲染状态/Sampler 枚举值错误 (W)** — BlendState、DepthStencilState、RasterizerState 或 Sampler 的字面量不属于 Stellaris 4.6.2 解析器接受的集合。字段名、枚举成员、标量种类与 WriteMask 字面量正则来自 `config/shader/state_constraints.cwt`，修改该 CWT 数据即可同时更新校验与补全，无需改后端代码。诊断按 `GfxStringToFilterType`、`GfxStringToTextureType`、`GfxStringToBlendMode`、`GfxStringToWriteMask` 及深度/填充/剔除转换函数核对过滤器、寻址模式、纹理类型、混合因子/运算、写掩码、比较、模板操作、剔除与填充模式。写掩码只能是 `ALL` 或 `RED`/`GREEN`/`BLUE`/`ALPHA` 的 `|` 组合，`0x0F` 这类数值掩码不合法。编译期表达式与宏会被跳过。由于修改状态语义会影响画面与引擎行为，不提供自动改写。

## CWFX402

**Stage-restricted intrinsic used from a vertex entry (W)** — a pixel-stage
intrinsic such as `ddx`, `ddy`, `fwidth`, or `clip` is reachable in a vertex
MainCode region. The finding is stage- and variant-specific. Move the operation
to a pixel path or replace it manually; no automatic semantic rewrite is safe.

**Vertex 入口使用阶段受限 intrinsic (W)** — `ddx`、`ddy`、`fwidth`、`clip`
等 pixel-stage intrinsic 出现在 vertex MainCode 可达路径。该诊断区分 stage 与
variant；请移动到 pixel 路径或人工替换，不允许自动语义改写。

## CWFX403

**Potential resource-register collision (W)** — two declarations can be active
in the same platform variant and use the same register class/index. Declarations
whose presence conditions are mutually exclusive do not conflict. Renumbering
is never automatic because engine and renderer bindings may be ABI-sensitive.

**潜在资源寄存器冲突 (W)** — 两个声明可在同一平台变体生效，并使用相同
register class/index；presence condition 互斥的声明不冲突。由于引擎与 renderer
绑定可能属于 ABI，绝不自动改寄存器编号。

## CWFX404

**Invalid Shader boolean or numeric literal (W)** — a verified boolean property
(`BlendEnable`, `AlphaTest`, `FrontCCW`, or `DepthEnable`) must be
`yes`/`no`/`true`/`false`, and verified numeric Sampler fields (`MaxAnisotropy`,
`Index`, or `MipMapLodBias`) must parse as a finite integer or floating-point
number. Macro and expression values are skipped. This is a local literal check;
no quick fix guesses the intended value.

**Shader 布尔或数值字面量错误 (W)** — 已核实的布尔字段（`BlendEnable`、`AlphaTest`、`FrontCCW`、`DepthEnable`）必须为 `yes`/`no`/`true`/`false`；已核实的 Sampler 数值字段（`MaxAnisotropy`、`Index`、`MipMapLodBias`）必须能解析为有限整数或浮点数。宏和表达式值会被跳过。该检查只验证局部字面量，不猜测应改成什么数值。

## Target taxonomy for new codes / 新错误码的目标分组

The current CWFX001–CWFX004 mapping is frozen for compatibility. **New**
shader diagnostics are grouped by range (this is the target taxonomy; the
ranges below are not all in use yet):

现有 CWFX001–CWFX004 映射为兼容性而冻结。**新增** Shader 诊断按号段分组
(下表为目标分组策略,并非所有号段都已启用):

| Range / 号段 | Category / 类别 | Examples / 示例 |
| --- | --- | --- |
| `CWFX1xx` | Lexer / syntax / preprocessor 词法/语法/预处理 | unclosed `[[`, illegal directive, macro recursion, unsatisfiable branch |
| `CWFX2xx` | Project / include / override 项目/Include/覆盖 | missing include, ambiguity, cycle, casing, overridden source |
| `CWFX3xx` | Name / type / HLSL 名称/类型 | undefined symbol, duplicate declaration, ambiguous overload, type/member errors |
| `CWFX4xx` | Effect / stage / render state Effect/阶段/渲染状态 | MainCode stage mismatch, invisible state, incompatible interface semantic |
| `CWFX5xx` | Runtime / ABI / reachability 运行时/ABI/可达性 | unreachable new effect, dangerous rename, stale ABI version |
| `CWFX9xx` | Analysis limits 分析限制 | unknown engine symbol, unsupported conditional expression, analysis budget exceeded |

Rules / 规则:

- A published code never changes meaning without notice; retiring a code beats
  redefining it.
- Each diagnostic definition must declare: default severity, suppressible
  scope, whether it is variant-specific, whether a quick fix is allowed, the
  agent auto-edit policy, a doc link, and a test fixture.
- The vanilla baseline does not require zero diagnostics; it requires zero
  unclassified errors and zero new unknown warnings. Known compatibility
  warnings enter the versioned baseline with a reason and are re-audited after
  upgrades.
- Unknown-state classifications such as `engine_or_unreferenced` are
  informational only and must never receive delete quick-fixes.

- 已发布的错误码不得无说明改变含义;弃用一个码优于重新定义它。
- 每个诊断定义必须包含:默认严重度、可抑制范围、是否区分 variant、
  是否允许 quick fix、Agent 自动修改政策、文档链接和测试 fixture。
- Vanilla 基线不要求"零诊断",而要求"零未分类 error、零新增未知 warning"。
  已知兼容告警带版本和原因进入基线,升级后必须重新审计。
- `engine_or_unreferenced` 一类的未知状态分类仅为提示信息,
  永远不得提供删除类 quick fix。

## CW998

**Rules error** — an error raised by the CWT rules engine; follow the message
text.

CWT 规则引擎报告的错误,按报错原文处理。

## CW999

**Custom error** — a generic validation error; follow the message text.
Common forms include `Expecting a defined parts list of ...` and
`Unknown type referenced ...` (usually a CWT rules problem rather than your
script).

通用验证错误,按报错原文处理。常见形式如 `Unknown type referenced X`
通常是 CWT 规则文件的问题而非脚本本身。

---

## CWT001

**CWT syntax / parse error (E)** — a `.cwt` rule file could not be parsed.
Variants mirror the script codes: `CWT001_MISSING_CLOSE_BRACE`,
`CWT001_UNMATCHED_CLOSE_BRACE`, `CWT001_RECOVERY_SKIPPED_BLOCK` /
`CWT001_STRUCTURAL_RECOVERY`. Fix the syntax error first; parser recovery can
make follow-up diagnostics incomplete.

CWT 规则文件语法/解析错误。变体与脚本诊断对应:
`CWT001_MISSING_CLOSE_BRACE`(漏写 `}`)、`CWT001_UNMATCHED_CLOSE_BRACE`(多写 `}`)、
`CWT001_RECOVERY_SKIPPED_BLOCK` / `CWT001_STRUCTURAL_RECOVERY`(解析恢复跳过损坏的
顶层块)。先修复语法错误;恢复期间其余诊断可能不完整。

## CWT101

**Unknown CWT directive (W)** — a `## name = value` comment whose name is not
a known rule option. Free-form prose comments (e.g. `##Checks if ...`) are not
flagged; only the structured `name = value` form is validated.

未知的 CWT 指令(`## name = value` 形式)。自由文本注释(如 `##Checks if ...`)
不会被标记;只校验结构化的 `名称 = 值` 形式。

## CWT102

**Illegal directive value (E)** — a known directive carries an invalid value,
e.g. `## cardinality = banana` (bounds must be numbers or `inf`) or an illegal
`## severity`.

已知指令携带非法值，如 `## cardinality = banana`（边界必须是数字或 `inf`）或非法的 `## severity`。

## CWT104

**Directive value shape mismatch (W)** — a no-value directive (such as
`## required`) receives a value, or a directive that requires a value is written
without one.

指令值形态不匹配：无值选项（如 `## required`）被赋值，或需要值的选项缺少值。

## CWT110

**Invalid declaration inside `types` (W)** — a `types` root block may only
contain `type[...]` declarations.

`types` 根块内的非法声明：`types` 只允许包含 `type[...]` 声明。

## CWT111

**Invalid declaration inside `enums` (W)** — an `enums` root block may only
contain `enum[...]` or `complex_enum[...]` declarations.

`enums` 根块内的非法声明：`enums` 只允许包含 `enum[...]` 或 `complex_enum[...]` 声明。

## CWT112

**Invalid declaration inside `values` (W)** — a `values` root block may only
contain `value[...]` declarations.

`values` 根块内的非法声明：`values` 只允许包含 `value[...]` 声明。

## CWT113

**Empty declaration name (E)** — a declaration like `type[]` has no name.

声明名称为空,如 `type[]`。

## CWT200

**Unknown field expression (W)** — a token that looks like a field expression
(bracketed form, `$...`, `<...>`) is not a known expression family.

形似字段表达式(方括号形式、`$...`、`<...>`)但不在已知表达式族中。

## CWT201

**Malformed field expression (E)** — a known expression family has invalid
arguments, e.g. `int[0..banana]` (bounds must be numbers or `inf`).

已知表达式族的参数非法,如 `int[0..banana]`(边界必须是数字或 `inf`)。

## CWT301

**Undefined reference (W)** — a field expression references a symbol that the
project never defines (`enum[x]`, `scope[x]`, `scope_group[x]`, `<type>`,
`<type.subtype>`). Only reported for symbol kinds the project itself defines,
so built-in game-side symbols (scripted enums, flag value sets, external
types) stay silent; the report appears only after the project index is ready.

字段表达式引用了项目从未定义的符号(`enum[x]`、`scope[x]`、`scope_group[x]`、
`<type>`、`<type.subtype>`)。只对项目自身定义过的符号类别报告,因此游戏侧
内置符号(脚本化 enum、flag value set、外部类型)保持静默;且只在项目索引
就绪后发布。

## CWT302

**Duplicate type declaration (E)** — the same `type[x]` is declared twice in
one file. Duplicate enums, aliases and subtypes are legitimate multi-rule
patterns in CWT and are not reported; cross-file type overrides are a modding
pattern and are not reported either.

同一文件内重复声明 `type[x]`。CWT 中重复的 enum/alias/subtype 是合法的多规则
写法,不报告;跨文件 type 覆盖是 mod 常规做法,同样不报告。

## CWT401

**Inject cycle (E)** — `## inject` chains form a loop (`a.cwt` injects
`b.cwt`, which injects `a.cwt`). Fix one of the inject targets.

`## inject` 链形成循环(`a.cwt` 注入 `b.cwt`,`b.cwt` 又注入 `a.cwt`)。
修复其中一个注入目标。

## CWT900

**Candidate rules rejected (I)** — the edited rule files cannot produce a
usable rules model (parse failure, Error-level diagnostic, or explicit blocking
code such as `CWT001`, `CWT113`, `CWT201`, `CWT302`, or `CWT401`), so the active
game rules are kept (last-known-good). Fix the reported diagnostics to retry;
activation is automatic on the next valid candidate.

编辑中的规则文件无法生成可用的规则模型（解析失败、Error 级诊断或阻断码如 `CWT001`、`CWT113`、`CWT201`、`CWT302`、`CWT401`），因此保留当前生效的游戏规则（last-known-good）。修复报告的诊断后自动重试激活。

## CWT901

**Rule activation failed (E)** — the validated candidate could not be swapped
into the game model (an exception during the hot swap). The previous rules
remain active; the message carries the rules generation and the failure
reason. Retry happens automatically on the next candidate rebuild.

已验证的候选规则无法热替换进游戏模型（热替换过程抛出异常）。之前的规则保持生效；消息包含规则 generation 与失败原因。下一次候选重建会自动重试。

## Reserved CWT ranges / CWT 预留码段

The CWT document pipeline reserves the following ranges. Codes are published
here before release and stay stable (see [ARCHITECTURE.md](../ARCHITECTURE.md#cwt-document-pipeline)).

CWT 文档管线预留以下码段，发布前写入本文并保持稳定（见 [ARCHITECTURE.md](../ARCHITECTURE.md#cwt-文档管线)）：

| Range / 码段 | Purpose / 用途 | Published codes / 已发布码 |
| --- | --- | --- |
| `CWT001`–`CWT099` | Parser / structure recovery / 解析与结构恢复 | `CWT001`（含恢复变体） |
| `CWT100`–`CWT199` | Root blocks and directives / 根块与指令 | `CWT101`、`CWT102`、`CWT104`、`CWT110`–`CWT113` |
| `CWT200`–`CWT299` | Field expressions / 字段表达式 | `CWT200`、`CWT201` |
| `CWT300`–`CWT399` | Project symbols and references / 项目符号与引用 | `CWT301`、`CWT302` |
| `CWT400`–`CWT499` | Cross-file consistency / 跨文件一致性 | `CWT401` |
| `CWT900`–`CWT999` | Activation and degradation / 激活与降级 | `CWT900`、`CWT901` |
