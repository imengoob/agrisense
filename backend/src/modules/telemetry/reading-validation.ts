import { Metric, METRIC_SPECS } from '../../common/enums';

export type RejectionReason =
  | 'MALFORMED'
  | 'UNKNOWN_DEVICE'
  | 'DEVICE_DISABLED'
  | 'METRIC_MISMATCH'
  | 'INVALID_VALUE'
  | 'VALUE_OUT_OF_RANGE'
  | 'INVALID_TIMESTAMP'
  | 'TIMESTAMP_IN_FUTURE'
  | 'TIMESTAMP_TOO_OLD';

/** Tolerated clock drift of a sensor. */
export const MAX_FUTURE_SKEW_MS = 2 * 60_000;
/** Oldest backfill accepted after an outage. */
export const MAX_READING_AGE_MS = 7 * 24 * 3_600_000;
/** A zone designator is mandatory: a local time without offset would be ambiguous. */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

export type Checked =
  { ok: true; value: number; recordedAt: Date } | { ok: false; reason: RejectionReason; detail: string };

const reject = (reason: RejectionReason, detail: string): Checked => ({ ok: false, reason, detail });

/**
 * Validates one submitted reading against its device. Each reading is judged on its own, so that a single
 * faulty sensor cannot make a gateway lose the rest of its batch.
 */
export function checkReading(
  input: { metric?: unknown; value?: unknown; recordedAt?: unknown },
  device: { metric: Metric; isEnabled: boolean } | undefined,
  now: Date,
): Checked {
  if (!device) return reject('UNKNOWN_DEVICE', 'No active device has this serial in your organization');
  if (!device.isEnabled) return reject('DEVICE_DISABLED', 'The device is disabled');
  if (input.metric !== undefined && input.metric !== device.metric) {
    return reject('METRIC_MISMATCH', `The device measures ${device.metric}`);
  }
  if (typeof input.value !== 'number' || !Number.isFinite(input.value))
    return reject('INVALID_VALUE', 'value must be a finite number');
  const { min, max, unit } = METRIC_SPECS[device.metric];
  if (input.value < min || input.value > max)
    return reject('VALUE_OUT_OF_RANGE', `${input.value} is outside ${min} to ${max} ${unit}`);

  const at =
    typeof input.recordedAt === 'string' && ISO_WITH_ZONE.test(input.recordedAt)
      ? new Date(input.recordedAt)
      : null;
  if (!at || Number.isNaN(at.getTime()))
    return reject('INVALID_TIMESTAMP', 'recordedAt must be ISO 8601 with a time zone');
  if (at.getTime() - now.getTime() > MAX_FUTURE_SKEW_MS)
    return reject('TIMESTAMP_IN_FUTURE', 'recordedAt is in the future');
  if (now.getTime() - at.getTime() > MAX_READING_AGE_MS)
    return reject('TIMESTAMP_TOO_OLD', 'recordedAt is older than 7 days');
  return { ok: true, value: Math.round(input.value * 1000) / 1000, recordedAt: at };
}
