# 插件全功能源码核对与修复（2026-12-29）

基于反编译源码 `stellaris_4.6_source.cpp` 与本地《群星》本体 `D:\Steam\steamapps\common\Stellaris`，系统排查了除 3D / 粒子 / 星系 3D / GUI / `interface/*.gfx` 之外的核心解析器、工具与面板实现，集中修复了一批确凿缺陷与遗漏：

## 子模块 `submodules/cwtools-mcp`

1. **`packages/cwtools-shared/src/editors/pdxTokenizer.ts`**
   - 新增 `TokenType.Operator`（置于枚举末尾保持既有值兼容），正确识别 `!=`、`<=`、`>=`、`<`、`>`，并在读取标识符时于 `!=` 前停下，防止比较运算符被跳过或误拆为 `=` 赋值。
   - 支持前导小数点数字（`.5`、`-.5`、`+.5`）。
2. **`packages/cwtools-shared/src/editors/techTreeParser.ts`**
   - 弃用行/正则解析，改用共享分词器 `tokenize` 做结构化顶层遍历，彻底解决引号内花括号破坏块边界与子块（`weight_modifier` / `ai_weight` / `potential`）同名字段污染顶层属性（如误判 `isRare`）的问题。
   - 支持显式 `is_rare = no` 优先于 `weight = 0`、多个 `prerequisites` 块合并、引号科技 ID、`@var` 与 `@[ expr ]` 常量表达式求值。
   - 新增可选属性 `isRepeatable` / `levels` / `gateway`（对照本地原版 `common/technology` 中存在 12 处 `gateway` 与 5 处 `levels`）。
3. **`packages/cwtools-shared/src/editors/eventChainParser.ts`**
   - `parseNodes` 兼容比较运算符 token，防止触发器条件被拆成无上下文 `$value`。
   - `findBlockEndLine` 跳过字符串引号内与行内 `#` 注释中的花括号。
4. **`packages/cwtools-shared/src/editors/staticGalaxyParser.ts`**
   - 顶层 `@var`、坐标轴、星云半径与 `coordinate_transform` 支持 `@[ expr ]` 常量/已知变量表达式只读求值（保留无 span 限制，禁止写回覆盖表达式）。
   - 已对照 4.6 反编译源码 `CCoordinateTransformation::TransformAxis` 与 `CStatInterval<CFixedPoint>`（内部布局 `{ min, width }`）核验仿射变换合成公式完全等价。
5. **`packages/cwtools-shared/src/editors/shipDesign/definitionNodes.ts`**
   - 顶层 `@var` 与 `resolveDefinitionNumber` 补齐 `@[ expr ]` 求值支持（含小写归一化键名）。
6. **`packages/cwtools-shared/src/editors/shipDesign/targetWeightExtract.ts`**
   - `parseScriptedVariables` 支持行内注释剥离、`@other` 引用与 `@[ expr ]` 顺序求值；`resolveShipSizeNumber` 支持 `@[ expr ]`；`parseInlineScriptTemplate` 花括号计数跳过引号内容。
7. **`packages/cwtools-shared/src/tools/targetingWeights.ts`**
   - 对齐 4.6 反编译 `NShipUtil::CalcEvasion`（L1490538），将目标有效闪避钳制在 `[0, 0.9]`（`SHIP_MAX_EVASION`）。
8. **`packages/cwtools-node/src/hosts/ddsDecoder.ts`**
   - `decodeDds` 补齐 DX10 扩展头常见格式：`BC1`（70–72）、`BC2`（73–75）、`BC3`（76–78）、`R8G8B8A8_UNORM/SRGB`（28/29）、`B8G8R8A8_UNORM/SRGB`（87/91）。
   - `decodeTga` 补齐未压缩与 RLE 数据包的缓冲区越界保护。

## 主仓 `cwtools-vscode`

1. **`client/extension/solarSystemObjects.ts`**
   - 直接读取 `PdxTokenParser.getVariables()`（`parse()` 会消费顶层 `@var` 并返回 `null`），修复巨构/环境物体中 `@var` 与 `@[ expr ]` 全部解析失效的缺陷。
2. **`client/extension/planetClasses.ts`**
   - 改用基于共享 `tokenize` + `evaluateMathExpression` 的轻量 AST，跳过注释和引号内花括号，保留 `hsv { ... }` / `rgb { ... }` 颜色块（避免提前闭合外层块），支持 `planet_size = { min = @a max = @b }` 写法并按 `searchRoots` 顺序去重（mod 优先）。
3. **`client/extension/techTreePanel.ts`**
   - 修复资源搜索根顺序（工作区 mod 优先于原版，防止原版科技图标反过来覆盖 mod 图标）。
   - `_getTargetLocalisationTags` 保留配置中的全部回退语言并按低优先级→高优先级写入，避免丢弃英文兜底及同语言覆盖反向。
4. **`client/extension/targetWeightPanel.ts`**
   - 原版/本地化引用扫描改为递归 `**/*.yml`，按普通文件与 `replace/` 正确覆盖顺序处理（同时覆盖子目录与 `replace/` 覆盖文件）。

## 验证结果

- 子模块：`cwtools-shared` / `cwtools-node` 构建通过；契约测试全绿（`cwtools-shared` 168 passing、`cwtools-node` 79 passing、`cwtools-mcp` 29 passing）。
- 主仓：`npm run compile` + `npm run typecheck:test` + `npm run test:unit`（含新增 `client/test/unit/pluginFullSourceParity.test.ts`）全绿（1025 passing，`test:rules-sync` 64 passing，`test:perf` 7 pass）。
- 未覆盖边界：尚未在 VS Code Extension Host 与《群星》本体进行实机界面与游戏内联调；改动保留在本地工作区，未执行提交或推送。
