# Agent Note: 修复 create_ambient_object.scripted_scale 的枚举误报

Status: implemented

## Problem

用户反馈 `create_ambient_object` 的 AO 缩放规则漏支持，截图中的写法为：

```txt
scripted_scale = 0.0125 # FEAT: used to be scale = 0.0125
effect = { ... }
```

CWTools 在 `scripted_scale` 处报 `CW240`，提示只接受 `scripted_scale_type` 枚举的 `effect_size_var` / `beam_size_var`。用户补充：不写这个字段时 AO 缩放不生效，说明该字段是实际缩放路径的一部分，而不是无效旧键；后续进一步确认该字段应同时支持表达式和数字。

复现方式：用临时事件文件中的 `create_ambient_object = { scripted_scale = 0.0125 ... }` 调用 `CWToolsCLI`，修改前稳定得到：

```txt
Error,CW240,"Expecting a ""scripted_scale_type"" value, e.g. ""effect_size_var"""
```

## Decision

- 将 `effects.cwt` 中 `alias[effect:create_ambient_object]` 的 `scripted_scale` 从 `enum[scripted_scale_type]` 改为 `value_field`。
- 删除只服务于该枚举的 `scripted_scale_type` 定义，避免留下失效的枚举契约。
- 保留 `## cardinality = 0..1`，字段仍为可选。

`value_field` 是规则库中可用的最宽数值/表达式类型，覆盖截图中的字面量 `0.0125`、原版 `events/paragon_events.txt` 中使用的 `effect_size_var` / `beam_size_var` 变量，并且不再用更窄的类型提前排除表达式写法。用户明确要求 `scripted_scale` 支持表达式和数字，因此采用最宽的 `value_field`，不再收窄为 `variable_field`。当前 4.6.2 的官方 `effects.log` 尚未列出 `scripted_scale`，这次不是日志同步，而是修复人工规则对引擎实际取值的错误收窄。

## Alternatives considered

- **在枚举中追加浮点值**：`enum` 只能列静态键，无法覆盖任意数值和表达式；追加 `0.0125` 只会把同样的误报留给下一个值。
- **改成 `float`**：只能通过纯数值写法，会拒绝原版已在使用的 `effect_size_var` / `beam_size_var` 变量和表达式。
- **使用 `variable_field`**：只接受数字或变量，会拒绝 `scripted_scale` 需要支持的表达式写法，范围过窄。
- **使用 `scalar` 兜底**：会丢失数值语义，违反规则库“严禁滥用 scalar”的约束。
- **保留枚举并另加一个 `value_field` 同名字段**：同一字段的多条声明会让可选基数和补全语义变得含混，且没有引擎依据。

## Consequences

- 数字与变量缩放的 AO 脚本不再产生 `CW240`，规则也不再对表达式写法做额外收窄；复跑数值/变量夹具后 `scripted_scale` 相关诊断归零。
- 该字段不再提供两个固定枚举值的补全提示；这是接受动态表达式与字面量后的预期权衡。
- 新增 `tools/rules-sync/ambient-object-scale.test.ts`，锁定 `scripted_scale = value_field` 且不再出现 `scripted_scale_type` 枚举，防止回退。
- 该修复与 [Stellaris v4.6.2 规则同步](../feature/2026-12-09-stellaris-v4.6.2-rules-sync.md) 同属 Stellaris 规则维护链路，但不改变同步日志或基线。
