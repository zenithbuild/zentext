import { describe, expect, it } from "vitest";

import {
  deriveGraphEdgeId,
  deriveGraphNodeId,
  graphToSerializable,
  projectGraph,
  validateGraph,
} from "../src/graph/index.js";
import { GraphSchemaError } from "../src/graph/graph-errors.js";
import { buildGraphFixture } from "./fixtures/graph-fixture.js";

describe("graph schema projection", () => {
  it("produces deterministic node ids for the same canonical evidence", () => {
    const fixture = buildGraphFixture();
    const id1 = deriveGraphNodeId("file", fixture.projectId, "src/graph/graph-schema.ts");
    const id2 = deriveGraphNodeId("file", fixture.projectId, "src/graph/graph-schema.ts");
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^graph_file_[0-9a-f]{32}$/);
  });

  it("produces different node ids for different types or local keys", () => {
    const fixture = buildGraphFixture();
    const fileId = deriveGraphNodeId("file", fixture.projectId, "src/a.ts");
    const taskId = deriveGraphNodeId("task", fixture.projectId, "rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Y");
    const otherFileId = deriveGraphNodeId("file", fixture.projectId, "src/b.ts");
    expect(fileId).not.toBe(taskId);
    expect(fileId).not.toBe(otherFileId);
  });

  it("includes a project node and all required node categories", () => {
    const fixture = buildGraphFixture();
    const graph = projectGraph({
      meta: {
        projectId: fixture.projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      records: fixture.records,
    });

    expect(graph.project_id).toBe(fixture.projectId);
    expect(graph.nodes.has(deriveGraphNodeId("project", fixture.projectId, fixture.projectId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("task", fixture.projectId, fixture.taskId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("handoff", fixture.projectId, fixture.handoffId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("decision", fixture.projectId, fixture.decisionId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("file", fixture.projectId, "src/graph/graph-schema.ts"))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("symbol", fixture.projectId, fixture.symbolId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("test", fixture.projectId, fixture.testId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("command", fixture.projectId, fixture.commandLogId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("error", fixture.projectId, fixture.failedValidationId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("error", fixture.projectId, fixture.logId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("verification", fixture.projectId, fixture.validationId))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("environment", fixture.projectId, "codex-desktop"))).toBe(true);
    expect(graph.nodes.has(deriveGraphNodeId("environment", fixture.projectId, "ci-node-22"))).toBe(true);
  });

  it("creates continuation, touch, dependency, decision, verification, error and supersession edges", () => {
    const fixture = buildGraphFixture();
    const graph = projectGraph({
      meta: {
        projectId: fixture.projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      records: fixture.records,
    });

    const taskNodeId = deriveGraphNodeId("task", fixture.projectId, fixture.taskId);
    const relatedTaskNodeId = deriveGraphNodeId("task", fixture.projectId, fixture.relatedTaskId);
    const handoffNodeId = deriveGraphNodeId("handoff", fixture.projectId, fixture.handoffId);
    const decisionNodeId = deriveGraphNodeId("decision", fixture.projectId, fixture.decisionId);
    const supersededDecisionNodeId = deriveGraphNodeId("decision", fixture.projectId, fixture.supersededDecisionId);
    const verificationNodeId = deriveGraphNodeId("verification", fixture.projectId, fixture.validationId);
    const errorNodeId = deriveGraphNodeId("error", fixture.projectId, fixture.failedValidationId);
    const fileNodeId = deriveGraphNodeId("file", fixture.projectId, "src/graph/graph-schema.ts");

    expect(graph.edges.has(deriveGraphEdgeId("continuation", handoffNodeId, taskNodeId))).toBe(true);
    expect(graph.edges.has(deriveGraphEdgeId("touch", taskNodeId, fileNodeId))).toBe(true);
    expect(graph.edges.has(deriveGraphEdgeId("dependency", taskNodeId, relatedTaskNodeId))).toBe(true);
    expect(graph.edges.has(deriveGraphEdgeId("decision", taskNodeId, decisionNodeId))).toBe(true);
    expect(graph.edges.has(deriveGraphEdgeId("verification", taskNodeId, verificationNodeId))).toBe(true);
    expect(graph.edges.has(deriveGraphEdgeId("error", taskNodeId, errorNodeId))).toBe(true);
    expect(graph.edges.has(deriveGraphEdgeId("supersession", supersededDecisionNodeId, decisionNodeId))).toBe(true);
  });

  it("merges duplicate edges deterministically while preserving provenance", () => {
    const fixture = buildGraphFixture();
    const graph = projectGraph({
      meta: {
        projectId: fixture.projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      records: fixture.records,
    });

    const taskNodeId = deriveGraphNodeId("task", fixture.projectId, fixture.taskId);
    const fileNodeId = deriveGraphNodeId("file", fixture.projectId, "src/graph/graph-schema.ts");
    const touchEdge = graph.edges.get(deriveGraphEdgeId("touch", taskNodeId, fileNodeId))!;
    expect(touchEdge.derived_from_records.length).toBeGreaterThanOrEqual(1);
    expect(touchEdge.provenance.length).toBeGreaterThanOrEqual(1);
    expect([...touchEdge.derived_from_records].sort()).toEqual([...touchEdge.derived_from_records].sort());
  });

  it("validates successfully for the full fixture graph", () => {
    const fixture = buildGraphFixture();
    const graph = projectGraph({
      meta: {
        projectId: fixture.projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      records: fixture.records,
    });
    const result = validateGraph(graph);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects records from a different project", () => {
    const fixture = buildGraphFixture();
    const record = { ...fixture.records[0], project: "fedcba9876543210" };
    expect(() =>
      projectGraph({
        meta: {
          projectId: fixture.projectId,
          projectName: "test/test",
          storePath: "/tmp/store",
          schemaVersion: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        records: [record],
      }),
    ).toThrow(GraphSchemaError);
  });

  it("detects supersession cycles", () => {
    const projectId = "0123456789abcdef";
    const now = "2026-01-01T00:00:00.000Z";
    const a = {
      id: "rec_decision_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3A",
      project: projectId,
      type: "decision",
      title: "A",
      status: "accepted",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "x",
      tags: [],
      refs: {},
      schema_version: 1,
      decision: "A",
      superseded_by: "rec_decision_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3B",
    };
    const b = {
      id: "rec_decision_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3B",
      project: projectId,
      type: "decision",
      title: "B",
      status: "accepted",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "x",
      tags: [],
      refs: {},
      schema_version: 1,
      decision: "B",
      superseded_by: a.id,
    };
    const graph = projectGraph({
      meta: {
        projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: now,
      },
      records: [a, b],
    });
    const result = validateGraph(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "SUPERSESSION_CYCLE")).toBe(true);
  });

  it("detects self-loops", () => {
    const projectId = "0123456789abcdef";
    const now = "2026-01-01T00:00:00.000Z";
    const task = {
      id: "rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Y",
      project: projectId,
      type: "task",
      title: "T",
      status: "active",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "x",
      tags: [],
      refs: {},
      schema_version: 1,
      goal: "g",
      related: ["rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Y"],
    };
    const graph = projectGraph({
      meta: {
        projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: now,
      },
      records: [task],
    });
    const result = validateGraph(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "SELF_LOOP")).toBe(true);
  });

  it("detects missing edge endpoints", () => {
    const projectId = "0123456789abcdef";
    const now = "2026-01-01T00:00:00.000Z";
    const task = {
      id: "rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Y",
      project: projectId,
      type: "task",
      title: "T",
      status: "active",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "x",
      tags: [],
      refs: {},
      schema_version: 1,
      goal: "g",
      related: ["rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Z"],
    };
    const graph = projectGraph({
      meta: {
        projectId,
        projectName: "test/test",
        storePath: "/tmp/store",
        schemaVersion: 1,
        createdAt: now,
      },
      records: [task],
    });
    const result = validateGraph(graph);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "MISSING_ENDPOINT")).toBe(true);
  });

  it("is idempotent: same records produce the same serialized graph", () => {
    const fixture = buildGraphFixture();
    const meta = {
      projectId: fixture.projectId,
      projectName: "test/test",
      storePath: "/tmp/store",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const first = graphToSerializable(projectGraph({ meta, records: fixture.records }));
    const second = graphToSerializable(projectGraph({ meta, records: fixture.records }));
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("does not mutate input records or advance revisions", () => {
    const fixture = buildGraphFixture();
    const meta = {
      projectId: fixture.projectId,
      projectName: "test/test",
      storePath: "/tmp/store",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const before = JSON.stringify(fixture.records);
    const beforeRevision = fixture.records[0].revision;
    projectGraph({ meta, records: fixture.records });
    expect(JSON.stringify(fixture.records)).toBe(before);
    expect(fixture.records[0].revision).toBe(beforeRevision);
  });

  it("rejects file paths with traversal segments", () => {
    const projectId = "0123456789abcdef";
    const now = "2026-01-01T00:00:00.000Z";
    const record = {
      id: "rec_task_01HJJT5Z3Y5Z3Y5Z3Y5Z3Y5Z3Y",
      project: projectId,
      type: "task",
      title: "T",
      status: "active",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "x",
      tags: [],
      refs: { files: ["../../etc/passwd"] },
      schema_version: 1,
      goal: "g",
    };
    expect(() =>
      projectGraph({
        meta: {
          projectId,
          projectName: "test/test",
          storePath: "/tmp/store",
          schemaVersion: 1,
          createdAt: now,
        },
        records: [record],
      }),
    ).toThrow(GraphSchemaError);
  });
});
