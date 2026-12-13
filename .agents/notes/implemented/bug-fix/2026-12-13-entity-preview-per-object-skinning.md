# Agent Note: 实体预览按对象决定是否蒙皮

Status: implemented

## Problem

`.mesh` 是一组**对象**（`[object` -> `[[<name>Shape`），每个对象有自己的 `skeleton` 和逐顶点
`skin`。旧实现只取文件中第一个带骨骼的对象建一个 `Skeleton`，然后把**所有**对象的子网格都做成
它的 `SkinnedMesh`；没有 `skin` 的子网格还会被绑到最深骨骼、权重 1。

工坊 `2660548454` 的
`gfx/models/ships/megastructures/dark_matter_curvature_trap/dmct_2.mesh` 是实证：

- `Rings1_...Shape`：2220 顶点，自带 `skeleton`（一根 `root`，bind 为单位阵）和 `skin`；
  `dmct_2_idle.anim` 只转这根骨骼。
- `box1_...Shape`：12644 顶点，**没有 `skeleton`、没有 `skin`**，游戏里这圈外壳保持静止。

旧预览把外壳也绑到 `root` 上，于是整艘模型跟着两个内环一起转；原版编辑器只动内环。

## Decision

1. 新增纯函数模块 `client/webview/meshSkinning.ts`：
   `submeshIsSkinned(modelHasSkeleton, shapeHasSkeleton)` 只在“文件里存在骨骼”且“当前对象自己声明了
   骨骼”时为真。
2. `entityPreview.ts` 的根实体路径按对象计算 `shapeIsSkinned`：
   - 几何缩放：`shapeIsSkinned ? meshScale / bindScale : meshScale`；
   - 只有 `shapeIsSkinned && sharedSkeleton` 才创建 `SkinnedMesh` 并绑定；否则普通 `Mesh`。
   - 对象自己有骨骼、但子网格没有 `skin` 的情况保持旧行为（绑到最深骨骼），因为这种几何是按
     骨骼空间写的，应该跟随骨骼。
3. 新增 `client/test/unit/meshSkinning.test.ts`：真值表、`dmct_2` 的静止对象场景，以及
   `entityPreview.ts` 中缩放/绑定条件的源码级接线断言。

## Alternatives considered

- **按子网格的 `skin` 字段决定**：否决。`skin` 描述的是顶点权重，骨骼来自**对象**；一个对象没有
  `skeleton` 时没有关节可索引，按 `skin` 判断会把没有骨骼的对象误判成可蒙皮。
- **继续全文件共用一个 skeleton**：否决。这正是“整个模型跟着内环转”的原因。
- **给每个对象各建一个 `Skeleton`**：本 PR 不做。当前文件只需要区分“跟/不跟”，共用第一个骨架
  足以覆盖 vanilla 与已知工坊案例；多骨架会牵动动画名映射与挂点，留待有实证需求时再做。

## Consequences

- `dmct_2.mesh` 这类“动画部件 + 静止外壳”的模型只动该动的对象。
- 没有骨骼的对象不再被加 `skinIndex`/`skinWeight`，少一次 GPU 属性上传。
- 有骨骼对象里没有 `skin` 的子网格行为不变；没有骨骼的模型仍走普通 `Mesh`。
- 仍共用一个模型骨架；多骨架对象若将来出现，需要单独处理。
