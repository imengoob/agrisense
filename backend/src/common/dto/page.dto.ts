import { applyDecorators, Type as NestType } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Query-string booleans: "false" must not become true. */
export const QueryBoolean = () =>
  Transform(({ obj, key }) =>
    obj[key] === undefined ? undefined : obj[key] === true || obj[key] === 'true',
  );

export class PageQuery {
  /** Page number, starting at 1. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page: number = 1;

  /** Rows per page, 100 at most. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}

export class ListQuery extends PageQuery {
  /** Case-insensitive search on the name. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  /** Also return archived rows. */
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  includeArchived: boolean = false;
}

export class PageMeta {
  /** @example 1 */
  page: number;
  /** @example 20 */
  pageSize: number;
  /** @example 42 */
  total: number;
  /** @example 3 */
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export function toPage<T>([data, total]: [T[], number], q: PageQuery): Page<T> {
  return {
    data,
    meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) },
  };
}

export const skipTake = (q: PageQuery) => ({ skip: (q.page - 1) * q.pageSize, take: q.pageSize });

/** Escapes LIKE wildcards so that user input is always matched literally. */
export const likeContains = (term: string) => `%${term.replace(/[\\%_]/g, '\\$&')}%`;

/** Documents a paginated response of the given model. */
export const ApiPage = (model: NestType<unknown>) =>
  applyDecorators(
    ApiExtraModels(PageMeta, model),
    ApiOkResponse({
      schema: {
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: { $ref: getSchemaPath(model) } },
          meta: { $ref: getSchemaPath(PageMeta) },
        },
      },
    }),
  );
