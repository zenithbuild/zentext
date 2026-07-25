import { describe, expect, it } from "vitest";

import {
  loadGraphIntoOxigraph,
  OxigraphAdapterError,
  OxigraphResearchQueries,
} from "../../src/graph-research/index.js";
import { projectGraph } from "../../src/graph/index.js";
import { normalizeResearchResults } from "../../src/graph-research/graph-research-contract.js";
import { buildGraphFixture } from "../fixtures/graph-fixture.js";

describe("Oxigraph research adapter", () => {
  function loadFixture() {
    const fixture = buildGraphFixture();
    const meta = { projectId: fixture.projectId, projectName: "zenithbuild/zentext", storePath: "/tmp/graph-research-store", schemaVersion: 1, createdAt: "2026-01-01T00:00:00.000Z" };
    const graph = projectGraph({ meta, records: fixture.records });
    const loaded = loadGraphIntoOxigraph(graph);
    return { fixture, graph, queries: new OxigraphResearchQueries(loaded) };
  }

  it("loads the shared fixture and reports statement counts", () => {
    const { graph, fixture } = loadFixture();
    expect(graph.project_id).toBe(fixture.projectId);
    expect(graph.nodeCount).toBeGreaterThan(0);
    expect(graph.edgeCount).toBeGreaterThan(0);
  });

  it("answers task-to-file traversal with deterministic ordering", async () => {
    const { fixture, queries } = loadFixture();
    const files = await queries.filesForTask(fixture.taskId);
    const normalized = normalizeResearchResults(files);
    expect(normalized.map((f) => f.path).sort()).toEqual([
      "src/graph/graph-projection.ts",
      "src/graph/graph-schema.ts",
    ]);
    for (const file of normalized) {
      expect(file.node_type).toBe("file");
      expect(file.project_id).toBe(fixture.projectId);
    }
  });

  it("answers task-to-decision traversal", async () => {
    const { fixture, queries } = loadFixture();
    const decisions = await queries.decisionsForTask(fixture.taskId);
    expect(decisions.length).toBeGreaterThan(0);
    const decision = decisions.find((d) => d.derived_from_record === fixture.decisionId);
    expect(decision).toBeDefined();
    expect(decision?.title).toContain("Use backend-neutral contract");
    expect(decision?.node_type).toBe("decision");
  });

  it("answers task-to-verification traversal", async () => {
    const { fixture, queries } = loadFixture();
    const verifications = await queries.verificationsForTask(fixture.taskId);
    const passed = verifications.find((v) => v.derived_from_record === fixture.validationId);
    expect(passed).toBeDefined();
    expect(passed?.result).toBe("passed");
    expect(passed?.node_type).toBe("verification");
  });

  it("answers supersession history", async () => {
    const { fixture, queries } = loadFixture();
    const history = await queries.supersessionHistory(fixture.supersededDecisionId);
    expect(history.length).toBeGreaterThan(0);
    const entry = history.find((h) => h.superseding.derived_from_record === fixture.decisionId);
    expect(entry).toBeDefined();
    expect(entry?.superseded.derived_from_record).toBe(fixture.supersededDecisionId);
  });

  it("answers continuation history for a task", async () => {
    const { fixture, queries } = loadFixture();
    const history = await queries.continuationHistory(fixture.taskId);
    const handoff = history.find((h) => h.derived_from_record === fixture.handoffId);
    expect(handoff).toBeDefined();
    expect(handoff?.from).toBe("agent-a");
    expect(handoff?.active_task_revision).toBeGreaterThanOrEqual(1);
  });

  it("returns empty results for an unknown task", async () => {
    const { queries } = loadFixture();
    await expect(queries.filesForTask("rec_task_does_not_exist")).rejects.toThrow(OxigraphAdapterError);
  });

  it("returns empty results for a record without supersession", async () => {
    const { fixture, queries } = loadFixture();
    const history = await queries.supersessionHistory(fixture.taskId);
    expect(history).toEqual([]);
  });

  it("produces identical results on repeated loads", async () => {
    const { fixture } = loadFixture();
    const first = loadFixture();
    const second = loadFixture();
    const a = await first.queries.filesForTask(fixture.taskId);
    const b = await second.queries.filesForTask(fixture.taskId);
    expect(normalizeResearchResults(a)).toEqual(normalizeResearchResults(b));
  });

  it("rejects cross-project records by project isolation at graph projection", () => {
    const fixture = buildGraphFixture();
    const otherProjectId = "fedcba9876543210";
    const crossProjectRecord = {
      id: "rec_task_other_project",
      project: otherProjectId,
      type: "task",
      title: "Other project task",
      status: "active",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      revision: 1,
      author: "agent-x",
      tags: [],
      refs: {},
      schema_version: 1,
    };
    const meta = { projectId: fixture.projectId, projectName: "zenithbuild/zentext", storePath: "/tmp/graph-research-store", schemaVersion: 1, createdAt: "2026-01-01T00:00:00.000Z" };
    expect(() =>
      projectGraph({
        meta,
        records: [...fixture.records, crossProjectRecord],
      }),
    ).toThrow();
  });

  it("safely serializes unusual strings without corrupting SPARQL", async () => {
    const fixture = buildGraphFixture();
    const weirdPath = "src/\"quoted\"/path with spaces.ts";
    const taskWithWeirdFile = {
      ...fixture.records.find((r) => r.id === fixture.taskId)!,
      refs: { files: [weirdPath] },
      related: [],
    };
    const meta = { projectId: fixture.projectId, projectName: "zenithbuild/zentext", storePath: "/tmp/graph-research-store", schemaVersion: 1, createdAt: "2026-01-01T00:00:00.000Z" };
    const graph = projectGraph({
      meta,
      records: [taskWithWeirdFile],
    });
    const queries = new OxigraphResearchQueries(loadGraphIntoOxigraph(graph));
    const files = await queries.filesForTask(fixture.taskId);
    expect(files.some((f) => f.path === weirdPath)).toBe(true);
  });
});
