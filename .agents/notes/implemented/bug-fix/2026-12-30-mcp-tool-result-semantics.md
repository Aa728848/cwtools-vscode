# Agent Note: MCP 工具结果语义与失败传播修正

Status: implemented

## Problem

对 cwtools-mcp 的 62 个已声明/已处理工具做核对后，发现多处包装器把底层失败或未完成状态返回为成功，容易让模型把"未能查询"误判为"结果为空"：

- query_workspace_index、query_localisation_index、workspace_symbols 直接复制索引状态时保留 ok: true；
- query_localisation_index 的 auditMode 子查询失败被外层成功结果吞掉；
- 当定义查询返回 null/未完成且索引也不可用时，verify_pdx_identifier 仍把空的定义包装对象当作匹配，并给出 canTreatAsMissing: true；
- document_symbols 在回退文件读取时对不存在的文件返回空成功结果；
- open_in_visual_editor 等 IDE 工具把宿主返回的 success: false 包装成 ok: true；
- get_ignored_diagnostics 在诊断非 fresh 时把所有忽略键标为 unmatched。

同时修正了 get_pdx_block 的工具描述：其 Host 端实现只接受工作区路径，不能直接读取工作区外的原版文件。

## Decision

- 在 tools/schema.ts 增加 indexResultState，将 IndexQueryResult 的 ready/partial/indexing/idle/error/unavailable 统一映射为 SharedToolResult 的 ok/status/error，并用于 query_workspace_index、query_localisation_index、workspace_symbols、findAssetCandidates 等索引消费者。
- query_localisation_index 在索引成功但 auditMode LSP 查询失败时保留索引数据，同时将外层 ok/status/error 标为失败。
- verify_pdx_identifier 不再把查询信封对象当作标识符匹配；只有完成权威定义查询（或显式类型查询成功）且未命中时才设置 canTreatAsMissing: true。查询服务不可用时返回 inconclusive 和 verification_incomplete，避免错误断言不存在。
- document_symbols 的回退读取在文件不存在时返回 file_not_found；IDE context/visual editor/capture 包装器检测宿主返回的 success:false/ok:false 并转换为标准错误；get_ignored_diagnostics 在诊断非 fresh 时返回 audit_unavailable 与 null 计数。
- 增加 toolResultSemantics.contract.test.ts，覆盖索引失败传播、审计失败、符号回退、缺失文件、标识符不确定、IDE 失败和过期诊断审计。

## Alternatives considered

- 只保留 success:false 在 data 中由模型自行判断：会被外层 ok:true 和后续 result 汇总掩盖，因此未采用。
- 把未完成查询直接当作不存在：会导致误删、错误建议和错误的补全，因此明确返回 partial/inconclusive。
- 删除重复或跨层工具：本轮检查的 62 个工具都能映射到独立处理器，工具之间主要是只读不同粒度与受控写入边界，未发现应直接移除的死工具。

## Consequences

- 模型可以区分查无结果、查询失败和索引未就绪；拿不到证据时不会把空数组当作完整的否证。
- 查询失败仍尽可能保留已获得的索引数据，但外层不再报告成功。
 - 本修正不以删除工具为目标；后续工具目录合并见《MCP 工具目录精简：按动态证据合并入口》。新增或保留的包装器仍应复用 indexResultState 和显式失败映射，避免 ok 字段与 data 内状态冲突。
