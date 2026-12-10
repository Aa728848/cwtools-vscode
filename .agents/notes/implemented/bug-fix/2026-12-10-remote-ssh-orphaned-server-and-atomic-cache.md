# Agent Note: Remote-SSH 残留语言服务与并发缓存写入

Status: implemented

## Problem

Remote-SSH 断开后，远端扩展宿主可能被直接终止而不是走 `deactivate`。语言服务以 stdin/stdout 管道连接客户端，原来的读取线程在 EOF 或管道异常时只向主队列加入 `Quit`；主线程如果正在同步执行整库校验或生成原版缓存，就无法及时消费这个退出信号，进程会继续占用 CPU、内存并持有工作区状态。重连后新旧两个服务实例同时存在时，旧实例还会继续校验，表现为卡在加载状态、频繁 GC 和 `server not responding`。

同时，原版缓存通过 `File.WriteAllBytes` 直接覆盖目标文件。另一个服务实例或读取端在覆盖过程中可能看到截断的 `.cwb`，缓存反序列化失败后没有完整的原版类型索引，打开事件或殖民地自动化文件时会成片报出作用域/类型错误。

## Decision

- `src/LSP/LanguageServer.fs`：读取线程的 `finally` 仍然先投递 `Quit` 让正常路径优雅排空；随后启动一个 2 秒的看门狗线程，主队列仍未退出时调用 `Environment.Exit(0)`。传输已经关闭时已没有客户端需要响应，因此不能让退出信号排在一个可能长时间阻塞的同步校验任务之后。
- `submodules/cwtools/CWTools/Serialization/CompressionOptions.fs`：新增 `writeAllBytesAtomically`，在目标同目录创建唯一临时文件，写入并刷新后通过 `File.Move(..., true)` 原子替换；失败时清理临时文件。缓存正文的 `compressAndWriteToFile` 统一走该入口。
- `src/Main/Program.fs`：缓存元数据也走同一原子写入入口，避免正文与元数据在进程中断时出现半份状态。
- `src/Main/GameLoader.fs` 增加 `isCorruptCacheException`，识别 `InvalidDataException`、`EndOfStreamException`、序列化异常以及 FsPickler 包装的同类异常；`src/Main/Program.fs` 的游戏加载对这类失败强制重建一次缓存后重试，权限错误等普通 I/O 失败仍按原路径报告。
- 回归保护：`LanguageServer.Terminal.Tests.fsx` 增加传输关闭看门狗的源码护栏；`CWToolsTests/BugPropertyTests.fs` 增加缓存原子替换和临时文件清理测试；`GameLoader.RulesFallback.Tests.fsx` 增加损坏缓存分类测试。

## Alternatives considered

- **只把 `Quit` 改成直接 `Environment.Exit`**：能更快退出，但会跳过可正常排空的关闭路径；看门狗保留优雅关闭的窗口，同时给出硬上界，未采纳直接退出。
- **全局单实例锁或按进程名杀掉旧服务**：Remote-SSH 可能同时打开多个合法工作区，按名字杀进程会误伤其他窗口；锁应限定到具体缓存键，但这不能替代传输关闭后的退出保证，未采纳。
- **只在客户端重启时清理旧进程**：SSH 断线或扩展宿主被强杀时客户端代码根本不运行，无法覆盖真实场景，未采纳。
- **继续直接写缓存**：单实例正常运行时无影响，但无法保证另一个读者永远看到完整文件；原子替换成本很低，直接采用。

## Consequences

- 传输关闭后，即使主线程仍在长校验中，服务端也会在最多 2 秒内退出；正常关闭仍由 `Quit` 先排空。
- 并发读者只能看到旧的完整缓存或新的完整缓存，不会读到覆盖中的半份文件；旧版本遗留的已损坏缓存会在首次加载失败后自动重建一次。
- 多个合法工作区仍可各自运行服务实例；本次没有引入全局单实例限制。
- 本次不改 CWT 规则、作用域推断或诊断过滤。截图中的具体规则误报若在干净重启后仍存在，需要以对应 Mod 文件和日志单独定位。

## Verification

- `dotnet build src/LSP/ --nologo -m:1 && dotnet build src/Main/ --nologo -m:1`：0 warnings / 0 errors。
- `npm run test:fsx`：38/38 通过，包含真实截断 CWB 的异常分类、恢复只重建一次且重试一次、重试失败直接抛出的契约测试。
- `dotnet test submodules/cwtools/CWToolsTests/CWToolsTests.fsproj -c Release -m:1 --nologo`：384 通过、0 失败、2 跳过。
- 直接以 `--stdio` 启动服务并立即关闭 stdin：进程正常以 0 退出。
- 模拟客户端异常终止（父 Node 进程直接退出、不发送 shutdown）：3 秒后检查旧服务端 PID 已消失。
