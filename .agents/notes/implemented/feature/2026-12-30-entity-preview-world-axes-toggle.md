# Agent Note: 实体预览可隐藏世界坐标轴

Status: implemented

## Problem

实体预览常驻显示红、绿、蓝三色世界坐标轴，便于在无模型和编辑定位器时辨认方向，但查看模型外观时会遮挡模型，此前没有关闭入口。

## Decision

`client/extension/entityPanel.ts` 在实体预览工具栏提供默认勾选的 `chk-world-axes` 开关，通过 `data-i18n-title="worldAxes"` 同时提供英文 `World axes` 与中文 `世界坐标轴` 文案。`client/webview/entityPreview.ts` 在创建 `worldAxesHelper` 时同步开关状态，并在 `change` 事件中只切换该辅助对象的 `visible`。网格、定位器和编辑模式下作用于所选定位器的变换手柄各自保持独立。开关与现有线框、定位器可见性选项一样，只保留在当前 Webview 会话中。

## Alternatives considered

- 增加 VS Code 全局设置：需要跨 Host 与 Webview 传递配置并刷新已打开的预览，对临时查看模型的需求过重，因此未采用。
- 直接删除世界坐标轴：会丢失无模型场景与编辑场景中的方向参照，因此未采用。
- 同时隐藏网格和定位器：超出了用户要求，还会影响编辑定位器，因此未采用。

## Consequences

- 默认显示与旧行为一致，用户可在实体预览工具栏随时关闭或恢复三色坐标轴。
- 开关不持久化，重新打开实体预览后会恢复默认显示。
