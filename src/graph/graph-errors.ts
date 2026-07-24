/**
 * Graph schema errors.
 */

export class GraphSchemaError extends Error {
  constructor(
    message: string,
    public readonly code: GraphSchemaErrorCode,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "GraphSchemaError";
  }
}

export type GraphSchemaErrorCode =
  | "INVALID_INPUT"
  | "PROJECT_MISMATCH"
  | "MISSING_ENDPOINT"
  | "SELF_LOOP"
  | "SUPERSESSION_CYCLE"
  | "UNKNOWN_NODE_TYPE"
  | "UNKNOWN_EDGE_TYPE"
  | "INVALID_ID"
  | "MALFORMED_RECORD";
