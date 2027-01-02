# Agent Note: cwtools 独立 CI 的 Shader 规则夹具与子模块文档路由

Status: implemented

## Problem

`Aa728848/cwtools` 的 CI 运行 `52882621243`（提交 `c3501418`）在 `DotNet:test` 失败。根本原因不是 Shader 语义回归，而是 `CWToolsTests/ShaderFrontendTests.fs` 的静态构造函数直接读取兄弟目录 `../cwtools-stellaris-config/config/shader/state_constraints.cwt`；`cwtools` 仓库自己的 CI 只检出本仓库，没有这个兄弟 checkout，于是测试在加载任何用例前就抛出 `DirectoryNotFoundException`。这同时说明该子模块虽然有独立解决方案与 CI，测试却仍隐含依赖父仓库的 recursive submodule 布局，无法从干净检出独立验证。

## Decision

1. `CWToolsTests/testfiles/stellarisconfig/config/shader/state_constraints.cwt` 纳入冻结离线基线，内容与 `cwtools-stellaris-config` 当前 schema 一致。
2. `ShaderFrontendTests` 改用 `TestHelpers.stellarisConfigRoot.Value` 解析 `config/shader/state_constraints.cwt`，因此默认读取随 `testfiles/**` 复制到测试输出的冻结副本；设置 `CWTEST_STELLARIS_CONFIG` 为包含 `config/` 的规则检出根目录时可切到活规则。`ShaderFrontendTests` 不再使用 `__SOURCE_DIRECTORY__` 下的父仓库相对路径。
3. 明确 `cwtools` 的独立地位：新增子模块 `AGENTS.md` 与双语 `ARCHITECTURE.md`，记录工程组成、解析/处理/规则/游戏模型/校验管线、Shader 与序列化边界、独立运行方式及不变量；根 `AGENTS.md` 增加指向该子模块文档的按任务路由，父仓库 `docs/cwtools-core-handoff.md` 链接子模块架构并修正环境变量说明（值应为规则检出根目录，而非其 `config/` 子目录）。

## Alternatives considered

- **在 cwtools CI 中额外 checkout `cwtools-stellaris-config` 兄弟仓库**：否决。测试仍依赖特定目录布局与跨仓库版本匹配，仓库本身不能干净独立验证，且会把规则数据的提交节奏耦合进库 CI。
- **缺少 schema 时跳过 Shader 测试**：否决。CI 会静默丢失语义覆盖；此前正是因为测试直接崩溃才暴露了问题，跳过只会把“依赖缺失”伪装成绿色。
- **把 schema 内联成 F# 字符串或手写约束表**：否决。Shader 字段与枚举的单源是 `.cwt` 数据，复制进 F# 会制造第二份事实。冻结副本是测试基线，不是运行时规则源。
- **只修测试、不补子模块文档**：否决。`cwtools` 已可脱离父仓库构建和运行 CLI，却没有面向 agent 的边界说明；把边界只留在父仓库会让子模块内的修改失去权威入口。

## Consequences

- 从仅含 `cwtools` 仓库的干净检出运行 `dotnet test CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo` 即可完成全量测试；实测 419 通过、2 跳过（缺少原版数据的基线用例按设计跳过）、0 失败。
- Shader schema 更新后需同步刷新冻结副本，或设置 `CWTEST_STELLARIS_CONFIG` 对活规则运行测试；漂移由测试基线负责发现。
- 独立运行已实测：`CWToolsCLI` 的 `parse` 与带 `--rulespath` 的 `validate errors` 均可在不启动 VS Code、扩展服务端或 DSH 的条件下执行。
- Agent Note 的分类规则与 `cwtools` 独立运行事实现在分别有明确入口：父仓库按任务路由到子模块 `AGENTS.md` 与 `ARCHITECTURE.md`。
