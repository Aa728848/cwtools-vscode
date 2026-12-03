# Agent Note: VS Code Remote-SSH 工作区主机支持

Status: implemented

## Problem

用户希望在 VS Code Remote-SSH 中开发 CWTools 工作区。扩展的服务端二进制本身已随 VSIX 打包 Windows/macOS/Linux x64 版本，但远程运行缺少三件事：清单没有显式声明工作区扩展；安装健康检查不区分本地与远程主机，也不提示“游戏数据必须位于远端”；Linux ARM64 启动逻辑会在缺少原生服务端时回退到无法执行的 x64 程序。

本次把“工作区与游戏数据都在远端主机”作为首个支持范围。Remote-SSH 的扩展主机无法读取用户本机桌面的游戏目录，跨机器读取需要额外的本地伴随进程或文件桥接，不在本次范围内。

## Decision

- `release/package.json` 显式声明 `"extensionKind": ["workspace"]`。Remote-SSH 因此在远端启动扩展与语言服务端，而不是在本地 UI 端启动。
- 新增 `client/extension/remoteHost.ts`，集中维护平台/架构到服务端目录的映射，并生成远程主机兼容性事实。该模块不依赖 `vscode` 或 `fs`，便于单元测试。
- 服务端选择改为复用同一映射：Windows/macOS ARM64 保留 x64 兼容回退；Linux ARM64 只认 `linux-arm64`，不再静默启动 `linux-x64`。缺少对应目录时由安装健康检查明确报告。
- 安装健康面板新增远程主机检查：显示远程会话、主机平台/架构和服务端目录；对 Linux ARM64 等未打包架构、以及把 Windows 盘符/UNC 路径配置到非 Windows 远端的情况给出可操作提示。
- 语言客户端启动前复用同一评估：远端架构不受支持或服务端文件缺失时显示本地化错误并停止启动，避免先抛出底层 spawn 失败。
- `README.md` 增补 Remote-SSH 安装、远端游戏路径和 Steam 上传前提的双语说明；`ARCHITECTURE.md` 明确远程扩展主机的文件系统边界。

## Alternatives considered

- **自动读取本地桌面游戏目录**：Remote-SSH 扩展主机没有访问本地桌面的文件系统通道，必须新增本地伴随扩展或桥接协议，复杂度和安全边界远超首个版本，未采纳。
- **同时打包 Linux ARM64 / macOS ARM64 服务端**：能扩大覆盖，但会显著增大通用 VSIX；`steamworks.js` 也没有 Linux ARM64 原生库，Workshop 上传仍不可用。当前先明确能力边界，等真实需求出现再独立评估。
- **只写 README**：无法阻止 Linux ARM64 误用 x64 服务端，也无法在用户配置了本机 Windows 游戏路径时给出诊断，覆盖不足。
- **新增独立的“远程诊断”命令**：现有安装配置/健康面板已经承担首次运行检查，新增命令会形成第二套入口，未采纳。

## Consequences

- Remote-SSH 的 Linux x64 主机可直接使用打包服务端；前提是游戏数据在该主机上可读，或工作区属于不需要游戏安装的 CWT-only 模式。
- Linux ARM64、其他未打包架构会在健康面板显示“需要配置”，并说明需使用 x64 主机或自行构建服务端；不会再尝试 x64 ELF。
- Windows/macOS ARM64 的 x64 回退仍依赖系统模拟能力；面板会标注这是兼容回退。
- Steam 创意工坊上传要求远端主机运行并登录 Steam 客户端；没有远端 Steam 时其他语言功能不受影响。
- 后续若新增 `linux-arm64` 构建，只需让打包产物包含该目录；映射、健康检查与测试已经预留该分支。
