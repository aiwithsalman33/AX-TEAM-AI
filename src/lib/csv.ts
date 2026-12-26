export type CsvValue = string | number | boolean | null | undefined;

function cell(value: CsvValue): string {
  let text = value === null || value === undefined ? "" : String(value);
  // Stops a spreadsheet from running text as a formula.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The byte order mark lets Excel read names in any language. */
export function toCsv(header: string[], rows: CsvValue[][]): string {
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
