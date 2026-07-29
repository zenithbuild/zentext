# Zentext continuation guide

Last verified: 2026-07-27

This document is the durable starting point for continuing Zentext from a new
machine. It describes the implemented repository and published package, not the
older planning-only state retained in some design documents for historical
context.

## Permanent product boundary

Zentext is a local-first external project-memory and continuation system. It
stores and repacks explicit project state such as tasks, handoffs, completed
work, stopping points, next actions, decisions, validation results, revisions,
and stale-state information.

Zentext cannot capture or transfer hidden model state, private provider memory,
or an agent's unrecorded reasoning. A receiving tool only gets the records and
repacked context that Zentext explicitly persists or exports.

The current preview supports serial continuation across tools and providers
that access the same local SQLite store, plus explicit text/JSON/Markdown/prompt
views. It does not yet synchronize or transfer the canonical store between
machines. Replacement-machine recovery still requires a deliberate private
backup and restore of the local project-store directory.

## Current package and release state

- Package: public, unscoped npm package `zentext`
- Canonical published Developer Preview: `0.1.0-dev.3`
- npm dist-tags: `next` resolves to `0.1.0-dev.3`; `latest` remains
  `0.1.0-dev.2`
- Git tag and GitHub prerelease: `v0.1.0-dev.3`
- License: MIT
- Binaries: `zentext` and `zentext-mcp`
- Publish configuration: npm tag `next`

Published versions are `0.1.0-dev.0` through `0.1.0-dev.3`.
`0.1.0-dev.3` was published on 2026-07-24 under the `next` tag after its
packed-package validation passed.
The original pre-publish reports remain useful point-in-time evidence, but
their readiness language is not the current registry status.

Verify registry state without changing it:

```bash
npm view zentext versions --json
npm view zentext dist-tags --json
npm view zentext@latest version
npm view zentext@next version
```

Do not publish or change dist-tags as part of ordinary development validation.
See [the recovery runbook](./recovery-runbook.md) for the release procedure and
access prerequisites.

## Supported runtimes

`package.json` is authoritative for supported Node.js versions:

- Supported: Node.js `>=22.13 <25` (Node 22.13+ and Node 24.x)
- Experimentally tolerated: Node 26.x; it has worked in local fallback testing
  but emits `EBADENGINE` and is not a release acceptance runtime
- Unsupported for this Developer Preview: Node 20 and earlier

The supported matrix validates both the preferred `better-sqlite3` path and the
built-in `node:sqlite` fallback. The fallback requires Node 22.13 or newer.

## Implemented architecture

### Project identity and local storage

Zentext derives a stable 16-character project ID from the normalized Git
`origin` URL. HTTPS and SSH forms of the same remote normalize to the same ID.
When no Git origin exists, the ID is derived from the canonical real absolute
project path so equivalent filesystem aliases resolve consistently.
Branches and worktrees do not alter the ID.

Live stores are outside the repository:

```text
~/.zentext/projects/<project-id>/store.sqlite
~/.zentext/projects/<project-id>/exports/
```

The SQLite store enables WAL mode, applies versioned migrations on open, keeps
canonical records and revision history, and uses transactions for atomic
writes. Store files are private user data: never commit them to the repository.

### SQLite adapters

The runtime prefers `better-sqlite3`. If its native binding cannot load because
install scripts were blocked or a compatible prebuild is unavailable, supported
Node releases fall back to the built-in `node:sqlite` adapter. Both adapters
implement the same synchronous store contract and nested transactions through
savepoints.

### Domain and revision behavior

The transactional memory writer is the canonical mutation layer for record
creation, updates, supersession, archiving, and handoffs. It preserves project
and record identity, contiguous revisions, history, optimistic concurrency, and
rollback behavior.

Handoffs record a task revision. Updating the task advances that revision, so an
older handoff becomes stale. `handoff validate` and `handoff acknowledge` reject
stale handoffs instead of silently presenting them as current.

### CLI surface

The Developer Preview exposes:

- project/store: `init`, `status`
- record inspection: `show`, `list`
- deterministic context: `repack`
- tasks: `task create`, `task show`, `task update`
- handoffs: `handoff create`, `handoff show`, `handoff validate`,
  `handoff acknowledge`, `handoff export`
- validated continuation: `continue` with human, JSON, Markdown, canonical
  tool-neutral prompt output, and versioned environment presentation wrappers
- machine integration: `rpc` with typed NDJSON requests and responses

Task and handoff mutations flow through the transactional writer. General
record-authoring commands such as `zentext add` and `zentext edit` are not part
of this preview.

### MCP surface

`zentext-mcp` is a stdio MCP server exposing six read-only tools:

- `memory.continuation`
- `memory.read`
- `memory.list`
- `memory.query`
- `memory.search`
- `memory.repack`

MCP mutation tools are not implemented. The public CLI is the supported write
surface for tasks and handoffs in the published preview. The published package
also exposes the typed SDK and `zentext rpc`; both reuse the same validated
writer for mutations.

### Stable integration surface

The storage-independent `MemoryStore` domain contract exposes active-task,
current-handoff, continuation, validation, progress, task-update, and
deterministic query operations. `SqliteMemoryStore` is the first adapter.

The TypeScript SDK and versioned NDJSON RPC protocol are machine-readable views
over that contract. Formal schemas, sanitization, likely-secret detection,
output redaction, optimistic revisions, stale validation, quality warnings, and
provenance apply at the shared boundary. The repository-local Codex skill is a
thin RPC client, not a Codex-specific memory system.

### Repacking and proof artifacts

The repack engine deterministically selects and renders relevant structured
records into continuation context. Field-test runners and their captured
results prove behavior across tools and providers, but they are not part of the
published runtime package.

### Graph research adapters

The backend-neutral graph schema is a read-only projection over canonical
MemoryStore records. Oxigraph and HelixDB are research adapters over that
projection; neither is a writable or canonical product backend. Oxigraph runs
in process. HelixDB research verification requires a Docker-compatible
container runtime and is intentionally outside release-critical tests.

## Install, build, test, and pack

From a fresh clone on a supported Node release:

```bash
npm ci
npm run verify
```

`npm run verify` is the authoritative Docker-free release-critical gate. It
runs production and test type checking, default product tests,
`tests/npm-pack.test.ts` in its explicit packed-package suite, the build, and
`npm pack --dry-run`. The packed-package suite installs the generated tarball
into isolated consumers and verifies CLI, SDK, RPC, MCP, stale-state behavior,
package contents, and both SQLite adapters.

Graph research can be checked independently:

```bash
npm run test:research
npm run test:research:helix # requires Docker; fails if Docker is unavailable
npm run verify:all          # release-critical gate plus HelixDB
```

## Known limitations

- No hidden model state or provider memory transfer
- No MCP write tools or general-purpose write CLI
- No built-in canonical-store transfer, archive import, or live synchronization
  between machines
- No cloud sync, accounts, auth, UI, vector retrieval, or concurrent-agent
  coordination
- Node 26 is experimental; Node 20 is unsupported
- A project without a Git origin uses a path-derived ID, so moving it to a
  different absolute path does not automatically discover the old store
- Repeatable task notes and handoff completed work, blockers, changed files,
  and verification values are stored as ordered arrays
- Provider/model field tests may expose response-format or availability
  failures unrelated to the deterministic local store

## Key architecture decisions

- TypeScript/Node runtime and SQLite local store
- Live memory stored outside the repository
- Stable project identity from normalized Git origin where available
- Opinionated structured record types with revision history
- Deterministic repacking as the non-MCP fallback
- Thin read-only MCP adapter over the same canonical store
- One transactional domain writer for mutations
- Explicit local-first boundary; cloud and synchronization are not required

The detailed reasoning is retained in `docs/decision-records/`,
`docs/open-decisions.md`, and `docs/implementation/`. Those files may describe
the stage when a decision was proposed; this guide records the current result.

The versioned [Zentext memory contract](./spec/README.md) documents record,
continuation, revision, safety, interface, formatter, and portability behavior.
The implementation and executable tests remain its conformance oracle.

## Sources of truth and artifact ownership

Canonical repository artifacts:

- `package.json` and `package-lock.json` for package/runtime state
- `src/` for implemented behavior
- `tests/` for executable acceptance coverage
- `README.md` and this guide for current public and maintainer state
- `LICENSE` for licensing
- GitHub issues and PRs for the active roadmap and review history

Canonical external state:

- npm registry metadata for what is actually published
- each user's SQLite store for that user's live project memory

Historical or regenerable artifacts:

- `RELEASE_REPORT.md`, `ZENTEXT_DEV_2_FIX_REPORT.md`, and field-test outputs are
  point-in-time evidence
- `dist/`, `node_modules/`, and `*.tgz` are regenerated and must not be committed
- local SQLite databases are not regenerable from source; back them up securely
  if their project memory must be preserved

## Current roadmap position

M1 was merged through PR #63. The dependency-correct trusted-memory batch
spanning **M2: Validation and Trust Boundaries** and **M3: Integration
Surface** merged through PR #64:

1. #27 — formal input schemas
2. #28 — I/O sanitization
3. #29 — secret detection and redaction
4. #30 — handoff quality validation
5. #31 — record provenance
6. #32 — stable memory interface
7. #33 — machine-readable TypeScript SDK
8. #34 — structured stdio RPC

All eight trusted-memory issues are closed. Release `0.1.0-dev.3` is merged,
tagged, available as a GitHub prerelease, and published to npm under `next`.
The stable `latest` tag remains on `0.1.0-dev.2`.

PR #66 closes issue #35 with a thin versioned presentation layer over the same
`ContinuationView`. Canonical formatter identifiers are `generic`, `codex`,
`claude-code`, and `ollama-host`; `claude` and `ollama` remain aliases. The
wrappers preserve a complete redacted canonical payload and create no
environment-specific memory or write path.

OpenClaw and Antigravity/Gemini are not formatter identifiers in #35. Their
earlier proof used the provider-neutral skill or RPC interfaces directly.
After #35, issues #36 and #37 add `zentext search` and a shared `searchMemory`
contract without changing stored schema version 1. CLI, SDK, RPC, and read-only
MCP use one bounded redacted lexical engine with deterministic, explainable
relevance and canonical freshness metadata. Issue #38 adds a bounded
process-local cache whose keys include the complete canonical state fingerprint
and active task revision; canonical SQLite state never depends on it.

The authoritative packed-package release-readiness evidence is under
`tests/field-tests/trusted-memory-cross-tool/`. One canonical fixture advanced
from revision `2` to `6` across four unrelated environments. CLI JSON,
TypeScript SDK, NDJSON RPC, and MCP returned semantically equal final state,
and each of the four consumed handoffs was stale after its participant's
write.

Deterministic Node 22 and Node 24 validation is enforced by
`.github/workflows/ci.yml`. See [the CI and manual release gates](./ci.md).
The later backend-neutral graph schema, Oxigraph adapter, and HelixDB adapter
remain isolated research work and do not change the canonical SQLite backend.
