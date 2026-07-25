# ADR: HelixDB research adapter for issue #41

## Status

Accepted.

## Context

Issue #39 defined a backend-neutral graph schema as a read-only projection over
MemoryStore. Issue #40 proved that Oxigraph can answer the required graph
questions against that schema. Issue #41 asks whether HelixDB can satisfy the
same semantic contract.

## Decision

Implement a HelixDB research adapter over the existing validated graph
projection, reusing:

* `src/graph/graph-schema.ts`
* `src/graph-research/graph-research-contract.ts`
* `tests/fixtures/graph-fixture.ts`
* `tests/graph-research/graph-research-acceptance.ts`

The adapter uses the `@helix-db/helix-db` TypeScript DSL to build dynamic
queries and a `Client` to POST them to a running HelixDB instance. It loads the
backend-neutral graph as HelixDB nodes and edges, then runs the five
`GraphResearchQueries` operations.

## Consequences

* HelixDB semantics are constrained by the same contract as Oxigraph, so issue
  #42 can compare the two backends directly.
* MemoryStore remains the single writable source of truth.
* No public API, CLI, RPC, or MCP surface changes.
* The repository gains a devDependency on `@helix-db/helix-db` and a test-time
  dependency on a Docker-compatible runtime.

## Rejected alternatives

* Implementing a HelixDB-first graph model — would violate the backend-neutral
  contract and create backend lock-in.
* Modifying the shared fixture for HelixDB convenience — would break Oxigraph
  parity.
* Adding a graph-to-MemoryStore write path — would create a second writable
  source of truth.

## Risks

* The HelixDB server image is external. CI must provide a container runtime.
* The adapter adds network dependency during tests, mitigated by localhost-only
  binding and per-test disposable containers.

## Related

* `docs/oxigraph-poc.md`
* `docs/graph-schema.md`
* `docs/implementation/graph-schema-adr.md`
* `docs/implementation/oxigraph-poc-adr.md`
