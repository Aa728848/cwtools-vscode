# Agent Note: 修复 create_ambient_object.scripted_scale 的枚举误报

Status: implemented

## Problem

用户反馈 `create_ambient_object` 的 AO 缩放规则漏支持，截图中的写法为：

```txt
scripted_scale = 0.0125 # FEAT: used to be scale = 0.0125
effect = { ... }
```

CWTools 在 `scripted_scale` 处报 `CW240`，提示只接受 `scripted_scale_type` 枚举的 `effect_size_var` / `beam_size_var`。用户补充：不写这个字段时 AO 缩放不生效，说明该字段是实际缩放路径的一部分，而不是无效旧键。

复现方式：用临时事件文件中的 `create_ambient_object = { scripted_scale = 0.0125 ... }` 调用 `CWToolsCLI`，修改前稳定得到：

```txt
Error,CW240,"Expecting a ""scripted_scale_type"" value, e.g. ""effect_size_var"""
```

## Decision

- 将 `effects.cwt` 中 `alias[effect:create_ambient_object]` 的 `scripted_scale` 从 `enum[scripted_scale_type]` 改为 `variable_field`。
- 删除只服务于该枚举的 `scripted_scale_type` 定义，避免留下失效的枚举契约。
- 保留 `## cardinality = 0..1`，字段仍为可选。

`variable_field` 的规则语义是“变量或数字”，同时覆盖截图中的字面量 `0.0125` 与原版 `events/paragon_events.txt` 中使用的脚本变量 `effect_size_var` / `beam_size_var`；相比 `value_field`，它不会额外放行未经证实的脚本值表达式。当前 4.6.2 的官方 `effects.log` 尚未列出 `scripted_scale`，因此这次不是日志同步，而是修复人工规则对引擎实际取值的错误收窄。

## Alternatives considered

- **在枚举中追加浮点值**：`enum` 只能列静态键，无法覆盖任意数值和脚本变量；追加 `0.0125` 只会把同样的误报留给下一个值。
- **改成 `float`**：能通过数值写法，但会拒绝原版已在使用的 `effect_size_var` / `beam_size_var` 变量写法。
- **使用 `value_field`**：能修复问题，但范围比已证实的“数字或脚本变量”更宽；在没有脚本值用例的情况下优先采用更窄的 `variable_field`。
- **使用 `scalar` 兜底**：会丢失数值语义，违反规则库“严禁滥用 scalar”的约束。
- **保留枚举并另加一个 `value_field` 同名字段**：同一字段的多条声明会让可选基数和补全语义变得含混，且没有引擎依据。

## Consequences

- 数值缩放的 AO 脚本不再产生 `CW240`，变量缩放写法继续可用；复跑同一夹具后 `scripted_scale` 相关诊断归零。
- 该字段不再提供两个固定枚举值的补全提示；这是接受动态变量与字面量后的预期权衡。
- 新增 `tools/rules-sync/ambient-object-scale.test.ts`，锁定 `scripted_scale = variable_field` 且不再出现 `scripted_scale_type` 枚举，防止回退。
- 该修复与 [Stellaris v4.6.2 规则同步](../feature/2026-12-09-stellaris-v4.6.2-rules-sync.md) 同属 Stellaris 规则维护链路，但不改变同步日志或基线。
