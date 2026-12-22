# Agent Note: v3.7.0 发布后全项目文档同步审计

Status: implemented

## Problem

`v3.7.0`（Batch 1–12 性能优化、CWB/CWV v3、128-bit `Position.range`、零裁剪精简与打包修复）及 `cwtools-mcp v0.6.3` / `dsh-cwtools v0.4.1` 发布后，对根仓与子模块全部文档执行死路径、断链与语义漂移扫描，发现多处过时事实：

- **死路径与已删除模块引用**：`client/extension/messages.ts`（`AGENTS.md`、`CONTRIBUTING.md`）、`client/extension/ai/workspaceSandbox.ts`（`ARCHITECTURE.md`）、`ReadTracker`（`AGENTS.md`、`CONTRIBUTING.md`）、`tools/perf/ai-context-baseline.mjs` 与 `npm run baseline:ai-context`（`tools/perf/README-lsp.md`）、`chat` / `detached Agent Manager` Webview 视图（`ARCHITECTURE.md`）。
- **双语不一致与笔误**：`README.md` 英文仍残留已移除的 Built-in AI 助手条目；`docs/marketplace-readme.md` 英文首段存在残留标点 `,.`，中文首段残留“与可选 AI 工作区”；`README.md` 中文存在语病“回合并由”。
- **新架构与打包/测试契约缺失**：CWB/CWV v3 8 字节头与 `currentCacheFormatVersion`、128-bit/16B `Position.range`（`maxLine`/`maxColumn`/`maxFileIndex` 禁止 `[<Literal>]`）、`.NET 10` `StringComparer.Ordinal` pickler、`FastCKParser`、无锁分块/1024 分片锁 `StringResourceManager`、Rollup CSS 拼接契约（`mapPreviewCommon.css` / `graphPreviewCommon.css`）、8-worker `test:fsx`、零依赖属性测试、`vscode-test` 启动预打包 `release/bin/server/<rid>/CWTools Server`、`CWToolsTests.exe` 不可替代 `dotnet test`、`submodules/dsh-cwtool/`、`rules:stellaris:gui` / `stale-fields` 以及全新检出应运行 `npm run build -w cwtools-node`。
- **子模块文档漂移**：`dsh-cwtool/README.md` 硬编码旧依赖版本（英文 `0.6.0`/`0.4.0`、中文 `0.3.0`/`0.2.0`）；`dsh-cwtool/CONTRIBUTING.md` 残留过期单次 PR 证据快照；`cwtools-mcp/README.md` 描述了不存在的 `v*` 自动 GitHub Release workflow；`packages/cwtools-mcp/README.md` 仍指引从 `globalStorage/mcp/cwtools-mcp.cjs` 启动（`mcpBridgeServer.ts` 仅发布 `bridge-manifest.json`）。

## Decision

- 遵循 `one home per fact` 与单源双语规范（不创建 `_EN`/`_ZH` 副本、不在文档中重复维护版本号），按分层同步更新：
  - 产品与安装：`README.md`、`docs/marketplace-readme.md`（并由 `npm run build:docs` 重新生成 `release/README.md`）。
  - 运行时边界与不变量：`ARCHITECTURE.md`、`docs/cwtools-core-handoff.md`。
  - 贡献、验证与打包：`CONTRIBUTING.md`、`tools/perf/README-lsp.md`、`.agents/workflows/package.md`、`.agents/skills/release-extension/SKILL.md`。
  - AI 规则：`AGENTS.md` 保留常驻红线与按需入口；原 `Optimization, Simplification, And Invariants` 章节迁至按需文档 `docs/optimization-and-invariants.md`（基线+剖析先行、零漂移小步等价优化、F#/C# 热路径纪律、零功能裁剪精简与产物验收、显式不变量与零依赖属性测试）。npm 发布前清理旧 `dist/` 及下游预检归入 `CONTRIBUTING.md` 的仓库边界与子模块约定，`CWToolsTests` 勿直跑 `.exe` 归入其验证矩阵。
  - 子模块文档：`submodules/cwtools-mcp/README.md`、`submodules/cwtools-mcp/packages/cwtools-mcp/README.md`（CLI 参数经 `src/config.ts` 核实为 `--bridge-manifest`）、`submodules/dsh-cwtool/README.md`（改为指向 `package.json` 锁定版本避免再次漂移）、`submodules/dsh-cwtool/CONTRIBUTING.md`。
- 不改动 `docs/better_stellaris/`、`docs/stellaris-engine-performance-scan.md`（Stellaris 4.6 引擎反编译参考）、`tools/rules-sync/README.md`、`tools/engine-cost/README.md`、`docs/cwt-rule-config.md` 与 `docs/diagnostic-codes.md`（扫描确认无过时引用）。

## Alternatives considered

- **在 `dsh-cwtool/README.md` 直接把版本号硬编码改成 `0.8.0` / `0.4.3`**：否决。每次发版都会再次漂移（此前已出现中英文差 3 个版本的现象），改为引用 `package.json` 中的精确依赖声明。
- **把 `cwtools-vscode` 的详细基准表格复制进 `README.md` / `ARCHITECTURE.md`**：否决。遵循 `one home per fact`，详细基准与批次证据保留在 `release/CHANGELOG.md` 与 `2026-12-07-moonshot-perf-simplify-pbt-invariants.md`，架构文档仅记录持久不变量并跨层链接。

## Consequences

- 根仓、子模块文档与当前 `v3.7.0` / `cwtools-mcp@0.6.3` / `dsh-cwtools@0.4.1` 实现一致，根仓与 `dsh-cwtool` 自动化路径/断链检查均为 0 问题。
- 若后续提交推送，需按子模块先行原则分别在 `submodules/cwtools-mcp` 与 `submodules/dsh-cwtool` 内提交，再在根仓提交文档改动与子模块指针更新。

## Verification

- `npm run build:docs`（通过，验证 5 份单源双语文档结构并重新生成 `release/README.md`）。
- `npm run check:release -- --skip-compile --skip-test`（通过）。
- Python 相对链接与代码路径全量扫描（根仓 `0 issue`、`dsh-cwtool` `0 issue`、`cwtools-mcp` 仅 4 处包内相对/按需构建路径）。
- 三仓 `git diff --check`（均 `exit 0`）。
