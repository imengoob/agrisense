import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  ValidationError,
} from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { ErrorDetail, ErrorResponse } from './dto/error.dto';
import { AppRequest } from './request-context';

const CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

interface Mapped {
  status: number;
  code: string;
  message: string;
  details?: ErrorDetail[];
}

const DB_UNAVAILABLE = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'PROTOCOL_CONNECTION_LOST',
  'ER_SERVER_SHUTDOWN',
]);

/** Raised by the validation pipe; carries one entry per invalid field. */
export class ValidationFailed extends BadRequestException {
  constructor(readonly fields: ErrorDetail[]) {
    super('The request contains invalid fields');
  }
}

export function flattenValidation(errors: ValidationError[], prefix = ''): ErrorDetail[] {
  return errors.flatMap((e) => {
    const field = prefix ? `${prefix}.${e.property}` : e.property;
    const own = Object.values(e.constraints ?? {}).map((message) => ({ field, message }));
    return [...own, ...flattenValidation(e.children ?? [], field)];
  });
}

export function mapException(error: unknown): Mapped {
  if (error instanceof ValidationFailed) {
    return { status: 400, code: 'VALIDATION_FAILED', message: error.message, details: error.fields };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const message = status === 429 ? 'Too many requests, slow down and retry later' : error.message;
    return { status, code: CODES[status] ?? 'ERROR', message };
  }
  const code = (error as { code?: string } | null)?.code ?? '';
  if (DB_UNAVAILABLE.has(code)) {
    return {
      status: 503,
      code: CODES[503],
      message: 'The database is temporarily unavailable, retry shortly',
    };
  }
  if (error instanceof QueryFailedError) {
    // Constraint violations are client errors; the SQL itself is never echoed back.
    if (code === 'ER_DUP_ENTRY') {
      return {
        status: 409,
        code: 'ALREADY_EXISTS',
        message: 'A resource with the same unique value already exists',
      };
    }
    if (code === 'ER_NO_REFERENCED_ROW_2') {
      return {
        status: 422,
        code: 'REFERENCE_NOT_FOUND',
        message: 'A referenced resource does not exist in this organization',
      };
    }
    if (code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
      return { status: 422, code: 'CONSTRAINT_VIOLATED', message: 'The values break a data integrity rule' };
    }
  }
  return { status: 500, code: CODES[500], message: 'Unexpected error, quote the request id to support' };
}

/** Turns every failure into the same ErrorResponse, and logs only what an operator needs. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  catch(error: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<AppRequest>();
    const res = host.switchToHttp().getResponse<Response>();
    const { status, code, message, details } = mapException(error);
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const e = error as Error & { code?: string };
      // Bound parameters may hold personal data, so only the driver code, message and stack are kept.
      this.logger.error({ requestId: req.id, errorCode: e?.code, message: e?.message }, e?.stack);
    }
    if (res.headersSent) return;
    const body: ErrorResponse = {
      statusCode: status,
      error: { code, message, ...(details ? { details } : {}) },
      requestId: String(req.id ?? ''),
      timestamp: new Date().toISOString(),
      path: req.originalUrl.split('?')[0],
    };
    res.status(status).json(body);
  }
}
