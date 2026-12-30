# Agent Note: 星系预览环境物体随机朝向对齐游戏

Status: implemented

## Problem

`CAmbientObjectGraphicsManager` 对没有有效 `entity_face_object` 目标的环境物体使用管理器内固定的 `CNoiseRandom`，种子为 `1234`，每个实例调用一次 `GetFixedPoint()` 并把结果换算为 0 至 2π 的绕竖轴旋转。预览原先用 `amb.line` 构造的 `mulberry32`，与游戏的生成器、种子和序列都不同，所以同一环境物体在预览中的朝向无法与游戏对应。

同时，`CCreateAmbientObjectEffect::ExecuteActual` 将 `base_angle_towards` 用于 `entity_offset` 的方向，而 `CAmbientObjectGraphicsManager` 的 `entity_face_object` 只用于最终朝向。解析器此前把两个字段合并成一个目标，导致只配置朝向目标时偏移方向也会改变，只配置基准方向时又错误地关闭了随机朝向。

## Decision

新增 `client/webview/solarSystemNoiseRandom.ts`，按反编译的 `CNoiseRandom::GetNext`、`GetFixedPoint` 与 `CCrudeRandom::Seed` 还原无符号 32 位运算和初始状态。`SolarSystemNoiseRandom.nextYawRadians()` 将 `GetFixedPoint()` 的 [0, 100000) 结果映射到 [0, 2π)。`solarSystem3D.ts` 在每次重建环境物体前构造种子为 `1234` 的生成器，并只对没有显式朝向目标的实例按遍历顺序取值；有 `entity_face_object` 的实例仍使用指向目标的朝向，不消费随机序列。

共享解析器分别查询 `base_angle_towards` 与 `entity_face_object`：前者只生成 `entity_offset` 的放置角，后者在最终实例位置上计算朝向目标的渲染角，并据此设置 `hasFaceTarget`。

## Alternatives considered

- 保留 `mulberry32`：朝向同样是随机分布，但固定种子和算法不同，无法复现游戏对象朝向，因此未采用。
- 用 Math.random()：每次预览朝向不同，且更无法对齐游戏，因此未采用。

## Consequences

- 同一系统内无朝向目标的环境物体按游戏 `CNoiseRandom` 序列取得 Y 轴角度；显式朝向分支不受影响。
- 预览每次重建从种子 1234 开始；游戏管理器在多个星系间保持同一生成器状态，若游戏会话已经跨系统消费过随机数，其当前状态仍可能与静态预览不同。这是运行时序列依赖，而不是固定的资产方向规则。
- `base_angle_towards` 与 `entity_face_object` 不再互相代替；缺少朝向目标的环境物体才会消费随机朝向序列。
