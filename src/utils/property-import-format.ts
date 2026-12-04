/** The workbook hash alone cannot distinguish results from older parsers. */
export function getPropertyImportFormat(data: unknown): string | undefined {
  if (data === null || typeof data !== 'object' || !('sheets' in data)) return;
  const sheets = data.sheets;
  if (sheets === null || typeof sheets !== 'object' || !('columnOrder' in sheets)) return;
  const order = sheets.columnOrder;
  if (order !== null && typeof order === 'object' && !Array.isArray(order)) return 'excel-column-order-v1';
}
