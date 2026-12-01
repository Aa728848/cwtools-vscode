# Agent Note: 项目知识仅对显式初始化的受支持项目自动刷新

Status: implemented

## Problem

内置 Agent 移除后，扩展仍在 `onStartupFinished` 激活，并在语言服务发出 `cwtools/serverReady` 后无条件调用 `resumeStaleProjectKnowledgeRefreshes`。共享 `initializeProjectWithHost` 只排除了 `cwt-only`，没有检查宿主的 `projectSupported`，因此未被识别的普通工作区也会创建 `.cwtools/project/profile.json`、知识清单，并在根目录写入 `CWTOOLS.md`。即使项目被识别为 Paradox Mod，只要用户没有使用 CWTools 知识库，启动和保存也会把 `.cwtools` 当作默认可写产物。这与[首个任务自动初始化](../feature/2026-10-13-auto-init-project-knowledge-on-first-task.md)中“激活期自动初始化应被否决”的既有结论冲突，是内置 Agent 移除后遗留的自动引导路径。

## Decision

- 共享 `initializeProjectWithHost` 在单飞与文件写入之前检查项目关系：`projectSupported === false` 或 `projectKind` 为 `unsupported` / `ambiguous` 时返回 `project_unsupported`，不读取 workspace profile、不等待 LSP、不创建 `.cwtools` 或 `CWTOOLS.md`。
- 自动刷新改为项目级显式启用：`client/extension/projectKnowledgePolicy.ts` 只在宿主受支持且 `.cwtools/project/profile.json` 已存在时返回 true。启动、保存文件、配置变更与 `serverReady` resume 都经过该策略，不再自动 bootstrap。
- Extension Host 对未识别项目提前短路：不注册项目知识 watcher，直接返回，避免无意义的文件事件哈希与调度。显式调用 `initialize_project` 创建 profile 后，同一会话的后续文件事件即可进入增量刷新。
- 已识别的 `mod` / `vanilla` 项目在显式初始化后保持自动刷新；`cwt-only` 继续返回 `tool_not_available_in_cwt_only`；显式 `force-start` 宿主仍按显式选择处理。

## Alternatives considered

- **只按 `projectSupported` 判断**：否决。已识别但并不使用 CWTools 的 Paradox Mod 仍会被写入；用户反馈的“无关 Paradox 项目”正是这一类。
- **增加默认关闭的全局自动初始化设置**：否决。已初始化项目仍需要自动刷新；新增全局开关会把项目关系判断转嫁给用户，且无法表达“这个项目已经显式启用”。
- **只在扩展 watcher 拦截**：否决。MCP/DSH 仍可直接调用共享 `initialize_project`，在未识别工作区写文件。门禁必须同时位于共享入口与扩展自动路径。
- **要求存在 `descriptor.mod` 才初始化**：否决。原版安装目录与合法的内容目录项目没有该文件，会误伤受支持项目。
- **自动清理已生成的文件**：否决。目录可能包含用户维护的 `CWTOOLS.md` 或知识数据，不能递归删除；本次只阻止新的自动写入。

## Consequences

- 未识别、普通源码目录或检测歧义的工作区不会再因启动、保存文件或直接调用 `initialize_project` 而生成项目知识文件。
- 已识别但尚未显式初始化的项目也不再因启动或保存而生成 `.cwtools`；首次调用 `initialize_project` 后恢复自动增量刷新。
- 回归测试覆盖 `cwtools-shared/src/test/projectInit.contract.test.ts` 的未识别宿主拒绝，以及 `client/test/unit/projectKnowledgePolicy.test.ts` 的未初始化/已初始化/未识别三种自动刷新判定。
