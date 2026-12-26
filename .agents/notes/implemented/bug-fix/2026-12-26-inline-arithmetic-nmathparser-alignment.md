# Agent Note: 对齐群星 4.6 源码的内联算术求值器

Status: implemented

## Problem

此前 `cwtools` 与周边组件存在 5 处各自独立的 `@[ ... ]` 求值逻辑（`ResourceManager.fs`、`LanguageFeatures.fs`、`src/Main/Program.fs` 中的 `DataTable.Compute`、`cwtools-shared` 的 `targetWeightExtract.ts` 与 `exprEval.ts` / `guiParser.ts`），各自缺失 `|...|` 绝对值、`%` 取模或空白/配对校验，且与群星 4.6 反编译源码 `CReader::ParseAdvancedStatementWithVariables` + `NMathParser::SolveExpression<CFixedPoint>` 不一致；部分 SKILL 也曾误加人工限制。

## Decision

1. **统一共享实现**：在 `CWTools.Utilities.InlineArithmetic` 中提供唯一求值入口，供宏展开（`ResourceManager.fs`）、悬停预览（`LanguageFeatures.fs`）和行内提示（`src/Main/Program.fs`）共同复用；同时将 `src/Main/Program.fs` 中 `varMap` 优先级修正为局部文件变量覆盖全局变量，与 4.6 查找顺序一致。
2. **完整支持源码真实语法**：支持 `+ - * / %`、任意嵌套 `(...)`、`|...|` 绝对值（按 4.6 的 `parenDepth` 栈规则：同层并列合法，嵌套须用圆括号提升层级如 `|(|a| - b)|`）、全部空白字符与数字负号前缀（`-5`、`3 * -1`、`-var` 展开为正数时）。
3. **如实反映源码边界而不误求值**：不认 `^` 与函数、无一元 `+`、`-` 仅在数字/`)`/右 `|` 后作二元减号（`-(1+2)`、`--5`、`-neg` 展开为 `--5` 等返回 `None`）、变量首字符仅限 ASCII 字母且区分大小写、除零与取模零安全返回 `None`；不对旧项目新增多余报错 Error（零误报原则）。
4. **同步客户端 TS 求值器与 SKILL**：在 `cwtools-shared/src/editors/exprEval.ts` 集中维护唯一 TS 实现，供 `targetWeightExtract.ts` 与 `guiParser.ts` 共用，消除静默跳过非法字符与重复实现；同步修正 3 份 Stellaris SKILL 规范并刷新 `cwtools-mcp` 内置技能快照。

## Alternatives considered

1. **继续在五处独立实现上分别补丁。** 否决：已有实现分别缺少取模、绝对值或严格边界，继续分叉会让同一表达式在宏展开、悬停、GUI 与索敌计算中出现不同结果。
2. **继续使用 .NET `DataTable.Compute` 或浏览器 JavaScript 求值。** 否决：它们的运算符集合、绝对值层级、空白与错误处理语义不同于 4.6 `NMathParser`，无法保证结果一致，且可能接受引擎不识别的写法。
3. **为不受支持的旧表达式新增诊断。** 否决：本次目标是让既有求值入口与引擎对齐，不能把解析器边界经验变成面向旧项目的误报 Error；无法安全求值的输入继续返回缺失求值结果。

## Verification

- `dotnet test submodules/cwtools/CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`：405 项通过、2 项跳过。
- MCP 共享包、Node 包与 MCP 包契约测试：166、79、27 项全部通过。
- `dotnet build src/Main/ -m:1 --nologo` 与 `npm run verify` 通过；`npm run check:mcp-skills` 确认技能快照无漂移。

## Consequences

- 宏展开、悬停和行内提示共用 F# `InlineArithmetic` 语义；GUI 与舰船索敌计算共用基于同一规则的 TypeScript 实现，避免五处逻辑继续分叉。
- 局部文件脚本变量优先于全局变量；除零、取模零、非法字符、未配对绝对值与旧解析器不支持的格式均安全返回无结果，不抛出异常。
- 后续若继续校准引擎语法，需要同时维护 F# 与 TS 两套实现及其契约测试；技能文档和 MCP 内置快照也必须同步。
