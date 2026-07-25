/**
 * Experimental Oxigraph adapter for Zentext graph research.
 *
 * This adapter loads the backend-neutral Zentext graph into an isolated
 * in-memory Oxigraph store, executes SPARQL queries internally, and returns
 * backend-neutral results defined by the shared graph-research contract.
 *
 * MemoryStore canonical records remain the only writable source of truth.
 * The Oxigraph store is disposable and rebuildable from `projectGraph(...)`.
 */

import oxigraph from "oxigraph";

import {
  type GraphNode,
  type GraphNodeType,
  type ProjectGraph,
} from "../graph/graph-schema.js";

import { validateGraph } from "../graph/graph-validation.js";
import {
  type GraphContinuationResult,
  type GraphResearchQueries,
  type GraphSupersessionResult,
  type GraphTaskDecisionResult,
  type GraphTaskFileResult,
  type GraphTaskVerificationResult,
} from "./graph-research-contract.js";

const { Store, namedNode } = oxigraph;

export const OXIGRAPH_ADAPTER_VERSION = 1;
/** IRI prefix used for all adapter-generated RDF terms. */
export const ZENTEXT_GRAPH_IRI = "http://zentext.dev/graph/";

export interface OxigraphAdapterOptions {
  /** Optional graph name for project isolation inside the store. */
  graphName?: string;
}

export interface OxigraphLoadResult {
  store: InstanceType<typeof Store>;
  projectGraph: ProjectGraph;
  graphName: string;
  nodeCount: number;
  edgeCount: number;
  statementCount: number;
}

export class OxigraphAdapterError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "OxigraphAdapterError";
  }
}

function iri(...parts: string[]): string {
  return `${ZENTEXT_GRAPH_IRI}${parts.join("/")}`;
}

function encodeNtriplesLiteral(value: string): string {
  let escaped = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code === 0x22) escaped += "\\\"";
    else if (code === 0x5c) escaped += "\\\\";
    else if (code === 0x0a) escaped += "\\n";
    else if (code === 0x0d) escaped += "\\r";
    else if (code >= 0x20 && code <= 0x7e) escaped += char;
    else escaped += `\\u${code.toString(16).padStart(4, "0")}`;
  }
  return `"${escaped}"`;
}

function encodeNtriplesIri(value: string): string {
  const encoded = encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `<${iri("node", encoded)}>`;
}

function escapeSparqlString(value: string): string {
  return value.replace(/[\\"]/g, (c) => `\\${c}`);
}

function sparqlLiteral(value: string): string {
  return `"${escapeSparqlString(value)}"`;
}

function graphNodeReference(node: GraphNode): {
  node_id: string;
  node_type: string;
  derived_from_record?: string;
  project_id: string;
} {
  return {
    node_id: node.id,
    node_type: node.type,
    derived_from_record: node.derived_from_record,
    project_id: node.project_id,
  };
}

/**
 * Serialize a validated Zentext graph into N-Triples.
 *
 * RDF terms are adapter-internal details; canonical Zentext node and edge IDs
 * are preserved as NamedNode IRIs so results can be mapped back to the source
 * graph deterministically.
 */
export function graphToNTriples(graph: ProjectGraph): string {
  const validation = validateGraph(graph);
  if (!validation.valid) {
    throw new OxigraphAdapterError(
      `Invalid graph: ${validation.errors[0]?.message}`,
      "INVALID_GRAPH",
      { errors: validation.errors.map((e) => ({ code: e.code, message: e.message })) },
    );
  }

  const graphNameIri = encodeNtriplesIri(graph.project_id);
  const lines: string[] = [];

  for (const node of graph.nodes.values()) {
    const s = encodeNtriplesIri(node.id);
    lines.push(`${s} <${iri("property", "type")}> ${encodeNtriplesLiteral(node.type)} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "project_id")}> ${encodeNtriplesLiteral(node.project_id)} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "schema_version")}> ${encodeNtriplesLiteral(String(node.schema_version))} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "projection_version")}> ${encodeNtriplesLiteral(String(node.projection_version))} ${graphNameIri} .`);
    if (node.derived_from_record) {
      lines.push(`${s} <${iri("property", "derived_from_record")}> ${encodeNtriplesLiteral(node.derived_from_record)} ${graphNameIri} .`);
    }
    for (const [key, value] of Object.entries(node)) {
      if (["id", "type", "project_id", "schema_version", "projection_version", "derived_from_record", "provenance"].includes(key)) continue;
      if (value === undefined || value === null) continue;
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        lines.push(`${s} <${iri("property", key)}> ${encodeNtriplesLiteral(String(value))} ${graphNameIri} .`);
      }
    }
    if (node.provenance) {
      for (const [key, value] of Object.entries(node.provenance)) {
        if (value === undefined || value === null) continue;
        lines.push(`${s} <${iri("property", `provenance_${key}`)}> ${encodeNtriplesLiteral(String(value))} ${graphNameIri} .`);
      }
    }
  }

  for (const edge of graph.edges.values()) {
    const s = encodeNtriplesIri(edge.id);
    lines.push(`${s} <${iri("property", "type")}> ${encodeNtriplesLiteral(edge.type)} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "source")}> ${encodeNtriplesIri(edge.source)} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "target")}> ${encodeNtriplesIri(edge.target)} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "project_id")}> ${encodeNtriplesLiteral(edge.project_id)} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "schema_version")}> ${encodeNtriplesLiteral(String(edge.schema_version))} ${graphNameIri} .`);
    lines.push(`${s} <${iri("property", "projection_version")}> ${encodeNtriplesLiteral(String(edge.projection_version))} ${graphNameIri} .`);
    if (edge.derived_from_records.length > 0) {
      lines.push(`${s} <${iri("property", "derived_from_records")}> ${encodeNtriplesLiteral(edge.derived_from_records.join(","))} ${graphNameIri} .`);
    }
  }

  return lines.join("\n");
}

/**
 * Load a Zentext graph into a fresh Oxigraph store.
 */
export function loadGraphIntoOxigraph(
  graph: ProjectGraph,
  options: OxigraphAdapterOptions = {},
): OxigraphLoadResult {
  const store = new Store();
  const ntriples = graphToNTriples(graph);
  const graphName = options.graphName ?? iri("project", graph.project_id);
  const graphNode = namedNode(graphName);

  store.load(ntriples, {
    format: "application/n-quads",
    to_graph_name: graphNode,
  });

  return {
    store,
    projectGraph: graph,
    graphName,
    nodeCount: graph.nodeCount,
    edgeCount: graph.edgeCount,
    statementCount: store.size,
  };
}

function termValue(term: oxigraph.Term | undefined): string | undefined {
  if (!term) return undefined;
  return (term as { value: string }).value;
}

export class OxigraphResearchQueries implements GraphResearchQueries {
  private readonly store: InstanceType<typeof Store>;
  private readonly graph: ProjectGraph;
  private readonly graphName: string;

  constructor(loadResult: OxigraphLoadResult) {
    this.store = loadResult.store;
    this.graph = loadResult.projectGraph;
    this.graphName = loadResult.graphName;
  }

  private query(_graphNameIri: string, sparql: string): Map<string, oxigraph.Term>[] {
    try {
      return this.store.query(sparql, {
        use_default_graph_as_union: true,
      }) as Map<string, oxigraph.Term>[];
    } catch (error) {
      throw new OxigraphAdapterError(
        `SPARQL query failed: ${error instanceof Error ? error.message : String(error)}`,
        "QUERY_FAILED",
        { query: sparql },
      );
    }
  }

  async filesForTask(taskId: string): Promise<GraphTaskFileResult[]> {
    const taskNodeId = this.resolveTaskNodeId(taskId);
    const sparql = `
      SELECT ?fileId ?path ?normalizedPath ?derivedFrom
      WHERE {
        ?edge <${iri("property", "type")}> ${sparqlLiteral("touch")} .
        ?edge <${iri("property", "source")}> ${encodeNtriplesIri(taskNodeId)} .
        ?edge <${iri("property", "target")}> ?fileId .
        ?fileId <${iri("property", "type")}> ${sparqlLiteral("file")} .
        ?fileId <${iri("property", "path")}> ?path .
        ?fileId <${iri("property", "normalized_path")}> ?normalizedPath .
        OPTIONAL { ?fileId <${iri("property", "derived_from_record")}> ?derivedFrom . }
      }
      ORDER BY ?path
    `;
    const rows = this.query(this.graphName, sparql);
    const results: GraphTaskFileResult[] = [];
    for (const row of rows) {
      const fileId = termValue(row.get("fileId"));
      const path = termValue(row.get("path"));
      const normalizedPath = termValue(row.get("normalizedPath"));
      if (!fileId || !path || !normalizedPath) continue;
      const fileNode = this.graph.nodes.get(decodeURIComponent(fileId.replace(iri("node/"), "")));
      if (!fileNode) continue;
      results.push({
        ...graphNodeReference(fileNode),
        path,
        normalized_path: normalizedPath,
      });
    }
    return results;
  }

  async decisionsForTask(taskId: string): Promise<GraphTaskDecisionResult[]> {
    const taskNodeId = this.resolveTaskNodeId(taskId);
    const sparql = `
      SELECT ?decisionId ?title ?status ?revision ?decisionText ?derivedFrom
      WHERE {
        ?edge <${iri("property", "type")}> ${sparqlLiteral("decision")} .
        ?edge <${iri("property", "source")}> ${encodeNtriplesIri(taskNodeId)} .
        ?edge <${iri("property", "target")}> ?decisionId .
        ?decisionId <${iri("property", "type")}> ${sparqlLiteral("decision")} .
        ?decisionId <${iri("property", "title")}> ?title .
        ?decisionId <${iri("property", "status")}> ?status .
        ?decisionId <${iri("property", "revision")}> ?revision .
        ?decisionId <${iri("property", "decision")}> ?decisionText .
        OPTIONAL { ?decisionId <${iri("property", "derived_from_record")}> ?derivedFrom . }
      }
      ORDER BY ?title
    `;
    const rows = this.query(this.graphName, sparql);
    const results: GraphTaskDecisionResult[] = [];
    for (const row of rows) {
      const decisionIdRaw = termValue(row.get("decisionId"));
      if (!decisionIdRaw) continue;
      const decisionNodeId = decodeURIComponent(decisionIdRaw.replace(iri("node/"), ""));
      const decisionNode = this.graph.nodes.get(decisionNodeId);
      if (!decisionNode) continue;
      results.push({
        ...graphNodeReference(decisionNode),
        title: termValue(row.get("title")) ?? "",
        status: termValue(row.get("status")) ?? "",
        revision: Number(termValue(row.get("revision")) ?? 0),
        decision: termValue(row.get("decisionText")) ?? "",
      });
    }
    return results;
  }

  async verificationsForTask(taskId: string): Promise<GraphTaskVerificationResult[]> {
    const taskNodeId = this.resolveTaskNodeId(taskId);
    const sparql = `
      SELECT ?verificationId ?title ?result ?revision ?derivedFrom
      WHERE {
        ?edge <${iri("property", "type")}> ${sparqlLiteral("verification")} .
        ?edge <${iri("property", "source")}> ${encodeNtriplesIri(taskNodeId)} .
        ?edge <${iri("property", "target")}> ?verificationId .
        ?verificationId <${iri("property", "type")}> ${sparqlLiteral("verification")} .
        ?verificationId <${iri("property", "title")}> ?title .
        ?verificationId <${iri("property", "result")}> ?result .
        ?verificationId <${iri("property", "revision")}> ?revision .
        OPTIONAL { ?verificationId <${iri("property", "derived_from_record")}> ?derivedFrom . }
      }
      ORDER BY ?title
    `;
    const rows = this.query(this.graphName, sparql);
    const results: GraphTaskVerificationResult[] = [];
    for (const row of rows) {
      const verificationIdRaw = termValue(row.get("verificationId"));
      if (!verificationIdRaw) continue;
      const verificationNodeId = decodeURIComponent(verificationIdRaw.replace(iri("node/"), ""));
      const verificationNode = this.graph.nodes.get(verificationNodeId);
      if (!verificationNode) continue;
      results.push({
        ...graphNodeReference(verificationNode),
        title: termValue(row.get("title")) ?? "",
        result: termValue(row.get("result")) ?? "",
        revision: Number(termValue(row.get("revision")) ?? 0),
      });
    }
    return results;
  }

  async supersessionHistory(recordId: string): Promise<GraphSupersessionResult[]> {
    const recordNode = this.resolveRecordNode(recordId);
    const nodeIri = encodeNtriplesIri(recordNode.id);
    const sparql = `
      SELECT ?supersededId ?supersedingId
      WHERE {
        ?edge <${iri("property", "type")}> ${sparqlLiteral("supersession")} .
        {
          ?edge <${iri("property", "source")}> ${nodeIri} .
          BIND(${nodeIri} AS ?supersededId)
          ?edge <${iri("property", "target")}> ?supersedingId .
        } UNION {
          ?edge <${iri("property", "target")}> ${nodeIri} .
          BIND(${nodeIri} AS ?supersedingId)
          ?edge <${iri("property", "source")}> ?supersededId .
        }
      }
      ORDER BY ?supersededId
    `;
    const rows = this.query(this.graphName, sparql);
    const results: GraphSupersessionResult[] = [];
    for (const row of rows) {
      const supersededRaw = termValue(row.get("supersededId"));
      const supersedingRaw = termValue(row.get("supersedingId"));
      const actualSuperseded = supersededRaw ? this.graph.nodes.get(decodeURIComponent(supersededRaw.replace(iri("node/"), ""))) : undefined;
      const actualSuperseding = supersedingRaw ? this.graph.nodes.get(decodeURIComponent(supersedingRaw.replace(iri("node/"), ""))) : undefined;
      if (!actualSuperseded || !actualSuperseding) continue;
      results.push({
        superseded: graphNodeReference(actualSuperseded),
        superseding: graphNodeReference(actualSuperseding),
      });
    }
    return results;
  }

  async continuationHistory(taskId: string): Promise<GraphContinuationResult[]> {
    const taskNodeId = this.resolveTaskNodeId(taskId);
    const sparql = `
      SELECT ?handoffId ?title ?from ?to ?activeTaskRevision
      WHERE {
        ?edge <${iri("property", "type")}> ${sparqlLiteral("continuation")} .
        ?edge <${iri("property", "target")}> ${encodeNtriplesIri(taskNodeId)} .
        ?edge <${iri("property", "source")}> ?handoffId .
        ?handoffId <${iri("property", "type")}> ${sparqlLiteral("handoff")} .
        ?handoffId <${iri("property", "title")}> ?title .
        ?handoffId <${iri("property", "from")}> ?from .
        ?handoffId <${iri("property", "to")}> ?to .
        OPTIONAL { ?handoffId <${iri("property", "active_task_revision")}> ?activeTaskRevision . }
      }
      ORDER BY ?title
    `;
    const rows = this.query(this.graphName, sparql);
    const results: GraphContinuationResult[] = [];
    for (const row of rows) {
      const handoffIdRaw = termValue(row.get("handoffId"));
      if (!handoffIdRaw) continue;
      const handoffNodeId = decodeURIComponent(handoffIdRaw.replace(iri("node/"), ""));
      const handoffNode = this.graph.nodes.get(handoffNodeId);
      if (!handoffNode) continue;
      const activeRevisionRaw = termValue(row.get("activeTaskRevision"));
      results.push({
        ...graphNodeReference(handoffNode),
        title: termValue(row.get("title")) ?? "",
        from: termValue(row.get("from")) ?? "",
        to: termValue(row.get("to")) ?? "",
        active_task_revision: activeRevisionRaw ? Number(activeRevisionRaw) : undefined,
      });
    }
    return results;
  }

  private resolveTaskNodeId(taskId: string): string {
    const graphId = this.findNodeIdByTypeAndRecordId("task", taskId);
    if (!graphId) {
      throw new OxigraphAdapterError(
        `Task not found in graph: ${taskId}`,
        "TASK_NOT_FOUND",
        { task_id: taskId, project_id: this.graph.project_id },
      );
    }
    return graphId;
  }

  private resolveRecordNode(recordId: string): GraphNode {
    for (const node of this.graph.nodes.values()) {
      if (node.derived_from_record === recordId) return node;
    }
    throw new OxigraphAdapterError(
      `Record not found in graph: ${recordId}`,
      "RECORD_NOT_FOUND",
      { record_id: recordId, project_id: this.graph.project_id },
    );
  }

  private findNodeIdByTypeAndRecordId(type: GraphNodeType, recordId: string): string | null {
    for (const node of this.graph.nodes.values()) {
      if (node.type === type && node.derived_from_record === recordId) return node.id;
    }
    return null;
  }
}
