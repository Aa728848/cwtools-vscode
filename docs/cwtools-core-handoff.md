# `submodules/cwtools` 维护速查与遗留观察

`submodules/cwtools` 是本仓库的 Git 子模块，同时也是可脱离父仓库独立构建、测试与运行 CLI 的 F# 核心库仓库（拥有独立 `cwtools.slnx`、CI 与冻结测试夹具）。父仓库仅通过 `src/Main/Main.fsproj`（库引用）与 `tools/rules-sync/stellaris-rules-sync.js`（`CWToolsCLI` 调用）单向消费它。模块边界、运行管线、独立运行方式与不变量见 [子模块 ARCHITECTURE](../submodules/cwtools/ARCHITECTURE.md)，agent 规则见 [子模块 AGENTS](../submodules/cwtools/AGENTS.md)。

> **跨仓库边界**：先在 `submodules/cwtools` 内提交并推送，再在父仓库更新子模块指针；严禁将库改动与 `cwtools-stellaris-config` 规则数据混在同一提交中。

## 入口与 CLI 调用规则

| 用途 | 入口 |
| --- | --- |
| 作为 F# 库 | `CWTools.fsproj`（`STLGame(settings)`，游戏初始化收敛在 `CWTools/Game/BaseGame.fs`，参考 `src/Main/GameLoader.fs`） |
| 作为 CLI | `CWToolsCLI.fsproj`（子命令：`validate`、`list`、`parse`、`format`、`shader-abi-inventory`、`serialize`） |

使用 `CWToolsCLI` 时的硬性约束：
1. **全局参数必须放在子命令之前**（Argu `[<Inherit>]` + `[<Last>]` 约束）：
   ```powershell
   cwtools --game stl format path/to/file.txt   # 正确
   cwtools format path/to/file.txt --game stl   # 错误：missing argument '--game'
   ```
   `--game` 对所有子命令必选（包括 `parse` / `format`）；`validate` 与 `parse` 出错时退出码为 `1`。
2. **`--directory` 必须直接指向游戏/Mod 根目录**（直接含 `common`/`localisation`/`events` 等目录的层级）；指向其父目录会静默返回空结果。
3. **`serialize` 的缓存类型为位置参数**：`serialize [--outputcachefile <f>] <full|metadata>`（无 `--outputcachetype` 标志）。
4. **`list files` → `serialize metadata` 两步协议（刻意设计）**：
   - 第一步：`cwtools --game stl --directory <dir> list files` 将相对路径清单写入当前工作目录（CWD）的 `cwtools-files.csv`。
   - 第二步：`cwtools --game stl --directory <dir> serialize metadata` 从 `<dir>/cwtools-files.csv` 读回并并入 `CachedRuleMetadata.files`，使校验器无需磁盘 `stat` 即可验证原版文件路径字段。两步的 CWD 与 `--directory` 必须指向同一目录。

## 核心运行时不变量速查

- **快路径解析器（`CKParser.fs`）**：`tryParseStringFast` 为零回溯线性递归下降解析器，遇到畸形语法、前导零特殊格式、顶层裸 `<`/`>` 或引号内 `\r` 时自动回退 `parseStringFParsec`，保证 AST、`range` 与错误消息一致。
- **字符串驻留（`Utilities.fs`）**：`StringResourceManager` 使用 `[<NonSerialized>]` 无锁分块读数组（`[<OnDeserialized>]` 重建）、1024 分片写锁与 `.NET 10` `GetAlternateLookup<ReadOnlySpan<char>>()`；所有热路径使用 `StringComparer.Ordinal` / `StringComparison.Ordinal`。
- **128-bit `Position.range`（`Position.fs`）**：严格保持 **16 字节**（`Unsafe.SizeOf<range>() = 16`），零跨字布局（`codeLo`: `StartLine` 22b / `StartColumn` 21b / `EndColumn` 21b；`codeHi`: `FileIndex` 31b / `Height` 22b / `reserved` 10b / `IsSynthetic` 1b），全字段饱和截断，`Equals`/`GetHashCode` 比较完整 `(codeLo, codeHi)`。`maxLine`/`maxColumn`/`maxFileIndex` 不可标注 `[<Literal>]`（以免在 `open Position` 的 `Program.fs` 中触发 `FS3190`）。
- **CWB / CWV v3 缓存（`Serializer.fs`）**：`currentCacheFormatVersion = 3`，写入 8 字节显式魔数与版本头（`"CWB\0"` / `"CWV\0"` + uint32 LE `3u`），旧版无头或错版缓存抛 `InvalidDataException` 并由父仓 `src/Main/Serialize.fs` 自动清理 `.meta.json` 重建；`mkConcurrentDictionaryPickler` 反序列化 `<string, StringTokens>` 必须传入 `StringComparer.Ordinal`。

## 验证门禁

```bash
cd submodules/cwtools
dotnet build cwtools.slnx -m:1
dotnet test CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo
dotnet test CWToolsCSTests/CWToolsCSTests.csproj -c Release -m:1 --nologo
cd ../.. && dotnet build src/Main/
```

- `dotnet test` 即使测试摘要显示 `0 failed`，仍可能因 Expecto `[E]` 级日志计数返回退出码 `1`；判断成败以摘要行为准。**不要用直接运行 `CWToolsTests.exe` 替代 `dotnet test`**（实测存在失败项时直跑进程仍可能返回 `0`）。
- 避免对共享产物的多个项目并发执行 `dotnet build`，优先加 `-m:1` 串行以防 `MSB4166` 子节点退出。
- `CWToolsTests/BugPropertyTests.fs` 包含零依赖确定性属性测试套件（覆盖解析等价、不变量、CWB v3 与 `range` 边界）。
- 如需针对活跃规则目录而非冻结夹具运行测试，设置环境变量 `CWTEST_STELLARIS_CONFIG=<path/to/cwtools-stellaris-config>`（包含 `config/` 的检出根目录）。

## 现存遗留观察（非阻塞，供后续专项处理）

- **退出码与测试摘要不一致**：Expecto 错误级日志会导致全通过时退出码仍为 `1`，需在测试宿主或 `submodules/cwtools/build/Program.fs` 统一收敛。
- **NuGet 打包链待整修**：`build.cmd PackTools` 受 `CheckFormat`（约 90 个 `.fs` 文件 fantomas 格式漂移）和非 SemVer 兜底版本号 `LocalBuild` 阻塞，且存在 `NU5125`/`NU5048` 弃用警告；`cwtoolscli.nuspec` 目前未被 `fsproj`/FAKE 消费。
- **CLI 缺少独立进程回归宿**：`CWToolsTests` 尚未直接起子进程覆盖 `CWToolsCLI` 的参数与退出码契约。
- **细节收敛候选**：`ErrorGame.recompute()` 目前无调用点（因属公开成员保留）；`format` 子命令的 `TryGetResult <@ File @>` 依赖声明顺序，后续可显式限定为 `<@ FormatArgs.File @>`；2 个 Shader 基线测试在缺少对应原版数据时会自动跳过。

历史修复记录见 `.agents/notes/implemented/` 中 `2026-10-07-cwtools-*` 系列 Agent Notes。
