// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cloudStorage } from '../../services/cloud-storage';
import { escapeHtml } from '../../utils/html';

vi.mock('../../services/cloud-storage', () => ({ cloudStorage: {
  listInspectionReports: vi.fn(),
  getInspectionReportFileBlob: vi.fn().mockResolvedValue(null),
  createInspectionReport: vi.fn(),
} }));

const list = vi.mocked(cloudStorage.listInspectionReports);
const report = { id: 'r1', title: '注塑测试', file_name: '注塑测试.pdf', file_size: 2048 };
const find = (selector: string) => document.querySelector<HTMLElement>(selector);

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  document.body.innerHTML = '<section data-page-section="placeholder"></section>';
  window.GJHApp = {
    refs: {}, constants: { PAGE_DEFS: {} }, utils: { escapeHtml },
    permissions: { canCurrentUserEditPage: () => true },
  } as any;
  await import('./inspection-reports');
});

afterEach(() => {
  window.GJHApp.inspectionReports.cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('allows retry after a failed read and keeps previous reports on a failed refresh', async () => {
  list.mockResolvedValueOnce(null).mockResolvedValueOnce([report]).mockResolvedValueOnce(null);
  const feature = window.GJHApp.inspectionReports;
  await feature.init();
  expect(find('[data-report-action="upload"]')).toBeNull();
  find('[data-report-action="retry"]').click();
  await vi.waitFor(() => expect(find('[data-report-preview]')?.textContent).toContain(report.title));
  await feature.refresh();
  expect(find('[data-report-preview]')?.textContent).toContain(report.title);
  expect(find('[data-report-reload]')).toBeTruthy();
});

it('labels the capped search scope, resets a non-match, and suppresses mutation controls for readers', async () => {
  window.GJHApp.permissions.canCurrentUserEditPage = () => false;
  list.mockResolvedValueOnce(Array.from({ length: 160 }, (_, n) => ({ ...report, id: String(n) })));
  await window.GJHApp.inspectionReports.init();
  expect(list).toHaveBeenCalledWith(160);
  expect(find('#inspectionReportCount')?.textContent).toContain('仅显示和搜索最近 160 份报告');
  expect(find('#inspectionReportUploadBtn')?.hidden).toBe(true);
  expect(find('[data-report-delete]')?.hidden).toBe(true);
  const search = find('#inspectionReportSearchInput') as HTMLInputElement;
  search.value = '未收录';
  search.dispatchEvent(new Event('input'));
  expect(find('#inspectionReportCount')?.textContent).toContain('匹配 0 份');
  find('[data-report-action="reset"]').click();
  expect(search.value).toBe('');
  expect(find('[data-report-preview]')).toBeTruthy();
  expect(cloudStorage.createInspectionReport).not.toHaveBeenCalled();
});

it('defers PDF loading on phones until the requested file is opened and restores focus on return', async () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
  list.mockResolvedValueOnce([report]);
  await window.GJHApp.inspectionReports.init();
  expect(cloudStorage.getInspectionReportFileBlob).not.toHaveBeenCalled();
  find('[data-report-preview]').click();
  expect(cloudStorage.getInspectionReportFileBlob).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(find('#inspectionReportBackBtn'));
  find('#inspectionReportBackBtn').click();
  expect(document.activeElement).toBe(find('[data-report-preview]'));
});
