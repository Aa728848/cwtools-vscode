# Agent Note: AGENTS.md 渐进式披露与按任务路由

Status: implemented

## Problem

根 `AGENTS.md` 有 68 行、约 1,225 词，把每次任务都需要的安全与提交底线，和只在优化、Webview、MCP、F#/Shader、双语发布等任务中才需要的细则放在同一份常驻上下文里。相同规则又在 `CONTRIBUTING.md`、`ARCHITECTURE.md` 与 Agent Notes 中维护多份摘要，既稀释当前任务信息，也增加漂移风险。

但根规则同时是若干唯一约束的家：性能基线、零漂移批处理、F#/C# 热路径纪律、零删功能简化、显式不变量与属性测试；独立 npm 包发布前的 `dist/` 清理、下游预检与依赖顺序；新增语义能力须先注册只读 `cwtools.ai.*` 命令；以及 `Position` 字段触发 FS3190 等禁例。因此不能直接删长句。

## Decision

按“常驻底线 + 带触发条件的入口 + 单一权威归属”重构，不改运行时代码：

- 根 `AGENTS.md` 缩为常驻底线与任务路由表（当前 28 行），只保留项目定位、通用安全/本地化/版本/子模块/验证底线与按需入口；“优化、精简或加固”等条件任务打开专项文档，`submodules/cwtools/` 的核心库与 CLI 任务直接路由到子模块的 `AGENTS.md` 与 `ARCHITECTURE.md`。
- 复用 `CONTRIBUTING.md` 作为通用开发、验证、发布与编码约定的双语法典：补入诊断/UI/Webview/发布说明的中英同步、单源文档禁建 `_EN`/`_ZH` 副本及 `build:docs` 触发条件、注释与 changelog 精炼、`pathScope.ts` 与 MCP/Node 策略分层、MCP 白名单与只读 `readCmd` 注册顺序、F# 扫描/缓存约束、npm 发布前置条件与依赖顺序，以及验证矩阵中扩大 TS 验证、Stellaris 游戏模型数据前提与无法运行检查须显式报告。
- 复用 `ARCHITECTURE.md` 双语版承载长期运行时不变量：补充 `pathScope` 纯原语与读取策略边界、`Position.maxLine`/`maxColumn`/`maxFileIndex` 禁止 `[<Literal>]`（FS3190）、Stellaris 增量刷新横跨两仓时分别提交并用全量刷新对照，以及 MCP 拒绝非白名单写入。
- 新增 `docs/optimization-and-invariants.md`，完整承接原先没有其他权威归属的五项纪律；历史基准、批次依据与放弃方案仍归 2026-12-07 的 Owning Note，现行强制要求不再只藏在历史笔记里。
- 更新 `.agents/notes/README.md` 的信息归属说明，并原地刷新受影响实现笔记中的过时指针与事实陈述（2026-09-11 的子模块纪律位置、2026-12-08 的根规则章节位置）。

## Alternatives considered

- **只把根文件压短，顺手删除重复段落**：否决。重复摘要虽可删，但性能纪律、npm 发布顺序、`readCmd` 入口与 FS3190 等独有约束会被一并删除，属于规则丢失而非整理。
- **把所有细则并入一个 `docs/agent-everything.md`**：否决。其内容会与已有的贡献指南、架构文档和 Agent Notes 再次重复，仍需维护两个事实来源；按主题复用现有权威更符合 One Home Per Fact。
- **把优化纪律继续留在根文件，其他内容只链接**：否决。优化、精简与加固是按任务出现的活动，普通文案、规则或测试修复不需要常驻这些热路径细节。
- **把强制要求只写进历史 Agent Note 或可选 Skill**：否决。历史笔记用于解释 Why 与放弃方案，Skill 也不保证在普通修复中被加载；仍在生效的约束需要按触发的常驻规范承载。

## Consequences

- 根规则常驻体积大幅下降，同时每个原约束仍有可触发、可定位的权威归属；普通任务只读贡献指南和按需专项，性能或安全敏感任务再加载更深的架构/优化细则。
- 维护规则时须先判断适用范围：每次任务都成立的红线才放回根 `AGENTS.md`；跨领域贡献约定更新 `CONTRIBUTING.md` 中英两版，长期运行时不变量更新 `ARCHITECTURE.md` 中英两版，条件性工程流程更新对应专项。新增触发入口时同时检查链接与锚点。
- 本次仅调整文档与笔记，没有修改源码、生成产物、子模块指针或外部发布状态。
