/**
 * Backend-neutral graph projection from canonical MemoryStore records.
 *
 * This module produces a read-only ProjectGraph. It never writes to the store
 * and never invents canonical evidence.
 */

import { createHash } from "node:crypto";

import { GraphSchemaError } from "./graph-errors.js";
import {
  GRAPH_PROJECTION_VERSION,
  GRAPH_SCHEMA_VERSION,
  type CommandNode,
  type DecisionNode,
  type EnvironmentNode,
  type ErrorNode,
  type FileNode,
  type GraphEdge,
  type GraphEdgeType,
  type GraphNode,
  type GraphNodeProvenance,
  type GraphNodeType,
  type HandoffNode,
  type ProjectGraph,
  type ProjectGraphInput,
  type ProjectNode,
  type SymbolNode,
  type TaskNode,
  type TestNode,
  type VerificationNode,
} from "./graph-schema.js";

const ID_HASH_LENGTH = 32;
const MAX_LOCAL_KEY_BYTES = 4096;
const MAX_ENVIRONMENT_NAME_LENGTH = 256;
const MAX_FILE_PATH_LENGTH = 2048;

export function deriveGraphNodeId(
  type: GraphNodeType,
  projectId: string,
  localKey: string,
): string {
  if (!type || !projectId || localKey === undefined || localKey === null) {
    throw new GraphSchemaError(
      "Cannot derive graph node id without type, projectId and localKey.",
      "INVALID_ID",
    );
  }
  const normalized = String(localKey).normalize("NFKC");
  if (Buffer.byteLength(normalized, "utf8") > MAX_LOCAL_KEY_BYTES) {
    throw new GraphSchemaError(
      `Graph node local key exceeds ${MAX_LOCAL_KEY_BYTES} bytes.`,
      "INVALID_ID",
    );
  }
  const hash = createHash("sha256")
    .update(`${projectId}:${type}:${normalized}`)
    .digest("hex")
    .slice(0, ID_HASH_LENGTH);
  return `graph_${type}_${hash}`;
}

export function deriveGraphEdgeId(
  type: GraphEdgeType,
  sourceId: string,
  targetId: string,
): string {
  if (!type || !sourceId || !targetId) {
    throw new GraphSchemaError(
      "Cannot derive graph edge id without type, sourceId and targetId.",
      "INVALID_ID",
    );
  }
  const hash = createHash("sha256")
    .update(`${type}:${sourceId}:${targetId}`)
    .digest("hex")
    .slice(0, ID_HASH_LENGTH);
  return `graph_edge_${type}_${hash}`;
}

function normalizeFilePath(value: string): string {
  const normalized = value.normalize("NFKC").replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.length > MAX_FILE_PATH_LENGTH) {
    throw new GraphSchemaError(
      `File path exceeds ${MAX_FILE_PATH_LENGTH} characters: ${value.slice(0, 64)}...`,
      "INVALID_INPUT",
    );
  }
  if (normalized.includes("..")) {
    throw new GraphSchemaError(
      `File path contains traversal segment: ${value}`,
      "INVALID_INPUT",
    );
  }
  return normalized;
}

function normalizeEnvironmentName(value: string): string {
  const normalized = value.normalize("NFKC").trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > MAX_ENVIRONMENT_NAME_LENGTH) {
    throw new GraphSchemaError(
      `Environment name must be 1-${MAX_ENVIRONMENT_NAME_LENGTH} characters.`,
      "INVALID_INPUT",
    );
  }
  if (/[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new GraphSchemaError(
      "Environment name contains control characters.",
      "INVALID_INPUT",
    );
  }
  return normalized;
}

function recordNodeType(recordType: string): GraphNodeType | null {
  switch (recordType) {
    case "task":
      return "task";
    case "handoff":
      return "handoff";
    case "decision":
      return "decision";
    case "log":
      return null;
    case "validation":
      return "verification";
    case "custom":
      return null;
    default:
      return null;
  }
}

function nodeProvenance(record: ProjectGraphInput["records"][number]): GraphNodeProvenance {
  return {
    source_environment: record.provenance?.source_environment,
    captured_at: record.provenance?.captured_at,
    record_id: record.id,
    record_revision: record.revision,
    record_type: record.type,
  };
}

function edgeProvenance(
  record: ProjectGraphInput["records"][number],
): GraphEdge["provenance"][number] {
  return {
    source_environment: record.provenance?.source_environment,
    captured_at: record.provenance?.captured_at,
    record_id: record.id,
    record_revision: record.revision,
    record_type: record.type,
  };
}

function asRecord<T>(
  record: ProjectGraphInput["records"][number],
  expectedType: string,
): (ProjectGraphInput["records"][number] & T) | null {
  if (record.type !== expectedType) return null;
  return record as ProjectGraphInput["records"][number] & T;
}

function addNode(nodes: Map<string, GraphNode>, node: GraphNode): void {
  const existing = nodes.get(node.id);
  if (existing) {
    if (JSON.stringify(existing) !== JSON.stringify(node)) {
      throw new GraphSchemaError(
        `Conflicting graph node projection for id ${node.id}.`,
        "INVALID_INPUT",
      );
    }
    return;
  }
  nodes.set(node.id, node);
}

function mergeEdge(
  edges: Map<string, GraphEdge>,
  type: GraphEdgeType,
  sourceId: string,
  targetId: string,
  projectId: string,
  record: ProjectGraphInput["records"][number],
): void {
  const id = deriveGraphEdgeId(type, sourceId, targetId);
  const existing = edges.get(id);
  const provenance = edgeProvenance(record);
  if (existing) {
    if (!existing.derived_from_records.includes(record.id)) {
      existing.derived_from_records.push(record.id);
      existing.derived_from_records.sort();
    }
    const hasProvenance = existing.provenance.some(
      (p) => p.record_id === record.id && p.record_revision === record.revision,
    );
    if (!hasProvenance) {
      existing.provenance.push(provenance);
      existing.provenance.sort((a, b) => a.record_id.localeCompare(b.record_id));
    }
    return;
  }
  edges.set(id, {
    id,
    type,
    source: sourceId,
    target: targetId,
    project_id: projectId,
    schema_version: GRAPH_SCHEMA_VERSION,
    projection_version: GRAPH_PROJECTION_VERSION,
    derived_from_records: [record.id],
    provenance: [provenance],
  });
}

export function projectGraph(input: ProjectGraphInput): ProjectGraph {
  const { meta, records } = input;
  const projectId = meta.projectId;

  for (const record of records) {
    if (record.project !== projectId) {
      throw new GraphSchemaError(
        `Record ${record.id} belongs to project ${record.project}, expected ${projectId}.`,
        "PROJECT_MISMATCH",
      );
    }
    if (!record.id || !record.type || !record.project) {
      throw new GraphSchemaError(
        "Record is missing required id, type or project field.",
        "MALFORMED_RECORD",
      );
    }
  }

  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();

  const projectNodeId = deriveGraphNodeId("project", projectId, projectId);
  const projectNode: GraphNode = {
    id: projectNodeId,
    type: "project",
    project_id: projectId,
    schema_version: GRAPH_SCHEMA_VERSION,
    projection_version: GRAPH_PROJECTION_VERSION,
    name: meta.projectName,
    store_path: meta.storePath,
    store_schema_version: meta.schemaVersion,
  } as ProjectNode;
  addNode(nodes, projectNode);

  for (const record of records) {
    const directType = recordNodeType(record.type);
    if (directType) {
      const id = deriveGraphNodeId(directType, projectId, record.id);
      switch (directType) {
        case "task": {
          const r = asRecord<{ goal?: string; next?: string }>(record, "task")!;
          addNode(nodes, {
            id,
            type: "task",
            project_id: projectId,
            schema_version: GRAPH_SCHEMA_VERSION,
            projection_version: GRAPH_PROJECTION_VERSION,
            derived_from_record: record.id,
            provenance: nodeProvenance(record),
            title: record.title,
            status: record.status,
            revision: record.revision,
            goal: typeof r.goal === "string" ? r.goal : undefined,
            next: typeof r.next === "string" ? r.next : undefined,
          } as TaskNode);
          break;
        }
        case "handoff": {
          const r = asRecord<{
            from?: string;
            to?: string;
            structured_handoff?: Record<string, unknown>;
          }>(record, "handoff")!;
          let activeTaskId: string | undefined;
          let activeTaskRevision: number | undefined;
          const structured = r.structured_handoff;
          if (structured && typeof structured === "object" && structured !== null) {
            const activeTask = (structured as Record<string, unknown>).active_task;
            if (activeTask && typeof activeTask === "object" && activeTask !== null) {
              activeTaskId = (activeTask as Record<string, unknown>).id as string | undefined;
              activeTaskRevision = (activeTask as Record<string, unknown>).revision as
                | number
                | undefined;
            }
          }
          addNode(nodes, {
            id,
            type: "handoff",
            project_id: projectId,
            schema_version: GRAPH_SCHEMA_VERSION,
            projection_version: GRAPH_PROJECTION_VERSION,
            derived_from_record: record.id,
            provenance: nodeProvenance(record),
            title: record.title,
            status: record.status,
            revision: record.revision,
            from: typeof r.from === "string" ? r.from : "unknown",
            to: typeof r.to === "string" ? r.to : "unknown",
            active_task_id: activeTaskId,
            active_task_revision: activeTaskRevision,
          } as HandoffNode);
          break;
        }
        case "decision": {
          const r = asRecord<{ decision?: string }>(record, "decision")!;
          addNode(nodes, {
            id,
            type: "decision",
            project_id: projectId,
            schema_version: GRAPH_SCHEMA_VERSION,
            projection_version: GRAPH_PROJECTION_VERSION,
            derived_from_record: record.id,
            provenance: nodeProvenance(record),
            title: record.title,
            status: record.status,
            revision: record.revision,
            decision: typeof r.decision === "string" ? r.decision : "",
          } as DecisionNode);
          break;
        }
        case "verification": {
          const r = asRecord<{ result?: string }>(record, "validation")!;
          addNode(nodes, {
            id,
            type: "verification",
            project_id: projectId,
            schema_version: GRAPH_SCHEMA_VERSION,
            projection_version: GRAPH_PROJECTION_VERSION,
            derived_from_record: record.id,
            provenance: nodeProvenance(record),
            title: record.title,
            result: typeof r.result === "string" ? r.result : "inconclusive",
            revision: record.revision,
          } as VerificationNode);
          break;
        }
      }
    }

    if (record.type === "custom") {
      const r = asRecord<{ kind?: string; body?: Record<string, unknown> }>(
        record,
        "custom",
      )!;
      const kind = typeof r.kind === "string" ? r.kind.toLowerCase() : "";
      const body = r.body ?? {};
      const name =
        typeof body.name === "string"
          ? body.name
          : typeof body.title === "string"
            ? body.title
            : record.title;
      if (kind === "symbol") {
        addNode(nodes, {
          id: deriveGraphNodeId("symbol", projectId, record.id),
          type: "symbol",
          project_id: projectId,
          schema_version: GRAPH_SCHEMA_VERSION,
          projection_version: GRAPH_PROJECTION_VERSION,
          derived_from_record: record.id,
          provenance: nodeProvenance(record),
          name,
          kind,
        } as SymbolNode);
      } else if (kind === "test") {
        addNode(nodes, {
          id: deriveGraphNodeId("test", projectId, record.id),
          type: "test",
          project_id: projectId,
          schema_version: GRAPH_SCHEMA_VERSION,
          projection_version: GRAPH_PROJECTION_VERSION,
          derived_from_record: record.id,
          provenance: nodeProvenance(record),
          name,
          kind,
        } as TestNode);
      }
    }

    if (record.type === "log") {
      const r = asRecord<{ command?: string; exit_code?: number; safe_excerpt?: string }>(
        record,
        "log",
      )!;
      if (typeof r.command === "string" && r.command.length > 0) {
        addNode(nodes, {
          id: deriveGraphNodeId("command", projectId, record.id),
          type: "command",
          project_id: projectId,
          schema_version: GRAPH_SCHEMA_VERSION,
          projection_version: GRAPH_PROJECTION_VERSION,
          derived_from_record: record.id,
          provenance: nodeProvenance(record),
          command: r.command,
          exit_code: typeof r.exit_code === "number" ? r.exit_code : undefined,
        } as CommandNode);
      }
      if (typeof r.exit_code === "number" && r.exit_code !== 0) {
        addNode(nodes, {
          id: deriveGraphNodeId("error", projectId, record.id),
          type: "error",
          project_id: projectId,
          schema_version: GRAPH_SCHEMA_VERSION,
          projection_version: GRAPH_PROJECTION_VERSION,
          derived_from_record: record.id,
          provenance: nodeProvenance(record),
          title: record.title,
          summary: typeof r.safe_excerpt === "string" ? r.safe_excerpt : record.summary,
        } as ErrorNode);
      }
    }

    if (record.type === "validation") {
      const r = asRecord<{ result?: string }>(record, "validation")!;
      if (r.result === "failed") {
        addNode(nodes, {
          id: deriveGraphNodeId("error", projectId, record.id),
          type: "error",
          project_id: projectId,
          schema_version: GRAPH_SCHEMA_VERSION,
          projection_version: GRAPH_PROJECTION_VERSION,
          derived_from_record: record.id,
          provenance: nodeProvenance(record),
          title: record.title,
          summary: record.summary,
        } as ErrorNode);
      }
    }

    if (record.provenance?.source_environment) {
      const envName = normalizeEnvironmentName(record.provenance.source_environment);
      const envId = deriveGraphNodeId("environment", projectId, envName);
      addNode(nodes, {
        id: envId,
        type: "environment",
        project_id: projectId,
        schema_version: GRAPH_SCHEMA_VERSION,
        projection_version: GRAPH_PROJECTION_VERSION,
        name: envName,
      } as EnvironmentNode);
    }

    if (record.refs?.files && Array.isArray(record.refs.files)) {
      for (const filePath of record.refs.files) {
        if (typeof filePath !== "string" || filePath.length === 0) continue;
        const normalized = normalizeFilePath(filePath);
        const fileId = deriveGraphNodeId("file", projectId, normalized);
        addNode(nodes, {
          id: fileId,
          type: "file",
          project_id: projectId,
          schema_version: GRAPH_SCHEMA_VERSION,
          projection_version: GRAPH_PROJECTION_VERSION,
          path: filePath,
          normalized_path: normalized,
        } as FileNode);
      }
    }
  }

  for (const record of records) {
    const nodeType = recordNodeType(record.type);
    const recordNodeId = nodeType ? deriveGraphNodeId(nodeType, projectId, record.id) : null;

    if (recordNodeId && record.refs?.files && Array.isArray(record.refs.files)) {
      for (const filePath of record.refs.files) {
        if (typeof filePath !== "string" || filePath.length === 0) continue;
        const normalized = normalizeFilePath(filePath);
        const fileId = deriveGraphNodeId("file", projectId, normalized);
        mergeEdge(edges, "touch", recordNodeId, fileId, projectId, record);
      }
    }

    if (record.type === "handoff") {
      const r = asRecord<{ structured_handoff?: Record<string, unknown> }>(
        record,
        "handoff",
      )!;
      const structured = r.structured_handoff;
      if (structured && typeof structured === "object" && structured !== null) {
        const activeTask = (structured as Record<string, unknown>).active_task;
        if (
          activeTask &&
          typeof activeTask === "object" &&
          activeTask !== null &&
          typeof (activeTask as Record<string, unknown>).id === "string"
        ) {
          const targetTaskId = (activeTask as Record<string, unknown>).id as string;
          const handoffId = deriveGraphNodeId("handoff", projectId, record.id);
          const taskGraphId = deriveGraphNodeId("task", projectId, targetTaskId);
          mergeEdge(edges, "continuation", handoffId, taskGraphId, projectId, record);
        }
      }
    }

    if (record.type === "task") {
      const r = asRecord<{ related?: string[] }>(record, "task")!;
      if (Array.isArray(r.related)) {
        const sourceId = deriveGraphNodeId("task", projectId, record.id);
        for (const relatedId of r.related) {
          if (typeof relatedId !== "string") continue;
          const targetId = deriveGraphNodeId("task", projectId, relatedId);
          mergeEdge(edges, "dependency", sourceId, targetId, projectId, record);
        }
      }
    }

    if (record.type === "decision") {
      const taskId = record.provenance?.task_id;
      if (taskId && typeof taskId === "string") {
        const sourceId = deriveGraphNodeId("task", projectId, taskId);
        const targetId = deriveGraphNodeId("decision", projectId, record.id);
        mergeEdge(edges, "decision", sourceId, targetId, projectId, record);
      }
    }

    if (record.type === "validation") {
      const taskId = record.provenance?.task_id;
      if (taskId && typeof taskId === "string") {
        const sourceId = deriveGraphNodeId("task", projectId, taskId);
        const targetId = deriveGraphNodeId("verification", projectId, record.id);
        mergeEdge(edges, "verification", sourceId, targetId, projectId, record);
      }
    }

    if (record.type === "validation") {
      const r = asRecord<{ result?: string }>(record, "validation")!;
      if (r.result === "failed") {
        const taskId = record.provenance?.task_id;
        if (taskId && typeof taskId === "string") {
          const sourceId = deriveGraphNodeId("task", projectId, taskId);
          const targetId = deriveGraphNodeId("error", projectId, record.id);
          mergeEdge(edges, "error", sourceId, targetId, projectId, record);
        }
      }
    }

    if (record.type === "log") {
      const r = asRecord<{ exit_code?: number }>(record, "log")!;
      if (typeof r.exit_code === "number" && r.exit_code !== 0) {
        const sourceId = deriveGraphNodeId("command", projectId, record.id);
        const targetId = deriveGraphNodeId("error", projectId, record.id);
        if (nodes.has(sourceId)) {
          mergeEdge(edges, "error", sourceId, targetId, projectId, record);
        }
      }
    }

    if (record.superseded_by) {
      const supersededNodeType = recordNodeType(record.type);
      if (supersededNodeType) {
        const sourceId = deriveGraphNodeId(supersededNodeType, projectId, record.id);
        const targetId = deriveGraphNodeId(supersededNodeType, projectId, record.superseded_by);
        mergeEdge(edges, "supersession", sourceId, targetId, projectId, record);
      }
    }
    if (record.supersedes && Array.isArray(record.supersedes)) {
      const supersedingNodeType = recordNodeType(record.type);
      if (supersedingNodeType) {
        const sourceId = deriveGraphNodeId(supersedingNodeType, projectId, record.id);
        for (const supersededId of record.supersedes) {
          if (typeof supersededId !== "string") continue;
          const targetId = deriveGraphNodeId(supersedingNodeType, projectId, supersededId);
          mergeEdge(edges, "supersession", targetId, sourceId, projectId, record);
        }
      }
    }
  }

  return {
    schema_version: GRAPH_SCHEMA_VERSION,
    projection_version: GRAPH_PROJECTION_VERSION,
    project_id: projectId,
    project_name: meta.projectName,
    nodes,
    edges,
    nodeCount: nodes.size,
    edgeCount: edges.size,
  };
}
