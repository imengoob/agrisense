/**
 * Encodes one CSV field (RFC 4180). A text starting with = + - @ or a control character is prefixed with an
 * apostrophe, otherwise a spreadsheet would run it as a formula. Numbers are left untouched.
 */
export function csvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number') return String(value);
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (values: unknown[]): string => `${values.map(csvField).join(',')}\r\n`;
