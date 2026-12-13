# Agent Note: 修复实体预览中非单位绑定缩放导致的模型放大

Status: implemented

## Problem

实体预览把 `.mesh` 骨骼的 `tx`（`inverseBindMatrix`）直接反转当作绑定姿态：

```ts
worldMatrices.push(invBind.clone().invert());
```

这在数学上确实是文件里的 bind，但引擎并不把 bind 的**缩放**带进姿态。引擎顶点着色器按 `vertex x inverseBind` 绘制，实机抓帧里 idle 动画反解出的根关节是 `skin x tx^-1`，缩放为 1。three 在蒙皮时会用自己算出的 `boneInverses` 抵消掉 bind 上的缩放，因此几何仍按顶点原始尺寸绘制。结果是：以非单位缩放导出的模型（例如 `TTZJ_YHTT_war_ship.mesh` 的根骨骼为 `1/30`）在预览里比游戏大 30 倍，骨骼、骨骼挂点和相机取景也一起偏大。

## Decision

1. `entityModelRuntime.ts` 的 `buildSkeletonFromParsedBones` 新增可选参数 `normalizeBindScale`，并返回 `bindScale`：
   - 打开时，从根骨骼的 bind 世界矩阵读取统一缩放（`uniformMultiplierFromMatrix`）：三轴长度必须都是有限正数、相对差不超过 `1e-4`，且三个基向量两两近似正交，才返回三轴几何平均；非统一、含剪切或退化的矩阵返回 1；
   - 把每个 bind 世界的平移与基向量都除以该缩放，再照常求局部变换。旋转与层级比例不变，只是姿态变成无缩放；
   - 默认关闭，保持 `shipDesignScene.ts` 等只挂刚性网格的调用方坐标不变。
2. `entityPreview.ts` 的根实体路径启用该参数，并按 `meshScale / bindScale` 构建蒙皮子网格：
   - `sharedBindScale` 记录返回值；
   - 根实体的每个子网格都绑定到同一个 `Skeleton`，因此统一使用该几何缩放。
3. 新增 `client/test/unit/entityModelRuntimeSkeleton.test.ts`：合成一个根 bind 为 `1/5` 的两骨骼 rig，断言关闭时根骨骼缩放为 5，打开后为 1、`bindScale` 为 5、子骨骼局部位置按比例缩小，并覆盖 `positionScale` 在归一化之后相乘；同时覆盖非统一缩放与剪切基保持旧路径、相对容差内的近似统一缩放仍会归一化。

## Alternatives considered

- **只在几何上乘 `1/bindScale`，不改骨骼**：能修好模型尺寸，但骨骼、骨骼挂点和 `SkeletonHelper` 仍是放大后的坐标，编辑器的挂点与动画会继续和画面对不上。否决。
- **全局修改 `buildSkeletonFromParsedBones`，不提供开关**：会同时改变舰船设计工作台的关节坐标，而那里只挂刚性网格、没有做对应的几何缩放，属于无关回归。否决。
- **对任意缩放直接取三轴几何平均**：非统一缩放会被部分归一化（例如 `[2, 4, 8]` 变成 `[0.5, 1, 2]`），而几何体只按同一个平均值缩放，与引擎各轴逆绑定矩阵不一致。否决；非统一或含剪切的矩阵必须保持旧路径。
- **按世界矩阵的行列式或最大轴取缩放**：即使三轴长度一致，剪切基也不是统一缩放；行列式或单轴取样还会把旋转误差当成缩放。否决。

## Consequences

- 以非单位 bind 导出的船体在实体预览里与游戏同尺寸，骨骼挂点、动画和自动取景落在同一坐标系。
- 子实体挂件与舰船设计工作台仍走原来的 `normalizeBindScale = false` 路径：前者只渲染刚性 `Mesh`，后者把关节当 locator 父节点，避免在没有对应几何缩放的情况下移动它们的坐标。
- 没有非单位 bind 的模型数值不变（`bindScale = 1`），已有截图与取景不受影响。
- 根 bind 为非统一缩放或含剪切时同样返回 `bindScale = 1`，不改变现有骨骼、几何与挂点坐标；只有通过统一性与正交性检查的根 bind 才进入归一化路径。
