# Agent Note: 星系预览默认尺寸、巨构偏移与朝向的源码复核

Status: implemented

## Problem

继续核对 4.6 源码和 `common/planet_classes` 后发现三处确定性偏差：

1. 行星类解析器已经读取 `planet_size` 范围，但 Host 的 `SolarSystemObjectDefsPayload` 没有传递该范围；初始化块省略 `size` 或写 `size = random` 时，3D/2D 预览统一回退为 15，而游戏使用行星类默认范围（例如原版 `pc_gas_giant` 为 20–30、`pc_asteroid` 为 5）。
2. `CMegaStructureType::CalcDisplayCoordinate` 对 `entity_offset.x` 与 `entity_offset.y` 两个平面分量都进行了叠加；预览只使用 x，把 y 丢弃，导致大量原版巨构的平面偏移错误。
3. `CMegaStructureGraphics::CreateEntityInstance` 的默认朝向取巨构自身坐标计算 `atan2(y, x)`；预览使用叠加 `entity_offset` 后的最终位置，且在原点时错误使用 `orbit_angle` 作为朝向。

## Decision

共享解析结果增加 `sizeUsesClassDefault`，仅在初始化器没有 `size` 或为 `random` 时为真。`SolarSystemObjectDefsPayload.planetClassEntities` 传递行星类的 `planetSizeMin/planetSizeMax`；`resolvePreviewPlanetSize()` 为显式尺寸保留原规则，为缺省/随机尺寸取行星类范围中点，只有类和初始化器都没有尺寸时才使用原有回退值。3D 与 2D 预览统一调用该函数。

巨构位置恢复两个 `entity_offset` 平面分量：游戏平面 X 进入 Three.js 的 X，游戏平面 Y 进入 Three.js 的 Z；`plane_offset` 仍独立作为高度偏移。默认巨构朝向改回由巨构自身未叠加图形偏移的坐标计算；坐标位于原点时角度为 0，不再把轨道角当作朝向。

## Alternatives considered

- 继续对缺省尺寸使用 15：无法反映行星类定义和不同星球类型的真实尺寸，因此未采用。
- 直接读取行星类范围并随机取值：静态预览没有游戏地图/存档 RNG 种子，无法复现具体实例，因此采用范围中点作为稳定代表值。
- 保留仅使用 x 的巨构偏移：与反编译源码中二维向量的两个分量均参与计算不符，因此未采用。

## Consequences

- 缺省尺寸与写 `size = random` 的星球会按所属行星类默认 `planet_size` 的中点显示；显式数值和范围仍保持原有稳定预览规则。
- 含 `entity_offset.y` 的原版巨构不再沿错误轴偏移或丢失偏移。
