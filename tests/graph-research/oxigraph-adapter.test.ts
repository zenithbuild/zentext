import { describe, expect, it } from "vitest";

import {
  loadGraphIntoOxigraph,
  OxigraphAdapterError,
  OxigraphResearchQueries,
} from "../../src/graph-research/index.js";
import { projectGraph } from "../../src/graph/index.js";
import { describeGraphResearchAdapter } from "./graph-research-acceptance.js";
import { buildGraphFixture } from "../fixtures/graph-fixture.js";

describe("Oxigraph research adapter", () => {
  async function load() {
    const fixture = buildGraphFixture();
    const meta = {
      projectId: fixture.projectId,
      projectName: "zenithbuild/zentext",
      storePath: "/tmp/graph-research-store",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const graph = projectGraph({ meta, records: fixture.records });
    const loaded = loadGraphIntoOxigraph(graph);
    return {
      fixture,
      queries: new OxigraphResearchQueries(loaded),
    };
  }

  describeGraphResearchAdapter("Oxigraph", load);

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
    const meta = {
      projectId: fixture.projectId,
      projectName: "zenithbuild/zentext",
      storePath: "/tmp/graph-research-store",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(() =>
      projectGraph({
        meta,
        records: [...fixture.records, crossProjectRecord],
      }),
    ).toThrow();
  });

  it("safely serializes unusual strings without corrupting SPARQL", async () => {
    const fixture = buildGraphFixture();
    const weirdPath = 'src/"quoted"/path with spaces.ts';
    const taskWithWeirdFile = {
      ...fixture.records.find((r) => r.id === fixture.taskId)!,
      refs: { files: [weirdPath] },
      related: [],
    };
    const meta = {
      projectId: fixture.projectId,
      projectName: "zenithbuild/zentext",
      storePath: "/tmp/graph-research-store",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const graph = projectGraph({ meta, records: [taskWithWeirdFile] });
    const queries = new OxigraphResearchQueries(loadGraphIntoOxigraph(graph));
    const files = await queries.filesForTask(fixture.taskId);
    expect(files.some((f) => f.path === weirdPath)).toBe(true);
  });

  it("reports an OxigraphAdapterError for unknown tasks", async () => {
    const { queries } = await load();
    await expect(queries.filesForTask("rec_task_does_not_exist")).rejects.toThrow(
      OxigraphAdapterError,
    );
  });
});

