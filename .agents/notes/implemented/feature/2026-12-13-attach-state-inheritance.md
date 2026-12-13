# Agent Note: attach 子实体的状态机与状态继承

Status: implemented

## Problem

`attach` 进来的实体只实现了 `get_state_from_parent` 和 `default_state`：

- 父状态的 `propagate_state = { <attach 组> = <子状态> }` 没有下发（host 的 `_resolveAttachData`
  只发 `animations`，没有发子实体的 `states`）；
- 子实体没有自己的 `state_time` / `next_state` / `looping` / `animation_speed` /
  `time_offset` / `animation_blend_time` / `chance` 状态机；
- 子 mixer 固定 `LoopRepeat`，统一按 `delta` 推进，父实体的 `playback_rate` 与子状态的
  `animation_speed` 都不参与。

典型现象：`animation_speed = 0` 的挂件单独预览是冻结的，挂到父实体后却转起来；环世界/巨像的
`effects` 组不会播 `idle_closing`；子实体的 `next_state` 永远不触发。

## Decision

1. `cwtools-shared`（`Aa728848/cwtools-mcp` 子模块）补齐状态字段与 attach 组名：
   `time_offset`、`animation_blend_time`、`animation_speed`、`propagate_state`、`next_state`、
   `chance`/`chanceByPrevious`/`chanceDefault`、entity 级 `playback_rate`、`attach.name` 组名。
   根仓库的 `submodules/cwtools-mcp` 指针在该 PR 合并后更新。
2. `client/extension/entityPanel.ts` 用一份 `stateJson()` 同时序列化根实体与 attach 子实体的
   `states`，并下发 `group` / `playbackRate`；不再维护两份手写字段表。
3. `client/webview/attachState.ts` 提供纯函数：
   `stateSpeed`、`stateChanceWeight`、`chooseStateVariant`、`stateStartTime`、
   `mappedChildState`、`childStateTarget`。
4. **attach 子实体的粒子事件**：宿主 `referencedParticleNames` 现在递归扫描
   `entity.attaches` 指向的子实体状态，不再只扫根实体；webview 把单一根时间线换成
   每个实体一份 `ParticleStateRuntime`（自己的 `elapsed` / `fired` / `instances`），
   子状态切换时用 `setParticleRuntimeEvents` 重指，并按 `playbackRate × animationSpeed`
   推进。锚点查找改为在该实体自己的子树里做（`findParticleAnchor(node, entityRoot)`）。
5. `client/webview/entityPreview.ts`
   - `ChildMixerEntry` 记录 `states` / `currentStateName` / `defaultState` / `currentStateSpeed` /
     状态时钟 / `attachGroup` / `parentEntityRoot` / `entityRoot` / `playbackRate`。
   - 加载时按 `propagate_state` → `get_state_from_parent` → 子 `default_state` 选初始状态。
   - 新增 `switchChildState` 与 `propagateChildStates`：每个实体只把自己的 `propagate_state`
     映射到直接子级；无映射的组仅在 `get_state_from_parent = yes` 时跟随父状态名。
   - 动画循环按 `delta × playbackRate × animationSpeed` 推进子 mixer，并按 `state_time` /
     `next_state` 切换；`time_offset` 用 `stateStartTime`，`animation_blend_time` 用
     `crossFadeTo`（默认 0）。
6. `attachState.test.ts` 覆盖速度、chance 权重、组映射/继承回退、`time_offset`；
   `attachParticles.test.ts` 钉住“宿主递归收集粒子名”和“每个实体一份粒子时间线”的接线。

## Alternatives considered

- **在根仓库重写一份 `.asset` 状态解析**：否决。`cwtools-shared` 是单一来源，重复解析会让
  host/webview/LSP 的字段再次漂移。
- **只下发 `animations`，子 mixer 仍用状态名找 clip**：否决。同名状态可能各有动画；必须按
  `state.animation` 取 clip，`chance` 才能选到正确变体。
- **父状态变化时把所有子实体都重置为 default**：否决。没有映射且没有
  `get_state_from_parent` 的子实体应保持自己的状态机，`mappedChildState` 为此返回 `undefined`。
- **子实体继续固定 `LoopRepeat`**：否决。`looping = no` + `next_state` 是原版常见的
  “播完切下一状态”写法，固定循环会让 `next_state` 永远不触发。

## Consequences

- attach 子实体有独立状态机；`propagate_state`、`get_state_from_parent`、`animation_speed`、
  `playback_rate`、`time_offset`、`animation_blend_time`、`next_state`、`chance` 都按实体自己的
  字段生效。
- 依赖 `cwtools-mcp` 的子模块 PR；根仓库 PR 需要在该 PR 合并后 bump 指针。
- 依赖 `meshSkinning.ts` / #4 的 per-object 规则（本分支基于 #4）；#4 合并后 rebase。
- 挂件上的粒子事件现在能真正解析并播放；根实体与每个 attach 子实体各自有一条粒子时间线，
  父状态切换只重指有映射/继承关系的子实体。
- 子实体状态递归有 `visiting` 集合，两个实体互相映射不会无限递归。
