# Agent Note: Remote-SSH 缺少游戏数据时的 CW999 误报

Status: implemented

## Problem

在 Remote-SSH 的 Mod 工作区中，如果远端没有可读的 Stellaris 原版目录，CWTools 仍会进入完整游戏模式加载规则。`agreement_presets` 等脚本中的动态类型引用（如 `<agreement_term_value.discrete>`）需要扫描游戏实体来建立 `typesMap`；缺少原版数据时 `FieldValidators.checkTypeField` 会把每个引用都报成 `CW999 Unknown type referenced`。截图中的成排报错由此产生，并非用户 Mod 或 CWT 规则本身有错。

最小复现：用 `CWToolsCLI` 扫描一个只含 `common/agreement_presets/sph_agreement_presets.txt`、没有原版 `agreement_term_values` 的临时目录，得到 `Unknown type referenced agreement_term_value.discrete`；同一文件在原版目录齐备时校验通过。

## Decision

- `client/extension/diagnosticI18n.ts` 新增 `isUnverifiableRuleTypeDiagnostic`，只识别 CW999 且消息以 `Unknown type referenced ` 开头的诊断。
- `init` 计算 `hasReadableGameData = isVanillaFolder || isValidGameDataPath(getConfiguredGamePath(language))`；仅在 **非 CWT-only 且游戏数据不可读** 时过滤这类诊断。CWT-only 规则工作区不受影响，真实规则类型错误仍然可见。
- 在用户已经看过首次运行的“配置游戏目录”提示后，按工作区提示一次，提供“选择游戏目录”入口，避免与首次运行提示重复；游戏目录可读后清除提示标记。
- 现有安装健康面板和首次运行的游戏目录提示保留，作为同一问题的可见诊断入口。

## Alternatives considered

- **只改写 CW999 的中文提示**：仍会保留成排红色错误，不能解决误报噪声；未采纳。
- **把 CW999 降级为 warning**：问题面板仍然拥挤，且无法区分规则错误与缺数据；未采纳。
- **服务端在无游戏数据时完全不校验 Mod**：会丢失仍可验证的语法与本地化检查，并改变完整游戏模式语义；未采纳。
- **自动把工作区降级为 CWT-only**：Mod 脚本不再获得游戏语义校验，且与用户打开的 Mod 工作区意图不符；未采纳。

## Consequences

- Remote-SSH 或本地 Mod 工作区未配置原版目录时，`CW999 Unknown type referenced` 不再刷屏；用户会看到一次可操作的警告和安装健康面板中的游戏目录检查。
- 在游戏数据可读前，依赖原版类型索引的未知类型错误也会被隐藏；这是无法区分“规则笔误”和“类型索引缺失”的有意权衡。
- 配置可读原版目录或打开原版工作区后，过滤器不再生效，完整校验恢复。
- 本次不改 CWT 规则和 CWTools 类型索引逻辑，避免把远端缺少游戏数据误判为规则缺陷。
