/**
 * Graph integrity validation.
 */

import { GraphSchemaError } from "./graph-errors.js";
import {
  GRAPH_EDGE_TYPES,
  GRAPH_NODE_TYPES,
  type GraphEdge,
  type GraphNode,
  type ProjectGraph,
} from "./graph-schema.js";

export interface GraphValidationResult {
  valid: boolean;
  errors: GraphSchemaError[];
}

export function validateGraph(graph: ProjectGraph): GraphValidationResult {
  const errors: GraphSchemaError[] = [];

  for (const node of graph.nodes.values()) {
    if (!GRAPH_NODE_TYPES.includes(node.type)) {
      errors.push(
        new GraphSchemaError(
          `Unknown node type '${node.type}' for node ${node.id}.`,
          "UNKNOWN_NODE_TYPE",
          { node_id: node.id, node_type: node.type },
        ),
      );
    }
    if (node.project_id !== graph.project_id) {
      errors.push(
        new GraphSchemaError(
          `Node ${node.id} belongs to project ${node.project_id}, expected ${graph.project_id}.`,
          "PROJECT_MISMATCH",
          { node_id: node.id },
        ),
      );
    }
  }

  for (const edge of graph.edges.values()) {
    if (!GRAPH_EDGE_TYPES.includes(edge.type)) {
      errors.push(
        new GraphSchemaError(
          `Unknown edge type '${edge.type}' for edge ${edge.id}.`,
          "UNKNOWN_EDGE_TYPE",
          { edge_id: edge.id, edge_type: edge.type },
        ),
      );
    }
    if (edge.project_id !== graph.project_id) {
      errors.push(
        new GraphSchemaError(
          `Edge ${edge.id} belongs to project ${edge.project_id}, expected ${graph.project_id}.`,
          "PROJECT_MISMATCH",
          { edge_id: edge.id },
        ),
      );
    }
    if (!graph.nodes.has(edge.source)) {
      errors.push(
        new GraphSchemaError(
          `Edge ${edge.id} references missing source node ${edge.source}.`,
          "MISSING_ENDPOINT",
          { edge_id: edge.id, source: edge.source },
        ),
      );
    }
    if (!graph.nodes.has(edge.target)) {
      errors.push(
        new GraphSchemaError(
          `Edge ${edge.id} references missing target node ${edge.target}.`,
          "MISSING_ENDPOINT",
          { edge_id: edge.id, target: edge.target },
        ),
      );
    }
    if (edge.source === edge.target) {
      errors.push(
        new GraphSchemaError(
          `Edge ${edge.id} is a self-loop on ${edge.source}.`,
          "SELF_LOOP",
          { edge_id: edge.id, node_id: edge.source },
        ),
      );
    }
  }

  const supersessionCycle = findSupersessionCycle(graph);
  if (supersessionCycle) {
    errors.push(
      new GraphSchemaError(
        `Supersession cycle detected: ${supersessionCycle.join(" -> ")}.`,
        "SUPERSESSION_CYCLE",
        { cycle: supersessionCycle },
      ),
    );
  }

  return { valid: errors.length === 0, errors };
}

function findSupersessionCycle(graph: ProjectGraph): string[] | null {
  const supersessionEdges = [...graph.edges.values()].filter(
    (edge) => edge.type === "supersession",
  );
  const adjacency = new Map<string, string[]>();
  for (const edge of supersessionEdges) {
    const list = adjacency.get(edge.source) ?? [];
    list.push(edge.target);
    adjacency.set(edge.source, list);
  }

  const visited = new Set<string>();
  const recStack = new Set<string>();
  const path: string[] = [];

  function dfs(nodeId: string): string[] | null {
    visited.add(nodeId);
    recStack.add(nodeId);
    path.push(nodeId);
    const neighbors = adjacency.get(nodeId) ?? [];
    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        const cycle = dfs(neighbor);
        if (cycle) return cycle;
      } else if (recStack.has(neighbor)) {
        const startIndex = path.indexOf(neighbor);
        return [...path.slice(startIndex), neighbor];
      }
    }
    path.pop();
    recStack.delete(nodeId);
    return null;
  }

  for (const nodeId of adjacency.keys()) {
    if (!visited.has(nodeId)) {
      const cycle = dfs(nodeId);
      if (cycle) return cycle;
    }
  }
  return null;
}

export function graphToSerializable(graph: ProjectGraph): {
  schema_version: number;
  projection_version: number;
  project_id: string;
  project_name: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
} {
  const nodes = [...graph.nodes.values()].sort((a, b) => a.id.localeCompare(b.id));
  const edges = [...graph.edges.values()].sort((a, b) => a.id.localeCompare(b.id));
  return {
    schema_version: graph.schema_version,
    projection_version: graph.projection_version,
    project_id: graph.project_id,
    project_name: graph.project_name,
    nodes,
    edges,
  };
}
