/**
 * Backend-neutral semantic acceptance harness for graph research adapters.
 *
 * Both the Oxigraph and HelixDB proof of concepts run these assertions against
 * the shared fixture so that normalized answers remain comparable.
 */

import { afterEach, describe, expect, it } from "vitest";

import {
  type GraphResearchQueries,
  normalizeResearchResults,
} from "../../src/graph-research/graph-research-contract.js";
import { type GraphFixture } from "../fixtures/graph-fixture.js";

export interface LoadedGraphResearchQueries {
  queries: GraphResearchQueries;
  fixture: GraphFixture;
  dispose?: () => Promise<void> | void;
}

export function describeGraphResearchAdapter(
  adapterName: string,
  load: () => Promise<LoadedGraphResearchQueries>,
) {
  describe(`${adapterName} graph research acceptance`, () => {
    async function loadOnce() {
      const loaded = await load();
      if (loaded.dispose) {
        // Ensure the resource is cleaned up after the current test.
        afterEach(async () => {
          await loaded.dispose?.();
        });
      }
      return loaded;
    }

    it("answers task-to-file traversal with deterministic ordering", async () => {
      const { fixture, queries } = await loadOnce();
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
      const { fixture, queries } = await loadOnce();
      const decisions = await queries.decisionsForTask(fixture.taskId);
      expect(decisions.length).toBeGreaterThan(0);
      const decision = decisions.find((d) => d.derived_from_record === fixture.decisionId);
      expect(decision).toBeDefined();
      expect(decision?.title).toContain("Use backend-neutral contract");
      expect(decision?.node_type).toBe("decision");
    });

    it("answers task-to-verification traversal", async () => {
      const { fixture, queries } = await loadOnce();
      const verifications = await queries.verificationsForTask(fixture.taskId);
      const passed = verifications.find((v) => v.derived_from_record === fixture.validationId);
      expect(passed).toBeDefined();
      expect(passed?.result).toBe("passed");
      expect(passed?.node_type).toBe("verification");
    });

    it("answers supersession history", async () => {
      const { fixture, queries } = await loadOnce();
      const history = await queries.supersessionHistory(fixture.supersededDecisionId);
      expect(history.length).toBeGreaterThan(0);
      const entry = history.find(
        (h) => h.superseding.derived_from_record === fixture.decisionId,
      );
      expect(entry).toBeDefined();
      expect(entry?.superseded.derived_from_record).toBe(fixture.supersededDecisionId);
    });

    it("answers continuation history for a task", async () => {
      const { fixture, queries } = await loadOnce();
      const history = await queries.continuationHistory(fixture.taskId);
      const handoff = history.find((h) => h.derived_from_record === fixture.handoffId);
      expect(handoff).toBeDefined();
      expect(handoff?.from).toBe("agent-a");
      expect(handoff?.active_task_revision).toBeGreaterThanOrEqual(1);
    });

    it("rejects an unknown task", async () => {
      const { queries } = await loadOnce();
      await expect(queries.filesForTask("rec_task_does_not_exist")).rejects.toThrow();
    });

    it("returns empty supersession history for a record without supersession", async () => {
      const { fixture, queries } = await loadOnce();
      const history = await queries.supersessionHistory(fixture.taskId);
      expect(history).toEqual([]);
    });

    it("produces identical results on repeated loads", async () => {
      const { fixture } = await loadOnce();
      const first = await load();
      const second = await load();
      try {
        const a = await first.queries.filesForTask(fixture.taskId);
        const b = await second.queries.filesForTask(fixture.taskId);
        expect(normalizeResearchResults(a)).toEqual(normalizeResearchResults(b));
      } finally {
        await first.dispose?.();
        await second.dispose?.();
      }
    });

  });
}
