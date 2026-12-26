# Agent Note: 刷新累积、增量链接缺失、脚本效果路径爆炸与后台重算 CPU 尖峰

Status: implemented

## Problem

用户反馈语言服务器在持续工作中内存不断上涨（截图为 17.9 GiB），并伴随短时间 CPU 尖峰。
用真实数据复现（Stellaris 原版 + *Kuat Ancient Empire*，2,220 个文件，仅配置 English）后，确认是多个独立缺陷叠加：

1. **脚本效果展开按调用路径枚举。** `collectExpandedScriptedData` 递归展开 scripted effect 时枚举所有调用路径（深度 12）。
   互相调用较多的模组路径数呈指数增长：该模组加载数分钟仍未完成，工作集超过 13 GB 且继续上涨。每次全量刷新都会重跑这段逻辑。
2. **刷新钩子累积自己生成的链接。** `refreshConfigAfterFirstTypesHook` / `refreshConfigAfterVarDefHook` 以 `lookup.triggers` 为基础再追加数据链接，
   而 `lookup.triggers` 本身就包含上一代的 `ValueTrigger` 链接。每次全量刷新多出约 32 万个 `ScopedEffect`，永久占用约 600 MB。
   `updateScriptedEffects` / `updateScriptedTriggers` 同样把上一次的结果整份叠在新结果后面，并让旧作用域覆盖新作用域。
3. **取消检查比校验本身更贵。** 规则校验对每个节点调用 `shouldCancel`；后台批次的实现会遍历最多 500 个文件，
   逐个规范化路径并取文档锁。采样中约 65% 的 CPU 花在这里，165 个文件的一批需要 28–40 秒。
4. **后台队列排入无意义的文件。** 全局失效会把约 3.6 万个原版资源与纯文件名资源排进 drain；没有实体的路径还会触发对全部实体的线性扫描。
5. **同一文件的诊断存两份（Windows）。** drain 用大写规范化路径写状态并发布，客户端收到第二个 URI，诊断总数接近翻倍，原 URI 得不到更新。
6. **批次异常会空转。** 批次抛异常后路径仍是 pending，循环立即重试同一批，CPU 持续占用且永不收敛。
7. **scripted 增量提交丢失生成的链接。** 增量提交只运行 `loadConfigRulesHook`，它把链接表重设为内置简单链接，数据链接与已保存事件目标的精确作用域链接（`event_target:<name>`）
   缺失到下一次全量刷新（该模组由 3,062 条降到 96 条）。期间依赖这些作用域的诊断会漏报。

## Decision

### 1. 展开改为有界可达性遍历（`ScriptedEffectExpansion.fs`）

`collectReachable` 返回深度限制内的可达节点，每个节点只出现一次，顺序等于原路径枚举的首次出现顺序；仅当以更大的剩余深度再次到达时才重新进入，
工作量上限为「节点数 × 13」。每个（效果, 参数）只分析一次，调用上下文键只保留会影响结果的 `Root` / `From` / `FromDepth` / 当前作用域。
下游消费者本就按首次出现去重，因此结果集合不变。

### 2. 生成的数据替换而不是累积

- `Helpers.triggersWithoutGeneratedLinks` 供 STL / EU4 / CK2 / HOI4 的刷新钩子使用；`withEmbeddedDefinitions` 去掉上一次的 scripted 结果与内置副本。增量编辑后的查找表因此与重新加载一致。
- scripted 增量提交在更新类型索引后调用 `RulesManager.restoreGeneratedLinks`，即全量刷新最后使用的同一个 `refreshConfigAfterVarDefHook`，因此两条路径得到相同的链接表。
  事件目标与变量定义本身仍只在全量刷新时重新收集。
- `loadConfigRulesHook` 并非总有后续步骤重新生成链接，所以它保留已索引的值链接，只替换简单链接与 `trigger:` 条目。
- `scopeManager.AllScopes` 返回同一个共享实例，作用域归一化按列表引用记忆化，避免每个链接复制一份约 60 个节点的列表。`varDefInfo` 与 `value[...]` 链接去掉完全相同的重复项。

### 3. 不保留读不到的数据

`LocalisationManager` 对「没有任何已配置语言条目」的文件改用空替身，释放其他语言的解析结果（本例约 270 万条）；解析错误仍保留。
类型引用索引只保留当前纪元；补全与悬停的整文件 AST 缓存上限为 32 个文件。

### 4. 廉价的取消检查

`DocumentStore.Revision` 在任何打开、修改、关闭后递增。`documentVersionsGuard` 仅在修订号变化后才重新比较版本。
规范化路径按原始写法记忆化（上限 65,536；相对路径和含 `~` 的 Windows 短路径不缓存，因为结果依赖外部状态）。

### 5. drain 只处理能发布的文件，并且可收敛

- `validatableResourcePaths` 按文件集纪元缓存，排除纯文件名资源与被跳过的原版文件。
- `fileDiagnosticStates` 使用路径身份比较器；批次开始时由 `restoreLoadedPaths` 还原实际加载的路径写法。
- 内置资源的相对路径解析到游戏目录中的真实文件；以相对路径为主位置的诊断不发布。连续失败 3 次后 drain 停止，路径保持 pending，等待下一次调度。

### 6. 等价的查询加速

`IBatchReferenceLookup` 让一组 `FindAllRefsByType` 共用一次遍历；`ParameterLeafIndex` 按行范围跳过子树；类型定义按名称建索引。三者都不改变结果。

## Alternatives considered

1. **降低展开深度或限制展开数量。** 否决：会丢失变量与事件目标，改变诊断结果。
2. **只对累积后的链接表去重。** 否决：仍会保留已删除或改名的定义，并让旧作用域继续生效，与全量重建不一致。
3. **降低后台校验并行度来压低 CPU 曲线。** 否决：只会把同样的浪费摊到更长时间；消除重复工作后峰值已不超过约 30%。
4. **按时间间隔节流取消检查。** 否决：会延迟响应编辑；修订号比较既即时又廉价。
5. **不解析未配置语言的本地化文件。** 否决：会丢掉这些文件的语法错误提示。
6. **增量提交时沿用旧的生成链接。** 否决：新增或删除的类型不会反映到链接表，仍与全量刷新不一致；重新生成每次只多约 0.1 秒。

## Consequences

同一台机器（16 线程、48 GB）、同一模组、同一操作序列的实测：

| 指标 | 修复前 | 修复后 |
| --- | --- | --- |
| 模组加载 | 数分钟未完成，> 13 GB | 约 19 秒就绪，约 41 秒完成全量校验 |
| 加载后存活堆 | 3,980 MB（仅修复展开后） | 2,404 MB |
| 4 次全量刷新后存活堆 | 6,517 MB，继续线性增长 | 2,514 MB，持平 |
| 脚本效果与触发器各提交一次编辑 | 3.4 秒 | 0.85 秒 |
| 约 165–190 个引用方的后台重算 | 28–40 秒 | 约 1.2–2.5 秒 |
| 编辑期 CPU 峰值 | 89% | 约 30% |
| 编辑期补全 p95 | 约 2.5 秒 | 约 0.15 秒 |

- 等价性：展开修复在 7 个创意工坊模组上逐行比较变量定义、事件目标与全部诊断，与旧实现一致；其中 3 个模组另外比较了四张链接表，以及两次全量刷新后的链接表与诊断。
  *Kuat Ancient Empire* 无法用旧实现加载，改以仅含展开修复的版本为参照。
  仅有的差异（同名事件目标的大小写、重复定义触发器的生效者、个别 CW247）在同一二进制的重复运行之间同样出现，来自既有的无序并行收集。
- 改名或删除 scripted effect / trigger 后，旧条目不再残留；此前需要重新加载工作区。
- `cwtools.ai.revalidateAll` 返回的 `queued` 不再包含原版与纯文件名资源，数值会变小。
- 编辑 scripted effect / trigger 后，诊断与紧接着的全量刷新一致：*Kuat Ancient Empire* 编辑后曾漏报 41 条（以 CW247、CW243 为主），现为 0 条差异（37,332 条对 37,332 条）。
- 回归测试：`INV-31` / `INV-32`（`BugPropertyTests.fs`）、`lazy refresh` 中的互相递归、不累积以及增量链接等于全量刷新用例（`OnActionTests.fs`）、批量引用查询契约（`ContractTests.fs`），以及 `DocumentStore`、`PureDecisions`、`DiagnosticInvalidation` 的脚本测试。
