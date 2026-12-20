# Agent Note: 将 Stellaris Blender 资产流水线接入为独立子模块

Status: implemented

## Problem

Stellaris 资产的贴图打包、材质重建、原生导出和暂存验收已经形成独立工具，但它与 `cwtools-vscode` 的预览实现存在真实复用关系：`pdxflow` 无界面调用 webview 的 `parsePdxMesh`/`parsePdxAnim`，而不是复制一份二进制解析器。原先把仓库放在父项目同级目录，导致本地路径约定脆弱，父项目也无法固定经过验收的工具版本。

## Decision

- 建立公开子仓库 `Aa728848/stellaris-blender-pipeline`；其 `main` 保留 Axis-qc 基线与独立提交历史，GPL 许可和上游来源随仓库保存。
- 将仓库移动到 `submodules/stellaris-blender-pipeline/`，以 Git gitlink 固定到父仓库；`.gitmodules` 像既有四个子模块一样指向该 GitHub 仓库，元数据由父仓库 `.git/modules/` 管理。
- 子模块默认从自身相对位置找到父仓库，再加载 `client/webview/pdxMeshParser.ts`；仍可用 `PDXFLOW_CWTOOLS_ROOT` 或 `--cwtools-root` 显式指定。
- 父项目仅在 `AGENTS.md`、`CONTRIBUTING.md`、`ARCHITECTURE.md` 和本 Note 记录归属、验证入口与复用边界；扩展代码、webview bundle、VSIX 与 npm 发布均不导入或打包它。
- 子仓库的 `artifacts/` 继续被忽略，保留在本机的 Xyston 预览、重建、CWTools 报告与暂存 zip 不进入父仓库指针或子仓库历史。

## Alternatives considered

- 把源码复制进父仓库普通目录：会丢失独立上游历史和发布节奏，也使 GPL Blender 插件与 TypeScript 主项目的构建边界混淆，否决。
- 发布成 npm 包供扩展运行时使用：工具需要 Python、Pillow/NumPy、ImageMagick 和 Blender，不是 npm 运行时可交付物，否决。
- 继续放在父目录同级并仅写文档链接：无法从父仓库克隆得到匹配版本，也不能审计复用关系，否决。
- 让主扩展直接依赖子模块运行：会扩大 VSIX 与运行时依赖且没有必要；当前仅有开发/验收工具的无界面复用，否决。

## Consequences

- 父仓库克隆加 `--recurse-submodules` 可以得到与父提交固定的 Blender 流水线版本；该子模块不参与 `npm run verify` 的 TypeScript/F# 主构建，需在自身目录单独运行 Python 与 Blender 验证。
- 父子修改必须分提交：先提交并推送子仓库，再更新父仓库 gitlink；移动后已用子仓库主机测试与实际 CWTools 解析命令复核相对路径复用。
- 子模块公开意味着本地文档中记录的绝对示例路径是环境提示，不应当作可移植配置；可移植入口是环境变量和 CLI 参数。

## 独立发布与版本边界

- 当前发布为 pdxflow 0.3.3：子仓库提交 `611649f` / annotated tag `v0.3.3`，见 [独立 GitHub Release](https://github.com/Aa728848/stellaris-blender-pipeline/releases/tag/v0.3.3)。该版本完成 `TODO.md` 遗留的四项粒子轴向复核：反编译 Stellaris 4.6 `BoxEmitter`/变化量采样链与 CWTools 粒子模拟交叉核对，盒发射器 `x/y/z` 映射到世界 `Z/Y/X`；力场 `position`/`direction` 从资产轴 `(z,y,-x)` 转世界并右手应用 `force.yaw`；自转 pitch 绕 Blender X、yaw 绕引擎 +Y 对应的 Blender +Z、roll 与基础 `rotation_speed` 为绕面片法线的面内角；标量/numpy 预览共用 `pdx_particles/coordinates.py`。原生模型导出复查确认仍由 `SPACE_MATRIX`/`swap_coord_space` 写 `(Gx,Gy,-Gz)`，没有独立粒子导出器。新增主机轴向回归后全套 33 tests passed，Blender 5.3.1 `tools/qualify.py` release 16/0、animation 56/0；证据为静态逆向、CWTools 参考与自动回归，未启动游戏做实机观感 A-B。此前 0.3.2 把主 Skill 改为直接面向执行模型的制作协议，删除重复的元层“AI 可以/不可以”表述，并将 `references/ai-authoring.md` 更名为 `references/authoring.md`、扩写为源码依据的制作与验收手册：材质需 `mat["shader"]` 与 Material Output 的 Base Color/Roughness/Normal 节点链；绑定从 `data.bones[0]` 首根递归、仅读第一个 Armature modifier、非零辅助组报错；权重上限4且仅超限时裁剪重归一化，四项以内须脚本自行归一化；动画按 active rig 整数闭帧采样、fps/通道变化阈值与多动画逐条验收；原生导出枚举全部 Empty，需忽略辅助节点并谨慎缩放 `tx`。同步报告字段/症状修复表、AGENTS 同步维护规则及护栏断言（27 tests passed）。仅 Skill/文档/版本变更，未改运行算法或重跑 Blender 基线。0.3.1 引入的 `docs/ai-workflow.md`、AI 在环职责及 0.3.0 的 `source probe/build`、受验证材质、已有 FBX rig/蒙皮/Action 传递、暂存与再导入/CWTools 验收继续有效。父仓库仅更新 gitlink 固定该提交；不把 Python/Blender/ImageMagick 流程塞入 `cwtools-mcp` npm 包或 VSIX，扩展继续负责交互预览，pdxflow 负责外部确定性生产/验收。
- 通道语义以本机 Stellaris 4.6.2 原文 HLSL 核对：PBR 高光 `G²×0.4`、`A` raw glossiness、`B` 金属重映射；strict 默认拒绝未验证 shader，keep 保留其原材质。真实原版 additive/portrait/多材质蒙皮夹具与 Xyston 通道保真证据保存在子仓库的流水线文档和变更日志；仍未做游戏内观感验收，也未对真实生成模型艺术质量作认证。
- 发布证据继续留在子仓库被忽略的本地目录；公开 Release 只指向可复现源码，不分发含第三方 mod 内容的验收 zip。