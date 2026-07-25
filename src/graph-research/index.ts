/**
 * Experimental graph research adapters.
 *
 * This module is internal research infrastructure for issues #40 and #41.
 * It is not exposed through the public SDK, RPC, MCP, or CLI.
 */

export {
  HELIXDB_ADAPTER_VERSION,
  HelixDbAdapterError,
  HelixDbResearchQueries,
  type HelixDbAdapterOptions,
  type HelixDbLoadResult,
  loadGraphIntoHelixDb,
} from "./helixdb-adapter.js";

export {
  OXIGRAPH_ADAPTER_VERSION,
  OxigraphAdapterError,
  OxigraphResearchQueries,
  ZENTEXT_GRAPH_IRI,
  graphToNTriples,
  loadGraphIntoOxigraph,
  type OxigraphAdapterOptions,
  type OxigraphLoadResult,
} from "./oxigraph-adapter.js";

export {
  GRAPH_RESEARCH_QUERIES_VERSION,
  normalizeResearchResults,
  type GraphContinuationResult,
  type GraphResearchQueries,
  type GraphResearchReference,
  type GraphSupersessionResult,
  type GraphTaskDecisionResult,
  type GraphTaskFileResult,
  type GraphTaskVerificationResult,
} from "./graph-research-contract.js";

