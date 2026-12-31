# Agent Note: Stellaris 4.6.2 PDX Shader 语义对齐与 MCP Agent 能力补齐

Status: implemented

## Problem

以 `C:/Users/A/Documents/ChatGPT/anti_stellaris/stellaris4.6.2.cpp`（8,958,924 行，4.6.2 ELF 反编译）核对 PDX Shader 后，确认缺口不只在 HLSL：

- `PdxShaderFeatures` 只检查 MainCode/ConstantBuffer/渲染状态名字是否存在；BlendState、DepthStencilState、RasterizerState 与 Sampler 的字面量完全未校验，补全和 TextMate 高亮还保留了 4.6.2 解析器不接受的 `CullMode = cw`、`WriteMask = 0x0F` 等旧值。
- 语法前端只按分号/换行结束标量属性，原版合法的 `A = 1 B = 2` 同一空白分隔语句会被并成一个 Property，导致后续 Folding、补全与诊断漏报。
- ABI 加载逻辑把 `automatic_inventory` 当成受信任证据：479 条仅来自 `gfx/FX` 声明扫描的目录行被运行时提升成 `engine_hardcoded`，与模块注释及 `abi-audit.json` 自己“不是已审核引擎证据”的声明冲突。
- MCP 已有七个 Shader 查询工具，但 `query_shader_symbol.kind` 只允许 effect/maincode/constantbuffer/state，排除了运行时实际产出的 vertex struct、sampler、resource、HLSL 类型/函数/变量/宏；同时没有随包分发的 Shader 技能告诉 Agent 如何组合编译单元、平台变体、调用点、可达性和校验。

## Decision

1. **声明式约束的唯一维护源是 `config/shader/state_constraints.cwt`，不是 F# 表。** 该文件用标准 CWT `enums` 保存过滤、寻址、纹理类型、混合因子/运算、深度/模板比较、剔除、填充与 WriteMask 补全样例，用 `alias[shader:state_rules]` 声明 BlendState、DepthStencilState、RasterizerState、Sampler 的字段、`bool`/`int`/`float`/`enum[...]` 类型以及 WriteMask 的 `re:` 字面量正则。依据是 4.6.2 的 `SGfxSamplerReader::ReadMember`（L7423550）、`SGfxBlendStateReader::ReadMember`（L7421178）、`SGfxDepthStencilStateReader::ReadMember`（L7421677）、`SGfxRasterizerStateReader::ReadMember`（L7422162）及 `GfxStringToFilterType`（L8835319）、`GfxStringToTextureType`（L8835389）、`GfxStringToBlendMode`（L8835470）、`GfxStringToWriteMask`（L8835699）、`GfxStringToCullMode`（L8836097）等转换函数。
   - `CWTools/Game/PdxShaderSemantics.fs` 只编译 `alias[shader:state_rules]` 与 CWT 枚举，解析叶子类型并生成内存约束；它没有枚举或字段后备表。`STLGame.loadConfigRulesHook` 在每次规则加载时重新编译 schema，缺失/错误配置保留 last-known-good。
   - 字段补全、值补全、`CWFX401`（状态/Sampler 枚举或 WriteMask 错误）与 `CWFX404`（布尔/数值字面量错误）都消费同一份已编译 CWT 数据。未知字段、宏与编译期表达式跳过，不猜测 4.6.2 之外的新方言。
   - 诊断新增 `CWFX401`（状态/Sampler 枚举或写掩码错误）与 `CWFX404`（已核实的布尔/数值字面量错误），均只检查已证实字段；未知字段、宏与编译期表达式跳过，不猜测 4.6.2 之外的新方言。
   - 补全直接读取同一约束表，因此 `mirror_once`、`shadow`、`cull_back` 等新合法值出现，而数值写掩码、`cw`/`ccw` 等伪值消失。
   - `PdxShaderFeatures` 在原有编译单元、阶段引用、Include 与 HLSL 诊断之后统一接入语义诊断，Severity.Warning。
2. **语法前端按表达式深度切分同一行的多个标量属性。** 在顶层且已见到 `=` 后，遇到“标识符 + `=`”即结束当前 Property，不把下一个键吞入值；括号/方括号内的表达式不受影响。
3. **ABI 信任边界收敛。** `activeCatalog` 仅保留版本匹配且证据不是 `AutomaticInventory` 的条目；自动库存行仍是合法目录记录，但永不产生 `engine_hardcoded`，也不会把未知 Effect 变成可自动重命名。同步脚本只把经人工/运行时/官方契约证据的条目写入 `confirmed_engine_entries`，并重写目录策略说明；当前 `abi-catalog.json` 的 479 条仍全部保留为 inventory，`abi-audit.json` 的确认列表清空。
4. **MCP 与技能链路同步。** `cwtools.ai.shader.symbols` 与 `query_shader_symbol.kind` 接受运行时全部声明类别；新增根仓 `.agents/skills/stellaris-shader/SKILL.md` 并登记到 `tools/sync-mcp-skills.cjs`，再生成子仓的 bundled skill。技能要求先读编译单元/平台变体，改 Effect 前查调用点与可达性，改后校验每个根；明确 `engine_or_unreferenced` 与 candidate 都不是死代码。技能不复制完整枚举表，而是指向 `state_constraints.cwt` 并用 `validate_shader` 的期望值核对，避免配置与说明漂移。TextMate 高亮仅作显示层镜像，采用 4.6.2 状态值集合并移除 `cw`/`ccw` 等伪值；它不参与语义判定。Renderer contract schema 描述改为不带游戏版本的版本匹配语义，避免合并后继续标称旧版本。
5. **原版回归基线更新到实际 4.6.2。** 基线文件由 `vanilla-4.4.6.json` 迁移为 `vanilla-4.6.2.json`，测试与 renderer 版本参数同步。真实语料结果：73 个文件（50 `.shader` + 23 `.fxh`）、481 个 Effect 声明/446 个唯一名、70 个 vertex MainCode、106 个 pixel MainCode、50 个编译单元、0 missing/ambiguous/cycle；28 条既有诊断中没有任何 `CWFX401`/`CWFX404`，证明新增字面量规则不会对原版误报。

## Alternatives considered

- **照搬 D3D11 枚举表或 Wiki 字段集**：否决。4.6.2 的字符串转换器才是实际解析事实；例如写掩码只按 `ALL/RED/GREEN/BLUE/ALPHA` 子串解析，不认十六进制，寻址模式包含 `mirror_once`，而 cull 只认 `cull_*` 与 `none/front/back`。
- **为未知字段/旧别名一律报错**：否决。反编译中的 token 归一化可能把多个字符串映射到同一 case，且引擎允许前向扩展；没有直接源码证据的字段不能制造高置信度错误。
- **用 `automatic_inventory` 维持 `engine_hardcoded` 以保守阻止重命名**：否决。未知项已有 `engine_or_unreferenced` 的显式强制确认策略，错误分级会让 Agent 误以为已有引擎证据；安全目的不能靠伪造证据达成。
- **在 TypeScript/MCP 再实现 Shader 解析器**：否决。所有查询继续走 F# 的 `PdxShaderFeatures`/`PdxShaderRuntime`，MCP 只扩展接口与技能，避免字段和证据规则产生两份事实。
- **立即引入完整 HLSL 编译器或 GPU 驱动验证**：不在本轮静态服务边界内。现有模型是保守的编译单元/名称/类型/阶段分析；真正着色器编译、链接与画面验收需要游戏或平台编译资源，不能伪装成静态可证。

## Consequences

- 用户可在 BlendState/DepthStencilState/RasterizerState/Sampler 中即时看到 4.6.2 合法值补全与错误值诊断；合法的同空白分隔单行声明也会被逐项解析。
- 自动库存不再污染 Effect 可达性与重命名策略；需要在 UI/Agent 中区分“目录里有多少库存行”与“有多少已审核引擎入口”（后者在本版本数据中为 0）。
- 以后刷新 Stellaris ABI 或增加状态字段时，应先核对 4.6.x 解析器转换函数，再修改 `state_constraints.cwt` 的字段/枚举/正则；不要在后端补全表或 TypeScript 侧再复制值。`PdxShaderSemantics` 的 CWT AST 编译和 `STLGame.loadConfigRulesHook` 的重新配置会自动覆盖诊断与补全；ABI 自动合并信任规则仍归同步脚本维护。
- 验证覆盖：CWTools Shader 过滤测试 75/75（含从真实 CWT 文件装载 schema、真实 4.6.2 基线、状态约束与同行属性回归）、`dotnet build CWToolsTests` 0 error；独立将 109 份 Stellaris CWT 合并为 207 个枚举后 `configureFromRules` 返回零诊断，Sampler 字段与 WriteMask 补全来自 CWT；根仓 Shader 语法与 ABI/CWT 契约、ABI 自动合并、`npm run compile` 与 `npm run typecheck:test`、`dotnet build src/Main/`、MCP build/契约测试及技能同步检查均通过。