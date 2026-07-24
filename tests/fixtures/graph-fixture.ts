import { SqliteStore } from "../../src/store/sqlite-store.js";

/**
 * Shared synthetic fixture for graph schema tests.
 *
 * This fixture is backend-neutral: it builds a set of canonical MemoryStore
 * records that exercise every node and edge category required by issue #39.
 */

export interface GraphFixture {
  projectId: string;
  taskId: string;
  relatedTaskId: string;
  handoffId: string;
  decisionId: string;
  supersededDecisionId: string;
  validationId: string;
  failedValidationId: string;
  logId: string;
  commandLogId: string;
  symbolId: string;
  testId: string;
  records: Array<{
    id: string;
    project: string;
    type: string;
    title: string;
    status: string;
    summary?: string;
    created_at: string;
    updated_at: string;
    revision: number;
    author: string;
    tags: string[];
    refs: { files?: string[]; commits?: string[]; branches?: string[] };
    schema_version: number;
    supersedes?: string[];
    superseded_by?: string;
    provenance?: {
      source_environment: string;
      captured_at: string;
      project_id: string;
      task_id?: string;
      task_revision?: number;
    };
    [key: string]: unknown;
  }>;
}

export function buildGraphFixture(): GraphFixture {
  const projectId = "0123456789abcdef";
  const now = "2026-01-01T00:00:00.000Z";

  const task = {
    id: "rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Y",
    project: projectId,
    type: "task",
    title: "Implement graph schema",
    status: "active",
    summary: "Define backend-neutral graph projection.",
    created_at: now,
    updated_at: now,
    revision: 2,
    author: "agent-a",
    tags: ["graph", "schema"],
    refs: { files: ["src/graph/graph-schema.ts", "src/graph/graph-projection.ts"] },
    schema_version: 1,
    goal: "Implement the Zentext graph schema as a read-only projection.",
    next: "Open PR for review.",
    related: ["rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Z"],
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
    },
  };

  const relatedTask = {
    id: "rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Z",
    project: projectId,
    type: "task",
    title: "Research graph backends",
    status: "done",
    summary: "Compare Oxigraph and HelixDB.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-b",
    tags: ["research"],
    refs: { files: ["docs/implementation/graph-schema-adr.md"] },
    schema_version: 1,
    goal: "Survey backend options.",
    provenance: {
      source_environment: "openclaw",
      captured_at: now,
      project_id: projectId,
    },
  };

  const handoff = {
    id: "rec_handoff_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3X",
    project: projectId,
    type: "handoff",
    title: "Handoff from agent-a",
    status: "latest",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: { files: ["src/graph/graph-schema.ts"] },
    schema_version: 1,
    from: "agent-a",
    to: "agent-b",
    context: "Graph schema foundation is ready.",
    state: "Schema defined; tests passing.",
    next: "Review and merge.",
    structured_handoff: {
      active_task: { id: task.id, revision: task.revision },
    },
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const supersededDecision = {
    id: "rec_decision_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3W",
    project: projectId,
    type: "decision",
    title: "Use RDF-first model",
    status: "superseded",
    summary: "Initial idea was backend-specific.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    decision: "Model the graph as RDF triples.",
    rationale: "Familiar tooling.",
    superseded_by: "rec_decision_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3V",
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: 1,
    },
  };

  const decision = {
    id: "rec_decision_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3V",
    project: projectId,
    type: "decision",
    title: "Use backend-neutral contract",
    status: "accepted",
    summary: "Reject RDF-first to avoid lock-in.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: { files: ["docs/implementation/graph-schema-adr.md"] },
    schema_version: 1,
    decision: "Keep the domain contract independent of any graph backend.",
    rationale: "Preserves backend optionality for #40 and #41.",
    supersedes: [supersededDecision.id],
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const validation = {
    id: "rec_validation_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3U",
    project: projectId,
    type: "validation",
    title: "Graph projection tests pass",
    status: "passed",
    summary: "All node and edge categories verified.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    check: "Graph projection tests",
    result: "passed",
    provenance: {
      source_environment: "ci-node-22",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const failedValidation = {
    id: "rec_validation_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3T",
    project: projectId,
    type: "validation",
    title: "Legacy parser rejects graph nodes",
    status: "failed",
    summary: "Old consumer cannot read new graph types.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    check: "Backward compatibility check",
    result: "failed",
    provenance: {
      source_environment: "ci-node-24",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const commandLog = {
    id: "rec_log_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3S",
    project: projectId,
    type: "log",
    title: "Run graph tests",
    status: "recorded",
    summary: "Executed test suite.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    command: "npm test -- graph",
    exit_code: 0,
    safe_excerpt: "23 tests passed",
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const errorLog = {
    id: "rec_log_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3R",
    project: projectId,
    type: "log",
    title: "Run legacy consumer smoke",
    status: "recorded",
    summary: "Smoke test failed on older package.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    command: "npm run smoke:legacy",
    exit_code: 1,
    safe_excerpt: "Cannot resolve graph module",
    provenance: {
      source_environment: "ci-node-24",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const symbol = {
    id: "rec_custom_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Q",
    project: projectId,
    type: "custom",
    title: "GraphSchema type",
    status: "active",
    summary: "Public graph schema type symbol.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    kind: "symbol",
    body: { name: "GraphSchema", kind: "interface" },
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  const test = {
    id: "rec_custom_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3P",
    project: projectId,
    type: "custom",
    title: "Graph projection test",
    status: "active",
    summary: "Named test fixture.",
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "agent-a",
    tags: [],
    refs: {},
    schema_version: 1,
    kind: "test",
    body: { name: "projects graph deterministically", kind: "vitest" },
    provenance: {
      source_environment: "codex-desktop",
      captured_at: now,
      project_id: projectId,
      task_id: task.id,
      task_revision: task.revision,
    },
  };

  return {
    projectId,
    taskId: task.id,
    relatedTaskId: relatedTask.id,
    handoffId: handoff.id,
    decisionId: decision.id,
    supersededDecisionId: supersededDecision.id,
    validationId: validation.id,
    failedValidationId: failedValidation.id,
    logId: errorLog.id,
    commandLogId: commandLog.id,
    symbolId: symbol.id,
    testId: test.id,
    records: [
      task,
      relatedTask,
      handoff,
      supersededDecision,
      decision,
      validation,
      failedValidation,
      commandLog,
      errorLog,
      symbol,
      test,
    ],
  };
}
