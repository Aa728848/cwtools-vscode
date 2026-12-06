# Agent Note: 实验分支性能优化、零破坏精简、Bug 属性测试化与隐式不变量修复

Status: implemented

## Problem

在 `exp/moonshot-opt-simplify-verify` 分支上围绕四项长期工程目标设立基线并连续两阶段深挖：

1. **性能**：真实 Mod 基准（Stellaris 原版 + *Kuat Ancient Empire*，43,259 文件 / 5,530 可校验文件，`CWToolsPerformanceCLI`）基线耗时 `204,824 ms`、GC 累计分配 `509.81 GB`（`486,190 MiB`）、峰值工作集 `17.13 GB`（`16,335 MiB`）、`Errors = 21,852`；`npm run test:fsx` 串行耗时 `65.64 s`；Stellaris 独立本地化基准（117,273 条）耗时 `1,712 ms`。
2. **代码精简**：在严格不破坏任何用户可见功能与既有契约的前提下，清理死代码与高重复样板，并量化不砍功能的物理精简下限。
3. **历史 Bug 属性测试化**：三仓累计 4,467 个 commit 中存在 249（基础 `grep(fix)`）/ 281（扩展口径）+ 17（笔记隐藏）条真实 bug 修复，且不引入第三方 PBT 依赖。
4. **隐式不变量验证**：跨路径 containment、symlink/junction 逃逸、URI 编码、多文件写锁与事务回滚、并发缓存、本地化 BOM/last-wins、Shader 预处理、LSP 帧与 range clamp、增量刷新、比较器公理与有向图环检测存在多处隐式假设与真实反例。

## Decision

### 1. 严格等价性能优化（Batch 1–12，`Errors` 严格保持 `21,852`）

基于 `dotnet-trace`（`dotnet-sampled-thread-time`）多轮剖析，在 `submodules/cwtools` 与根仓测试运行器落地 12 批严格等价优化：

- **Batch 1–6（一阶段，204.8s → 45.1s）**：`RulesMemoize` 共享 `CompiledRuleBucket` 与零 `seq` 回调、`InfoService.allFolds` 单趟化与单线程 `Dictionary`、`RuleValidationService`/`FieldValidators` 数组循环与去 `%A` 反射、`Validation.FastInvalidId` per-thread 单调 `Guid`、`EntitySet` 懒缓存、`Position.FileIndexThreadCache` `[<ThreadStatic>]`、`Node`/`ValueClause` 缓存 `_leaves`/`_nodes`、`NameSuggestion` ASCII `fastLower` + banded Levenshtein + `ConditionalWeakTable`、`CarrierSnapshotBuildGate.TryGetFast` 无锁读取、`ErrorCache` 空错误短路、`YAMLLocalisationParser` 线性扫描、`tools/run-all-fsx-tests.cjs` 8-worker 有界并发保序执行。
- **Batch 7–10（二阶段）**：
  - `CWTools/Utilities/Utilities.fs`：`StringResourceManager` 增加 `[<NonSerialized>]` 无锁分块读数组 `intChunks`/`metaChunks`（`[<OnDeserialized>]` 重建以兼容 `.cwb` 序列化）、ASCII 全小写无引号仅分配 1 ID、`.NET 10` `GetAlternateLookup<ReadOnlySpan<char>>()` 零 `Substring` intern（显式 `StringComparer.Ordinal`）、`1024` 分片锁；`LowerStringSparseTrie` 改 `HashSet` + 惰性 `KTrie.Trie`；新增零 Regex `ParameterSubstitution.replace`。
  - `CWTools/Parser/CKParser.fs`：手写零回溯线性递归下降 `tryParseStringFast`（ASCII 128 位查表、前导零保 `String`、顶层裸 `<`/`>` 与引号内 `\r` 及畸形输入回退 `parseStringFParsec` 保证 AST/range/Failure 100% 一致）。
  - `STLEvents.fs` 外提 `buildEffectsFirstByLower`（消除 `5,000 × 2,091` 次重复建字典）与不动点字典化；`LocalisationManager.fs` `Parallel.For` 预分配数组保序并行 + 批量 `Set.ofSeq`；`CSharpHelpers/FieldValidatorsHelper.cs` 零分配跨斜杠 `CheckPathDir` 与 `CheckFilePathField` 快路径；清除 `RuleValidationService`/`FieldValidators`/`ValidationManager`/`LocalisationString` 残留 29 处 `Guid.NewGuid()`。
- **Batch 11–12（二阶段深挖，37.4s → 34.4s）**：
  - `STLProcess.fs` 预排序缓存 `cachedAllScopesSorted`（消除 `2.1s` `List.sort`/`MemberwiseClone` CPU）；
  - `InfoService.fs` 短路 `aliasParamMarkers.Length = 0`（消除 `1.7s` eager `tryFindLeafAtPos` 全树扫描），新增 `BatchRefreshFolds("scripted_effect", entity)` 仅收集 `scripted_effect` 并跳过 `effects`/`triggers` 与另外 1,144 个类型的 `ReferenceDetails` 分配，消除 `getDefVarInEntity` 4 处 eager `ResizeArray` 分配（同时净删 60 行）；
  - `STLGame.fs` `CarrierInferenceSnapshot` 增 `expandedFileIndexes: HashSet<int>` 守卫 `expandedNodeOwners` 查找（消除 `1.2s` `RuntimeHelpers.GetHashCodeWorker`）；
  - `Validation.fs` `isArithmeticExpr` 与 `ChangeLocScope.fs` 去除文化敏感 ICU `StartsWith`/`Contains`、预建 O(1) 静态命令集并改 `Option.orElse` 为惰性 `Option.orElseWith`；
  - `ResourceManager.fs` 外提 `addTrivia` 共享单个 `Trivia option` 并单趟扫 `AllArray` 免 `node.Leaves` 分配；`RulesManager.fs` / `RulesMemoize.fs` `TryGetValue` 读快路径 + `PublicationOnly` 降锁竞争；`YAMLLocalisationParser.fs` 单数字版本零 `Substring`。

### 2. 零破坏代码精简

- **一阶段**：`cwtools-shared/src/tools/catalog.ts` `-3,499` 行（保持单文件满足 `catalogEntry.contract.test.ts`）；根仓 `git rm` 10 个死文件；`GameLoader.fs` 10 合 1（`-266`）；移除孤儿命令 `cwtools.ai.shader.preflightEdit`（`-210`）；`Serializer.fs` 9 合 1（`-128`）；`STLEvents.fs` 委托 `STLProcess.fs`（`-116`）；`InfoService.fs` 合并 3 份 `replaceScopes`（`-89`）；`webviewHtml.ts` 收敛 9 份 `getNonce`（升级 `crypto.randomBytes(16)`）+ 3 份 `escapeHtml`（`-79`）；移除 `cwtools-mcp` 6 个 shim（`-42`）；移除 `PdxShaderFeatures.hlslPdxDirectives`、`CK2Process.fs` 及 `release/package*.json` 2 个悬空命令清单（`-38`）。
- **二阶段**：
  - Webview CSS 无 cascade 冲突去重（`-471` 净行）：`graphPreviewCommon.css`、`mapPreviewCommon.css`，`rollup.config.mjs` `copyFile` 支持数组拼接；
  - `BaseGame.fs` `StandardGameInit` 合并 7 `*Game.fs` + `CK2`/`VIC2` `createBasicLocDynamicSettings`（`-496` 净行）；
  - `Process.fs` 合并 `ValueClause`/`Node` 共享提取器（`-173` 净行）；`VIC2Constants.fs` 委托 `IRConstants`（`-40` 净行）；
  - `src/Main/ProjectKnowledge.fs` 抽 `createCommand`/`createTxCommand` 合并 66 处 SQLite 样板（`-111` 净行）；
  - 根仓死代码清理（`-221` 行：`Program.fs`、`configuredGameRoots.ts`、`mcp/skills.ts`、`particleAssetSerializer.ts`、`workspacePaths.ts`、`guiVisualVerification.ts`、`svgIcons.ts`）；
  - `tools/rules-sync/` 共享 `scanBraceLine`（`-58` 净行）、`vanillaCompare.ts` 抽 `resolveVanillaBlockMatch`（`-28` 净行）、`client/webview/webviewDom.ts` 合并 3 份 `escapeHtml` + 2 份 `truncateText`（`-21` 净行）；
  - `cwtools-mcp`：`PdxTokenParser` 合并 `solarSystemParser.ts`（`-112` 净行）、移除 `vsCodeHostServices.ts` / `readRuleFiles` / 重复 `failure`（`-65` 行）、`symbols.ts`/`pdxBlock.ts`/`toolHandlers.ts` 统一 `findBlockEnd`/`countBraces`/`toFileUri`（`-45` 净行）。

### 3. 零依赖确定性属性测试（累计 **72 组**，Top 25 = 25/25 满贯）

- `submodules/cwtools/CWToolsTests/BugPropertyTests.fs`：**36 组**（一阶段 24 + 二阶段 12）
- `src/Main/BugProperty.Tests.fsx`：**15 组**（一阶段 10 + 二阶段 5）
- `client/test/unit/bugPropertyTests.test.ts`：**4 组**
- `tools/rules-sync/optional-fields.test.ts`：**3 组**（一阶段 1 + 二阶段 2）
- `submodules/cwtools-mcp/packages/cwtools-shared/src/test/bugProperty.contract.test.ts`：**12 组**（一阶段 7 + 二阶段 5）
- `submodules/cwtools-mcp/packages/cwtools-node/src/test/bugProperty.node.contract.test.ts`：**2 组**（一阶段 1 + 二阶段 1，含真实 Windows junction 逃逸测试）

### 4. 隐式不变量修复与穷举/BMC 验证（30 条清单，**15 PROVED / 10 REFUTED**，**35 处独立反例修复**）

- **一阶段修复（23 处）**：`INV-01`、`INV-02a/b`、`INV-03`（`CwtProjectIndex`）、`INV-05`、`INV-09a/b/c`、`INV-11`、`INV-12`（BOM）、`INV-14`（`immediateId`）、`INV-16`、`INV-18b`、`INV-19`、`INV-20e`、`INV-21a`、`INV-23`、`INV-24a/c`、`INV-27a`、`INV-28a/b/c`。
- **二阶段新增修复（12+ 处）**：`INV-03`（`NodeFilesystemHost` 最近存在祖先 `realpathSync` + `INLINE_SCRIPT` 拒止前导 `/`、`.`、`..`）、`INV-04`（`PosHelper.filePathToUri` `%`/`#`/`?`/UNC 5 斜杠 + 统一 `pdxWrites`/`symbols`/`toolHandlers` 3 处 `toFileUri` 补 `? → %3F`）、`INV-06`（`CandidateTransaction` `stageRevision` TOCTOU 防护、rollback 保留原始 BOM/0 字节文件、多重集 `diffSnapshots`）、`INV-08b`（`RefreshCoordinator` 覆写不同 identity `wake` 递增 `generations`）、`INV-12b`（`YAMLLocalisationService.GetDesc` last-wins）、`INV-14`（单行 `appendEntry` + `braceDepthBeforeCursor` 行尾重置 `escaped`）、`INV-15a/b`（`cleanDslText` 嵌套 `[[...]]` + `PdxShaderSyntax.lex` CRLF 续行）、`INV-16b`（`defined(X) == / != int`）、`INV-17`（`Tokenizer.parseHeader` `Int32.TryParse`+128 MiB 上限 & 字节级 `readLine` + `DocumentStore.findRangeFast` clamp + `pos.Column` clamp）、`INV-21b`（长度前缀 `canonicalParams` 严格单射）、**`INV-29`（新增：`ValueClause.SecondKey` `_keys.Length > 1` 修单键越界）**。
- **保留既有显式契约**：`PathIdentity.isUnderRootFor Unix _ "/"` → `false`、`DiagnosticInvalidation` `NonLocalisation` 忽略 `localisationEpoch`、`sanitizeLocalisationValue` 输出裸 `"`、`LanguageFeatures.countBraces` 原始字符计数。
- **记录已知词法边界**：`pdxWriteCore.scanBlocks` 同行标量跳至行尾（保护 `rgb { ... }`，故不解析同行后续子块，`INV-14d`）；`PdxShaderPreprocessor` 词法器仅扫无符号数字（`-1` 保守退化为 `ConditionUnknown`）。

## Alternatives considered

- **直接下线 Webview 编辑器（~61k ne）或 MCP 套件（~21k ne）以达 `-50%`**：纯保功能物理下限约 `6%–10%`（~13k–22k ne），未经用户授权绝不破坏产品功能面。
- **修改 `Position.range` 二进制位域（`INV-18`）或全局 `range.Equals`**：会破坏 `.cwb` 缓存格式与既有相等假设，暂在缓存层用 `Node` 引用相等规避。
- **在 `pdxWriteCore.scanBlocks` 仅跳过单个标量 token**：可能误把 `rgb { 1 2 3 }` 识别为子块，保留现状并记录 `INV-14d`。
- **执行 `dotnet publish` 覆盖 `release/bin/server/`**：避免在实验分支提交大体积跨平台二进制产物；4 套 VS Code Host 集成测试明确注明拉起的是预打包 `CWTools Server.exe`，最新 F# 后端代码已由 `CWToolsTests`/`CWToolsCSTests`/`test:fsx`/`CWToolsPerformanceCLI` 直接全量验证。

## Consequences

- **性能**：真实 Mod 双次均值 **`204,824 ms → 34,421.5 ms`（`5.95×`，`-83.2%`；R1 `34,487` / R2 `34,356 ms`）**，GC 分配 **`509.81 GB → 59.98 GB`（`-88.2%`，`8.50×`）**，峰值 RSS **`17.13 GB → 5.92 GB`（`-65.4%`，Batch 10 低点 `5.61 GB` / `-67.2%`）**，`Errors` 严格 **`21,852`**；独立本地化 **`1,712 ms → 887 ms`（`1.93×`）**；`test:fsx` **`65.64 s → 10.34 s`（`6.35×`）**。
- **代码规模**：相对基线三仓全量 `git diff --numstat`（含未跟踪源码）：**纯生产源码净 `-4,360` 行**（`+8,593 / -12,953`），测试源码净 `+2,324` 行（`+2,532 / -208`），全部源码 **`+11,125 / -13,161`（净 `-2,036`，`245,840 → 243,804`，`-0.83%`） / `-9` 文件（`698 → 689`）**。
- **验证门禁**：`verify_invariants.py`（`15 PROVED / 10 REFUTED`）、`CWToolsTests`（380 passed / 0 failed / 2 skipped，直跑 `CWToolsTests.exe` exit 0）、`CWToolsCSTests`（13 passed / 1 skipped）、`dotnet build src/LSP & src/Main`（0 warnings）、`test:fsx`（38/38）、`cwtools-mcp`（268 passing）、`check:mcp-detection`、`npm run verify`（`eslint` 0 warnings、unit 923、rules-sync 63、perf 7、`check:release`）、4 套 VS Code 1.93.1 Host 集成测试（`main` 20+1 pending / `shader-lsp` 4 / `cwt-lsp` 10 / `cwt-game-lsp` 7）及三仓 `git diff --check` 全部通过。
- **客观边界**：端到端未达 `100×`、未砍功能故未达 `-50%`、未对全库做 SMT/定理证明器机械证明；`INV-07`/`INV-18`/`INV-22`/`INV-26` 留待后续专项 PR。
