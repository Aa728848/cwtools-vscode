# Agent Note: 粒子事件按 `use_parent_nodes` 回退到父实体节点

Status: implemented

## Problem

`event = { node = "xl_windup_01" particle = "…" use_parent_nodes = yes }` 是武器/挂件实体的常见写法：
事件节点不在自己身上，而在它挂靠的父船/父实体上。原版 70 处使用这个键，集中在
`_apocalypse_weapon_entities.asset` 这类武器实体。

`cwtools-shared` 之前根本不解析 `use_parent_nodes`，宿主也不下发；webview 只在当前实体里找节点，
找不到就**丢弃整个事件**。结果这类武器开火/充能粒子不出现。

## Decision

1. `cwtools-shared` 的 `StateParticleEvent` 增加 `useParentNodes?: boolean`，解析
   `use_parent_nodes = yes/no`；根仓库的 `submodules/cwtools-mcp` 指针在该 PR 合并后更新。
2. webview 的 `StateParticleEventData` 带上该字段。
3. `findParticleAnchor` 改为返回 `{ anchor, matched }`，让调用方知道是“命中”还是“回退到实体原点”。
4. `triggerStateParticleEvent`：
   - 先在本实体子树里找；
   - 未命中且 `useParentNodes = yes` 时，沿 `parent` 链逐级向上找，最近命中优先；
   - 仍未命中时**不丢弃事件**：按引擎行为挂在实体自己的原点，并保留一条警告日志。
5. `useParentNodes.test.ts` 钉住字段、父链回退和原点兜底。

## Alternatives considered

- **找不到节点就丢弃事件**：否决。原版的 `mode 0` 回退就是挂在实体原点；丢弃会让整条效果消失。
- **只沿 `parent` 找一层**：否决。武器可能挂在区段、区段再挂在船体上，节点可能在更上层。
- **把父链搜索做进 `findParticleAnchor` 默认行为**：否决。只有声明了 `use_parent_nodes` 的事件才应跨实体解析；否则同名节点会被错误地吸到父实体上。

## Consequences

- `use_parent_nodes = yes` 的武器/挂件粒子能在父实体上找到节点并正常出现。
- 未声明该键的事件仍然是本实体作用域；节点不存在时按实体原点播放，而不是整条事件消失。
- 依赖 cwtools-mcp 的子模块 PR；根仓库 PR 需在它合并后 bump 指针。
