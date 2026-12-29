export class ErrorDetail {
  /** @example "thresholdMin" */
  field: string;
  /** @example "thresholdMin must be a number" */
  message: string;
}

export class ErrorBody {
  /** Stable machine-readable code. @example "VALIDATION_FAILED" */
  code: string;
  /** @example "The request contains invalid fields" */
  message: string;
  /** Present for validation errors. */
  details?: ErrorDetail[];
}

/** Shape of every error returned by the API. */
export class ErrorResponse {
  /** @example 400 */
  statusCode: number;
  error: ErrorBody;
  /** Correlates the response with the server logs. @example "6f0c1c9e-9f0a-4c55-8a8a-1f8f4d6c9a01" */
  requestId: string;
  /** @example "2027-01-04T08:30:00.000Z" */
  timestamp: string;
  /** @example "/api/v1/rules" */
  path: string;
}
