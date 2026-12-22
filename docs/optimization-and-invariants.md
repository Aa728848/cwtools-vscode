# Optimization, Simplification, And Invariants

Standing engineering discipline for performance, cleanup, and hardening work across the extension, F# server, and standalone tools. Read it before editing that work; boundary, security, concurrency, or parser fixes must also apply Explicit invariants and property tests even when performance is not the goal. Historical benchmarks and batch rationale live in [the performance, simplification, and CWB v3 Owning Note](../.agents/notes/implemented/simplification/2026-12-07-moonshot-perf-simplify-pbt-invariants.md).

## Baseline and profile first

Measure wall time, cumulative GC allocation, peak RSS, and exact diagnostic counts on a representative mod (`CWToolsPerformanceCLI` / `tools/perf/`), and profile with `dotnet-trace --profile dotnet-sampled-thread-time` before editing; do not optimize blind.

## Zero-drift batching

Apply optimizations in small, strictly semantics-equivalent batches; a speed or memory improvement with changed diagnostic counts or AST/`range` drift is a correctness regression.

## Hot-path hygiene (F# / C#)

Hoist loop-invariant dictionaries and sorts, and prefer single-pass folds or target-type-scoped refreshes over repeated traversals. Avoid hot-path `Guid.NewGuid()` (use per-thread `FastInvalidId`), `seq` callbacks, `%A` reflection formatting, `Regex`, and culture-sensitive string ops (default to `StringComparison.Ordinal` / `StringComparer.Ordinal`). Use `.NET 10` `GetAlternateLookup<ReadOnlySpan<char>>()` to avoid temporary `Substring` allocations, keep fast-path parsers (e.g. `FastCKParser`) falling back to the authoritative parser (`FParsec`) on malformed or edge inputs for exact AST/`range`/error parity, and prefer reclaiming struct alignment padding (zero-cross-word bitfields) over growing hot value types.

## Zero-feature-cut simplification

Never remove user-facing product surfaces (Webview editors, MCP tools) just to shrink LOC—delete dead files/shims and deduplicate shared helpers instead. After touching bundling or packaging scripts, verify the final packaged output (`.vsix` or tarball), not only source files.

## Explicit invariants and property tests

Write down implicit invariants first and separate real counterexamples from intentional contracts (e.g., `PathIdentity.isUnderRootFor Unix _ "/"` → `false`, `pdxWriteCore.scanBlocks` skipping inline scalars, `PdxShaderPreprocessor` unsigned literals) before editing. For boundary, security, concurrency, or parser fixes, prefer adding zero-dependency deterministic property-based tests (`CWToolsTests/BugPropertyTests.fs`, `src/Main/BugProperty.Tests.fsx`, `client/test/unit/bugPropertyTests.test.ts`, `tools/rules-sync/optional-fields.test.ts`, `cwtools-mcp` `bugProperty*.contract.test.ts`).
