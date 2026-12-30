# Agent Note: Interface 知识工具重建与 GUI 编辑技能

Status: implemented

## Problem

MCP 的 query_interface_knowledge 原先只有 6 条来自旧 Wiki revision 106757 的快照，未标注与 Stellaris 4.6 源码、当前原版文件和仓库 GUI 解析器的对应关系，也没有说明哪些效果只是静态预览近似。与此同时，MCP 没有专门的 GUI 编辑技能，gui_draft 只能修改单个元素的位置和尺寸，无法覆盖常见的文本、字体、模板方向、sprite 引用和 alpha 等属性。

## Decision

- 重写 packages/cwtools-shared/src/knowledge/interfaceKnowledge.ts，删除旧 Wiki 快照来源与过时文案。知识版本升为 2，每条包含 topics、elementTypes、安全/危险模式、engine/vanilla/repository 三类证据以及 parser/preview implementation 状态。
- 知识条目以 Stellaris 4.6 反编译函数、本地 4.6.2 原版 Interface 语料（181 个 .gui、132 个 .gfx）以及本仓库的 guiParser.ts、guiLayout.ts、guiPreview.ts、guiVisuals.ts 为依据；结果区分引擎指导、当前仓库实现、仍缺的项目/原版事实和运行时未验证项。
- query_interface_knowledge 的工具描述和 topic schema 同步扩展到 coordinates、layout、resolution_conditions、sizes、sprites、scrollbars、text_rendering、controls 等新主题，并明确不再内置旧 Wiki 快照。
- gui_draft 在原有事务、AST 复验、诊断和哈希检查之上，增加白名单标量属性的设置与删除。支持 orientation、origo、centerPosition、scale、rotation、alpha、clipping、alwaysTransparent、text、font、format、maxWidth、maxHeight、vertical_alignment、text_color_code、buttonText、spriteType、quadTextureSprite、frame、horizontal；属性名大小写不敏感，拒绝未知属性、错误类型和越界数值。字符串序列化会转义引号、反斜杠和控制字符。
- 新增父仓库技能 .agents/skills/stellaris-interface-editing/SKILL.md，规定 .gui/.gfx 的证据优先级、引用链核查、引擎绑定控件保护、gui_draft 使用范围、诊断/预览截图和游戏内复核。把它加入 tools/sync-mcp-skills.cjs 白名单并重新生成 BUNDLED_SKILLS，MCP 独立包现在携带 4 项技能。

## Alternatives considered

- 只新增 SKILL、不改知识工具：技能会调用仍以旧 Wiki 为来源且未区分运行时边界的工具，容易把通用资料包装成权威流程。
- 只扩充知识而不新增技能：模型仍缺少何时查知识、如何核对项目/原版引用、如何编辑与验收的统一流程。
 - 让 gui_draft 支持任意属性、布局块和子元素增删：会扩大文本编辑器的语义范围，需要更完整的 AST 重写与回滚契约；本次只开放有明确类型和取值校验的标量属性，其余继续走通用文本编辑、诊断与预览验收。

## Consequences

- Interface 知识查询会返回更具体、可追溯的证据和实现限制，旧 Wiki 内容不再进入模型默认上下文。
- GUI 常规属性编辑可在同一受控事务中完成，UI 布局块和结构变化仍需通用事务工具。
- MCP 技能索引从 3 项增至 4 项；工作区技能仍按 .agents/skills、.cwtools/skills 和用户技能目录发现，子仓库技能不会自动递归发现。
- 真实游戏内运行时绑定、按钮效果、动态本地化和字体排版仍不在静态工具保证范围内。
