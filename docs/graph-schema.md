# Zentext graph schema

Issue #39 defines a backend-neutral graph schema as a **derived, read-only
projection** over canonical MemoryStore records. The graph does not introduce a
second writable source of truth; SQLite canonical records remain authoritative.

## Status

- Graph schema version: `1`
- Graph projection version: `1`
- Stored record schema version: unchanged (`1`)
- MemoryStore interface version: unchanged (`1.3`)
- NDJSON RPC protocol version: unchanged (`1.0`)
- Public SDK/RPC/MCP/CLI graph exposure: none in issue #39

## Node types

| Node type | Derived from | Identity |
|---|---|---|
| `Project` | `StoreMeta` | deterministic hash of `projectId` |
| `Task` | `task` record | canonical record `id` |
| `Handoff` | `handoff` record | canonical record `id` |
| `Decision` | `decision` record | canonical record `id` |
| `File` | `refs.files[]` strings | deterministic hash of normalized relative path |
| `Symbol` | `custom` record with `kind === "symbol"` | canonical record `id` |
| `Test` | `custom` record with `kind === "test"` | canonical record `id` |
| `Command` | `log` record with `command` | canonical record `id` |
| `Error` | failed `validation` or `log` with non-zero `exit_code` | canonical record `id` |
| `Verification` | `validation` record | canonical record `id` |
| `Environment` | distinct `provenance.source_environment` | deterministic hash of normalized name |

## Edge types

| Edge type | Source | Target | Derived from |
|---|---|---|---|
| `continuation` | `Handoff` | `Task` | handoff `structured_handoff.active_task.id` |
| `touch` | record node | `File` | record `refs.files[]` |
| `dependency` | `Task` | `Task` | task `related[]` |
| `decision` | `Task` | `Decision` | decision `provenance.task_id` |
| `verification` | `Task` | `Verification` | validation `provenance.task_id` |
| `error` | `Task` or `Command` | `Error` | failed validation or log with non-zero exit code |
| `supersession` | superseded node | superseding node | `superseded_by` / `supersedes[]` |

## Identity

Graph node and edge IDs are deterministic SHA-256 hashes over typed, normalized
canonical inputs. They do not depend on insertion order, row IDs, backend, or
process identity.

Node id:

    graph_<type>_<sha256(projectId + ":" + type + ":" + localKey).slice(0,32)>

Edge id:

    graph_edge_<type>_<sha256(type + ":" + sourceId + ":" + targetId).slice(0,32)>

## Validation

A projected graph is validated for:

- known node and edge types;
- project isolation (all endpoints belong to the project);
- no missing edge endpoints;
- no self-loops;
- acyclic supersession;
- deterministic id derivation.

Invalid canonical evidence produces explicit `GraphSchemaError` results rather
than silent repair.

## Backend neutrality

The core contract is plain TypeScript. RDF, SPARQL, GraphQL, Oxigraph,
HelixDB, SQLite, and vector-specific concepts stay in future backend adapters.
The domain schema does not adapt itself to a backend's terminology or IDs.

## Collision preparation

Issue #39 preserves the identity, scope, provenance, revision, and
supersession evidence required for later collision-detection work (#47–#50).
It does **not** implement collision detection, task leasing, ownership,
automatic conflict resolution, or multi-agent orchestration.

## Out of scope

- Graph persistence backends (#40, #41).
- Public graph query API.
- Task leasing (#48), collision warnings (#49), conflict resolution (#50).
- Semantic, vector, or model-based graph reasoning.
