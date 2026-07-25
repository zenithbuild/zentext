# Oxigraph POC Architecture Decision Record

## Context

Issue #40 asks for an Oxigraph proof of concept that answers task-file,
decision, verification, supersession and history questions using the shared
issue #39 graph fixture.

## Decision

Implement Oxigraph as a disposable, rebuildable adapter over the existing
backend-neutral graph projection. MemoryStore remains the only writable source of
truth. The adapter exposes no public product API.

## Risk register

| Risk | Failure mode | Mitigation |
|---|---|---|
| Split-brain | Oxigraph becomes authoritative | Read-only adapter; rebuild from canonical records |
| Backend lock-in | Domain schema uses RDF/SPARQL terms | RDF terms stay inside the adapter; core contract remains TypeScript |
| Fixture drift | Oxigraph uses a private dataset | Use exact `tests/fixtures/graph-fixture.ts` |
| Identity instability | Oxigraph blank nodes replace Zentext IDs | Map RDF IRIs back to deterministic Zentext node/edge IDs |
| Project leakage | Cross-project records appear in queries | Canonical graph validation rejects cross-project records |
| Secret exposure | Commands or metadata leak | Synthetic fixtures; existing sanitization reused |
| Scope expansion | POC implements collision avoidance | No leasing, ownership, conflict resolution or scheduling |
| Public stability | Experimental API becomes product | Adapter is internal; no SDK/RPC/MCP/CLI exposure |

## Out of scope

- HelixDB POC (#41)
- Benchmarking (#42)
- SPARQL/GraphQL architecture (#43)
- Vector or hybrid retrieval (#44–#46)
- Collision warnings or task leases (#47–#50)
