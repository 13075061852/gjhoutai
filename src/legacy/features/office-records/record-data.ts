/** Preserve the existing human-readable sequence even after a row is deleted. */
export function nextRecordId(records: readonly { id: string }[], category: 'OR' | 'ASH', date: string) {
  const prefix = `${category}-${date.replace(/-/g, '')}-`;
  let highest = 0;
  for (const { id } of records) {
    if (!id.startsWith(prefix)) continue;
    const suffix = id.slice(prefix.length);
    const num = Number(suffix);
    if (/^\d+$/.test(suffix) && Number.isSafeInteger(num)) highest = Math.max(highest, num);
  }
  return prefix + String(highest + 1).padStart(2, '0');
}

/** The first column is an automatically generated row number. */
export const hasDetail = (row?: unknown[]) =>
  row?.some((cell, column) => column > 0 && String(cell ?? '').trim().length > 0) ?? false;

export function approvalCount(record: { customerApprovedRows: number[]; tableRows: unknown[][] }) {
  return record.customerApprovedRows.filter((i) => hasDetail(record.tableRows[i])).length;
}

export const parseAshNumber = (value: unknown = '') => {
  const normalized = String(value ?? '').trim().replace(/,/g, '.').replace(/[^\d.-]/g, '');
  return normalized ? Number(normalized) : NaN;
};

export const formatAshNumber = (value: number, digits = 3) =>
  Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '';

type Weights = { cupWeight?: string; materialWeight?: string; residueWeight?: string };

export function calculateAshDerivedRow<T extends Weights>(row: T) {
  const cupWeight = parseAshNumber(row.cupWeight);
  const materialWeight = parseAshNumber(row.materialWeight);
  const residueWeight = parseAshNumber(row.residueWeight);
  // Keep imported legacy results for which no raw measurements are available.
  // Interactive updates pass only the raw inputs so clearing one resets the result.
  if (![cupWeight, materialWeight, residueWeight].every(Number.isFinite)) return row;
  const residueMaterialWeight = residueWeight - cupWeight;
  const content = materialWeight ? (residueMaterialWeight / materialWeight) * 100 : NaN;
  return {
    ...row,
    residueMaterialWeight: formatAshNumber(residueMaterialWeight),
    content: Number.isFinite(content) ? `${formatAshNumber(content, 2)}%` : '',
  };
}
