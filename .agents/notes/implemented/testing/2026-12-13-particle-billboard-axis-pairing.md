# Agent Note: 钉住 billboard=no 精灵的附着 U 轴

Status: implemented

## Problem

`billboard = no` 的精灵朝向由两份符号共同决定：`particleSimulation.ts` 里仿真系的
`right = (+cos yaw, 0, -sin yaw)`，以及 `particleAttachmentTransform.ts` 的
`SIMULATION_TO_ATTACHMENT_BASIS = diag(-1, 1, -1)`。单独把任一处的 X/Z 翻转取反，都会把
单侧贴图的精灵镜像到另一侧；`arkship_01_mini_catapult_effect` 的 `laser` 就是这种贴图
（`dyson_cannon_charging_beam.dds` 只在 U 512..1017 有亮区），也是“粒子方向反了”的原始案例。

原实现在私有方法 `writeOrientation` 里手写基向量，没有回归测试，改动其中一半不会有人发现。

## Decision

1. `particleSimulation.ts` 抽出纯函数 `billboardAxis(yawDeg, pitchDeg, rollDeg)`，返回仿真系的
   `right` / `up` / `normal`；`writeOrientation` 改为调用它，数值与原实现逐项相同。
2. 新增 `client/test/unit/particleOrientation.test.ts`：
   - 钉住 pitch 45° 时的仿真系基（`right=(1,0,0)`、`up=(0,√2/2,√2/2)`、`normal=(0,-√2/2,√2/2)`）；
   - 把 `billboardAxis` 的结果经 `composeParticleAttachmentMatrix` 变换后，断言零 yaw 的 U 轴恒为
     `(-1,0,0)`，与 pitch 无关；
   - yaw 30° 时附着 U 轴为 `(-cos 30°, 0, sin 30°)`，同样不随 pitch 翻转。
3. 在 `billboardAxis` 的注释里写明这两处符号是一对，并指向上述测试。

## Alternatives considered

- **只把 `right` 改成 `(-cos yaw, 0, -sin yaw)`**：否决。附着基仍是 `diag(-1,1,-1)`，U 轴会从
  `(-1,0,0)` 变成 `(+1,0,0)`，单侧光束会反过来。必须和附着基一起改。
- **直接搬 IntelliJ 插件最终版的整套坐标系**（`diag(1,1,-1)` + `UNIFIED_GROUP_ROTATION_Y = 0` +
  `assetVectorToWorld` 等）：否决。那会同时改模型组的全局朝向、locator 与摄像机取景，超出本测试的范围，
  且当前 fork 的 U 轴经附着变换后已经与插件的参考值一致。
- **不抽函数，只在测试里复制一份公式**：否决。测试会与实现各写一份，公式漂移时测试仍绿。

## Consequences

- `billboard = no` 的单侧贴图方向有了可执行的约束：只改 `right` 或只改附着基，测试会红。
- `writeOrientation` 的行为不变；`billboardAxis` 是纯函数，后续做朝向修正可以直接在测试里对拍。
- 这条测试只钉住 U 轴；V 轴在 `pitch != 0` 时与插件最终版符号相反，但 arkship 的光束沿 U 展开，
  V 的差异不影响该案例。若以后有沿 V 的单侧贴图，需要单独取证后再动。
