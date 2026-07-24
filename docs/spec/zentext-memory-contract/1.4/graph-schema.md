# Graph schema contract

The graph schema is a derived read-only projection over canonical MemoryStore
records. It is defined in issue #39 and is backend-neutral.

## Principles

1. **Single writable truth.** MemoryStore canonical records remain
   authoritative. The graph is never independently writable.
2. **Backend neutrality.** No RDF, SPARQL, GraphQL, or database-specific
   concepts appear in the core contract.
3. **Deterministic identity.** Node and edge IDs are derived from canonical
   evidence and SHA-256 hashing.
4. **Project isolation.** A graph contains exactly one project and rejects
   cross-project records or edges.
5. **Provenance preservation.** Every node and edge carries provenance back to
   canonical record evidence.
6. **Historical preservation.** Superseded records remain distinguishable from
   current state.

## Node contract

### `Project`

Exactly one per graph. Derived from `StoreMeta`.

### `Task`, `Handoff`, `Decision`, `Verification`

Derived from their respective canonical record types. The graph node id is
derived from the canonical record id.

### `File`

Derived from `refs.files[]` strings found on any canonical record. The local key
is the normalized relative path. Path traversal segments (`..`) are rejected.

### `Symbol`, `Test`

Derived from `custom` records with `kind === "symbol"` or `kind === "test"`.

### `Command`

Derived from `log` records that contain a non-empty `command` field.

### `Error`

Derived from:
- `validation` records with `result === "failed"`;
- `log` records with a non-zero `exit_code`.

### `Environment`

Derived from distinct `provenance.source_environment` values observed across
records.

## Edge contract

### `continuation`

A `Handoff` node points to the `Task` node referenced by
`structured_handoff.active_task.id`.

### `touch`

A record node points to every `File` node referenced by its `refs.files[]`.

### `dependency`

A `Task` node points to another `Task` node for each entry in `task.related[]`.

### `decision`

A `Task` node points to a `Decision` node when the decision's
`provenance.task_id` matches the task.

### `verification`

A `Task` node points to a `Verification` node when the validation's
`provenance.task_id` matches the task.

### `error`

A `Task` or `Command` node points to an `Error` node derived from a failed
validation or a log with non-zero exit code.

### `supersession`

A superseded node points to the node that supersedes it. The graph validates
that supersession edges are acyclic.

## Validation

`validateGraph` checks:

- every node has a known type and belongs to the graph's project;
- every edge has a known type and belongs to the graph's project;
- every edge references existing source and target nodes;
- no edge is a self-loop;
- supersession edges do not form cycles.

## Versioning

- `GRAPH_SCHEMA_VERSION`: semantic version of the graph node/edge contract.
- `GRAPH_PROJECTION_VERSION`: version of the projection function behavior.

Both are separate from task revision, handoff revision, MemoryStore interface
version, and search schema version.
