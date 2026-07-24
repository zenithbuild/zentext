/**
 * Zentext graph schema — backend-neutral derived projection over canonical records.
 *
 * The graph is read-only and derived. MemoryStore canonical records remain the
 * single writable source of truth. This module defines the contract, not a
 * persistence backend.
 */

import type { RecordProvenance } from "../types/records.js";
import type { StoreMeta } from "../types/store.js";

export const GRAPH_SCHEMA_VERSION = 1;
export const GRAPH_PROJECTION_VERSION = 1;

export type GraphNodeType =
  | "project"
  | "task"
  | "handoff"
  | "decision"
  | "file"
  | "symbol"
  | "test"
  | "command"
  | "error"
  | "verification"
  | "environment";

export const GRAPH_NODE_TYPES: readonly GraphNodeType[] = [
  "project",
  "task",
  "handoff",
  "decision",
  "file",
  "symbol",
  "test",
  "command",
  "error",
  "verification",
  "environment",
] as const;

export type GraphEdgeType =
  | "continuation"
  | "touch"
  | "dependency"
  | "decision"
  | "verification"
  | "error"
  | "supersession";

export const GRAPH_EDGE_TYPES: readonly GraphEdgeType[] = [
  "continuation",
  "touch",
  "dependency",
  "decision",
  "verification",
  "error",
  "supersession",
] as const;

/** Base fields present on every graph node. */
export interface GraphNodeBase {
  id: string;
  type: GraphNodeType;
  project_id: string;
  schema_version: typeof GRAPH_SCHEMA_VERSION;
  projection_version: typeof GRAPH_PROJECTION_VERSION;
  /** Canonical record id from which this node was derived, when applicable. */
  derived_from_record?: string;
  /** Redacted provenance describing how this node was derived. */
  provenance?: GraphNodeProvenance;
}

export interface GraphNodeProvenance {
  source_environment?: string;
  captured_at?: string;
  record_id?: string;
  record_revision?: number;
  record_type?: string;
}

/** Project node — exactly one per graph. */
export interface ProjectNode extends GraphNodeBase {
  type: "project";
  name: string;
  store_path: string;
  store_schema_version: number;
}

/** Task node — derived from a canonical task record. */
export interface TaskNode extends GraphNodeBase {
  type: "task";
  title: string;
  status: string;
  revision: number;
  goal?: string;
  next?: string;
}

/** Handoff node — derived from a canonical handoff record. */
export interface HandoffNode extends GraphNodeBase {
  type: "handoff";
  title: string;
  status: string;
  revision: number;
  from: string;
  to: string;
  active_task_id?: string;
  active_task_revision?: number;
}

/** Decision node — derived from a canonical decision record. */
export interface DecisionNode extends GraphNodeBase {
  type: "decision";
  title: string;
  status: string;
  revision: number;
  decision: string;
}

/** File node — derived from refs.files strings across records. */
export interface FileNode extends GraphNodeBase {
  type: "file";
  path: string;
  normalized_path: string;
}

/** Symbol node — derived from custom records of kind "symbol". */
export interface SymbolNode extends GraphNodeBase {
  type: "symbol";
  name: string;
  kind: string;
}

/** Test node — derived from custom records of kind "test". */
export interface TestNode extends GraphNodeBase {
  type: "test";
  name: string;
  kind: string;
}

/** Command node — derived from log records with a command field. */
export interface CommandNode extends GraphNodeBase {
  type: "command";
  command: string;
  exit_code?: number;
}

/** Error node — derived from failed validations or logs with non-zero exit code. */
export interface ErrorNode extends GraphNodeBase {
  type: "error";
  title: string;
  summary?: string;
}

/** Verification node — derived from validation records. */
export interface VerificationNode extends GraphNodeBase {
  type: "verification";
  title: string;
  result: string;
  revision: number;
}

/** Environment node — derived from distinct provenance.source_environment values. */
export interface EnvironmentNode extends GraphNodeBase {
  type: "environment";
  name: string;
}

export type GraphNode =
  | ProjectNode
  | TaskNode
  | HandoffNode
  | DecisionNode
  | FileNode
  | SymbolNode
  | TestNode
  | CommandNode
  | ErrorNode
  | VerificationNode
  | EnvironmentNode;

/** Graph edge with provenance. */
export interface GraphEdge {
  id: string;
  type: GraphEdgeType;
  source: string;
  target: string;
  project_id: string;
  schema_version: typeof GRAPH_SCHEMA_VERSION;
  projection_version: typeof GRAPH_PROJECTION_VERSION;
  derived_from_records: string[];
  provenance: GraphEdgeProvenance[];
}

export interface GraphEdgeProvenance {
  source_environment?: string;
  captured_at?: string;
  record_id: string;
  record_revision?: number;
  record_type: string;
}

/** The projected graph. */
export interface ProjectGraph {
  schema_version: typeof GRAPH_SCHEMA_VERSION;
  projection_version: typeof GRAPH_PROJECTION_VERSION;
  project_id: string;
  project_name: string;
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  nodeCount: number;
  edgeCount: number;
}

/** Input to the projection function. */
export interface ProjectGraphInput {
  meta: StoreMeta;
  records: Array<{
    id: string;
    project: string;
    type: string;
    title: string;
    status: string;
    summary?: string;
    created_at: string;
    updated_at: string;
    revision: number;
    author: string;
    tags: string[];
    refs: { files?: string[]; commits?: string[]; branches?: string[] };
    schema_version: number;
    supersedes?: string[];
    superseded_by?: string;
    provenance?: RecordProvenance;
    [key: string]: unknown;
  }>;
}
