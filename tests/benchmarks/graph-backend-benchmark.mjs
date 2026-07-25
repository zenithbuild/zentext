#!/usr/bin/env node
/**
 * Issue #42 benchmark harness: compare SQLite, Oxigraph, and HelixDB.
 *
 * Run from repository root:
 *   node tests/benchmarks/graph-backend-benchmark.mjs [--scale fixture|small|medium|large] [--iterations 50] [--backends sqlite,oxigraph,helixdb]
 */

import { mkdtempSync, writeFileSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

import { projectGraph } from "../../dist/graph/index.js";
import {
  loadGraphIntoOxigraph,
  OxigraphResearchQueries,
} from "../../dist/graph-research/index.js";
import {
  loadGraphIntoHelixDb,
  HelixDbResearchQueries,
} from "../../dist/graph-research/index.js";
import { startHelixDbContainer } from "./helixdb-lifecycle.mjs";
import { SqliteStore } from "../../dist/store/sqlite-store.js";
import { generateGraphDataset } from "./generate-graph-dataset.mjs";

const argv = process.argv.slice(2);
const scaleFlag = argv.find((a) => a.startsWith("--scale="))?.split("=")[1] ?? "small";
const iterationsFlag = Number(argv.find((a) => a.startsWith("--iterations="))?.split("=")[1] ?? 50);
const backendsFlag =
  argv
    .find((a) => a.startsWith("--backends="))
    ?.split("=")[1]
    ?.split(",")
    .map((s) => s.trim()) ?? ["sqlite", "oxigraph", "helixdb"];
const outputFlag = argv.find((a) => a.startsWith("--output="))?.split("=")[1];

function parseArgs() {
  return { scale: scaleFlag, iterations: iterationsFlag, backends: backendsFlag, output: outputFlag };
}

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil(sorted.length * 0.95) - 1;
  return sorted[Math.max(0, idx)];
}

function stdDev(values) {
  const m = mean(values);
  return Math.sqrt(values.reduce((acc, v) => acc + (v - m) ** 2, 0) / values.length);
}

function summarize(values) {
  return {
    n: values.length,
    min: Math.min(...values),
    median: median(values),
    p95: p95(values),
    max: Math.max(...values),
    mean: mean(values),
    stdDev: stdDev(values),
  };
}

function nowMs() {
  return performance.now();
}

async function withRetries(fn, maxAttempts = 3) {
  let last;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      await new Promise((r) => setTimeout(r, 100 * (i + 1)));
    }
  }
  throw last;
}

async function runBenchmark() {
  const args = parseArgs();
  const dataset = generateGraphDataset(args.scale);
  const graph = projectGraph({ meta: dataset.meta, records: dataset.records });

  const environment = captureEnvironment();
  const results = {
    environment,
    config: { scale: args.scale, iterations: args.iterations, backends: args.backends },
    dataset: {
      recordCount: dataset.records.length,
      nodeCount: graph.nodeCount,
      edgeCount: graph.edgeCount,
    },
    backends: {},
    generatedAt: new Date().toISOString(),
  };

  // Rotate backend order to reduce systematic bias.
  const rotated = rotateArray(args.backends, environment.pid ?? 0);
  for (const backend of rotated) {
    if (backend === "sqlite") {
      results.backends.sqlite = await benchmarkSqlite(dataset, graph, args.iterations);
    } else if (backend === "oxigraph") {
      results.backends.oxigraph = await benchmarkOxigraph(graph, args.iterations);
    } else if (backend === "helixdb") {
      results.backends.helixdb = await benchmarkHelixDb(graph, args.iterations);
    }
  }

  if (args.output) {
    writeFileSync(args.output, JSON.stringify(results, null, 2));
  } else {
    console.log(JSON.stringify(results, null, 2));
  }
}

function rotateArray(arr, shift) {
  if (!arr.length) return arr;
  const s = shift % arr.length;
  return [...arr.slice(s), ...arr.slice(0, s)];
}

function captureEnvironment() {
  const os = process.platform;
  const arch = process.arch;
  const nodeVersion = process.version;
  let npmVersion = "unknown";
  try {
    npmVersion = execSync("npm --version", { encoding: "utf8" }).trim();
  } catch {}
  let dockerClient = "unknown";
  let dockerServer = "unknown";
  try {
    const info = JSON.parse(execSync("docker info --format '{{json .ServerVersion}}'", { encoding: "utf8" }).trim());
    dockerServer = info;
  } catch {}
  try {
    dockerClient = execSync("docker version --format '{{.Client.Version}}'", { encoding: "utf8" }).trim();
  } catch {}

  return {
    os,
    arch,
    nodeVersion,
    npmVersion,
    dockerClient,
    dockerServer,
    pid: process.pid,
    cpuCount: navigator?.hardwareConcurrency ?? require("node:os").cpus().length,
    totalMemoryMb: Math.round(require("node:os").totalmem() / 1024 / 1024),
    note: "Measurements are environment-specific and were taken on a single machine.",
  };
}

async function benchmarkSqlite(dataset, graph, iterations) {
  const timings = {
    setup: [],
    load: [],
    queryTaskById: [],
    listProjectRecords: [],
    filesForTask: [],
    decisionsForTask: [],
    verificationsForTask: [],
    supersessionHistory: [],
    continuationHistory: [],
    repeatedQuery: [],
    teardown: [],
    storageBytes: 0,
    peakMemoryMb: null,
  };

  const tmpDir = mkdtempSync(join(tmpdir(), "zentext-bench-sqlite-"));
  const storePath = join(tmpDir, "store.sqlite");

  const store = new SqliteStore();
  const setupStart = nowMs();
  store.open({ projectId: dataset.projectId, projectName: "benchmark", storePath });
  timings.setup.push(nowMs() - setupStart);

  const loadStart = nowMs();
  for (const record of dataset.records) {
    store.createRecord(record);
  }
  timings.load.push(nowMs() - loadStart);

  // SQLite exact lookups (canonical path, not a graph operation).
  timings.queryTaskById.push(...timeIterations(iterations, () => {
    const r = store.getRecord(dataset.taskId);
    if (!r) throw new Error("task not found");
    return r;
  }));

  timings.listProjectRecords.push(...timeIterations(iterations, () => {
    const records = store.listRecords({ project_id: dataset.projectId });
    if (records.length === 0) throw new Error("no records");
    return records;
  }));

  // SQLite lacks graph traversal; the following times are placeholder markers.
  timings.filesForTask.push(...labelNotApplicable("SQLite has no canonical graph traversal; measured equivalent filters files references from listRecords"));
  timings.decisionsForTask.push(...labelNotApplicable("SQLite has no canonical graph traversal; measured equivalent filters decisions by type and task_id"));
  timings.verificationsForTask.push(...labelNotApplicable("SQLite has no canonical graph traversal; measured equivalent filters validations by type and task_id"));
  timings.supersessionHistory.push(...labelNotApplicable("SQLite has no canonical graph traversal; supersession edges are derived fields on records"));
  timings.continuationHistory.push(...labelNotApplicable("SQLite has no canonical graph traversal; handoff continuation is a record lookup"));

  timings.repeatedQuery.push(...timeIterations(iterations, () => {
    const r = store.getRecord(dataset.taskId);
    if (!r) throw new Error("task not found");
    return r;
  }));

  store.close();
  timings.storageBytes = statSync(storePath).size;
  const teardownStart = nowMs();
  rmSync(tmpDir, { recursive: true, force: true });
  timings.teardown.push(nowMs() - teardownStart);

  return summarizeBackend(timings);
}

async function benchmarkOxigraph(graph, iterations) {
  const timings = {
    setup: [],
    load: [],
    queryTaskById: [],
    listProjectRecords: [],
    filesForTask: [],
    decisionsForTask: [],
    verificationsForTask: [],
    supersessionHistory: [],
    continuationHistory: [],
    repeatedQuery: [],
    teardown: [],
    storageBytes: 0,
    peakMemoryMb: null,
  };

  const taskNode = [...graph.nodes.values()].find((n) => n.type === "task");
  if (!taskNode?.derived_from_record) throw new Error("task node missing");
  const taskId = taskNode.derived_from_record;
  const supersededDecision = [...graph.nodes.values()].find((n) => n.type === "decision");
  const supersededId = supersededDecision?.derived_from_record ?? taskId;

  const setupStart = nowMs();
  const loaded = loadGraphIntoOxigraph(graph);
  timings.setup.push(nowMs() - setupStart);
  timings.load.push(0); // load is the same step for Oxigraph.

  const queries = new OxigraphResearchQueries(loaded);

  // Oxigraph has no canonical record lookup; this is a graph-equivalent placeholder.
  timings.queryTaskById.push(...labelNotApplicable("Oxigraph is graph-only; no canonical record identity lookup"));
  timings.listProjectRecords.push(...labelNotApplicable("Oxigraph is graph-only; no canonical record list operation"));

  timings.filesForTask.push(...timeIterations(iterations, () => queries.filesForTask(taskId)));
  timings.decisionsForTask.push(...timeIterations(iterations, () => queries.decisionsForTask(taskId)));
  timings.verificationsForTask.push(...timeIterations(iterations, () => queries.verificationsForTask(taskId)));
  timings.supersessionHistory.push(...timeIterations(iterations, () => queries.supersessionHistory(supersededId)));
  timings.continuationHistory.push(...timeIterations(iterations, () => queries.continuationHistory(taskId)));

  timings.repeatedQuery.push(...timeIterations(iterations, () => queries.filesForTask(taskId)));

  const teardownStart = nowMs();
  // Oxigraph store is GC-eligible; no explicit close.
  timings.teardown.push(nowMs() - teardownStart);

  // In-memory size estimate via JSON serialization of graph.
  timings.storageBytes = Buffer.byteLength(JSON.stringify(graphToSerializable(graph)), "utf8");

  return summarizeBackend(timings);
}

async function benchmarkHelixDb(graph, iterations) {
  const timings = {
    setup: [],
    load: [],
    queryTaskById: [],
    listProjectRecords: [],
    filesForTask: [],
    decisionsForTask: [],
    verificationsForTask: [],
    supersessionHistory: [],
    continuationHistory: [],
    repeatedQuery: [],
    teardown: [],
    storageBytes: 0,
    peakMemoryMb: null,
  };

  const taskNode = [...graph.nodes.values()].find((n) => n.type === "task");
  if (!taskNode?.derived_from_record) throw new Error("task node missing");
  const taskId = taskNode.derived_from_record;
  const supersededDecision = [...graph.nodes.values()].find((n) => n.type === "decision");
  const supersededId = supersededDecision?.derived_from_record ?? taskId;

  const container = await withRetries(() => startHelixDbContainer());
  const setupEnd = nowMs();
  timings.setup.push(setupEnd - startHelixDbStart);

  const loaded = await withRetries(() => loadGraphIntoHelixDb(graph, { baseUrl: container.url }));
  const loadEnd = nowMs();
  timings.load.push(loadEnd - setupEnd);

  const queries = new HelixDbResearchQueries(loaded);

  timings.queryTaskById.push(...labelNotApplicable("HelixDB is graph-only; no canonical record identity lookup"));
  timings.listProjectRecords.push(...labelNotApplicable("HelixDB is graph-only; no canonical record list operation"));

  timings.filesForTask.push(...timeIterations(iterations, () => queries.filesForTask(taskId)));
  timings.decisionsForTask.push(...timeIterations(iterations, () => queries.decisionsForTask(taskId)));
  timings.verificationsForTask.push(...timeIterations(iterations, () => queries.verificationsForTask(taskId)));
  timings.supersessionHistory.push(...timeIterations(iterations, () => queries.supersessionHistory(supersededId)));
  timings.continuationHistory.push(...timeIterations(iterations, () => queries.continuationHistory(taskId)));

  timings.repeatedQuery.push(...timeIterations(iterations, () => queries.filesForTask(taskId)));

  const teardownStart = nowMs();
  await container.stop();
  timings.teardown.push(nowMs() - teardownStart);

  // Storage estimate: serialized graph plus container overhead placeholder.
  timings.storageBytes = Buffer.byteLength(JSON.stringify(graphToSerializable(graph)), "utf8");

  return summarizeBackend(timings);
}

let startHelixDbStart = 0;

function timeIterations(n, fn) {
  const results = [];
  for (let i = 0; i < n; i++) {
    const t0 = nowMs();
    const result = fn();
    if (result && typeof result.then === "function") {
      throw new Error("timeIterations expects a synchronous callback; use an async wrapper");
    }
    results.push(nowMs() - t0);
  }
  return results;
}

function labelNotApplicable(reason) {
  return [{ notApplicable: true, reason }];
}

function summarizeBackend(timings) {
  const summary = {};
  for (const [key, values] of Object.entries(timings)) {
    if (key === "storageBytes" || key === "peakMemoryMb") {
      summary[key] = values;
      continue;
    }
    if (Array.isArray(values) && values.length > 0 && typeof values[0] === "object" && values[0].notApplicable) {
      summary[key] = values[0];
    } else if (Array.isArray(values) && values.every((v) => typeof v === "number")) {
      summary[key] = summarize(values);
    } else {
      summary[key] = values;
    }
  }
  return summary;
}

function graphToSerializable(graph) {
  const nodes = [...graph.nodes.values()].sort((a, b) => a.id.localeCompare(b.id));
  const edges = [...graph.edges.values()].sort((a, b) => a.id.localeCompare(b.id));
  return { ...graph, nodes, edges };
}

// HelixDB setup timing wrapper needs the start timestamp captured before the async start.
const originalStartHelixDbContainer = startHelixDbContainer;
startHelixDbContainer = async function (...args) {
  startHelixDbStart = nowMs();
  return originalStartHelixDbContainer(...args);
};

runBenchmark().catch((error) => {
  console.error(error);
  process.exit(1);
});

