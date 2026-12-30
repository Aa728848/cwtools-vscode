# Agent Note: CW297——`inline_script` 非全局 `@变量` 作用域隔离（群星 4.6 源码核实）

Status: implemented

## Problem

在 Stellaris mod 实战中，把宿主文件顶层定义的非全局 `@变量`（如 `@BlackHoleMegaShipyard_fleet_count`、`@scale_time_*`）保留在调用方文件或父模板中、再由 `inline_script` 模板直接引用或通过 `@scale_time_$KUAT_SHIP$` 动态拼接引用时，旧版 `cwtools` 解析器并未报错，反而静默放行：

1. `STLValidation.fs` 的 `validateVariables` 曾用 `callerVariablesByScript` / `callerVariableGroups` / `intersectVariableGroups` 收集调用方与父模板的局部 `@变量` 交集，并将其并入模板的合法可见集合。
2. 校验展开后的宿主文件 `entity.entity` 时，来自 `inline_script` 展开的叶子（`Trivia.originalSource` 为 `Some _`）与宿主自身节点共用宿主文件的 `definedPairs`，导致展开后的 `@scale_time_Annihilator` 误看到宿主文件顶部的局部定义；反之模板内部定义的 `@var` 也可能泄漏给宿主。
3. `ResourceManager.fs` 展开 `inline_script = { script = ... PARAM = @local_var }` 实参时只查了全局 `common/scripted_variables/`，未按 4.6 `ReadSimpleStatement` 查找调用方自身局部表。

经核查 Stellaris 4.6 反编译源码：

- `CreateInlineScriptReader` → `InternalCreateReader`（L8758389–8758393）会新建 `CTextLexer` 与 `CReader::CReader(lexer, true)`。
- `CReader::CReader`（L8765772–8765775）将局部 `SReaderVariable` 列表（`this + 0x3a8`）清零初始化为空，**不继承**父 `CReader` 的局部 `@变量`。
- `CReader::ReadSimpleStatement`（L8767390、L8767468）仅把 `@var = val` 写入当前 `CReader` 自己的 `this + 0x3a8`；子 `CReader` 读完模板后即析构，不会回传给调用方或传给再嵌套的子模板。
- `CReader::ParseAdvancedStatementWithVariables`（L8767045–8767079、L8767199–8767258）仅查当前 `CReader` 局部表与全局 `common/scripted_variables/`（`PTR_PTR_048bae88`）。

## Decision

- 在 `submodules/cwtools/CWTools/Validation/Validation.fs` 新增 **`CW297`**（`Severity.Error`）：`ErrorCodes.InlineScriptNonGlobalVariable`。
- 在 `submodules/cwtools/CWTools/Validation/Stellaris/STLValidation.fs`：
  - 将 `callerVariablesByScript` 翻转为 `callerNonGlobalVarSourcesByScript`（记录每个模板直接/间接调用方与父模板中局部定义的非全局 `@var -> logicalpath`），不再作为白名单放行，仅用于把“继承不到的非全局 `@var`”精准区分为 **`CW297` Error**（全仓确实未定义的仍报 **`CW101` Warning**）。
  - 校验包含展开节点的普通宿主文件时，按 `Trivia.originalSource` 隔离宿主自身节点与展开节点：宿主节点仅见 `globalVars ∪ hostOwnDefined`（引用模板内定义的 `@var` 报 `CW297`），展开节点仅见 `globalVars ∪ templateOwnDefined(leaf.Position.FileName)`（引用宿主或父模板局部 `@var` 报 `CW297`，含 `@prefix_$PARAM$` 展开后与 `@[...]` 算式内引用）。
  - 未含 `inline_script` 展开的普通文件保持快速路径，不增加额外开销；保留 `checkUsedVariables` 原签名兼容性。
- 在 `submodules/cwtools/CWTools/Game/ResourceManager.fs` 的 `updateInlineScripts` 中，解析 `inline_script` 块实参 `@local_var` 时改为先查发起调用文件自身的局部 `@var`（若该局部值为 `@[...]` 算式则先在合并后的表内求值），未命中再查全局 `common/scripted_variables/`，避免对合法的 `PARAM = @local_var` 传参误报 `CW297`。
- 同步主仓 `client/extension/diagnosticI18n.ts`、`client/test/unit/diagnosticI18n.test.ts`、`docs/diagnostic-codes.md`、三个领域技能（`stellaris-inline-script-templating`、`stellaris-parameter-patterns`、`stellaris-expression-patterns`），并运行 `npm run sync:mcp-skills` 刷新 `cwtools-mcp` 内置技能快照。

## Alternatives considered

1. **只把 `callerVariables` 从白名单删掉、复用 `CW101`。** 否决：`CW101` 仅提示 `is not defined` 且严重度为 Warning，用户在宿主文件顶部明明能看到同名 `@var` 定义，极易误判为拼写或缓存问题；专用 Error `CW297` 能直接指出定义文件和修复方式。
2. **一并禁止模板自身内部定义任何 `@var = val`。** 否决：4.6 源码 `ReadSimpleStatement` 允许子 `CReader` 在同一模板文件内登记并使用自己的局部 `@var`，禁止同模板自用会违反零误报原则；因此在解析器中仅拦截跨隔离边界的引用（`CW297`），并在 SKILL 中推荐共享常量统一放全局 `common/scripted_variables/`。
3. **不在 `ResourceManager.fs` 中补齐调用方局部 `@var` 实参解析。** 否决：调用方实参确实在父 `CReader` 中先求值再做文本替换，不补齐会导致合法的 `PARAM = @local_var` 被误报为 `CW297`。

## Verification

- `dotnet test submodules/cwtools/CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`：414 项通过、2 项跳过、0 失败（新增 `CW297` 隔离测试与 `STLGame` 端到端 `ResourceManager` 实参解析测试）。
- `dotnet build src/Main/ -m:1 --nologo`：成功生成，0 警告、0 错误。
- `npm run sync:mcp-skills` / `npm run check:mcp-skills`：4 个内置技能快照已同步且校验通过。
- `npm run lint`（0 错误、1 条既有警告）、`npm run typecheck:test`、`npm run test:unit`（含 `diagnosticI18n.test.ts`、`test:rules-sync` 64 项、`test:perf` 7 项）：全部通过。

## Consequences

- `inline_script` 模板直接引用调用方宿主文件或父模板文件的非全局 `@var`（静态、`@[...]` 算式内或 `@prefix_$PARAM$` 动态展开后），以及宿主文件引用模板内部定义的非全局 `@var`，均会准确报 `CW297` Error；通过 `PARAM = @local_var` 传参或移至 `common/scripted_variables/` 的合法写法零误报。
- 后续若改动 `.agents/skills/` 或 `docs/diagnostic-codes.md`，须继续运行 `npm run sync:mcp-skills` 同步 MCP 快照；当前 VS Code 窗口运行的是旧版打包的 `release/bin/server/`，新诊断须重新构建/打包 server 后生效。
