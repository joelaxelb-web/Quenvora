export type CsvCellValue = string | number | boolean | null | undefined;

const NUMERIC_TEXT_REGEX = /^[+-]?\d+(\.\d+)?$/;

export function escapeCsvCell(value: CsvCellValue): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection while keeping valid signed numeric values intact
  const neutralized =
    /^[=+\-@\t\r]/.test(raw) && !NUMERIC_TEXT_REGEX.test(raw)
      ? `'${raw}`
      : raw;

  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildCsvContent(
  headers: string[],
  rows: CsvCellValue[][]
): string {
  const lines = [headers, ...rows].map((row) =>
    row.map((cell) => escapeCsvCell(cell)).join(',')
  );
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: CsvCellValue[][]
): boolean {
  if (rows.length === 0) return false;
  const csvContent = buildCsvContent(headers, rows);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}
