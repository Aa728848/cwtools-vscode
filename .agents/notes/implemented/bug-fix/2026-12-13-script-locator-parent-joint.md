# Agent Note: 把脚本 locator 挂到 `parent_joint` 指定的骨骼

Status: implemented

## Problem

`.asset` 的 `locator` 可以写 `parent_joint = <bone>`：`InternalUpdateTransforms`（dump 3718096）把
该 locator 的矩阵与它点名的关节变换合成。`cwtools-shared` 已经解析了 `parentJoint`，但宿主
`entityPanel.ts` 的 locator payload 只发 `name/position/rotation/scale`，webview 也没有把它挂到骨骼，
所以这类 locator 留在 `locatorHelpers` 里，不跟随动画；挂在它上面的子实体/粒子就会停在错误位置。

## Decision

1. `entityPanel.ts` 的根实体和 attach 子实体 locator payload 都带上 `parentJoint`。
2. webview 增加 `mountScriptLocatorOnJoint(group, parentGroup, joint, bonePrefix)`：
   - 按 `<bonePrefix><joint>`（attach 子实体骨骼名会加 `<entityName>__`）或原名找 `THREE.Bone`；
   - 找到就 `bone.add(group)`；
   - 找不到返回 `false`，调用方回退到 `locatorHelpers` / `childLocatorGroup`。
3. 根实体和 attach 子实体的“新建脚本 locator”分支都先尝试挂骨骼，失败再进 helper 组。
4. `scriptLocatorJoint.test.ts` 钉住宿主两个 payload 和 webview 两处挂载。

## Alternatives considered

- **只改 webview，假设宿主已经发了 `parentJoint`**：否决。宿主确实把它丢了，先改 webview 也会是 undefined。
- **找不到骨骼时丢掉 locator**：否决。原版/工坊里 `parent_joint` 可能指向不存在或大小写不同的骨骼；保留在实体原点比整条挂件消失更接近引擎的退化行为。
- **把 `parent_joint` 也当作 mesh locator 的 `parentBone`**：否决。mesh 的 `parentBone` 来自 `.mesh` 内嵌 locator；`parent_joint` 是脚本覆盖层，两者来源和优先级不同。

## Consequences

- 声明了 `parent_joint` 的脚本 locator 会跟随骨骼动画，挂在其上的子实体和粒子位置正确。
- 找不到骨骼时行为不变（留在实体原点）。
- 只改 locator 挂载，不涉及解析器；`cwtools-shared` 已提供字段。
