---
name: stellaris-shader
description: >-
  Stellaris 4.6.2 Paradox Shader（.shader/.fxh）修改、审计与排错工作流。用于定位 Effect 的可达性与重命名风险、追踪 `effectFile`/renderer contract、处理 Includes 与平台条件、核对并维护由 `state_constraints.cwt` 驱动的 BlendState/DepthStencilState/RasterizerState/Sampler 字段与合法值，以及通过 CWTools MCP 的 Shader 查询、校验和 vanilla 对比工具建立可复核证据。
allowed-tools: read_file, edit_file, query_shader_symbol, query_shader_compile_unit, query_shader_platform_variants, query_shader_callers, explain_shader_reachability, validate_shader, compare_shader_with_vanilla, get_diagnostics
capability-domain: paradox
---

# Stellaris PDX Shader 修改与审计

本技能以 Stellaris 4.6.2 的引擎解析器行为为准。Shader 不是独立 HLSL 文件：Effect、MainCode、ConstantBuffer、VertexStruct、Sampler 与渲染状态共同决定入口和管线，文件有效性还取决于整个 Include 编译单元及平台条件。

## 先取事实，再改文本

1. 对任意 `.fxh`，先调用 `query_shader_compile_unit`。确认直接与传递 Include、effective 来源、缺失/歧义/循环和 `includedBy`；不要用全仓文本搜索代替编译单元。
2. 修改条件分支或宏前调用 `query_shader_platform_variants`。当前模型比较 `directx11`、`opengl`、`pssl`；`activeSymbols` 同时列出 FX 声明与 HLSL 符号，`unknownVariants` 不是“可忽略”。
3. 用 `query_shader_symbol` 查询声明。`kind` 可取 `effect`、`maincode`、`constantbuffer`、`state`、`struct`、`sampler`、`resource`、`hlsl_type`、`hlsl_function`、`hlsl_variable`、`macro`；Effect 的 `classification` 与 `renamePolicy` 必须一起看。
4. 修改或删除 Effect 前，必须调用 `query_shader_callers` 与 `explain_shader_reachability`。既有文本调用不等于没有引擎调用；带有 `effectFile` 的文件选择会把文件内未列出的 Effect 降为 convention candidate，仍可能被 renderer 选择。
5. 每次修改后，对受影响的每个编译单元根调用 `validate_shader`；需要证明没有覆盖原版行为时再用 `compare_shader_with_vanilla`。`query_shader_symbol` 的 `nextCursor` 非空时继续翻页，禁止把一页结果当作全集。

## 可达性与重命名红线

- `data_explicit`：找到 `shader = EffectName` 直接调用；若同一 Effect 还有 `effectFile` 证据，重命名仍被拒绝。
- `effect_file_convention`：版本匹配的 renderer contract 明确列出该 Effect；不得改名。
- `effect_file_convention_candidate`：只证明某个界面精灵选择了文件，未证明 renderer 一定调用该入口；不得自动改名或判定死代码。
- `engine_hardcoded`：只由版本匹配且经过人工/运行时/官方契约佐证的 ABI 条目产生。`automatic_inventory` 仅记录扫描到的声明，永不证明引擎调用。
- `engine_or_unreferenced` 表示“未知且可能未被调用”，不是 dead code。无文本引用不是删除依据；重命名需要显式用户确认。
- 缺少 `shader =` 文本调用不能否定 C++ 渲染器按名字选择 Effect；界面 `effectFile` 不能证明同一文件中每个 Effect 都可达。

## 4.6.2 引擎前端约束

引擎由 `SGfxShaderFileReader` 分派阶段/状态，再由各 `SGfx*Reader::ReadMember` 接受字段。可声明字段、枚举成员、标量种类与 WriteMask 正则的唯一维护源是 Stellaris 规则子仓的 `config/shader/state_constraints.cwt`：它使用标准 CWT `enums` 与 `alias[shader:state_rules]`，由 `PdxShaderSemantics` 编译后同时驱动校验和补全。

工作区可访问该文件时，先用 `read_file` 读取它，不要凭记忆写枚举；不能读取时，以 `validate_shader` 返回的期望值为准并查看当前项目/原版 Shader 的用法。修改约束应改 CWT 文件，而不是在后端或 MCP 再复制一份值表。

当前 CWT schema 覆盖四组字段：

- `BlendState`：布尔开关、混合因子、混合运算与字母型 WriteMask；数值型 D3D mask 不是合法写法。
- `DepthStencilState`：深度开关、深度写掩码、深度/模板比较函数和三个模板操作。
- `RasterizerState`：`CullMode`、`FillMode`、`FrontCCW`。
- `Sampler`：过滤/寻址/纹理类型、各向异性、索引与 mip LOD bias。

这些规则的源码依据是 4.6.2 的 `SGfxSamplerReader::ReadMember`、`SGfxBlendStateReader::ReadMember`、`SGfxDepthStencilStateReader::ReadMember`、`SGfxRasterizerStateReader::ReadMember` 及 `GfxStringToFilterType`、`GfxStringToTextureType`、`GfxStringToBlendMode`、`GfxStringToWriteMask` 等转换函数。CWT 只保存已验证约束；宏、表达式与未建模字段由引擎决定，不能被静态检查捏造。

## 维护 CWT Shader 约束

当任务需要新增、修正或审计状态字段/枚举时，编辑 `submodules/cwtools-stellaris-config/config/shader/state_constraints.cwt`。这是一份普通 CWT 数据文件，不是后端代码的说明副本：`PdxShaderSemantics.configureFromRules` 从解析后的 `enums` 与 `alias[shader:state_rules]` 生成字段约束，规则重载会替换内存 schema；配置解析失败时保留 last-known-good，并把诊断写入日志。

### 修改步骤

1. 先在 4.6.2 源码确认事实：状态字段名和分派在 `SGfx*Reader::ReadMember`，字符串合法值在对应的 `GfxStringTo*` 转换函数。不要仅凭旧 Wiki、D3D 枚举或当前 mod 的偶然写法扩充约束。
2. 枚举型值：在 `enums = { ... }` 中新增或扩展现有 `enum[shader_*]`，然后在对应状态的字段叶子写 `Field = enum[enum_name]`。字段名和枚举名都大小写不敏感，但配置内保持稳定命名。
3. 标量型值：直接使用标准 CWT `bool`、`int`、`float`。布尔补全由后端提供 `yes/no/true/false`，数值不配置伪造的枚举。
4. 组合字面量：用带引号的 CWT 模式字段，例如 `WriteMask = "re:^(?i)...$"`；需要界面补全样例时，在其上方加 `## completion_type = <enum_name>`，枚举只作为样例列表，正则负责完整合法性。不要用枚举穷举所有排列来替代正则。
5. 把字段放进正确的状态节点：`BlendState`、`DepthStencilState`、`RasterizerState` 或 `Sampler`。`alias[shader:state_rules]` 是数据契约，不接入游戏脚本的字段校验；不要新增后端补全表或修改 MCP 工具来复制这些值。
6. 规则重载后重新调用 `validate_shader`，并在工作区可读时重新读取 CWT 确认补全来源。做仓库级修改时运行 `dotnet test CWToolsTests/CWToolsTests.fsproj -c Release --filter 'FullyQualifiedName~shader'`（需真实原版时设置 `CWTOOLS_STELLARIS_PATH`）、`npm run test:rules-sync` 和根仓 `shaderCwtContract` 单测；CWT 与后端的字段/枚举漂移由这些测试拦截。

### 示例结构

```cwt
enums = {
	enum[shader_example_values] = { first_value second_value }
}
alias[shader:state_rules] = {
	Sampler = {
		MinFilter = enum[shader_example_values]
		MaxAnisotropy = int
		## completion_type = shader_example_values
		CustomPattern = "re:^(?i)(?:first_value|second_value)$"
	}
}
```

以上仅示意语法。真实约束必须以当前 CWT 文件和 4.6.2 解析器为准；新增 `CustomPattern` 前必须先在引擎读取路径中证实该字段和取值，不能把示例字段直接加入生产配置。

### 仍由后端负责

字段值和枚举成员迁到 CWT 后，以下语义仍不能由普通字段规则声明，应保留在 F# 后端：Include 文件优先级与循环、Effect/maincode/ConstantBuffer/渲染状态引用、平台宏条件、HLSL 绑定与寄存器冲突、阶段限制、ABI 目录/可达性/重命名策略。CWFX401/404 是这些 CWT 约束产生的诊断，`CWFX001`–`CWFX004` 等引用/Include 诊断不是 CWT 字段规则的重复实现。

## 保留的静态分析边界

- CWTools 检查 `.shader`/`.fxh` 内的 FX DSL、Include 图、预处理器宏和保守的 HLSL 名称/类型关系；它不是 D3D/OpenGL 编译器，也不替代 GPU 驱动或游戏实机加载。
- HLSL 的 `ddx`/`ddy`/`fwidth`/`clip` 在 vertex MainCode 会报阶段错误；寄存器碰撞按可同时生效的条件判断。未知类型、未解析宏或外部许可证符号不得猜成不存在。
- MainCode 的 ConstantBuffer 引用、Effect 的阶段 MainCode 与渲染状态引用只在当前编译单元解析；缺失或歧义 Include 会阻断可靠符号集合，而不是生成假的定义。
- `.shader` 与 `.fxh` 的 `[[ ... ]]` 是嵌入 HLSL；`.gui`/`.csv`/脚本中的同形字符含义不同。

## 常见编辑流程

1. 确认是可覆盖的 `.shader`/`.fxh`，以及 Mod 是否整文件覆盖原版；保持原版 Effect 名与界面 `effectFile` 约定。
2. 读取目标块及完整 Include 单元，检查是否必须同时在 `VertexStruct`、`ConstantBuffer`、`MainCode` 中声明或绑定资源。
3. 只改目标入口/字段，不顺手重命名 Effect、渲染状态或 Sampler；这些名字可能由脚本与可执行文件按名称引用。
4. 一个声明若只在某平台宏分支出现，补全与分析都以该分支条件为准；修改条件时同时核对所有平台变体。
5. 校验失败先看 `CWFX001`–`CWFX004`（MainCode/ConstantBuffer/状态引用、Include）、`CWFX101`–`CWFX104`（前端结构）、`CWFX401`–`CWFX404`（当前状态/标量值与 HLSL 阶段/寄存器约束）；不要用删除性“修复”绕过。

## 何时不要用静态结论下判断

没有文本调用、没有可见 GUI 使用、或 renderer contract 缺失，都只增加不确定性。需要证明游戏内真实行为时，应报告静态证据范围并请求用户做实机加载或提供渲染日志；不要把推断写成引擎事实。