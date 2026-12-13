# Agent Note: attach 子实体按自己的骨架蒙皮

Status: implemented

## Problem

attach 进来的子实体只建了 `Skeleton`，但它的子网格一律建成普通 `THREE.Mesh`：

```ts
// The attached sub-models are unified as rigid bodies (ordinary Mesh),
// SkinnedMesh is not passed through attach.
const mesh = new THREE.Mesh(geo, material);
```

于是子实体自己的 `skin` 权重完全不参与绘制，只有骨骼、骨挂 locator 和孙级 attach 会跟着动画动；
子实体本身停在 rest pose。带骨骼的挂件（武器、机械臂、环世界段）在模型预览里会“骨骼在动、网格不动”。

根实体路径早已按对象建 `SkinnedMesh`，子实体路径没有复用这套规则。

## Decision

1. 子实体骨架改用 `buildSkeletonFromParsedBones(..., childMeshScale, true)`，拿到 `bindScale` 并
   建 `THREE.Skeleton`，同时找出最深骨骼作为“无 `skin` 子网格”的刚绑目标。
2. 几何与绑定按对象判断（复用 `meshSkinning.ts` 的 `submeshIsSkinned`）：
   - `shapeIsSkinned` 为真：几何缩放 `childMeshScale / childBindScale`，建 `SkinnedMesh` 并
     `bind(childSkeleton, identity)`；子网格没有 `skin` 时把顶点绑到最深骨骼。
   - 否则保持普通 `Mesh`，几何缩放 `childMeshScale`。
3. 子实体动画片段的 `translationScale` 仍是 `childMeshScale`，与根路径一致；骨骼本身已是
   无缩放 rest pose。
4. `meshSkinning.test.ts` 增加子实体路径的源码级接线断言：`childMeshScale / childBindScale`、
   `submeshIsSkinned(childSkeleton !== null, …)`、`if (shapeIsSkinned && childSkeleton)`。

## Alternatives considered

- **继续把所有 attach 子网格当刚体**：否决。带 `skin` 的挂件不会变形，和根实体预览不一致。
- **只对第一个 shape 建 `SkinnedMesh`**：否决。`.mesh` 是对象列表，静止外壳必须保持普通 `Mesh`；
  与根路径的 `dmct_2` 规则相同。
- **子实体不归一化 bind scale，只改 `SkinnedMesh`**：否决。子实体同样可能按非单位 rig scale 导出；
  不归一化会让骨骼/挂点/几何再次放大，和 PR #1 的根路径规则不一致。

## Consequences

- 带骨骼的 attach 子实体在预览里会真正蒙皮，骨骼动画与网格一致。
- 子实体骨架现在是无缩放 rest pose；骨挂 locator、孙级 attach 与根路径使用同一套坐标规则。
- 依赖 `meshSkinning.ts`（PR #4）。若 #4 尚未合并，本分支会同时带上该纯模块；合并后 rebase 即可去掉重复。
- 没有骨骼的 attach 子实体仍走普通 `Mesh`，行为不变。
