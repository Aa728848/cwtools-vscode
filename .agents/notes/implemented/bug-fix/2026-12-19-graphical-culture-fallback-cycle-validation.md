# Agent Note: 图形文化 fallback 环导致启动验证内存失控

Status: implemented

## Problem

Stellaris 工作区启动的后台分片验证结束后，全局汇总会进入 `Graphics` 的图形文化校验。原实现用 `Seq.unfold` 展开每项文化的 `fallback` 链并立即 `List.ofSeq`；这条链没有环检测。Workshop 项目 `3768468753` 的 `common/graphical_culture/zofe_graphical_culture.txt` 中，`biogenesis_fe` 的 `fallback` 指向自身，于是 `valMegastructureGraphics` 在展开阶段生成无限列表，内存从约 30 GB 涨到 38 GB，界面停留在“正在验证文件 (71/71)”。托管堆栈停在 `Graphics.cultures` 的 `Seq.unfold` / `SeqModule.ToList`。

## Decision

在 `submodules/cwtools/CWTools/Validation/Stellaris/Graphics.fs` 提取 `resolveGraphicalCultureFallbacks`，使用已访问集合按原顺序展开 fallback，遇到重复候选立即停止；起点 culture 预先视为已访问，因此结果只包含实际可用的不同 fallback，不包含自身。`valSectionGraphics`、`valComponentGraphics`、`valMegastructureGraphics` 三处重复展开统一复用它。无环链的解析顺序与结果保持不变，缺少资源时仍报告 CW233。

在 `submodules/cwtools/CWToolsTests/GraphicsValidationTests.fs` 新增六个回归用例：无环多跳链保序、自环终止、多文化环去重，以及 Section、Component、Megastructure 三类验证器在自环 fallback 下能正常完成（Megastructure 用例同时确认缺失资源仍产生 CW233）。

## Alternatives considered

仅修正该 mod 的 `fallback = biogenesis_fe`：数据属于用户项目，而且其他 mod 也可能含环，不能修复插件自身的无界分配。用固定长度截断链：仍可能随数据增长产生较大临时列表，且会把重复项继续送入诊断逻辑；记录已访问集合可直接从根源保证有限输出。依赖进程级内存上限或捕获 OOM：内存失控后再处置过晚，可能导致进程被终止或留下未完成启动状态。

## Consequences

含自环或任意长度 fallback 环的 Stellaris 工作区可以完成全局验证，不再生成无限 fallback 列表；无环定义的行为不变。后续新增需要消费图形文化 fallback 链的验证器应复用该解析函数，不得重新引入无界 `Seq.unfold`。
