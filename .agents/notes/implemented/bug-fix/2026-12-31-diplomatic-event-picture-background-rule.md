# Agent Note: 外交事件窗口 picture_event_data.background 规则补齐

Status: implemented

## Problem

Mod 反馈中，`diplomatic = yes` 且使用自定义 GUI 的事件写成 `picture_event_data = { background = GFX_... }` 时被 CWTools 报为未知字段。CWT 规则、原版事件语料和一次最小复现都只证明旧规则不接受该字段，不能证明 4.6.2 引擎不支持它。

重新对照反编译源码后确认：

- 普通 `CEventWindow::Setup` 使用 `CEvent::GetPicture`，以事件派生名或顶层 `picture` 解析 sprite，不读取该字段。
- `CDiplomaticEventWindow::Setup` 调用 `CEvent::GetEventPictureData`，把 `SEventPictureData + 0x1d8` 传给 `event_picture` GUI 控件。
- `SEventPictureData::ReadMember` 在字段 ID `0x9c` 时读取 `+0x1d8`，即外交事件窗口消费的静态背景 sprite。
- 普通事件应继续使用顶层 `picture = GFX_...`；`leader_story` 的 `event_picture_background` 是另一条路径。

## Decision

在 `submodules/cwtools-stellaris-config/config/events.cwt` 的 `alias[picture_event_data]` 中增加：

```cwt
### Static sprite bound to the event_picture control by CDiplomaticEventWindow.
### Ordinary event windows ignore this field and use the top-level picture field instead.
background = <sprite>
```

使用 `<sprite>` 而不是 `scalar`，保留 GFX 引用校验和补全。CWT 规则没有表达“同时满足 diplomatic 与 custom_gui”的字段组合条件，因此该字段在共享的 `picture_event_data` 别名上对所有事件结构可见；引擎读取结构时也识别该字段，但只有外交窗口会把它用于 `event_picture`。不修改 CWTools 解析器，因为问题属于 CWT 字段表缺失，`<sprite>` 解析和引用验证已经具备。

同时确认另一条反馈 `CW999` 是真错误：4.6.2 `variable_values.cpp` 会在脚本值参数按 `|` 无法两两配对时记录 `Uneven number of parameters input into script value`。`swap_check|modifier|ship_is_makai_cruise_1_type|` 缺少外层 `modifier|` 键，不能通过放宽 CWT 规则掩盖。

## Alternatives considered

- **继续把 `background` 视为非法字段**：否决。反编译源码显示外交窗口明确消费该 sprite，源无关的 CWT 规则与 `CW262` 会误报合法 Mod。
- **把字段声明为 `scalar`**：否决。这样会丢失 GFX 是否存在、拼写和补全的校验，且该值实际按 sprite 使用。
- **只在规则层按事件字段组合限制**：当前共享 `picture_event_data` 别名的规则模型无法精确表达 `diplomatic = yes` 与 `custom_gui` 的组合；本次只修复合法语法的误报，普通窗口使用该字段仍然没有视觉效果。

## Consequences

- 合法的外交事件背景写法不再触发未知字段诊断，`<sprite>` 引用仍会校验。
- 普通事件窗口也通过 CWT 字段结构和补全看到 `background`，但引擎普通窗口不读取它；这是规则模型的已知表达上限，不能据此宣称普通事件也会显示背景。
- 验证：更新规则后，最小外交事件样例通过 CWTools CLI 全量诊断（0 条）；`npm run rules:stellaris:contracts`、`npm run rules:stellaris:check` 与 `npm run test:rules-sync`（65 项）通过。
- 未进入游戏做视觉验证；结论基于 4.6.2 反编译源码和控制流。
