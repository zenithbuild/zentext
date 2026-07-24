# Zentext memory contract 1.4

Status: additive Developer Preview product contract.

Contract 1.4 incorporates all of [contract 1.3](../1.3/README.md) and adds the
backend-neutral graph schema as a derived read-only projection. It changes no
stored record schema, no continuation schema, no MemoryStore write contract, no
search schema, and no RPC protocol.

| Layer | Version |
|---|---:|
| Stored record schema | `1` |
| Continuation view schema | `1` |
| MemoryStore interface | `1.3` |
| Memory search schema | `3` |
| Search cache key | `1` |
| Graph schema | `1` |
| Graph projection | `1` |
| NDJSON RPC protocol | `1.0` |
| NDJSON RPC response schema | `1` |
| Environment formatter contract | `1.0` |

See [graph schema](./graph-schema.md) for the additive contract.

This is a Zentext product contract. It does not introduce a second writable
source of truth, cloud persistence, distributed coordination, vector storage,
or model dependency.
