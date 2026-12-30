/**
 * Client-side diagnostic localization: replaces CWTools validation messages
 * with a Chinese translation + fix advice when the VS Code display language is
 * Chinese (appends an English 💡 advice line otherwise), and normalizes the
 * `source` field so the Problems panel shows "CWTools(CW102)" instead of
 * "CW102(CW102)".
 *
 * The F# server hardcodes English diagnostic text (CWTools Validation.fs), so
 * translation happens here, keyed by message shape + CW error code. The
 * ignore-list matching in extension.ts runs against the original server
 * message BEFORE this enrichment; symbols stay quoted inside the Chinese text
 * so the ignore-manager's quoted-key extraction keeps working.
 *
 * This module is intentionally free of any `vscode` import so it can be unit
 * tested directly.
 */

export const HINT_PREFIX = '\n💡 ';

/** Structural subset of vscode.Diagnostic that this module reads/writes. */
export interface EnrichableDiagnostic {
    message: string;
    source?: string;
    code?: string | number | { value: string | number; target?: unknown };
    relatedInformation?: { location: unknown; message: string }[];
}

function translateEventCauseSuffixZh(rawSuffix: string): string {
    return rawSuffix
        .replace(
            /likely missing '\}' for '([^']+)' opened at line (\d+) \(first indentation mismatch at line (\d+)\)/,
            (_, openKey: string, openLine: string, mismatchLine: string) =>
                `疑似 '${openKey}'（第 ${openLine} 行开启）缺少右花括号 '}'（首个缩进错位在第 ${mismatchLine} 行）`,
        )
        .replace(
            /missing (\d+) closing '\}'/,
            (_, count: string) => `缺少 ${count} 个右花括号 '}'`,
        );
}

function translateEventRelatedMessageZh(message: string): string {
    let m = /^Event file error root cause: (.+)$/.exec(message);
    if (m) return `事件文件错误根因：${translateEventCauseSuffixZh(m[1]!)}`;
    m = /^Event '([^']+)' is declared here, but could not be loaded because this file failed to parse$/.exec(message);
    if (m) return `事件 '${m[1]}' 声明于此处，但因该文件解析失败未能加载`;
    m = /^Event file for namespace '([^']+)' has a parse\/structure error here: (.+)$/.exec(message);
    if (m) return `命名空间 '${m[1]}' 的事件文件在此处存在解析/结构错误：${translateEventCauseSuffixZh(m[2]!)}`;
    m = /^Outer unclosed event '([^']+)' \(line (\d+)\)$/.exec(message);
    if (m) return `外层未闭合事件 '${m[1]}'（第 ${m[2]} 行）`;
    m = /^Swallowed event '([^']+)' starts here$/.exec(message);
    if (m) return `被吞并的事件 '${m[1]}' 从此处开始`;
    m = /^First indentation mismatch at line (\d+)$/.exec(message);
    if (m) return `第 ${m[1]} 行出现首个缩进错位`;
    if (message === 'Event closed prematurely here') return '事件在此处被提前闭合';
    if (message === "Likely extra '}' here") return "此处疑为多余的右花括号 '}'";
    m = /^Event '([^']+)' started here$/.exec(message);
    if (m) return `事件 '${m[1]}' 从此处开始`;
    return message;
}

interface DiagnosticRule {
    /** Optional CW code allowlist; checked only when the diagnostic carries a code. */
    codes?: string[];
    pattern: RegExp;
    /** Chinese translation + advice. */
    zh: (m: RegExpExecArray) => string;
    /** Optional English advice (only where it adds something beyond the message). */
    en?: (m: RegExpExecArray) => string;
}

// Ordered: more specific patterns must come before generic ones.
const RULES: DiagnosticRule[] = [
    // ---- CWT rule-file editing (CWT0xx-CWT9xx) ----
    {
        codes: ['CWT900'],
        pattern: /^Candidate rules rejected \((.*)\); the previous rules remain active\./,
        zh: m => `候选规则因 ${m[1]} 被拒绝；继续使用上一份有效规则。修复已报告的错误后会自动重试。`,
        en: () => 'Fix the reported CWT errors; the last-known-good rules remain active until the next valid snapshot.',
    },
    {
        codes: ['CWT901'],
        pattern: /^CWT rules activation failed \(generation (\d+)\): (.*); the previous rules remain active\./,
        zh: m => `CWT 规则激活失败（generation ${m[1]}）：${m[2]}；继续使用上一份有效规则。修复问题后重新保存规则以重试。`,
        en: () => 'The validated swap failed; the last-known-good rules remain active. Save after fixing the reported cause to retry.',
    },
    {
        codes: ['CWT102'],
        pattern: /^Illegal value '(.*)' for directive '## (.*)'\.$/,
        zh: m => `指令 '## ${m[2]}' 的值 '${m[1]}' 非法。例如 ## cardinality 需要 "N..M" 或 "N..inf" 形式的边界。`,
        en: () => 'Check the directive value shape: cardinality bounds must be numbers or inf.',
    },
    {
        codes: ['CWT101'],
        pattern: /^Unknown CWT directive '## (.*)'\./,
        zh: m => `未知的 CWT 指令 '## ${m[1]}'。已知指令列表见规则指南。`,
        en: () => 'The directive name is not a known CWT rule option; see the rule guide for the list.',
    },
    {
        codes: ['CWT201'],
        pattern: /^Malformed '(.*)' field expression: '(.*)'\.$/,
        zh: m => `字段表达式 '${m[2]}' 格式错误:参数不合法(如 int[0..banana] 的边界必须是数字或 inf)。`,
        en: () => 'Fix the field expression arguments; numeric bounds must be numbers or inf.',
    },
    {
        codes: ['CWT200'],
        pattern: /^Unknown field expression '(.*)'\.$/,
        zh: m => `未知的字段表达式 '${m[1]}'。检查拼写,或参考规则指南中的字段表达式清单。`,
        en: () => 'Unknown field expression; check the spelling against the expression reference.',
    },
    {
        codes: ['CWT301'],
        pattern: /^Reference to undefined symbol '(.*)'\./,
        zh: m => `引用了未定义的符号 '${m[1]}'。在规则文件中定义它,或检查拼写。`,
        en: () => 'Define the referenced symbol in a rule file, or check the spelling.',
    },
    {
        codes: ['CWT302'],
        pattern: /^Type '(.*)' is declared more than once/,
        zh: m => `类型 '${m[1]}' 在本文件中声明了多次;后面的声明会覆盖前面的。`,
        en: () => 'Remove the duplicate type declaration in this file.',
    },
    {
        codes: ['CWT401'],
        pattern: /^## inject forms a cycle through '(.*)'\./,
        zh: m => `## inject 通过 '${m[1]}' 形成循环。删除其中一个注入以打破循环。`,
        en: () => 'Break the inject cycle by removing one of the inject targets.',
    },
    // ---- Stellaris custom validators (CW999) ----
    {
        codes: ['CW999'],
        pattern: /^In scripted_action, user_scope must be the first entry and scope must be the second entry$/,
        zh: () => '在 scripted_action 中，第一项必须是 user_scope，第二项必须是 scope。',
        en: () => 'Move user_scope to the first entry and scope to the second entry in the same scripted_action block.',
    },

    // ---- Missing event correlated with broken event file (must precede generic CW240/CW222) ----
    {
        codes: ['CW240'],
        pattern: /^Expected value of type ([A-Za-z0-9_.:-]+), got '([^']*)'(?: \(did you mean '([^']+)'\?\))? — event file '(.+)' broke at line (\d+): (.+)$/,
        zh: m => `事件 "${m[2]}"（类型 ${m[1]}）未能加载：所在事件文件 "${m[4]}" 在第 ${m[5]} 行解析/结构异常（${translateEventCauseSuffixZh(m[6]!)}）；请查看"相关信息"直接跳转到出错行与事件声明。`,
        en: m => `Event '${m[2]}' is declared in '${m[4]}', which broke at line ${m[5]} (${m[6]}); see Related Information to jump straight to the cause.`,
    },
    {
        codes: ['CW240'],
        pattern: /^Expected value of type ([A-Za-z0-9_.:-]+), got '([^']*)'(?: \(did you mean '([^']+)'\?\))? — namespace '([^']+)' event file '(.+)' broke at line (\d+): (.+)$/,
        zh: m => `事件 "${m[2]}"（类型 ${m[1]}）未能加载：命名空间 '${m[4]}' 的事件文件 "${m[5]}" 在第 ${m[6]} 行解析/结构异常（${translateEventCauseSuffixZh(m[7]!)}）；请查看"相关信息"定位该文件出错位置。`,
        en: m => `Event file '${m[5]}' for namespace '${m[4]}' broke at line ${m[6]} (${m[7]}); see Related Information to jump straight to the cause.`,
    },
    {
        codes: ['CW222'],
        pattern: /^The event id (\S+) is not defined — event file '(.+)' broke at line (\d+): (.+)$/,
        zh: m => `事件 ID "${m[1]}" 未能加载：所在事件文件 "${m[2]}" 在第 ${m[3]} 行解析/结构异常（${translateEventCauseSuffixZh(m[4]!)}）；请查看"相关信息"直接跳转到出错行与事件声明。`,
        en: m => `Event '${m[1]}' is declared in '${m[2]}', which broke at line ${m[3]} (${m[4]}); see Related Information to jump straight to the cause.`,
    },
    {
        codes: ['CW222'],
        pattern: /^The event id (\S+) is not defined — namespace '([^']+)' event file '(.+)' broke at line (\d+): (.+)$/,
        zh: m => `事件 ID "${m[1]}" 未能加载：命名空间 '${m[2]}' 的事件文件 "${m[3]}" 在第 ${m[4]} 行解析/结构异常（${translateEventCauseSuffixZh(m[5]!)}）；请查看"相关信息"定位该文件出错位置。`,
        en: m => `Event file '${m[3]}' for namespace '${m[2]}' broke at line ${m[4]} (${m[5]}); see Related Information to jump straight to the cause.`,
    },

    // ---- Syntax / structure (CW001*, CW002) ----
    {
        codes: ['CW001_UNCLOSED_STRING', 'CWT001_UNCLOSED_STRING'],
        pattern: /^Unclosed string starting at line (\d+) col (\d+)/,
        zh: m => `第 ${m[1]} 行第 ${m[2]} 列开始的双引号字符串未闭合，后续的花括号与代码块都被吞入字符串中；补上闭合的英文双引号 '"'。`,
        en: m => `Close the quoted string opened at line ${m[1]} col ${m[2]} so subsequent blocks parse correctly.`,
    },
    {
        codes: ['CW001_EVENT_BLOCK_UNCLOSED'],
        pattern: /^Event '([^']+)' \(line (\d+)\) is not closed before '([^']+)' \(line (\d+)\)(?: \(and (\d+) more event\(s\)\))?(?:; (.+))?$/,
        zh: m => {
            const extra = m[5] ? `（及后续 ${m[5]} 个事件）` : '';
            const cause = m[6] ? `：${translateEventCauseSuffixZh(m[6])}` : '';
            return `事件 '${m[1]}'（第 ${m[2]} 行）在 '${m[3]}'（第 ${m[4]} 行）${extra}出现前尚未闭合${cause}。请查看"相关信息"定位外层事件、被吞并事件与缩进错位行。`;
        },
        en: () => 'Check Related Information for the outer unclosed event, swallowed event, and first indentation mismatch.',
    },
    {
        codes: ['CW001_EVENT_BLOCK_PREMATURE_CLOSE'],
        pattern: /^Top-level '([^']+)' outside any event block; event '([^']+)' \(line (\d+)\) was closed prematurely at line (\d+)(?: \(likely extra '\}' around line (\d+)\))?$/,
        zh: m => {
            const extra = m[5] ? `（疑似第 ${m[5]} 行附近多写了 '}'）` : '';
            return `顶层出现孤立的事件子句 '${m[1]}'：事件 '${m[2]}'（第 ${m[3]} 行）已在第 ${m[4]} 行被提前闭合${extra}。请检查"相关信息"并删掉多余的右花括号 '}'。`;
        },
        en: () => "Remove the extra '}' inside the event block so its trailing clauses stay inside it.",
    },
    {
        pattern: /^Missing '\}' for '\{' opened at line (\d+) col (\d+)/,
        zh: m => `缺少右花括号 "}":第 ${m[1]} 行第 ${m[2]} 列的 "{" 没有闭合,从那里向下检查块结构。`,
        en: m => `Start checking block structure downward from the unclosed "{" at line ${m[1]}.`,
    },
    {
        pattern: /^Unmatched '\}' - no matching '\{' found/,
        zh: () => '多余的右花括号 "}":没有与之配对的 "{",通常是上方某处多删/多写了一个括号。',
    },
    {
        pattern: /^Skipped structurally invalid top-level block around lines (\d+)-(\d+)/,
        zh: m => `第 ${m[1]}-${m[2]} 行的顶层块结构无效,已被解析器跳过;先修复该块的语法,其余报错才可信。`,
        en: () => 'Fix this block first; other diagnostics in the file may be stale until it parses.',
    },
    {
        pattern: /^Parser recovery parsed (\d+) healthy top-level block/,
        zh: () => '文件存在语法错误,解析器只恢复了部分内容;在语法错误修复前,本文件的规则校验结果可能不完整。',
    },
    {
        codes: ['CW001'],
        pattern: /^Error in Ln:\s*(\d+)\s+Col:\s*(\d+)/,
        zh: m => `语法解析失败（第 ${m[1]} 行第 ${m[2]} 列）：请先检查该位置附近的花括号、引号与等号 "=" 是否成对且完整。`,
    },
    {
        codes: ['CW002'],
        pattern: /mixed key\/values and values/i,
        zh: () => '块内同时出现 "键 = 值" 和裸值,通常是某一行漏写了等号 "="。',
    },

    // ---- Unknown trigger / effect / modifier (CW102/103/114/118) ----
    {
        pattern: /^unknown trigger (\S+) used\.?$/,
        zh: m => `未知触发条件(trigger)"${m[1]}":检查拼写;它也可能是效果(effect)误用在触发块里,或来自未启用的 DLC/前置模组。`,
        en: () => 'Check spelling; it may also be an effect misplaced in a trigger block.',
    },
    {
        pattern: /^unknown effect (\S+) used\.?$/,
        zh: m => `未知效果(effect)"${m[1]}":检查拼写;它也可能是触发条件误用在效果块里,或来自未启用的 DLC/前置模组。`,
        en: () => 'Check spelling; it may also be a trigger misplaced in an effect block.',
    },
    {
        pattern: /^unknown static modifier (\S+) used\.?$/,
        zh: m => `未知静态修正(static modifier)"${m[1]}":检查拼写,或确认它已在 static_modifiers 中定义。`,
    },
    {
        pattern: /^unknown modifier (\S+) used\./,
        zh: m => `未知修正(modifier)"${m[1]}":检查拼写,或确认对应的修正类型存在。`,
    },

    // ---- Scope errors (CW104/105/106/115/119/243/245/247/260) ----
    {
        pattern: /^(\S+) (trigger|effect|scope command|modifier|static modifier possibly) used in incorrect scope\. In (.+?) but expected (.+?)(?:\.|$)/,
        zh: m => `"${m[1]}" 用在了错误的作用域:当前是 ${m[3]},需要 ${m[4]}。用作用域切换(如 owner、from、prev)进入正确作用域,或把这段移到正确的块里。`,
        en: () => 'Use a scope change (owner / from / prev / ...) to reach the expected scope, or move this line into the right block.',
    },
    {
        pattern: /^Trigger\/Effect\/Modifier (\S+) used in wrong scope\. In (.+?) but expect (.+)$/,
        zh: m => `"${m[1]}" 用在了错误的作用域:当前是 ${m[2]},需要 ${m[3]}。用作用域切换(如 owner、from、prev)进入正确作用域。`,
        en: () => 'Use a scope change (owner / from / prev / ...) to reach the expected scope.',
    },
    {
        pattern: /^Target "(.+)" has incorrect scope\. Is (.+?) but expect (.+)$/,
        zh: m => `目标 "${m[1]}" 的作用域不对:当前是 ${m[2]},需要 ${m[3]}。`,
    },
    {
        pattern: /^Error in target\. Link (\S+) was used in scope (.+?) but expected (.+)$/,
        zh: m => `作用域链接 "${m[1]}" 不能在 ${m[2]} 作用域中使用(需要 ${m[3]})。`,
    },
    {
        pattern: /^(\S+) is not a target\. Expected a target in scope\(s\) (.+)$/,
        zh: m => `"${m[1]}" 不是有效的作用域目标,此处需要 ${m[2]} 作用域中的目标(事件目标、变量或作用域链接)。`,
    },
    {
        pattern: /^Invalid scope command (\S+)/,
        zh: m => `无效的作用域命令 "${m[1]}"。`,
    },
    {
        pattern: /^Loc command (\S+) used in wrong scope\. In (.+?) but expected (.+)$/,
        zh: m => `本地化命令 "${m[1]}" 作用域错误:当前是 ${m[2]},需要 ${m[3]}。`,
    },
    {
        codes: ['CW116'],
        pattern: /^(\S+) scope command used incorrectly, did you mean (.+)$/,
        zh: m => `作用域命令 "${m[1]}" 用法错误,是否想写:${m[2]}`,
    },

    // ---- Localisation (CW100/225/226/234/254/255/256/257/258/259/266/268/275) ----
    {
        pattern: /^Localisation key (\S+) is not defined for (.+)$/,
        zh: m => `本地化键 "${m[1]}" 在语言 ${m[2]} 中未定义:在对应的 localisation 文件中补上这一键。`,
        en: () => 'Add this key to the localisation file for that language.',
    },
    {
        pattern: /^Localisation key (\S+) is a placeholder for (.+)$/,
        zh: m => `本地化键 "${m[1]}" 在 ${m[2]} 中还是占位符(REPLACE_ME),记得填入正式文本。`,
    },
    {
        pattern: /^Localisation key "(.+)" references "(.+)" which doesn't exist in (.+)$/,
        zh: m => `本地化键 "${m[1]}" 引用的 "$${m[2]}$" 在 ${m[3]} 中不存在。`,
    },
    {
        pattern: /^Localisation key "(.+)" uses command "(.+)" which doesn't exist$/,
        zh: m => `本地化键 "${m[1]}" 使用了不存在的命令 "${m[2]}",检查 [命令] 的拼写。`,
    },
    {
        pattern: /^Localisation key (\S+) uses command (\S+) which does not exist in data type (\S+)/,
        zh: m => `本地化键 "${m[1]}" 的命令 "${m[2]}" 在数据类型 ${m[3]} 上不存在。`,
    },
    {
        pattern: /^Localisation files must be UTF-8 BOM/,
        zh: () => '本地化文件必须是 UTF-8 with BOM 编码:用 VS Code 右下角编码菜单选 "通过编码保存 → UTF-8 with BOM"。',
        en: () => 'Use the encoding picker in the status bar: "Save with Encoding → UTF-8 with BOM".',
    },
    {
        pattern: /^Localisation file name should contain (?:\(and ideally end with\) )?"l_language\.yml"/,
        zh: () => '本地化文件名需要包含语言后缀,例如 my_mod_l_english.yml、my_mod_l_simp_chinese.yml。',
    },
    {
        pattern: /^Localisation file should start with "l_language:"/,
        zh: () => '本地化文件第一行必须是语言头,例如 "l_english:" 或 "l_simp_chinese:"。',
    },
    {
        pattern: /^Localisation file's name has language (\S+) doesn't match the header language (\S+)/,
        zh: m => `文件名里的语言(${m[1]})和文件头声明的语言(${m[2]})不一致,两者需保持相同。`,
    },
    {
        pattern: /^Localisation file name should end with "l_language\.yml"/,
        zh: () => '建议本地化文件名以语言后缀结尾,例如 ..._l_english.yml。',
    },
    {
        pattern: /^This localisation string refers to itself/,
        zh: () => '这条本地化文本引用了它自己,会导致无限递归。',
    },
    {
        pattern: /^Localisation key (\S+) doesn't start and end with double quotes/,
        zh: m => `本地化键 "${m[1]}" 的文本需要用英文双引号包裹:key:0 "文本"。`,
    },
    {
        pattern: /^Localisation key (\S+) contains unexpected characters/,
        zh: m => `本地化键 "${m[1]}" 含有异常字符,可能无法正常显示;检查是否混入了全角符号或不可见字符。`,
    },
    {
        codes: ['CW122'],
        pattern: /^Localisation key (\S+) should not be quoted when used inline/,
        zh: m => `内联使用本地化键 "${m[1]}" 时不要加引号,否则可能出现意外行为。`,
    },

    // ---- Value type expectations (CW240/249/267/270/271 + FieldValidators) ----
    {
        pattern: /^Expecting yes or no, got (\S+)/,
        zh: m => `此处只能填 yes 或 no,而不是 "${m[1]}"。`,
    },
    {
        pattern: /^Expecting an integer, got (\S+)/,
        zh: m => `此处需要整数,而不是 "${m[1]}"。`,
    },
    {
        pattern: /^Expecting a float, got (\S+)/,
        zh: m => `此处需要数字(可带小数),而不是 "${m[1]}"。`,
    },
    {
        pattern: /^Expecting an? percentage, got (\S+)/,
        zh: m => `此处需要百分比(如 50%),而不是 "${m[1]}"。`,
    },
    {
        pattern: /^Expecting a date, got (\S+)/,
        zh: m => `此处需要日期(如 2200.1.1),而不是 "${m[1]}"。`,
    },
    {
        pattern: /^Expecting a value between (\S+) and (\S+)/,
        zh: m => `数值必须在 ${m[1]} 到 ${m[2]} 之间。`,
    },
    {
        pattern: /^Expecting a "(.+?)" value, e\.g\.? (.+)$/,
        zh: m => `此处需要 "${m[1]}" 枚举值,例如 ${m[2]}。`,
    },
    {
        pattern: /^Expecting value (\S+)/,
        zh: m => `此处的值必须是 ${m[1]}。`,
    },
    {
        pattern: /^Expected value of type ([A-Za-z0-9_.:-]+)(?:, got '([^']*)')?(?: \(did you mean '([^']+)'\?\))?/,
        zh: m => {
            const got = m[2] ? `"${m[2]}" 不存在` : '当前写的名称不存在';
            const advice = m[3] ? `,是否想写 "${m[3]}"?` : ',检查拼写或先创建对应定义。';
            return `此处需要引用一个已定义的 "${m[1]}":${got}${advice}`;
        },
        en: m => m[3]
            ? `Closest existing ${m[1]}: '${m[3]}'.`
            : 'The referenced name does not exist; check spelling or define it first.',
    },
    {
        pattern: /^Expected defined value of (\S+), got (\S+)/,
        zh: m => `此处需要 ${m[1]} 中已定义的值,而 "${m[2]}" 不在其中。`,
    },
    {
        pattern: /^Expected a (\S+) value, got (\S+)/,
        zh: m => `此处需要 ${m[1]} 类型的值,而不是 "${m[2]}"。`,
    },
    {
        pattern: /^Expecting a variable or number$/,
        zh: () => '此处需要一个变量或数字。',
    },
    {
        pattern: /^Expected an integer$/,
        zh: () => '此处需要整数。',
    },
    {
        pattern: /^Value too small, only 3 decimal places are supported/,
        zh: () => '数值精度过高:此处最多支持 3 位小数。',
    },
    {
        pattern: /^Unknown type referenced (\S+)/,
        zh: m => `规则引用了未知类型 "${m[1]}",通常是 CWT 规则文件的问题而非脚本本身。`,
    },

    // ---- Rule structure: unexpected / missing / too many (CW241/242/262-265) ----
    {
        pattern: /^(\S+) is unexpected in (\S+?)(?: \(did you mean '([^']+)'\?\))?$/,
        zh: m => m[3]
            ? `"${m[1]}" 不应出现在 "${m[2]}" 中,是否想写 "${m[3]}"?`
            : `"${m[1]}" 不应出现在 "${m[2]}" 中:键名拼写错误,或这个字段不属于该块;对照 vanilla 同类定义检查。`,
        en: m => m[3]
            ? `Closest valid key here: '${m[3]}'.`
            : 'Either the key is misspelled or it does not belong in this block; compare with a vanilla definition.',
    },
    {
        pattern: /^Missing clause, expecting at least (\d+)/,
        zh: m => `缺少必需的子块(至少需要 ${m[1]} 个)。`,
    },
    {
        pattern: /^Missing (.+?), expecting at least (\d+)/,
        zh: m => `缺少必填字段 ${m[1]}(至少需要 ${m[2]} 个)。`,
        en: () => 'Add the required field to this block.',
    },
    {
        pattern: /^Too many clauses, expecting at most (\d+)/,
        zh: m => `子块数量过多(最多 ${m[1]} 个)。`,
    },
    {
        pattern: /^Too many (?:n |l |lv )?(.+?), expecting at most (\d+)/,
        zh: m => `字段 ${m[1]} 出现次数过多(最多 ${m[2]} 个),删除多余的重复项。`,
    },

    // ---- Definitions & references (CW101/112/113/117/222/227-233/246/261/273) ----
    {
        pattern: /^Sprite type (\S+) not found$/,
        zh: m => `图标 "${m[1]}" 未定义:需要在 interface/*.gfx 的 spriteTypes 中定义,或检查 GFX_ 名称拼写。`,
        en: () => 'Define it in a spriteTypes block under interface/*.gfx, or fix the GFX_ name.',
    },
    {
        pattern: /^File (.+) not found, this is case sensitive$/,
        zh: m => `找不到文件 "${m[1]}":路径大小写敏感,检查文件是否存在、扩展名与大小写是否完全一致。`,
        en: () => 'The path is case sensitive; verify the file exists with this exact casing.',
    },
    {
        pattern: /^The event id (\S+) is not defined$/,
        zh: m => `事件 ID "${m[1]}" 未定义:检查 namespace 与编号,或确认事件文件已在 events/ 目录中。`,
    },
    {
        pattern: /^Key (\S+) of type (\S+) is defined multiple times$/,
        zh: m => `"${m[1]}"(类型 ${m[2]})被重复定义:全局搜索该名称,删除或重命名多余的那份。`,
        en: () => 'Search the workspace for the other definition and remove or rename one of them.',
    },
    {
        pattern: /^The variable (\S+) has not been set$/,
        zh: m => `变量 "${m[1]}" 从未被 set_variable 设置过,运行时会按 0 处理。`,
    },
    {
        pattern: /^(\S+) variable is never defined$/,
        zh: m => `变量 "${m[1]}" 从未定义。`,
    },
    {
        pattern: /^Modifier type (\S+) is not defined but is used$/,
        zh: m => `修正类型 "${m[1]}" 未定义但被使用了。`,
    },
    {
        pattern: /^Mesh (\S+) is not defined$/,
        zh: m => `模型网格(mesh)"${m[1]}" 未定义:检查 .gfx 中的 entity/mesh 定义。`,
    },
    {
        pattern: /^Entity (\S+) is not defined/,
        zh: m => `实体(entity)"${m[1]}" 未定义:检查 .asset 文件中的 entity 定义。`,
    },
    {
        pattern: /^Section template (\S+) can not be found$/,
        zh: m => `舰船区段模板 "${m[1]}" 不存在。`,
    },
    {
        pattern: /^Component template (\S+) can not be found$/,
        zh: m => `组件模板 "${m[1]}" 不存在。`,
    },
    {
        pattern: /^Button effect (\S+) not found$/,
        zh: m => `按钮效果 "${m[1]}" 未定义。`,
    },
    {
        codes: ['CW101'],
        pattern: /^(\S+) is not defined$/,
        zh: m => `"${m[1]}" 未定义。`,
    },

    // ---- Performance / style hints (CW107/121/223/224/235/236/238/251/274/279/280/281) ----
    {
        codes: ['CW107'],
        pattern: /runs on every tick/,
        zh: () => '该事件没有触发限制,会每个 tick 评估一次,影响性能:加上 is_triggered_only、fire_only_once 或 mean_time_to_happen。',
    },
    {
        pattern: /^This 'if' trigger contains no effects/,
        zh: () => '这个 if 块里没有任何效果,是空的。',
    },
    {
        pattern: /^Do not use NOT with multiple children/,
        zh: () => 'NOT 带多个子条件时语义有歧义:多个条件想全部取反用 NOR,想"并非全部"用 NAND。',
    },
    {
        pattern: /^This boolean operator is redundant/,
        zh: () => '这个逻辑运算符是多余的,可以去掉。',
    },
    {
        pattern: /^This (\S+) is unnecessary$/,
        zh: m => `这个 ${m[1]} 是多余的,可以去掉。`,
    },
    {
        pattern: /^Modifier (\S+) has value 0/,
        zh: m => `修正 "${m[1]}" 的值是 0:修正是加法叠加的,写 0 没有任何效果。`,
    },
    {
        pattern: /^Nested if\/else in effects was deprecated/,
        zh: () => '效果中嵌套 if/else 的旧写法已在 2.1 版本废弃,改用 else_if。',
    },
    {
        pattern: /^An else\/else_if is missing a preceding if/,
        zh: () => 'else/else_if 前面缺少对应的 if。',
    },
    {
        pattern: /^This usage of inline_script results in an error, see related/,
        zh: () => '这个 inline_script 展开后产生了错误:查看"相关信息"定位脚本内部的实际出错位置。',
        en: () => 'Check the related information entries for the actual error location inside the inline script.',
    },
    {
        codes: ['CW274D'],
        pattern: /^This (.+?) (\S+) results in an error when expanded at a call site/,
        zh: m => `${m[1]} "${m[2]}" 本身没问题,但在调用点展开后会报错:查看"相关信息"定位出错的调用点,实际错误见 CW274。`,
        en: () => 'This definition expands cleanly on its own; see the related information entry for the call site where it errors.',
    },
    {
        codes: ['CW220', 'CW221'],
        pattern: /require the event target\(s\) (\S+) but they (?:are|may) not/,
        zh: m => `事件目标 ${m[1]} 在到达此处的事件链中未必已通过 save_event_target_as 设置,使用前先确保已保存。`,
    },
    {
        codes: ['CW279'],
        pattern: /^'(.+)' has (\S+) engine cost and this block \(([^)]+)\) is evaluated frequently/,
        zh: m => `'${m[1]}' 是 ${m[2]} 级引擎开销,而所在块(${m[3]})会被高频求值:考虑更便宜的替代写法,或把检查移到更低频的位置。`,
    },
    {
        codes: ['CW280'],
        pattern: /^Events whose mean_time_to_happen has modifier blocks/,
        zh: () => '该事件的 mean_time_to_happen 带 modifier 块:引擎会先完整求值整个 trigger 再掷骰。考虑改用 is_triggered_only 加周期性 on_action pulse。',
    },
    {
        codes: ['CW281'],
        pattern: /^Dynamic name '(.+)' ends with a digit/,
        zh: m => `动态名 '${m[1]}' 以数字结尾:动态 flag/事件目标/变量名是「基础名+十进制ID」无分隔符拼接,结尾数字会撞名(a1@23 与 a12@3 生成同一个名字)。`,
    },
    {
        codes: ['CW282'],
        pattern: /^Effect '(.+)' synchronously re-runs planet pop job assignments \(EnsurePopJobsAreUpToDate\); calling it inside a loop \(([^)]+)\) causes severe lag/,
        zh: m => `Effect '${m[1]}' 会同步重跑整星球的岗位分配流程(EnsurePopJobsAreUpToDate):在循环(${m[2]})内频繁调用会引起严重卡顿,应移至循环外或减少调用频次。`,
    },
    {
        codes: ['CW283'],
        pattern: /^create_country is the heaviest engine effect .+?; calling it inside a loop \(([^)]+)\) causes severe freezing/,
        zh: m => `create_country 是引擎中最沉重的单个 effect(同步与全银河所有国家建立外交联络并全量重建数据库):在循环(${m[1]})内调用会导致游戏严重冻结!`,
    },
    {
        codes: ['CW284'],
        pattern: /^Nested iteration over owned container '(.+)' inside '(.+)' via '(.+)' creates O\(N\^2\) scaling/,
        zh: m => `在迭代器 '${m[2]}' 内部通过 '${m[3]}' 再次嵌套自有对象迭代器 '${m[1]}',将导致 O(N²) 复杂度爆炸:考虑先过滤或缓存到事件目标。`,
    },
    {
        codes: ['CW285'],
        pattern: /^Setting factor = 0 inside a weight modifier does not early-exit/,
        zh: () => '权重 modifier 中设置 factor = 0 引擎并不会提前跳出求值,后续的 modifier 仍会完整计算。硬性排除应移至 potential/allow/limit 块。',
    },
    {
        codes: ['CW286'],
        pattern: /^Cross-scope variable read '(.+)' inside a loop \(([^)]+)\) triggers a deep copy/,
        zh: m => `在循环(${m[2]})内跨作用域读取变量 '${m[1]}' 会在每次迭代时深拷贝事件作用域:建议在循环外先将变量读到临时变量中。`,
    },
    {
        codes: ['CW287'],
        pattern: /^Duplicate chained scope transition '(.+)' \(appears (\d+) times in the same block\)/,
        zh: m => `同一块内重复出现完全相同的多段链式作用域跳转 '${m[1]}'(重复了 ${m[2]} 次):建议合并为一个嵌套块,避免重复构建和深拷贝作用域帧。`,
    },
    {
        codes: ['CW288'],
        pattern: /^Scope switch '(.+)' in hot context \(([^)]+)\) does not use the '\?' safe-navigation operator/,
        zh: m => `高频上下文(${m[2]})内的作用域切换 '${m[1]}' 未使用 '?' 安全导航操作符:若目标无效,引擎每次求值都会把完整作用域序列化并写入错误日志。`,
    },
    {
        codes: ['CW289'],
        pattern: /^Inline script '(.+)' is invoked (\d+) times; each call point duplicates and re-parses the AST/,
        zh: m => `Inline script '${m[1]}' 已被调用 ${m[2]} 次:每个调用点都会全文复制并完整重解析 AST(无实例共享)。建议改用带参数的 scripted_trigger/effect 或减少展开组合。`,
    },
    {
        codes: ['CW290'],
        pattern: /^Weapon component '(.+)' should be between 0\.0 and 1\.0, got (.+)$/,
        zh: m => `武器组件字段 '${m[1]}' 的取值必须在 0.0 到 1.0 之间(当前为 ${m[2]}):引擎命中率公式把它当作概率夹取,越界值只会在游戏日志中报错。`,
    },
    {
        codes: ['CW290'],
        pattern: /^Weapon component '(.+)' should not be less than 0\.0, got (.+)$/,
        zh: m => `武器组件字段 '${m[1]}' 的取值不能小于 0.0(当前为 ${m[2]}):引擎读取武器表时将其校验为非负数,负值会被跳过缩放并在游戏日志中报错。`,
    },
    {
        codes: ['CW292'],
        pattern: /^Top-level inline_script is not supported in '([^']+)'/,
        zh: m => `目录 '${m[1]}' 顶层不支持 inline_script(群星 4.6 该目录加载器未处理根作用域 inline_script):请把外层实体定义块留在当前文件中,仅在其内部使用 inline_script。`,
    },
    {
        codes: ['CW293'],
        pattern: /^inline_script is not supported inside string list '([^']+)'/,
        zh: m => `纯字符串列表 '${m[1]}' 内部不支持 inline_script(群星 4.6 列表读取循环不处理 inline_script,会将其当成字面量 ID 报错):请把 inline_script 移到列表外层,整块输出 '${m[1]} = { ... }'。`,
    },
    {
        codes: ['CW294'],
        pattern: /^Quoted inline arithmetic expression '"([^"]+)"' is never evaluated/,
        zh: m => `带引号的内联算式 '"${m[1]}"' 不会被求值(群星 4.6 会跳过带引号的 token,仅当成普通字符串处理):请去掉外层双引号。`,
    },
    {
        codes: ['CW294'],
        pattern: /^Quoted scripted variable reference '"([^"]+)"' is treated as a literal string/,
        zh: m => `带引号的脚本变量引用 '"${m[1]}"' 会被当作字面量字符串,不会展开(群星 4.6 跳过带引号的 token):请去掉外层双引号。`,
    },
    {
        codes: ['CW294'],
        pattern: /^Scripted variable '([^']+)' has a quoted numeric value '"([^"]+)"'/,
        zh: m => `脚本变量 '${m[1]}' 的数值 '"${m[2]}"' 带了双引号,会被存为字符串类型而非数字,导致后续 @[ ... ] 算式报错并回退为 0:请去掉双引号。`,
    },
    {
        codes: ['CW294'],
        pattern: /^Quoted parameter value '([^']+)' inside script_value pipe syntax is not stripped/,
        zh: m => `script_value 管道传参内的带引号值 '${m[1]}' 不会被群星 4.6 剥离,双引号会原样拼进模板:请去掉内层双引号(若含空格请改给整个 value:... 加外层引号或放在模板内)。`,
    },
    {
        codes: ['CW295'],
        pattern: /^Quotes around template parameter '"([^"]+)"' are unnecessary in this context/,
        zh: m => `模板参数 '"${m[1]}"' 在此字段无需加引号(群星 4.6 会剥离调用方外层引号后直接做文本替换,多加引号反而可能破坏变量/算式求值或数字类型校验):仅在需要空格、空字符串或字面量 '@' 文本时保留引号。`,
    },
    {
        codes: ['CW296'],
        pattern: /^([a-z_]+) '([^']+)' has nesting depth (\d+), exceeding the Stellaris 4\.6 ([^ ]+) limit of (\d+) \(([^)]+)\)/,
        zh: m => `${m[1]} '${m[2]}' 的嵌套调用深度为 ${m[3]},超过了群星 4.6 (${m[4]}) 的硬上限 ${m[5]} 层(调用链: ${m[6]}):请拍平调用链,或将无状态复用部分改用 inline_script。`,
    },
    {
        codes: ['CW296'],
        pattern: /^([a-z_]+) '([^']+)' contains a recursive cycle \(([^)]+)\), which cannot finish ([^ ]+) initialization/,
        zh: m => `${m[1]} '${m[2]}' 存在循环依赖(${m[3]}),无法完成群星 4.6 (${m[4]}) 初始化:请打断循环引用。`,
    },
    {
        codes: ['CW297'],
        pattern: /^Inline script references non-global scripted variable '([^']+)' defined in '([^']+)'/,
        zh: m => `inline_script 引用了定义在 '${m[2]}' 中的非全局脚本变量 '${m[1]}'(群星 4.6 CreateInlineScriptReader 会创建独立的 CReader,不会继承父文件/调用方的局部 @变量):请将 '${m[1]}' 移至 common/scripted_variables/,或通过 inline_script 参数传入。`,
    },
];

function codeOf(diag: EnrichableDiagnostic): string | undefined {
    return diagnosticCodeString(diag.code);
}

/**
 * Extracts the CW error code as a string from a vscode.Diagnostic `code`
 * value, which may be a plain string/number or — once the server attaches a
 * `codeDescription` link — an object of shape `{ value, target }`.
 */
export function diagnosticCodeString(code: unknown): string | undefined {
    if (code === undefined || code === null) return undefined;
    if (typeof code === 'string' || typeof code === 'number') return String(code);
    if (typeof code === 'object' && 'value' in code) {
        const value = (code as { value: string | number }).value;
        return value === undefined || value === null ? undefined : String(value);
    }
    return undefined;
}

/**
 * True for the server's "unknown type" diagnostic. The type index is built
 * from game data, so full-game mod workspaces without a readable vanilla
 * folder cannot distinguish a bad rule reference from a missing type index.
 * The Extension Host hides these diagnostics only in that condition.
 */
export function isUnverifiableRuleTypeDiagnostic(
    diagnostic: Pick<EnrichableDiagnostic, 'code' | 'message'>,
): boolean {
    const code = diagnosticCodeString(diagnostic.code)?.toUpperCase();
    return code?.startsWith('CW999') === true
        && diagnostic.message.trimStart().startsWith('Unknown type referenced ');
}

/**
 * Returns the hint line (without the prefix) for a diagnostic message, or
 * undefined when no curated rule matches. Exported for tests.
 */
export function buildDiagnosticHint(message: string, code: string | undefined, isChinese: boolean): string | undefined {
    const firstLine = (message.split('\n', 1)[0] ?? message).trim();
    const normalizedCode = code?.toUpperCase();
    for (const rule of RULES) {
        if (rule.codes && normalizedCode && !rule.codes.some(c => normalizedCode.startsWith(c))) continue;
        const match = rule.pattern.exec(firstLine);
        if (!match) continue;
        if (isChinese) return rule.zh(match);
        return rule.en?.(match);
    }
    return undefined;
}

/**
 * Enriches diagnostics in place: normalizes `source` to "CWTools" when the
 * server left the error code there, and localizes the message. When the VS
 * Code display language is Chinese and a curated rule matches, the message is
 * fully replaced by the Chinese translation (which restates the error and the
 * fix); otherwise the original message is kept and an English 💡 advice line
 * is appended when available. Idempotent — a replaced Chinese message matches
 * no English rule, and appended messages carry the hint marker.
 */
export function enrichDiagnosticsInPlace(diagnostics: EnrichableDiagnostic[], isChinese: boolean): void {
    for (const diag of diagnostics) {
        if (!diag.source || /^CW\d/i.test(diag.source)) {
            diag.source = 'CWTools';
        }
        if (isChinese && diag.relatedInformation) {
            for (const rel of diag.relatedInformation) {
                rel.message = translateEventRelatedMessageZh(rel.message);
            }
        }
        if (diag.message.includes(HINT_PREFIX)) continue;
        const hint = buildDiagnosticHint(diag.message, codeOf(diag), isChinese);
        if (!hint) continue;
        if (isChinese) {
            diag.message = hint;
        } else {
            diag.message += HINT_PREFIX + hint;
        }
    }
}

export function diagnosticMatchesIgnoredKey(
    diag: { message: string; relatedInformation?: readonly { message: string }[] },
    key: string,
): boolean {
    if (diag.message.includes(key)) return true;
    return (diag.relatedInformation ?? []).some(ri => ri.message.includes(key));
}

// ---- Localisation warning folding ----

/**
 * CW codes the F# server classifies as localisation diagnostics. Mirror of
 * `localisationDiagnosticCodes` in src/Main/DiagnosticMerge.fs — keep the two in sync.
 */
export const LOCALISATION_CODES = new Set([
    'CW100', 'CW225', 'CW226', 'CW234', 'CW254', 'CW255',
    'CW256', 'CW257', 'CW258', 'CW259', 'CW260', 'CW266',
    'CW268', 'CW275',
]);

export type LocalisationDiagnosticFilterMode = 'off' | 'problems' | 'all';

export function isLocalisationDiagnostic(diag: Pick<EnrichableDiagnostic, 'code'>): boolean {
    const code = diagnosticCodeString(diag.code)?.toUpperCase().split('_', 1)[0];
    return code !== undefined && LOCALISATION_CODES.has(code);
}

export function filterLocalisationDiagnostics<T extends EnrichableDiagnostic>(diagnostics: readonly T[]): T[] {
    return diagnostics.filter(diagnostic => !isLocalisationDiagnostic(diagnostic));
}

const WARNING_SEVERITY = 1; // vscode.DiagnosticSeverity.Warning
const INFORMATION_SEVERITY = 2; // vscode.DiagnosticSeverity.Information

export interface FoldableRange {
    start: { line: number; character: number };
    end: { line: number; character: number };
}

/** Structural subset of vscode.Diagnostic the folder reads/writes. */
export interface FoldableDiagnostic extends EnrichableDiagnostic {
    severity?: number;
    range: FoldableRange;
    relatedInformation?: { location: { uri: unknown; range: FoldableRange }; message: string }[];
}

function localisationCodeOf(diag: FoldableDiagnostic): string | undefined {
    const code = codeOf(diag)?.toUpperCase().split('_', 1)[0];
    return code && isLocalisationDiagnostic(diag) ? code : undefined;
}

/**
 * Folds repeated same-code localisation warnings within one file into a single
 * Problems-panel entry whose relatedInformation lists every occurrence — the
 * same presentation CW274 inline_script call-site errors use. Only warnings
 * are folded; errors stay individual, and single occurrences pass through
 * untouched. The merged entry keeps the first occurrence's range/data so
 * quick fixes at that position still work.
 */
export function foldLocalisationWarnings<T extends FoldableDiagnostic>(
    diagnostics: readonly T[],
    uri: unknown,
    isChinese: boolean,
): T[] {
    const groups = new Map<string, T[]>();
    for (const diag of diagnostics) {
        if (diag.severity !== WARNING_SEVERITY) continue;
        const code = localisationCodeOf(diag);
        if (!code) continue;
        const group = groups.get(code);
        if (group) group.push(diag);
        else groups.set(code, [diag]);
    }
    if (![...groups.values()].some(group => group.length > 1)) return diagnostics.slice();

    const result: T[] = [];
    for (const diag of diagnostics) {
        const group = diag.severity === WARNING_SEVERITY
            ? groups.get(localisationCodeOf(diag) ?? '')
            : undefined;
        if (!group || group.length < 2) {
            result.push(diag);
            continue;
        }
        if (diag !== group[0]) continue;
        const message = isChinese
            ? `本地化警告 ×${group.length}（${localisationCodeOf(diag)}）——展开此条目查看每一处。`
            : `${group.length} localisation warnings (${localisationCodeOf(diag)}) — expand this entry for each occurrence.`;
        result.push({
            ...diag,
            message,
            relatedInformation: group.map(member => ({
                location: { uri, range: member.range },
                message: member.message,
            })),
        });
    }
    return result;
}

/**
 * Folds repeated CW274D definition hints into one Problems-panel entry per
 * definition. Each server diagnostic already points at one failing call site
 * through relatedInformation, so folding must flatten those existing
 * locations rather than replacing them with the repeated definition range.
 */
export function foldRelatedCallSiteInformation<T extends FoldableDiagnostic>(
    diagnostics: readonly T[],
    isChinese: boolean,
): T[] {
    const groupKey = (diag: T): string | undefined => {
        if (diag.severity !== INFORMATION_SEVERITY) return undefined;
        if (codeOf(diag)?.toUpperCase() !== 'CW274D') return undefined;
        if (!diag.relatedInformation?.length) return undefined;
        const { start, end } = diag.range;
        return JSON.stringify([
            start.line, start.character, end.line, end.character, diag.message,
        ]);
    };

    const groups = new Map<string, T[]>();
    for (const diag of diagnostics) {
        const key = groupKey(diag);
        if (!key) continue;
        const group = groups.get(key);
        if (group) group.push(diag);
        else groups.set(key, [diag]);
    }
    if (![...groups.values()].some(group => group.length > 1)) return diagnostics.slice();

    const result: T[] = [];
    for (const diag of diagnostics) {
        const key = groupKey(diag);
        const group = key ? groups.get(key) : undefined;
        if (!group || group.length < 2) {
            result.push(diag);
            continue;
        }
        if (diag !== group[0]) continue;
        const relatedInformation = group.flatMap(member => member.relatedInformation ?? []);
        const countSuffix = isChinese
            ? `（${relatedInformation.length} 个调用点）`
            : ` (${relatedInformation.length} call sites)`;
        result.push({
            ...diag,
            message: diag.message + countSuffix,
            relatedInformation,
        });
    }
    return result;
}
