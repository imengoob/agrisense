export class HealthDto {
  /** @example "ok" */
  status: string;
  /** Only reported by the readiness check. @example "up" */
  database?: string;
  /** Image version: the Git commit it was built from. @example "sha-1a2b3c4" */
  version: string;
  /** @example 3600 */
  uptimeSec: number;
}
