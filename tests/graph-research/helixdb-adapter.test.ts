import { afterAll, describe, expect, it } from "vitest";

import {
  HelixDbAdapterError,
  HelixDbResearchQueries,
  loadGraphIntoHelixDb,
} from "../../src/graph-research/index.js";
import { projectGraph } from "../../src/graph/index.js";
import {
  describeGraphResearchAdapter,
  type LoadedGraphResearchQueries,
} from "./graph-research-acceptance.js";
import { startHelixDbContainer } from "./helixdb-lifecycle.js";
import { buildGraphFixture } from "../fixtures/graph-fixture.js";

describe("HelixDB research adapter", () => {
  const containers: Array<{ stop(): Promise<void> }> = [];

  afterAll(async () => {
    await Promise.all(containers.map((c) => c.stop().catch(() => undefined)));
  });

  async function load(graphOverride?: ReturnType<typeof projectGraph>): Promise<LoadedGraphResearchQueries> {
    const fixture = buildGraphFixture();
    const meta = {
      projectId: fixture.projectId,
      projectName: "zenithbuild/zentext",
      storePath: "/tmp/graph-research-store",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const graph = graphOverride ?? projectGraph({ meta, records: fixture.records });
    const container = await startHelixDbContainer();
    containers.push(container);
    const loaded = await loadGraphIntoHelixDb(graph, { baseUrl: container.url });
    return {
      fixture,
      queries: new HelixDbResearchQueries(loaded),
      dispose: () => container.stop(),
    };
  }

  describeGraphResearchAdapter("HelixDB", load);

  it("preserves project isolation when two project graphs share one HelixDB instance", async () => {
    const fixtureA = buildGraphFixture();
    const projectBId = "fedcba9876543210";
    const taskB = {
      ...fixtureA.records.find((r) => r.id === fixtureA.taskId)!,
      id: "rec_task_project_b",
      project: projectBId,
      refs: { files: ["src/project-b/file.ts"] },
      related: [],
    };
    const metaA = {
      projectId: fixtureA.projectId,
      projectName: "zenithbuild/zentext",
      storePath: "/tmp/graph-research-store-a",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const metaB = {
      projectId: projectBId,
      projectName: "other/project",
      storePath: "/tmp/graph-research-store-b",
      schemaVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const graphA = projectGraph({ meta: metaA, records: fixtureA.records });
    const graphB = projectGraph({ meta: metaB, records: [taskB] });

    const container = await startHelixDbContainer();
    containers.push(container);
    const loadedA = await loadGraphIntoHelixDb(graphA, { baseUrl: container.url });
    await loadGraphIntoHelixDb(graphB, { baseUrl: container.url });

    // Query project A and ensure no project B files leak in.
    const queriesA = new HelixDbResearchQueries(loadedA);

    const files = await queriesA.filesForTask(fixtureA.taskId);
    expect(files.map((f) => f.path)).not.toContain("src/project-b/file.ts");
    for (const file of files) {
      expect(file.project_id).toBe(fixtureA.projectId);
    }
  });

  it("safely serializes unusual strings", async () => {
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
    const { queries, dispose } = await load(graph);
    try {
      const files = await queries.filesForTask(fixture.taskId);
      expect(files.some((f) => f.path === weirdPath)).toBe(true);
    } finally {
      await dispose?.();
    }
  });

  it("reports a HelixDbAdapterError for unknown tasks", async () => {
    const { queries, dispose } = await load();
    try {
      await expect(queries.filesForTask("rec_task_does_not_exist")).rejects.toThrow(
        HelixDbAdapterError,
      );
    } finally {
      await dispose?.();
    }
  });
});

