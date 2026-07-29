# HelixDB proof of concept

This document describes the HelixDB research adapter added for issue #41. It
exists alongside the Oxigraph proof of concept from issue #40 and uses the same
backend-neutral graph contract.

## Scope

Issue #41 proves that HelixDB can answer the same project-memory graph
questions as Oxigraph using the identical graph fixture and semantic acceptance
tests. It does not select a winning backend, add persistent graph storage, or
change any public Zentext contract.

## Architecture

```text
Canonical MemoryStore records
            ↓
   projectGraph(input)
            ↓
   Validated backend-neutral ProjectGraph
            ↓
   HelixDB research adapter
            ↓
   GraphResearchQueries contract
            ↓
   Normalized Zentext results
```

* MemoryStore remains the only writable source of truth.
* The adapter is disposable and rebuildable from `projectGraph(...)`.
* The shared `GraphResearchQueries` contract is backend-neutral: it describes
  questions and answers, not HelixDB-specific traversal syntax.
* No public SDK, RPC, MCP, or CLI surface exposes the adapter.

## Implemented queries

The adapter implements the same five semantic questions as the Oxigraph adapter:

* `filesForTask(taskId)`
* `decisionsForTask(taskId)`
* `verificationsForTask(taskId)`
* `supersessionHistory(recordId)`
* `continuationHistory(taskId)`

All queries scope results by canonical `project_id` and return deterministic
Zentext node identities, provenance references, and revision evidence.

## Runtime requirements

The adapter requires a running HelixDB Enterprise dev instance. The integration
tests can start one automatically through a Docker-compatible container runtime
(Docker, OrbStack, Podman, etc.) on localhost, or they can point at an existing
instance via the `ZENTEXT_HELIXDB_URL` environment variable.

* Image: `ghcr.io/helixdb/enterprise-dev:latest`
* Default local port: `6969`
* Storage: in-memory by default (data is lost when the container stops)

The TypeScript SDK (`@helix-db/helix-db`) is a devDependency. It has no runtime
dependencies other than the built-in `fetch` API, so it runs on Node 22+ without
extra network clients.

## Security and safety

* The test container binds only to `127.0.0.1`.
* The helper never mounts the repository root or the Docker socket.
* All graph strings are treated as untrusted and serialized through the HelixDB
  DSL, not concatenated into raw query text.
* Fixtures are synthetic and contain no credentials or environment secrets.
* Each test starts and removes its own disposable container.

## Shared acceptance

`tests/graph-research/graph-research-acceptance.ts` defines the same assertions
used by both the Oxigraph and HelixDB test files. The fixture
`tests/fixtures/graph-fixture.ts` is unchanged.

Run the explicit integration suite with:

```bash
npm run test:research:helix
```

This command requires a working Docker-compatible runtime and fails clearly
when one is unavailable. HelixDB is intentionally excluded from `npm test` and
the Docker-free `npm run verify` release gate.

## Determinism

* Zentext node identities are derived deterministically from canonical record
  evidence and stored as a `node_id` property on every HelixDB node.
* Query results are explicitly ordered by `node_id` before projection.
* Repeated loads into fresh containers produce equivalent normalized output.

## Known limitations

* HelixDB is experimental research infrastructure, not a selected production
  backend.
* The adapter requires a container runtime and outbound image pull for full
  verification.
* No write path exists from the graph back into MemoryStore.
* The adapter does not implement task leases, collision detection, conflict
  resolution, or any later roadmap behavior.

## Current disposition

Keep this adapter as optional research. Backend benchmarking and permanent
selection are not part of the current developer-preview critical path; revisit
them only when a user-facing graph workload creates a concrete product decision.
