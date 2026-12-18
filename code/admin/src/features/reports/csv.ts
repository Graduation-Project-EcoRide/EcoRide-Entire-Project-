/**
 * A table as CSV text, made in the browser from the data on screen (roadmap A8). Cells are quoted when they hold a comma, a quote or a
 * line break. A text cell that a spreadsheet would run as a formula (it starts with = + - @) gets a leading apostrophe; a number, such as
 * -1.45, is left as it is.
 */
export type Cell = string | number;

const NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(cell: Cell): string {
  let text = String(cell);
  if (typeof cell === 'string' && /^[=+\-@\t\r]/.test(text) && !NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Saves `text` as a file (with a byte-order mark, so Excel reads it as UTF-8). */
export function downloadCsv(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
