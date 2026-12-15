import { expect, it } from 'vitest';
import { approvalCount, hasDetail, nextRecordId } from './record-data';

it.each(['OR', 'ASH'] as const)('generates an unused %s sequence after deleting a record', (prefix) => {
  const records = [
    { id: `${prefix}-20261021-01` },
    { id: `${prefix}-20261021-03` },
    { id: `${prefix}-20261020-99` },
  ];
  expect(nextRecordId(records, prefix, '2026-10-21')).toBe(`${prefix}-20261021-04`);
});

it('only counts real details, including a measured zero', () => {
  const tableRows = [['1', ' '], ['2', 'A'], ['3', 0]];
  expect(tableRows.filter(hasDetail)).toEqual([tableRows[1], tableRows[2]]);
  expect(approvalCount({ tableRows, customerApprovedRows: [0, 1, 2] })).toBe(2);
});
