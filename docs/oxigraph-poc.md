# Oxigraph proof of concept

Issue #40 implements an experimental Oxigraph adapter over the backend-neutral
Zentext graph schema defined in issue #39. The adapter proves that Oxigraph can
answer the roadmap-required semantic questions using the shared synthetic
fixture and a backend-neutral query contract.

## Status

- Adapter version: `1`
- Graph schema version: `1`
- Graph projection version: `1`
- Stored record schema: unchanged (`1`)
- MemoryStore interface: unchanged (`1.3`)
- Public SDK/RPC/MCP/CLI exposure: none

Run the Docker-free graph research checks with:

```bash
npm run test:research
```

These tests also remain in the default product suite because they require no
external service.

## Architecture

```
Canonical MemoryStore records
            ↓
    projectGraph(...)
            ↓
   Validated backend-neutral graph
            ↓
    Oxigraph adapter
            ↓
   Experimental graph queries
```

`MemoryStore` remains the only writable source of truth. The Oxigraph store is
disposable: it is rebuilt from the canonical projection on every adapter
instantiation and never writes back.

## Serialization

The adapter serializes the validated graph into N-Quads. RDF subjects,
predicates, objects and graph names are adapter-internal details only.
Canonical Zentext node and edge IDs are preserved as IRIs so results can be
mapped back to the source graph deterministically.

## Backend-neutral query contract

The shared contract is defined in
[`src/graph-research/graph-research-contract.ts`](../../src/graph-research/graph-research-contract.ts).
It describes semantic questions and normalized result objects, not SPARQL
syntax. Issue #41 (HelixDB) can reuse the same contract and expected results.

Implemented queries:

- `filesForTask(taskId)` — files touched by a task.
- `decisionsForTask(taskId)` — decisions associated with a task.
- `verificationsForTask(taskId)` — verifications associated with a task.
- `supersessionHistory(recordId)` — supersession chain entries for a record.
- `continuationHistory(taskId)` — handoff continuation history for a task.

## Safety

- SPARQL values are encoded through controlled helpers; no unsafe direct string
  interpolation of labels, paths or command text.
- All fixtures are synthetic and non-sensitive.
- Project isolation is enforced by canonical graph validation and by scoping
  every adapter instance to one project graph.

## Limitations

- Oxigraph is loaded as an in-memory, per-process store.
- The adapter does not persist state; rebuild from canonical records is required
  after every process restart.
- No public API or CLI surface is provided; this is research infrastructure.
- The adapter proves graph answerability, not production readiness or backend
  selection.

## Exclusions

This POC does not implement:

- graph-to-MemoryStore writes;
- task leases or ownership;
- collision detection or warnings;
- conflict resolution;
- vector, semantic or hybrid retrieval;
- SPARQL/GraphQL architecture decisions.
