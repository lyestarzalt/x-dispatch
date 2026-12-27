/**
 * Rows as CSV text (RFC 4180): fields with a comma, a quote or a line break are quoted,
 * quotes doubled, rows ended with CRLF so Excel and Numbers open it as written.
 */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<string | number | boolean>>): string {
  const field = (value: string | number | boolean) => {
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => `${row.map(field).join(',')}\r\n`).join('');
}
