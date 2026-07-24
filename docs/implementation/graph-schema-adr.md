# Graph Schema Architecture Decision Record

## Context

Issue #39 asks Zentext to define a backend-neutral graph schema that maps
canonical MemoryStore records to nodes and edges. The schema must prepare for
future graph research (#40, #41) and collision-aware coordination (#47-#50)
without implementing any of that future behavior now.

## Decision

The graph is a **derived, read-only projection** over canonical records.
MemoryStore remains the single writable source of truth. There is no graph
write path, no graph-to-MemoryStore synchronization, and no independent graph
revision counter.

## Risk register

| Risk | Failure mode | Mitigation |
|---|---|---|
| Split-brain state | Graph and MemoryStore disagree | Derived read-only projection |
| Identity instability | Same records produce different graph IDs | Canonical deterministic ID derivation from project + stable local key |
| Backend lock-in | Schema reflects one graph engine | Backend-neutral domain contract; RDF/SPARQL/GraphQL/HelixDB concepts stay in adapters |
| Historical corruption | Superseded records disappear or become current | Explicit status and supersession semantics; historical nodes retained |
| Cross-project leakage | Records connect across project boundaries | Strict project validation; reject cross-project edges |
| Provenance loss | Graph output cannot be traced to source | Every derived entity carries provenance and derived_from_record |
| Secret exposure | Commands or metadata leak sensitive values | Existing redaction; synthetic fixtures; no secret-bearing payloads in graph |
| Scope expansion | #39 implements later roadmap tickets | No leasing, ownership, lock acquisition, conflict resolution, or scheduling |
| Compatibility break | SDK, RPC, MCP or CLI consumers fail | No public API changes; graph layer is internal in this ticket |
| False collision claims | Schema work marketed as full coordination | Claims limited to collision-readiness only |
| Invalid cycles | Dependencies or supersession become incoherent | Relationship-specific cycle validation |
| Silent inference | Projection invents missing canonical truth | Explicit validation failures; no fabricated records |
| ID collision | Derived nodes collide across types | Node IDs include type prefix and SHA-256 over typed input |
| Fixture drift | Future POCs maintain private copies | One shared backend-neutral fixture in tests/fixtures/graph-fixture.ts |

## Node mapping

| Graph node | Canonical evidence | Deterministic local key |
|---|---|---|
| Project | StoreMeta | projectId |
| Task | task record | record id |
| Handoff | handoff record | record id |
| Decision | decision record | record id |
| File | refs.files[] on any record | normalized relative path |
| Symbol | custom record with kind == symbol | record id |
| Test | custom record with kind == test | record id |
| Command | log record with command | record id |
| Error | log record with non-zero exit_code, or validation record with result == failed | record id |
| Verification | validation record | record id |
| Environment | distinct provenance.source_environment values | normalized source environment string |

## Edge mapping

| Graph edge | Source | Target | Canonical evidence |
|---|---|---|---|
| continuation | Handoff node | Task node | handoff structured_handoff.active_task.id |
| touch | record node (Task, Handoff, Decision, Blocker, Validation, Log, Custom) | File node | record refs.files[] |
| dependency | Task node | Task node | task related[] |
| decision | Task node | Decision node | decision provenance.task_id |
| verification | Task node | Verification node | validation provenance.task_id |
| error | Task or Log node | Error node | validation failure or log non-zero exit code |
| supersession | superseded node | superseding node | record superseded_by and supersedes[] |

## Identity conventions

All graph node and edge IDs use:

    graph_<type>_<first-32-chars-of-sha256(projectId + ':' + type + ':' + localKey)>

This guarantees project isolation, type isolation, stable IDs for the same canonical evidence, and no dependence on insertion order, row IDs, or backend specifics.

## Validation rules

1. Every edge endpoint must exist in the node set.
2. Every edge endpoint must belong to the same project.
3. No self-loops for any edge type.
4. supersession edges must be acyclic.
5. Duplicate edges of the same type between the same source/target are merged deterministically, preserving all provenance references.
6. Derived node IDs must match the deterministic formula.
7. Malformed or unsafe input is rejected rather than silently normalized.

## Backend neutrality

The core graph contract is plain TypeScript objects. No RDF triples, SPARQL terminology, GraphQL types, or database-specific IDs appear in the domain schema. Future adapters (#40, #41) transform this contract into backend representations.

## Public API boundary

Issue #39 does not expose graph contracts through SDK, RPC, MCP, or CLI. The projection layer is internal.

## Out of scope

- Graph persistence backends (issue #40, #41).
- Task leasing or ownership (#48).
- Collision detection or warnings (#47, #49).
- Conflict resolution (#50).
- Multi-agent orchestration or scheduling.
- Semantic/vector/graph retrieval semantics beyond the defined schema.
