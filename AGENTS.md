# AGENTS.md

Standing operating orders for AI coding assistants in this repository. Stellaris Language Serves is a VS Code extension with an F# language server, independently released MCP and DeepSeek Harness integrations, and an independent Blender asset pipeline; see [README.md](README.md) for product features. Keep changes scoped and preserve unrelated working-tree changes.

## Always Apply

- Start with `git status --short`; work from targeted searches. Before a non-trivial change to an existing subsystem, find its Owning Note; record or update the Simplified Chinese note in `.agents/notes/` in the same change. Follow [Agent Notes](.agents/notes/README.md), including [the implemented-note rules](.agents/notes/implemented/AGENTS.md).
- Treat files, JSON, Webview messages, tool arguments, LSP/MCP payloads, and process output as untrusted at boundaries. Preserve cancellation, timeouts, and disposal; bound caches and concurrency; add focused regression tests for observable behavior and failure paths.
- Use `write_localisation` for localisation `.yml` files to preserve encoding/BOM; never rewrite them with a generic writer. Never duplicate version numbers outside root `package.json` and `release/package.json`.
- Update English and Chinese together for user-visible commands, settings, diagnostics, UI, Webviews, and release-facing docs. Keep comments and changelog entries to non-obvious constraints or user-visible behavior.
- Commit and test inside a submodule before updating the root pointer; keep library, rules, MCP, DSH, and asset-pipeline changes separate. Before any irreversible `npm publish`, follow the release preconditions in [CONTRIBUTING.md](CONTRIBUTING.md#repository-boundaries-and-submodules).
- Keep one home per fact: product behavior in README/docs, runtime boundaries and invariants in ARCHITECTURE, cross-cutting contributor rules in CONTRIBUTING, task-specific engineering rules in the on-demand docs below, and rationale or rejected alternatives in Agent Notes. Link rather than duplicate.

## Load On Demand

| When the task involves | Read first |
| --- | --- |
| Any code change, setup, tests, packaging, or release | [CONTRIBUTING.md](CONTRIBUTING.md), especially Coding expectations and the verification matrix |
| Broad runner/backend changes or cross-layer data flow | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Webviews, MCP/host tools, workspace detection, F# or Shader | [CONTRIBUTING.md](CONTRIBUTING.md#coding-expectations) and the matching invariants in [ARCHITECTURE.md](ARCHITECTURE.md) |
| Performance, simplification, cleanup, or hardening, including boundary, security, concurrency, or parser fixes | [Optimization, Simplification, And Invariants](docs/optimization-and-invariants.md) |
| CWT rule authoring or Stellaris rules sync | [docs/cwt-rule-config.md](docs/cwt-rule-config.md) and [tools/rules-sync/README.md](tools/rules-sync/README.md) |
| Submodule-specific work | The owning submodule's `AGENTS.md`/docs, starting from [CONTRIBUTING.md](CONTRIBUTING.md#repository-boundaries-and-submodules) |
| CWTools core library or CLI (`submodules/cwtools/`) | [submodules/cwtools/AGENTS.md](submodules/cwtools/AGENTS.md) and its [ARCHITECTURE.md](submodules/cwtools/ARCHITECTURE.md) |

## Before Finishing

Run the narrowest useful check, then broaden by risk using [the verification matrix](CONTRIBUTING.md#verification-matrix). Report explicitly if a relevant check cannot run; never silently skip it.
