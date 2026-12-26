# Agent Note: CW293——禁止在纯字符串列表内部使用 `inline_script`

Status: implemented

## Problem

在排查 `Warshipgirl` 的 `common/districts/wsg_overwrite_districts.txt`（`district_rw_urban_3` 的 `convert_to = { ... }`）时，对照群星 4.6 反编译源码确认：

- `CDistrictType::ReadMember` 读取 `convert_to`（L2632849–L2632856）以及公共模板函数 `CReader::ReadUniform<CString>`（L117786–L117872，覆盖 `building_sets`、`upgrades`、`prerequisites`、`zone_slots`、`size_restriction`、`class_restriction`、`tags`、`ai_tags`、`point_defence_targets` 等纯字符串/枚举列表）均为逐项 `CReader::Read(CString)` 循环，**不检查 `inline_script` token（`0x438` / `CreateInlineScriptReader`）**。
- 在上述列表 `{ ... }` 内部写 `inline_script` 不会被展开，而是把 `inline_script` 当成字面量 ID 读取并在加载日志中报错（如 `Invalid convert_to type inline_script for district type ...`）。
- 相反，在其外层一级属性位置整块输出 `<field> = { ... }` 依然走 `CPersistent::ReadWithoutInitPostRead`，完全合法。
- 同时确认 `CDistrictTypeDatabase` / `CBuildingTypeDatabase` 构造传 `param_3 = 0`，正常运行走 `else` 分支并识别 `0x438`，因此 `common/buildings`、`common/districts`、`common/ship_sizes` 顶层整块 `inline_script` 安全合法。

## Decision

- 在 `CWTools/Validation/Validation.fs` 新增 `ErrorCodes.InlineScriptInsideStringListUnsupported`（**`CW293`**，`Severity.Error`）。
- 在 `CWTools/Validation/Stellaris/STLValidation.fs` 新增 `inlineScriptUnsupportedListKeys` 与 `validateInlineScriptInsideStringList`，扫描 `es.Raw` 的未展开 AST（包含 `common/inline_scripts/` 模板自身），当上述纯字符串列表的直接子节点为 `inline_script` 时报告 `CW293`。
- 在 `STLGame.fs` 注册 `validateInlineScriptInsideStringList`，并同步 `diagnosticI18n.ts`、`docs/diagnostic-codes.md`、`stellaris-inline-script-templating/SKILL.md` 与 `cwtools-mcp` 技能快照。

## Alternatives considered

1. **只依赖游戏加载日志，不新增编辑器诊断。** 否决：错误只在运行期以字面量 ID 报错出现，配置作者无法在编辑时定位不支持的列表位置；CWTools 应在用户保存前给出可操作的 Error。
2. **对所有列表字段统一禁止内部 `inline_script`。** 否决：普通对象列表和定义块内部仍可正常嵌套展开；只有逐项读取 `CString` 的这些字段不受支持，扩大范围会产生误报。
3. **只检查业务文件，不检查 `common/inline_scripts/` 模板。** 否决：模板自身也可能是错误的载体；从调用方外层整块复用字段才是正确替换方式，因此模板内部同样需要检查。

## Verification

- `dotnet test submodules/cwtools/CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`：404 项通过、2 项跳过。
- `dotnet build src/Main/ -m:1 --nologo` 通过。
- `npm run check:mcp-skills` 与 `npm run verify` 通过。

## Consequences

- 上述十个纯字符串列表的直接子节点出现 `inline_script` 时，扩展会报告 `CW293`；模板自身与业务文件均在扫描范围内。
- 在外层定义块用 `inline_script` 整块输出 `<field> = { ... }` 保持合法，不会触发 `CW293`。
- 技能文档与 MCP 内置快照必须随规则修改继续同步，`npm run sync:mcp-skills` 负责生成快照。
