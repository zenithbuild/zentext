/**
 * Backend-neutral semantic query contract for graph research.
 *
 * Issue #40 (Oxigraph) and issue #41 (HelixDB) share this contract.
 * Adapters translate the Zentext graph into backend-specific data, run the
 * required semantic questions, and return normalized results defined here.
 *
 * The contract is intentionally narrow: it describes questions and answers,
 * not SPARQL syntax or database-specific traversal APIs.
 */


export const GRAPH_RESEARCH_QUERIES_VERSION = 1;

/** Canonical reference that ties every result back to the Zentext graph. */
export interface GraphResearchReference {
  /** Zentext graph node id. */
  node_id: string;
  /** Node type. */
  node_type: string;
  /** Canonical record id from which the node was derived, when applicable. */
  derived_from_record?: string;
  /** Project id. */
  project_id: string;
}

/** File associated with a task. */
export interface GraphTaskFileResult extends GraphResearchReference {
  path: string;
  normalized_path: string;
}

/** Decision associated with a task. */
export interface GraphTaskDecisionResult extends GraphResearchReference {
  title: string;
  status: string;
  revision: number;
  decision: string;
}

/** Verification associated with a task. */
export interface GraphTaskVerificationResult extends GraphResearchReference {
  title: string;
  result: string;
  revision: number;
}

/** Supersession chain entry: from older record to newer record. */
export interface GraphSupersessionResult {
  superseded: GraphResearchReference;
  superseding: GraphResearchReference;
}

/** Continuation history entry for a task. */
export interface GraphContinuationResult extends GraphResearchReference {
  title: string;
  from: string;
  to: string;
  active_task_revision?: number;
}

/** Answers required by the issue #40 / #41 roadmap. */
export interface GraphResearchQueries {
  /** Files referenced by or touched by a task. */
  filesForTask(taskId: string): Promise<GraphTaskFileResult[]>;

  /** Decisions associated with a task. */
  decisionsForTask(taskId: string): Promise<GraphTaskDecisionResult[]>;

  /** Verifications associated with a task. */
  verificationsForTask(taskId: string): Promise<GraphTaskVerificationResult[]>;

  /** Supersession history for a record. */
  supersessionHistory(recordId: string): Promise<GraphSupersessionResult[]>;

  /** Handoff continuation history for a task. */
  continuationHistory(taskId: string): Promise<GraphContinuationResult[]>;
}

/** Result comparison helper used by acceptance tests. */
export function normalizeResearchResults<T extends GraphResearchReference>(
  results: T[],
): T[] {
  return [...results].sort((a, b) => {
    const byNode = a.node_id.localeCompare(b.node_id);
    if (byNode !== 0) return byNode;
    return (a.derived_from_record ?? "").localeCompare(b.derived_from_record ?? "");
  });
}
