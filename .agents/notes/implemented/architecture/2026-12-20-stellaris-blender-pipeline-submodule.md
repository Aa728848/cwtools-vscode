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

- 当前发布为 pdxflow 0.3.0：子仓库提交 `071fb9f` / annotated tag `v0.3.0`，见 [独立 GitHub Release](https://github.com/Aa728848/stellaris-blender-pipeline/releases/tag/v0.3.0)。新增 `source probe/build`：普通 OBJ/FBX 与 raw 贴图经声明式配方处理为 PDX DDS、profile-aware 材质、声明式 locator、已有 FBX rig/蒙皮/Action 传递、原生导出、定义/暂存与再导入/CWTools 验收；不自动创建绑定，仍以合成为主证据、未做实机注册验收。双语首页采用居中标题、徽章和流程总览图；插件细节迁至独立中英文指南，流水线、源模型导入、注意事项、验收基线与更新日志统一页头与导航。根 `AGENTS.md` 已公开跟踪，固化通道、shader、生成候选、源导入、动画/蒙皮、验证矩阵、独立发布顺序及文档样式。AI Skill 按需加载安装、贴图/shader、模型/动画/定位器/蒙皮/源导入参考，明确检查与自动编辑的能力边界。父仓库仅更新 gitlink 固定该提交；不把 Python/Blender/ImageMagick 流程塞入 `cwtools-mcp` npm 包或 VSIX，扩展继续负责交互预览，pdxflow 负责外部确定性生产/验收。
- 通道语义以本机 Stellaris 4.6.2 原文 HLSL 核对：PBR 高光 `G²×0.4`、`A` raw glossiness、`B` 金属重映射；strict 默认拒绝未验证 shader，keep 保留其原材质。真实原版 additive/portrait/多材质蒙皮夹具与 Xyston 通道保真证据保存在子仓库的流水线文档和变更日志；仍未做游戏内观感验收，也未对真实生成模型艺术质量作认证。
- 发布证据继续留在子仓库被忽略的本地目录；公开 Release 只指向可复现源码，不分发含第三方 mod 内容的验收 zip。