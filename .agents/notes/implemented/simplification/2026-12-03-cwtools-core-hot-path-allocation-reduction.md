# Agent Note: CWTools 核心热路径的重复扫描与分配收敛

Status: implemented

## Problem

在 F# 核心中存在多处与业务语义无关的重复工作：

- `RuleValidationService` 的每个顶层 clause 都重新按 logicalpath 过滤全部 typedef，并重复执行 `typedef.name.ToLowerInvariant()` 与规则表查找。
- `InfoService` 已经构建了按类型名索引的规则表，但作用域/跳转路径仍然对完整 `TypeRules` 数组执行 `Array.filter`/`Array.choose`。
- 补全和 hover 每次请求都会新建多个常量正则；括号深度计算在每行上分配两个 `char array`，再各遍历一次。
- `FileManager` 初始化时对同一 workspace root 多次递归枚举目录，并且每个 root 都重新解析 ignore glob。
- `ScriptedParamsSnapshot.refreshFile` 对没有脚本节点的普通文件也会复制三张不可变 Map；添加节点时还会为每个定义重复查找文件实体。
- 补全 `@[...]` 路径每次都会全量扫描实体的 scripted_variables 定义。
- `RulesManager` 的 expanded scripted-data refresh 在每个嵌套调用中重复计算同一 root context，对无参数调用也深拷贝定义，并用 list append 收集嵌套调用。

这些工作不改变结果，但会放大全量校验、保存校验和逐键补全的 CPU 与 GC 压力。

## Decision

以行为等价为前提完成以下局部收敛，未改变诊断、补全、hover 或文件选择语义：

1. `CWTools/Rules/RuleValidationService.fs`：在服务构造期把每个 `TypeDefinition` 与其 type rules 预配对；`validate` 每次实体校验只按 logicalpath 过滤一次 normal/root typedef 列表，不再在每个 root clause 重复过滤和分配。
2. `CWTools/Rules/InfoService.fs`：使用 `StringComparer.OrdinalIgnoreCase` 的字典索引替代四处完整 `TypeRules` 扫描。这里必须使用大小写不敏感比较，因为仓库的字符串 `==` 是 `OrdinalIgnoreCase` 内容比较，而不是引用相等。另以引用键字典缓存 `TypeDefinition -> rules`，服务构造后不再重复 lower-case 与 Map 查找。
3. `CWTools/Game/LanguageFeatures.fs`：把补全/hover 的常量正则提升为模块级 `Regex`；动态路径正则按 `(pattern, options)` 进入最多 128 项的有界缓存；新增单次遍历的 `countBraces`，替换所有 `ToCharArray() |> Array.filter` 括号统计。计数仍按原始字符处理，不引入引号或注释语义。
4. `CWTools/Game/FileManager.fs`：`classifyDirectory` 复用一次目录枚举结果；`doesWorkspaceContainVanillaDirectory` 直接读取已分类的 `dirType`；ignore glob 在构造期只解析一次；`getAllFiles` 改用 `EnumerateFiles` 单次遍历、`HashSet` 去重并直接写入 `ResizeArray`，删除 map/collect/distinct/filter 的中间数组。
5. `CWTools/Game/ValidationManager.fs`：`ScriptedParamsSnapshot` 为三类脚本节点维护 per-file 索引；`refreshFile` 只移除/插入该文件拥有的键，新增/删除/重载路径不再复制三张全量不可变 Map，节点查找只针对目标文件。
6. `CWTools/Game/LanguageFeatures.fs`：`getGlobalScriptVariables` 以 `(owning manager identity, resource epoch)` 为键做有界缓存（最多 8 项），扫描跨 epoch 时不发布结果；`clearCompletionEntityCache` 同时清空该缓存。`ResourceManager.Api` 每次访问都会创建新 wrapper，因此键必须由调用方传入稳定的 manager 对象。
7. `CWToolsCSTests/Parser/YAMLLocalisationParserTests.cs`：`Entry.value` 是 `string option`，把四个与字符字面量 `'2'`/`'5'` 比较的断言改为字符串 `"2"`/`"5"`，修复 NUnit2021 分析器错误并保持测试意图。
8. `CWTools/Game/RulesManager.fs`：把 expanded scripted-data 的 root context 提到嵌套调用循环外；无参数调用直接复用定义节点，避免无意义的深拷贝；`findNestedCalls` 用 `ResizeArray` 单次收集并按原顺序输出，移除递归 list append。
9. `CWTools/Game/RulesManager.fs`：两个 top-level 展开阶段按 effect 名、规范化参数和完整 `ScopeContext` 键复用结果；缓存使用 `ConcurrentDictionary` + `Lazy`，因为两个阶段通过 `PSeq` 并行调用，且嵌套递归仍保留自己的 `visited` 集合。

所有跨请求缓存都保持有界；`topLevelExpansions` 只在单次 refresh 生命周期内存在。所有列表/规则数组保持原顺序；没有新增公开命令、配置项或协议字段。

## Alternatives considered

- 整体 Rust 重写：否决。当前收益主要来自消除重复扫描和临时分配，先用局部 F# 改动验证收益，避免引入双栈维护、缓存格式和语义 parity 风险。
- 将 `InfoService` 的 `==` 直接改成大小写不敏感索引但不核对比较语义：否决。仓库的 `==` 是自定义 `OrdinalIgnoreCase`，必须保持同一匹配集合，不能用引用相等或默认 ordinal 比较。
- 全局缓存所有 `EntitySet` 或 workspace 列表：暂缓。快照与资源纪元、懒求值状态耦合，先用范围更小的 per-manager/per-epoch 缓存验证。
- 为所有校验错误引入累加器以消除 `@`：暂缓。会触及所有校验组合器，当前错误规模下收益不确定，风险高于本次局部优化。

## Consequences

- 全量/保存校验减少了 per-clause 的 typedef 过滤与规则查找；补全/hover 减少了逐行字符数组和 Regex 构造；冷启动减少了重复目录枚举；脚本快照对普通文件不再复制整张 Map。
- `InfoService` 的索引必须与自定义字符串 `==` 的大小写不敏感语义保持一致；后续若修改字符串比较契约，需要同步修改该索引。
- 全局脚本变量缓存以资源纪元为正确性边界；资源更新后旧条目最多保留到缓存被清理或超过 8 项，不会被错误复用。
- 新增测试覆盖 `countBraces` 的原始字符语义，以及全局变量缓存的编辑、删除、重载、双 manager 同 epoch 隔离；现有 344 项 CWTools 测试通过。
- C# 本地化解析测试的字符串断言已修正，完整 `cwtools.slnx` 构建恢复为 0 错误。
- per-file 索引额外保存三张按文件分组的 Map；节点仍引用同一批 Node，刷新时只处理变更文件，但初始快照会多一层索引结构。
- expanded scripted-data 的优化只复用/减少临时结构，不改变节点顺序、参数替换或 scope materialization 语义；完整基准耗时和分配均明显下降，峰值工作集基本持平。
- top-level 展开缓存的键包含 effect 名、规范化参数和完整 `ScopeContext` 字段；嵌套调用不写入该缓存，避免把带 `visited` 的结果错误复用。

## Verification

- `dotnet build CWTools/CWTools.fsproj -c Release`：通过，0 警告/0 错误。
- `dotnet test CWToolsTests/CWToolsTests.fsproj -c Release --no-restore`：0 失败、344 通过、2 跳过（测试平台进程返回 1，但 Expecto 汇总为通过）。
- `dotnet build src/LSP/` 与 `dotnet build src/Main/`：通过，0 警告/0 错误。
- `npm run test:fsx`：37 个脚本全部通过，0 失败。
- `dotnet test CWToolsCSTests/CWToolsCSTests.csproj -c Release --no-build`：0 失败、13 通过、1 跳过。
- `dotnet build cwtools.slnx -c Release`：通过，0 错误。
- `git diff --check`：通过。

## Benchmark

环境：Windows、.NET 10 Release；真实 vanilla `D:/Steam/steamapps/common/Stellaris` + `E:/stellaris mod/mymod/Kuat Ancient Empire`，使用 `submodules/cwtools-stellaris-config/config`。每个版本跑两次取均值；性能 CLI 记录 `GC.GetTotalAllocatedBytes` 的测量区间差和 `Process.PeakWorkingSet64`。

| 指标 | 基线 `621f0d92` | 上一版 | 本轮 |
| --- | ---: | ---: | ---: |
| 完整跑测耗时 | 269152.5 ms | 266397.5 ms | 187519.5 ms |
| 分配字节 | 662,217,914,820 | 652,549,569,424 | 511,554,838,760 |
| 峰值工作集 | 17,161,660,416 | 17,152,030,720 | 17,123,987,456 |
| 诊断错误数 | 21,852 | 21,852 | 21,852 |

每个版本两次跑测取均值，均加载/校验 5530 个文件，错误数完全一致。相对基线：耗时 **-30.33%**、分配 **-22.75%**、峰值 **-0.22%**；相对上一版：耗时 **-29.61%**、分配 **-21.61%**、峰值 **-0.16%**。本轮单次 `collectExpandedScriptedData` 从约 34–38s 降到约 9.3–9.7s，收益主要来自 top-level scripted-effect 展开复用；完整跑测仍由规则刷新和全量校验主导。
