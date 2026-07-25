import { createHash } from "node:crypto";

/**
 * Deterministic synthetic dataset generator for issue #42 graph benchmarks.
 *
 * Produces canonical MemoryStore-like records that projectGraph() can consume.
 * Seeds are explicit; scales are configurable; all records share one project.
 */

const FIXED_PROJECT_ID = "fedcba9876543210";

export function datasetLabel(scale) {
  return `bench-${scale}`;
}

export function deriveRecordId(type, index, seed) {
  const hash = createHash("sha256")
    .update(`${seed}:${type}:${index}`)
    .digest("hex")
    .slice(0, 24);
  return `rec_${type}_01${hash}`;
}

export function generateGraphDataset(scale, seed = "zentext-benchmark-2026") {
  const target = scale === "fixture" ? 11 : scale === "small" ? 100 : scale === "medium" ? 1000 : scale === "large" ? 10000 : Number(scale);
  if (!Number.isFinite(target) || target < 1) {
    throw new Error(`Unsupported benchmark scale: ${scale}`);
  }

  const projectId = FIXED_PROJECT_ID;
  const now = "2026-07-25T00:00:00.000Z";
  const records = [];

  // Task is always record 0 so the benchmark has a stable anchor.
  const taskId = deriveRecordId("task", 0, seed);
  records.push({
    id: taskId,
    project: projectId,
    type: "task",
    title: `Benchmark task ${scale}`,
    status: "active",
    summary: `Synthetic task for ${scale} benchmark scale`,
    created_at: now,
    updated_at: now,
    revision: 1,
    author: "benchmark",
    tags: ["benchmark", scale],
    refs: { files: ["src/benchmark/entry.ts"] },
    schema_version: 1,
    goal: "Provide a stable anchor for graph traversal queries.",
    next: "Run queries.",
    related: [],
    provenance: {
      source_environment: "benchmark",
      captured_at: now,
      project_id: projectId,
    },
  });

  // Decisions and verifications proportional to scale.
  const decisionCount = Math.max(1, Math.floor(target * 0.20));
  const validationCount = Math.max(1, Math.floor(target * 0.15));
  const logCount = Math.max(1, Math.floor(target * 0.25));
  const handoffCount = Math.max(1, Math.floor(target * 0.05));

  const decisionIds = [];
  for (let i = 0; i < decisionCount; i++) {
    const id = deriveRecordId("decision", i + 1, seed);
    decisionIds.push(id);
    records.push({
      id,
      project: projectId,
      type: "decision",
      title: `Decision ${i}`,
      status: i === 0 ? "accepted" : "proposed",
      summary: "Benchmark decision",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "benchmark",
      tags: [],
      refs: { files: [`src/decision/${i}.md`] },
      schema_version: 1,
      decision: `Decision content ${i}`,
      rationale: `Rationale ${i}`,
      provenance: {
        source_environment: "benchmark",
        captured_at: now,
        project_id: projectId,
        task_id: taskId,
        task_revision: 1,
      },
    });
  }

  for (let i = 0; i < validationCount; i++) {
    records.push({
      id: deriveRecordId("validation", i + 1, seed),
      project: projectId,
      type: "validation",
      title: `Validation ${i}`,
      status: "recorded",
      summary: "Benchmark validation",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "benchmark",
      tags: [],
      refs: {},
      schema_version: 1,
      check: `Check ${i}`,
      result: i % 5 === 0 ? "failed" : "passed",
      provenance: {
        source_environment: "benchmark",
        captured_at: now,
        project_id: projectId,
        task_id: taskId,
        task_revision: 1,
      },
    });
  }

  for (let i = 0; i < logCount; i++) {
    records.push({
      id: deriveRecordId("log", i + 1, seed),
      project: projectId,
      type: "log",
      title: `Log ${i}`,
      status: "recorded",
      summary: "Benchmark command log",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "benchmark",
      tags: [],
      refs: { files: [`src/log/${i}.sh`] },
      schema_version: 1,
      command: `echo ${i}`,
      exit_code: i % 10 === 0 ? 1 : 0,
      safe_excerpt: `Log excerpt ${i}`,
      provenance: {
        source_environment: "benchmark",
        captured_at: now,
        project_id: projectId,
        task_id: taskId,
        task_revision: 1,
      },
    });
  }

  for (let i = 0; i < handoffCount; i++) {
    records.push({
      id: deriveRecordId("handoff", i + 1, seed),
      project: projectId,
      type: "handoff",
      title: `Handoff ${i}`,
      status: "latest",
      summary: "Benchmark handoff",
      created_at: now,
      updated_at: now,
      revision: 1,
      author: "benchmark",
      tags: [],
      refs: { files: [`src/handoff/${i}.md`] },
      schema_version: 1,
      from: "agent-a",
      to: "agent-b",
      context: "Benchmark context",
      state: "Benchmark state",
      next: "Continue benchmark",
      structured_handoff: {
        active_task: { id: taskId, revision: 1 },
      },
      provenance: {
        source_environment: "benchmark",
        captured_at: now,
        project_id: projectId,
        task_id: taskId,
        task_revision: 1,
      },
    });
  }

  // Create a supersession chain across a subset of decisions for stable history.
  for (let i = 1; i < decisionIds.length; i++) {
    records.find((r) => r.id === decisionIds[i]).supersedes = [decisionIds[i - 1]];
    records.find((r) => r.id === decisionIds[i - 1]).superseded_by = decisionIds[i];
  }

  return { projectId, taskId, records, meta: buildMeta(projectId, scale) };
}

function buildMeta(projectId, scale) {
  return {
    projectId,
    projectName: `benchmark/${scale}`,
    storePath: `/tmp/zentext-benchmark-${scale}`,
    schemaVersion: 1,
    createdAt: "2026-07-25T00:00:00.000Z",
  };
}

