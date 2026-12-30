---
name: stellaris-interface-editing
description: >-
  Stellaris Interface (.gui/.gfx) 核对、编辑与验收工作流。用于修改界面布局、控件位置和尺寸、margin、if_resolution/if_scaled_resolution、gridBoxType、OverlappingElementsBoxType、scrollbarType、按钮与效果引用、文本/本地化显示、sprite/九宫格、progressbar/pieChart，以及需要保留 custom_gui 或引擎绑定控件契约的 Mod 界面任务。
allowed-tools: query_interface_knowledge, query_workspace_index, get_pdx_block, find_asset_candidates, get_diagnostics, gui_draft, open_in_visual_editor, capture_gui_preview, read_file, edit_file, grep
capability-domain: paradox
---

# Stellaris Interface 编辑

目标是以 **Stellaris 4.6 源码语义、当前 Mod 项目、当前原版文件和实际预览证据** 为准修改 Interface，而不是把旧 Wiki 或工具的静态说明当成项目事实。

## 开始前

1. 确认目标文件是 .gui 还是 .gfx，以及是否存在同名 Mod 覆盖当前原版文件。
2. 确认目标是布局、视觉资源、按钮行为、custom_gui 契约还是仅排版调整。
3. 调用 query_interface_knowledge，并把 topic 和 elementType 设为目标控件；先看 engineGuidance、evidence、implementation 三个字段。
4. 该工具只提供版本化的引擎/实现参考，不提供当前项目事实。引擎绑定和运行时行为仍以当前项目、原版与游戏内验证为准。

## 证据顺序

优先使用以下顺序；发现冲突时不要合并猜测，必须报告冲突来源：

1. 当前项目自己的 .gui/.gfx、脚本、事件和本地化。
2. 当前安装的 Stellaris 4.6.2 原版文件。
3. Stellaris 4.6 反编译源码中对应的 GUI 类型、布局和解析函数。
4. query_interface_knowledge 返回的已复核条目及其 parser/preview 支持说明。
5. 社区流程经验（例如截图或手工调试步骤）仅作补充，不能覆盖前三者。

## 采集当前事实

- 用 get_pdx_block 读取完整的目标块，并用 read_file 补读父容器上下文；query_workspace_index 只用于定位，不能只看知识工具或索引摘要。
- .gui 中的 GFX_* 或精灵名必须继续沿 .gfx 链追到 textureFile、noOfFrames、horizontal、borderSize 和 default_frame。
- effectButtonType 的效果标识必须追到当前项目或原版的脚本定义，例如 common/button_effects；不要只改名称。
- custom_gui、事件窗口和引擎绑定的命名控件要先查明引用方。工具没有列出引用不等于没人引用。
- 核对当前块自带的 position、orientation、origo、centerPosition、margin、size 与父级层级；不要跨过父容器直接按屏幕坐标改写。

## 修改规则

- 保留引擎绑定控件的 type、name、父级和整个块。要隐藏时优先保留原块并移出可见区域，不能删除、重命名或压平层级。
- 不要清理绝对值很大的坐标，除非有当前版本引擎或原版证据证明它只是普通布局值。
- margin 属于容器的内框，不是控件自身的位置偏移；背景仍按外框绘制。
- 先判断元素类型再判断尺寸：instantTextBoxType 使用 maxWidth/maxHeight，iconType 依赖 sprite 帧尺寸，按钮的显式正尺寸与固定 sprite 尺寸规则不同。
- if_resolution 使用逻辑屏幕尺寸；if_scaled_resolution 先按 UI 缩放折算。不要在一个分支里顺手改动不属于该分辨率的基线值。
- gridBoxType 与 OverlappingElementsBoxType 的子控件位置由父布局计算；避免在父级布局已生效时重复手工定位。
- 修改 sprite 时一并检查帧数、方向、边框和默认帧；修改滚动条时保持 track、slider 和按钮的方向一致。
- 修改 position/size，或 text、font、format、maxWidth/maxHeight、sprite 引用、frame、orientation、origo、scale、rotation、alpha、clipping 等白名单标量属性时，使用 gui_draft 的 begin/update/validate/commit 流程，并遵守显式写入授权。
- 需要改 margin、resolution 条件块、布局容器、按钮效果或增删子元素时，使用 edit_file 等通用文本编辑，按 get_pdx_block 返回的精确块边界改写；完成后重新运行诊断并验收预览。不要用 gui_draft 超出其能力，也不要绕过诊断直接覆盖整文件。

## 验证

1. 写入后调用 get_diagnostics，确认目标块和引用链没有新增错误。
2. 调用 open_in_visual_editor 打开 GUI Preview，并调用 capture_gui_preview 获取截图。
3. 对照修改前截图或基线，检查父容器边界、子项顺序、文本是否溢出、sprite 是否缺失、滚动条和分辨率分支。
4. 核对修改没有删除引擎绑定控件、没有改变未涉及的 custom_gui 名称或层级。
5. 把静态解析/预览通过和运行时通过分开报告。点击行为、效果按钮、脚本化窗口绑定、动态本地化和字体排版必须在游戏内或实际客户端复核；没有复核时明确说明。
6. 若工具返回 knownLimits 或 unresolved，逐项判断是否影响本次修改，不要把静态预览通过说成游戏内已验证。

## 停止条件

出现以下情况时不要继续写入：

- 找不到目标控件的父级或引用方，且修改会改变名称、类型或层级。
- .gui 到 .gfx 的引用链断裂，或目标 sprite 在当前项目和原版都找不到。
- effectButtonType 的效果标识无法解析。
- 需要修改 GUI 知识工具没有覆盖、且当前项目也无法提供证据的引擎绑定行为。
- 预览截图的布局与预期不一致，但无法判断是解析器缺陷、sprite 资源缺失还是实际布局修改导致。
