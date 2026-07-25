/**
 * Experimental HelixDB adapter for Zentext graph research.
 *
 * This adapter loads the backend-neutral Zentext graph into a disposable
 * HelixDB instance, executes property-graph queries using the HelixDB TypeScript
 * DSL, and returns backend-neutral results defined by the shared
 * graph-research contract.
 *
 * MemoryStore canonical records remain the only writable source of truth.
 * The HelixDB store is rebuildable from `projectGraph(...)`.
 */

import {
  Client,
  type PropertyValueInput,
  g,
  NodeRef,
  Order,
  PropertyInput,
  PropertyProjection,
  PropertyValue,
  SourcePredicate,
  defineParams,
  param,
  readBatch,
  writeBatch,
} from "@helix-db/helix-db";

import {
  type GraphEdge,
  type GraphNode,
  type ProjectGraph,
} from "../graph/graph-schema.js";
import { validateGraph } from "../graph/graph-validation.js";
import {
  type GraphContinuationResult,
  type GraphResearchQueries,
  type GraphResearchReference,
  type GraphSupersessionResult,
  type GraphTaskDecisionResult,
  type GraphTaskFileResult,
  type GraphTaskVerificationResult,
} from "./graph-research-contract.js";

export const HELIXDB_ADAPTER_VERSION = 1;

export interface HelixDbAdapterOptions {
  /** Base URL of a running HelixDB instance. Defaults to the local dev port. */
  baseUrl?: string;
  /** Optional API key for cloud instances. */
  apiKey?: string;
}

export interface HelixDbLoadResult {
  client: Client;
  graph: ProjectGraph;
  baseUrl: string;
  nodeCount: number;
  edgeCount: number;
}

export class HelixDbAdapterError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HelixDbAdapterError";
  }
}

function makeBaseUrl(options?: HelixDbAdapterOptions): string {
  return options?.baseUrl ?? "http://localhost:6969";
}

function makeClient(options?: HelixDbAdapterOptions): Client {
  const client = new Client(makeBaseUrl(options));
  if (options?.apiKey) {
    return client.withApiKey(options.apiKey);
  }
  return client;
}

function nodeVarName(nodeId: string): string {
  return `n_${nodeId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

function edgeVarName(edgeId: string): string {
  return `e_${edgeId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

function toPropertyValue(value: unknown): PropertyValue {
  if (typeof value === "string") return PropertyValue.string(value);
  if (typeof value === "boolean") return PropertyValue.bool(value);
  if (typeof value === "number" && Number.isInteger(value)) {
    return PropertyValue.i64(value);
  }
  if (typeof value === "number") return PropertyValue.f64(value);
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
    return PropertyValue.stringArray(value as string[]);
  }
  if (Array.isArray(value)) {
    return PropertyValue.array(value.map(toPropertyValue));
  }
  if (typeof value === "object" && value !== null) {
    const entries: Record<string, PropertyValueInput> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      entries[k] = toPropertyValue(v);
    }
    return PropertyValue.object(entries);
  }
  return PropertyValue.string(String(value));
}

function toPropertyInput(value: unknown): PropertyInput {
  return PropertyInput.value(toPropertyValue(value));
}

function nodeBaseProperties(node: GraphNode): Array<[string, PropertyInput]> {
  const props: Array<[string, PropertyInput]> = [
    ["node_id", PropertyInput.value(PropertyValue.string(node.id))],
    ["project_id", PropertyInput.value(PropertyValue.string(node.project_id))],
    ["schema_version", PropertyInput.value(PropertyValue.i64(node.schema_version))],
    ["projection_version", PropertyInput.value(PropertyValue.i64(node.projection_version))],
  ];
  if (node.derived_from_record) {
    props.push([
      "derived_from_record",
      PropertyInput.value(PropertyValue.string(node.derived_from_record)),
    ]);
  }
  return props;
}

function nodeProperties(node: GraphNode): Array<[string, PropertyInput]> {
  const skip = new Set([
    "id",
    "type",
    "project_id",
    "schema_version",
    "projection_version",
    "derived_from_record",
    "provenance",
  ]);
  const props = nodeBaseProperties(node);
  for (const [key, val] of Object.entries(node)) {
    if (skip.has(key)) continue;
    if (val === undefined || val === null) continue;
    props.push([key, toPropertyInput(val)]);
  }
  return props;
}

function edgeProperties(edge: GraphEdge): Array<[string, PropertyInput]> {
  return [
    ["edge_id", PropertyInput.value(PropertyValue.string(edge.id))],
    ["project_id", PropertyInput.value(PropertyValue.string(edge.project_id))],
    ["schema_version", PropertyInput.value(PropertyValue.i64(edge.schema_version))],
    ["projection_version", PropertyInput.value(PropertyValue.i64(edge.projection_version))],
    ["type", PropertyInput.value(PropertyValue.string(edge.type))],
    [
      "derived_from_records",
      PropertyInput.value(PropertyValue.stringArray(edge.derived_from_records)),
    ],
  ];
}

/**
 * Serialize a validated Zentext graph into HelixDB node and edge mutations.
 *
 * Internal HelixDB identifiers are not canonical; every node retains the
 * deterministic Zentext `node_id` property so results can be mapped back.
 */
export async function loadGraphIntoHelixDb(
  graph: ProjectGraph,
  options?: HelixDbAdapterOptions,
): Promise<HelixDbLoadResult> {
  const validation = validateGraph(graph);
  if (!validation.valid) {
    throw new HelixDbAdapterError(
      `Invalid graph: ${validation.errors[0]?.message}`,
      "INVALID_GRAPH",
      { errors: validation.errors.map((e) => ({ code: e.code, message: e.message })) },
    );
  }

  const client = makeClient(options);

  // Build a single write batch that adds every node, then every edge.
  let batch = writeBatch();
  const nodeVars = new Map<string, string>();

  for (const node of graph.nodes.values()) {
    const varName = nodeVarName(node.id);
    nodeVars.set(node.id, varName);
    batch = batch.varAs(varName, g().addN(node.type, nodeProperties(node)));
  }

  for (const edge of graph.edges.values()) {
    const srcVar = nodeVars.get(edge.source);
    const tgtVar = nodeVars.get(edge.target);
    if (!srcVar || !tgtVar) {
      // Validation already guarantees endpoints exist; this is defensive.
      continue;
    }
    batch = batch.varAs(
      edgeVarName(edge.id),
      g().n(NodeRef.var(srcVar)).addE(edge.type, NodeRef.var(tgtVar), edgeProperties(edge)),
    );
  }

  await client.query().dynamic(batch.toDynamicRequest()).send();

  return {
    client,
    graph,
    baseUrl: makeBaseUrl(options),
    nodeCount: graph.nodeCount,
    edgeCount: graph.edgeCount,
  };
}

interface HelixProjectedResult<T> {
  properties: T[];
}

function unwrapProjected<T>(value: unknown): T[] {
  const projected = value as { properties?: T[] } | undefined;
  return projected?.properties ?? [];
}

interface HelixNodeProjection {
  node_id: string;
  node_type: string;
  derived_from_record?: string;
  project_id: string;
}

function referenceFromProjection(row: HelixNodeProjection): GraphResearchReference {
  return {
    node_id: row.node_id,
    node_type: row.node_type,
    derived_from_record: row.derived_from_record,
    project_id: row.project_id,
  };
}

const projectNodeFields = [
  PropertyProjection.renamed("$label", "node_type"),
  PropertyProjection.new("node_id"),
  PropertyProjection.new("derived_from_record"),
  PropertyProjection.new("project_id"),
];

const fileNodeFields = [
  ...projectNodeFields,
  PropertyProjection.new("path"),
  PropertyProjection.new("normalized_path"),
];

const decisionNodeFields = [
  ...projectNodeFields,
  PropertyProjection.new("title"),
  PropertyProjection.new("status"),
  PropertyProjection.new("revision"),
  PropertyProjection.new("decision"),
];

const verificationNodeFields = [
  ...projectNodeFields,
  PropertyProjection.new("title"),
  PropertyProjection.new("result"),
  PropertyProjection.new("revision"),
];

const handoffNodeFields = [
  ...projectNodeFields,
  PropertyProjection.new("title"),
  PropertyProjection.new("from"),
  PropertyProjection.new("to"),
  PropertyProjection.new("active_task_revision"),
];

const taskLookupParams = defineParams({
  recordId: param.string(),
  projectId: param.string(),
});

function taskAnchor(p = taskLookupParams) {
  return g()
    .nWithLabelWhere(
      "task",
      SourcePredicate.and([
        SourcePredicate.eq("derived_from_record", p.recordId),
        SourcePredicate.eq("project_id", p.projectId),
      ]),
    );
}

function recordAnchor(p = taskLookupParams) {
  return g().nWhere(
    SourcePredicate.and([
      SourcePredicate.eq("derived_from_record", p.recordId),
      SourcePredicate.eq("project_id", p.projectId),
    ]),
  );
}

async function queryTaskNodeExists(
  client: Client,
  projectId: string,
  recordId: string,
): Promise<void> {
  const params = taskLookupParams;
  const batch = readBatch()
    .varAs(
      "exists",
      g()
        .nWithLabelWhere(
          "task",
          SourcePredicate.and([
            SourcePredicate.eq("derived_from_record", params.recordId),
            SourcePredicate.eq("project_id", params.projectId),
          ]),
        )
        .count(),
    )
    .returning(["exists"]);

  const result = (await client
    .query<{ exists: { count: number } }>()
    .dynamic(batch.toDynamicRequest(params, { recordId, projectId }))
    .send()) as { exists: { count: number } };

  if (!result.exists || result.exists.count === 0) {
    throw new HelixDbAdapterError(
      `Task not found in graph: ${recordId}`,
      "TASK_NOT_FOUND",
      { task_id: recordId, project_id: projectId },
    );
  }
}

async function queryRecordNode(
  client: Client,
  projectId: string,
  recordId: string,
): Promise<HelixNodeProjection> {
  const params = taskLookupParams;
  const batch = readBatch()
    .varAs(
      "record",
      recordAnchor(params)
        .orderBy("node_id", Order.Asc)
        .limit(1)
        .project(projectNodeFields),
    )
    .returning(["record"]);

  const raw = await client
    .query<{ record: HelixProjectedResult<HelixNodeProjection> }>()
    .dynamic(batch.toDynamicRequest(params, { recordId, projectId }))
    .send();
  const record = unwrapProjected<HelixNodeProjection>(raw.record);

  if (record.length === 0) {
    throw new HelixDbAdapterError(
      `Record not found in graph: ${recordId}`,
      "RECORD_NOT_FOUND",
      { record_id: recordId, project_id: projectId },
    );
  }
  return record[0];
}

export class HelixDbResearchQueries implements GraphResearchQueries {
  constructor(private readonly loaded: HelixDbLoadResult) {}

  async filesForTask(taskId: string): Promise<GraphTaskFileResult[]> {
    const { client, graph } = this.loaded;
    await queryTaskNodeExists(client, graph.project_id, taskId);

    const params = taskLookupParams;
    const batch = readBatch()
      .varAs(
        "files",
        taskAnchor(params)
          .out("touch")
          .orderBy("node_id", Order.Asc)
          .project(fileNodeFields),
      )
      .returning(["files"]);

    const raw = await client
      .query<{ files: HelixProjectedResult<GraphTaskFileResult> }>()
      .dynamic(batch.toDynamicRequest(params, { recordId: taskId, projectId: graph.project_id }))
      .send();

    return unwrapProjected<GraphTaskFileResult>(raw.files);
  }

  async decisionsForTask(taskId: string): Promise<GraphTaskDecisionResult[]> {
    const { client, graph } = this.loaded;
    await queryTaskNodeExists(client, graph.project_id, taskId);

    const params = taskLookupParams;
    const batch = readBatch()
      .varAs(
        "decisions",
        taskAnchor(params)
          .out("decision")
          .orderBy("node_id", Order.Asc)
          .project(decisionNodeFields),
      )
      .returning(["decisions"]);

    const raw = await client
      .query<{ decisions: HelixProjectedResult<GraphTaskDecisionResult> }>()
      .dynamic(batch.toDynamicRequest(params, { recordId: taskId, projectId: graph.project_id }))
      .send();

    return unwrapProjected<GraphTaskDecisionResult>(raw.decisions);
  }

  async verificationsForTask(taskId: string): Promise<GraphTaskVerificationResult[]> {
    const { client, graph } = this.loaded;
    await queryTaskNodeExists(client, graph.project_id, taskId);

    const params = taskLookupParams;
    const batch = readBatch()
      .varAs(
        "verifications",
        taskAnchor(params)
          .out("verification")
          .orderBy("node_id", Order.Asc)
          .project(verificationNodeFields),
      )
      .returning(["verifications"]);

    const raw = await client
      .query<{ verifications: HelixProjectedResult<GraphTaskVerificationResult> }>()
      .dynamic(batch.toDynamicRequest(params, { recordId: taskId, projectId: graph.project_id }))
      .send();

    return unwrapProjected<GraphTaskVerificationResult>(raw.verifications);
  }

  async supersessionHistory(recordId: string): Promise<GraphSupersessionResult[]> {
    const { client, graph } = this.loaded;
    const record = await queryRecordNode(client, graph.project_id, recordId);

    const params = taskLookupParams;
    const batch = readBatch()
      .varAs("record", recordAnchor(params).limit(1))
      .varAs(
        "superseding",
        g()
          .n(NodeRef.var("record"))
          .out("supersession")
          .orderBy("node_id", Order.Asc)
          .project(projectNodeFields),
      )
      .varAs(
        "superseded",
        g()
          .n(NodeRef.var("record"))
          .in("supersession")
          .orderBy("node_id", Order.Asc)
          .project(projectNodeFields),
      )
      .returning(["superseding", "superseded"]);

    const raw = await client
      .query<{
        superseding: HelixProjectedResult<HelixNodeProjection>;
        superseded: HelixProjectedResult<HelixNodeProjection>;
      }>()
      .dynamic(batch.toDynamicRequest(params, { recordId, projectId: graph.project_id }))
      .send();

    const superseding = unwrapProjected<HelixNodeProjection>(raw.superseding);
    const superseded = unwrapProjected<HelixNodeProjection>(raw.superseded);
    const results: GraphSupersessionResult[] = [];
    for (const node of superseding) {
      results.push({
        superseded: referenceFromProjection(record),
        superseding: referenceFromProjection(node),
      });
    }
    for (const node of superseded) {
      results.push({
        superseded: referenceFromProjection(node),
        superseding: referenceFromProjection(record),
      });
    }
    return results;
  }

  async continuationHistory(taskId: string): Promise<GraphContinuationResult[]> {
    const { client, graph } = this.loaded;
    await queryTaskNodeExists(client, graph.project_id, taskId);

    const params = taskLookupParams;
    const batch = readBatch()
      .varAs(
        "handoffs",
        taskAnchor(params)
          .in("continuation")
          .orderBy("node_id", Order.Asc)
          .project(handoffNodeFields),
      )
      .returning(["handoffs"]);

    const raw = await client
      .query<{ handoffs: HelixProjectedResult<GraphContinuationResult> }>()
      .dynamic(batch.toDynamicRequest(params, { recordId: taskId, projectId: graph.project_id }))
      .send();

    return unwrapProjected<GraphContinuationResult>(raw.handoffs);
  }
}

