# Agent Note: 基于群星 4.6 源码核实的顶层 inline_script 目录支持校验 (CW292)

Status: implemented

## Problem

在将大型 mod 的顶层定义（如 `buildings`、`armies`、`component_templates`、`events`）收拢进顶层 `inline_script` 块时，经核查 Stellaris 4.6 反编译源码 (`stellaris_4.6_source.cpp`) 发现：顶层 `inline_script`（token `0x438` / `CreateInlineScriptReader`）并非由 `CReader::ReadSimpleStatement` 统一处理，而是由各数据库加载器自行判断。

因此 `common/buildings/`、`common/armies/`、`events/` 支持顶层展开，但 `common/component_templates/`（`FUN_01d74770`）等 15 个目录的根作用域循环并未处理 `0x438`，直接写入顶层 `inline_script` 会导致游戏报 `ReportUnexpected` 或无法加载定义。

## Decision

1. 按“黑名单仅收 4.6 源码 100% 实锤项”的原则，在 `submodules/cwtools/CWTools/Validation/Validation.fs` 新增错误码 `CW292`（`Severity.Error`），并在 `STLValidation.fs` 新增 `validateTopLevelInlineScriptUnsupported`（注册于 `STLGame.fs` 的 `validators`）。
2. 校验直接扫描 `EntitySet.Raw` 中的 `entity.rawEntity.AllArray`（仅根作用域 `NodeC`/`LeafC`，不扫嵌套子节点，确保定义块内部合法的 `inline_script` 零误报），并跳过 `common/inline_scripts/`。
3. 实锤不支持顶层 `inline_script` 的 15 个目录及 4.6 源码依据：
   - `common/component_templates` (`FUN_01d74770`, L3917091)
   - `common/component_sets` (`FUN_01d74180`, L3916882)
   - `common/section_templates` (`FUN_01d73b00`, L3916670)
   - `common/global_ship_designs` (`CDesignerDatabase::Init`, L2599374 / L2599003)
   - `common/game_rules` (`CGameRules::InitFromFile`, L474774)
   - `common/colors` (`CColorsDatabase::Init`, L4088375)
   - `common/random_names` (L1377352) / `common/random_names/base` (`CRandomNameDatabase::FillDatabase`, L1377088)
   - `common/species_names` (`CSpeciesNamesDatabase::Init`, L1557799)
   - `common/start_screen_messages` (`CStartScreenMessageDatabase::InitInstance`, L1699620)
   - `common/scripted_loc` (`FUN_01131b80`, L1441705)
   - `common/on_actions` (`FUN_00fcbca0`, L1170602)
   - `common/solar_system_initializers` (`CSystemInitializerDataBase::InitFromFile`, L1360903)
   - `common/scripted_variables` (`CGameApplication::InitGame`, L168894)
   - `common/defines` (`NDefines`, L2515838)
4. 同步补充 `client/extension/diagnosticI18n.ts` 中文诊断、`docs/diagnostic-codes.md`、`stellaris-inline-script-templating/SKILL.md` §3.5（并同步 `cwtools-mcp` 快照），以及 `CWToolsTests/ContractTests.fs` 回归测试。

## Verification

- `dotnet build src/Main/Main.fsproj -m:1 --nologo`
- `dotnet test submodules/cwtools/CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`
- `npm run sync:mcp-skills && npm run check:mcp-skills`
