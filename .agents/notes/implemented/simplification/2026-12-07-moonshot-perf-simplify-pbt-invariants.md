# Agent Note: 实验分支性能优化、零破坏精简、Bug 属性测试化与隐式不变量修复

Status: implemented

## Problem

在 `exp/moonshot-opt-simplify-verify` 分支上围绕四项长期工程目标设立基线并推进：

1. **性能**：真实 Mod 基准（Stellaris 原版 + *Kuat Ancient Empire*，43,259 文件 / 5,530 可校验文件，`CWToolsPerformanceCLI`）基线耗时 `204,824 ms`、GC 累计分配 `509.81 GB`、峰值工作集 `17.13 GB`（`Errors = 21,852`）；`npm run test:fsx` 串行耗时 `65.64 s`；Stellaris 本地化基准（117,273 条）耗时 `1,712 ms`。
2. **代码精简**：在严格不破坏任何用户可见功能与既有契约的前提下，清理死代码与高重复样板，并量化不砍功能的物理精简下限。
3. **历史 Bug 属性测试化**：三仓累计 4,467 个 commit 中存在 249（基础 `grep(fix)`）/ 281（扩展口径）+ 17（笔记隐藏）条真实 bug 修复，且未引入第三方 PBT 框架。
4. **隐式不变量验证**：跨路径 containment、多文件写锁、并发缓存、本地化 BOM/写入、Shader 预处理、增量刷新、比较器公理与有向图环检测存在多处隐式假设与真实反例。

## Decision

### 1. 严格等价性能优化（Batch 1–6，`Errors` 严格保持 `21,852`）

在 `submodules/cwtools` 与根仓测试运行器落地 6 批 `dotnet-trace` 驱动的严格等价改造：

- **规则编译与遍历**：`CWTools/Rules/RulesMemoize.fs` 引入 `CompiledRuleBucket`/`CompiledRuleSet` 共享预索引 alias 桶、`ConcurrentDictionary` 缓存及零 `seq` 回调迭代；`InfoService.fs` 将 `allFolds` 两趟 `foldCollect` 合并为单趟 `depthInfoServiceIter`，下沉 `refMeta` 计算，并将 `getTypesInEntity` 从 `ConcurrentDictionary` 改为单线程 `Dictionary`；`RuleValidationService.fs` 改为数组循环与基数短路，并将 `didYouMean` 接入有界缓存。
- **ICU 文化比较、反射与系统调用消除**：在 `RuleValidationService.fs`、`FieldValidators.fs`、`STLGame.fs`、`RulesManager.fs`、`Compute.fs`、`CommonValidation.fs`、`STLValidation.fs`、`Utilities.fs` 的热路径补齐 `StringComparison.Ordinal` / 字符下标比较；`FieldValidators.checkValidValue` 去除枚举错误文案中的 `%A` 反射格式化；`Validation.fs` 将 `Invalid` 唯一 ID 从 `Guid.NewGuid()` 替换为 per-thread 单调 128 位计数器，并在 `EntitySet` 上 `lazy` 缓存 `AllEffects`/`AllTriggers`。
- **锁争用与 AST 分配消除**：`Position.fs` 为 `FileIndexTable.FileToIndex` 增加 `[<ThreadStatic>]` 1-slot 缓存；`Process.fs` 为 `Node`/`ValueClause` 缓存 `_leaves`/`_nodes` 数组；`Utilities.fs` 提升 `StringResourceManager` 桶数至 256 并预分配初始容量，为 `NameSuggestion` 实现 ASCII `fastLower` + banded Levenshtein + `ConditionalWeakTable` 有界候选快照缓存；`ValidationManager.fs` 对空错误且无历史条目的 `ErrorCache.AddErrorsGeneratedByFile` 做无锁短路，并对 `validateInteractive` 保序并行。
- **Stellaris 与本地化热路径**：`STLGame.fs` 为 `CarrierSnapshotBuildGate` 增加 `TryGetFast` 无锁返回 exact 与 in-flight fallback，缓存 `getCarrierTriple` 并免无变更 `ScopedEffect` 重建，将 `contextInsideNodeFromRoot` 下沉至命中 `save_(global_)?event_target_as` 时计算，并将 64 轮目标作用域传播改为可变字典不动点；`RulesManager.fs` 跳过无嵌套调用的 `rootContext` 查询并对重复 `topLevelExpansions` 变量映射与 `savedEventTargets` 去重；`STLEvents.fs` 复用前缀 Trie 与索引字典；`YAMLLocalisationParser.fs` 实现线性索引扫描器（畸形输入回退 FParsec 保证错误消息逐字节一致）。
- **测试运行器**：`tools/run-all-fsx-tests.cjs` 改为最多 8 workers 的有界并发执行并保序输出。

### 2. 零破坏代码精简

- `submodules/cwtools-mcp/packages/cwtools-shared/src/tools/catalog.ts` 提取 `RegistryPreset`、`defineTool` 与 12 个共享 `PDX_*_SCHEMA` 常量（`5,137 → 1,638` 行，`-3,499` 行，经 `JSON.stringify` 97,747 字节逐字节等价校验，且保留在单文件内满足 `catalogEntry.contract.test.ts` 依赖图契约）。
- 根仓移除 10 个 0 生产引用死文件（`messages.ts`、`guiSafety.ts`、`guiSafety.test.ts`、`exprEval.ts`、`definitionNodes.ts`、`guiCanvas.ts`、`managerGuiPreview.ts`、`providerMeta.ts`、`subscriptionProxy.ts`、`subscriptionQuota.ts`），并归零全部 14 条 `eslint` unused-vars 告警。
- 合并 `src/Main/GameLoader.fs` 10 个加载函数（`-266` 行）、移除 0 引用孤儿命令 `cwtools.ai.shader.preflightEdit`（`-210` 行）、合并 `Serializer.fs` 9 个序列化函数（`-128` 净行）、委托 `STLEvents.fs` 重复 event-target 辅助函数至 `STLProcess.fs`（`-116` 行）、合并 `InfoService.fs` 3 份 `replaceScopes`（`-89` 行）、移除 `PdxShaderFeatures.hlslPdxDirectives`（`-39` 行）与 `CK2Process.fs`（`-6` 行）、移除 `cwtools-mcp` 6 个已弃用 `hosts/*.ts` shim、同步中英文移除 `release/package.json` 及 3 个 `package.nls*.json` 中 2 个无实现悬空命令（`translateSelection` / `polishSelection`），并抽取 `client/extension/webviewHtml.ts` 收敛 9 份 `getNonce`（顺带从 `Math.random()` 升级为 `crypto.randomBytes(16)`）与 3 份 `escapeHtml`。

### 3. 零依赖确定性属性测试（覆盖 Top 25 全部 25/25 历史 Bug）

采用固定种子 PRNG（TS Mulberry32 / F# `System.Random(seed)`）新增/扩展 5 处测试：

- `submodules/cwtools/CWToolsTests/BugPropertyTests.fs`（24 组，含真实 `ResourceManager` 的 `INV-19` 差分与 `NameSuggestion` / `YAMLLocalisationParser` 性能等价差分）
- `src/Main/BugProperty.Tests.fsx`（10 组，含抽取 `DiagnosticMerge.aggregateDiagnostics` 单射 5 元组去重与合并 `Completion.quoteInsertText`）
- `client/test/unit/bugPropertyTests.test.ts`（4 组）
- `tools/rules-sync/optional-fields.test.ts`（+1 组 `364646df` `stripLineComment`）
- `submodules/cwtools-mcp/packages/cwtools-shared/src/test/bugProperty.contract.test.ts`（7 组）与 `packages/cwtools-node/src/test/bugProperty.node.contract.test.ts`（1 组）

### 4. 隐式不变量修复（累计 21 项 / 23 处独立反例，保留 3 项既有显式契约）

已修复并加测：`INV-01`、`INV-02a/b`、`INV-03`（`CwtProjectIndex` 中间目录 symlink 解析与 `ruleRoot` 规范化）、`INV-05`（`WriteLockQueue` 原子全量获取 + 事件唤醒 + 严格超时）、`INV-09a/b/c`（`RulesMemoize`、`ErrorCache` 读锁与 `Cleanup` 跨文件重建）、`INV-11`、`INV-12`（UTF-8 BOM 跳过）、`INV-14`（`immediateId` `i--` 防跳字符）、`INV-16`（`simplify (Not x)` 先递归化简）、`INV-18b`（`CommonValidation` 3 处缓存改 `Node` 引用相等，规避 `range.Equals` 忽略 `FileIndex`）、`INV-19`（`ScriptedParamsSnapshot` 统一按平台路径排序重建 `globalVarValues`）、`INV-20e`（`semanticFingerprint` 结束标记）、`INV-21a`（增量 `tempTypeMap` distinct 非空计数校验）、`INV-23`（`reconcileKnownPaths` 防空真）、`INV-24a/c`（`CharacterComparer` `ToLowerInvariant` 核与 `Scope.CompareTo` 统一升序）、`INV-27a`（`GetFrom i >= 1` 守卫）、`INV-28a/b/c`（`CwtProjectIndex` `canReach` 精确环边、`PdxShaderProject` 正序闭合 `cyclePath`、`RulesParser` `SingleAliasRule` 初始栈 `[name]`）。

明确保留既有显式契约：`PathIdentity.isUnderRootFor Unix _ "/"` 返回 `false`、`DiagnosticInvalidation` `NonLocalisation` 忽略 `localisationEpoch`、`sanitizeLocalisationValue` 输出裸 `"`。

## Alternatives considered

- **直接删减整块功能面以强行达成 `-50%` 代码量**：审计确认纯保功能物理下限约 `6%–10%`（~13k–22k 非空行），强行 `-50%` 必须下线/外置 10 个 Webview 可视化编辑器（~61k ne）、MCP 套件（~21k ne）等核心产品面，违反“零功能破坏”要求，故拒绝擅自裁剪。
- **修改 `Position.range.Equals` 全局语义或 `FileIndex` 位宽**：虽可根治 `INV-18`/`INV-18b`，但会改变 `.cwb` 二进制缓存格式与大量既有相等假设，风险过高；本轮在缓存层改用 `Node` 引用相等，将位域改造留作独立变更。
- **引入 `fast-check` / `FsCheck` / `z3-solver` 第三方依赖**：当前环境未安装且离线/锁文件改动面大，改用固定种子 PRNG 与 Python 穷举/BMC 脚本实现零依赖、确定性验证。

## Consequences

- **性能显著跃升且零语义漂移**：真实 Mod 基准从 `204,824 ms` / `509.81 GB` / `17.13 GB` 降至 Batch 6 **2 次均值 `45,073 ms`（`4.54×`，Run 1 `43,259 ms` / `4.73×`，Run 2 `46,887 ms` / `4.37×`）** / `80.43 GB`（`-84.2%`，`6.34×` 降低）/ `7.08 GB`（`-58.7%`），`Validating 5530 files` 从 `57–58 s` 降至 `6–10 s`，`Errors` 严格保持 `21,852`；本地化基准 `1,712 ms → 935 ms`（`1.83×`）；`test:fsx` `65.64 s → 10.87 s`（`6.04×`，38/38 passed）。
- **代码规模**：毛删减死代码与重复样板约 `~5,980` 行（另删 `release/package*.json` 悬空命令清单 `-38` 行）；经 `git diff --numstat HEAD`（含未跟踪源码）核对，抵扣性能优化/不变量修复后**纯生产源码净减 `-3,851` 行**，叠加 47 组新增属性测试（测试源码净 `+1,473` 行），三仓全量源码净减 **`-2,378` 行（`245,840 → 243,462`，`-0.97%`） / `-11` 文件（`698 → 687`）**。
- **测试防护网增强**：新增 47 组确定性属性测试（其中 `Perf-Eq` Levenshtein 测试当场捕获并修复了 `b = ""` 时 `rowMin` 初始化缺陷）。
- **客观边界**：端到端未达 `100×`、代码未达 `-50%`（未砍功能）、未对全库做 SMT/定理证明器机械证明；剩余记录在案的低/中优先级不变量（如 `INV-04`、`INV-06`、`INV-15`、`INV-17`、`INV-18`、`NodeFilesystemHost` `realpath`）留待后续独立 PR 处理。
