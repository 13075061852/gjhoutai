// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyMarkup } from '../legacyMarkup';
import { cloudStorage } from '../../services/cloud-storage';

vi.mock('../../services/cloud-storage', () => ({ cloudStorage: { getPropertyData: vi.fn() } }));

const workbook = (model: string) => ({
  data: {
    project: { sheetNames: ['PBT'], activeSheetName: 'PBT' },
    sheets: { raw: { PBT: [{ 型号: model, 批次: '001' }] } },
  },
  sourceFileName: 'properties.xlsx',
});

function mount() {
  document.body.innerHTML = legacyMarkup;
  document.querySelector('.analysis-page')!.classList.add('active');
}

function expectOneToolbar() {
  const buttons = document.querySelectorAll('.analysis-filter-card .analysis-toolbar-btn');
  expect([...buttons].map(button => button.id)).toEqual([
    'analysisSelectAllBtn', 'analysisCompareBtn', 'analysisImportExcelBtn',
    'analysisExportJsonBtn', 'analysisManageRangesBtn', 'analysisExportReportBtn',
  ]);
  expect(document.querySelectorAll('#analysisMobileActionMenu')).toHaveLength(1);
  expect(document.querySelectorAll('#analysisMobileActionToggle')).toHaveLength(1);
  expect(document.querySelectorAll('#analysisRangeWordInput')).toHaveLength(1);
}

const read = vi.mocked(cloudStorage.getPropertyData);
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
let page: LegacyLifecycleModule;
let editable = true;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('XLSX', {});
  editable = true;
  mount();
  window.GJHApp = {
    constants: {},
    utils: { escapeHtml: (value: unknown) => String(value ?? '') },
    permissions: { canCurrentUserEditPage: () => editable },
  } as any;
  read.mockReset().mockResolvedValue(workbook('CURRENT'));
  await import('./property-analysis');
  page = window.GJHApp.propertyAnalysis!;
});

afterEach(() => {
  page.cleanup?.();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('property page lifecycle', () => {
  it('uses the current shell if the feature was preloaded before a remount', async () => {
    mount();
    await page.init();
    expectOneToolbar();
    expect(button('analysisTableWrap').textContent).toContain('CURRENT');
    expect(button('analysisImportExcelBtn').hidden).toBe(false);
    expect(button('analysisManageRangesBtn').hidden).toBe(false);
  });

  it('binds the cached module to the new shell while its data is still loading', async () => {
    await page.init();
    const oldSelect = button('analysisSelectAllBtn');
    page.cleanup();
    mount();
    let finish!: (value: ReturnType<typeof workbook>) => void;
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = page.init();
    window.dispatchEvent(new Event('resize'));
    expectOneToolbar();
    expect(button('analysisImportStatus').textContent).toBe('读取中');
    expect(button('analysisPagination').hidden).toBe(true);
    expect(button('analysisSortToggle').hidden).toBe(true);
    finish(workbook('NEW-SHELL'));
    await pending;
    expectOneToolbar();
    expect(button('analysisImportStatus').textContent).toContain('读取成功');
    expect(button('analysisTableWrap').textContent).toContain('NEW-SHELL');
    expect(button('analysisSortToggle').hidden).toBe(false);
    oldSelect.click();
    expect(button('analysisSelectionMeta').hidden).toBe(true);
    button('analysisSelectAllBtn').click();
    expect(button('analysisSelectionMeta').textContent).toBe('已选 1 条');
  });

  it('keeps one set of handlers even when the same DOM is initialized again', async () => {
    await page.init();
    await page.init();
    expectOneToolbar();
    button('analysisMobileActionToggle').click();
    expect(button('analysisMobileActionMenu').classList.contains('is-open')).toBe(true);
    window.dispatchEvent(new Event('resize'));
    expect(button('analysisMobileActionMenu').classList.contains('is-open')).toBe(false);
    button('analysisSortToggle').click();
    expect(button('analysisSortToggle').textContent).toBe('正序');
    button('analysisSelectAllBtn').click();
    expect(button('analysisSelectionMeta').hidden).toBe(false);
  });

  it('uses the current permissions on a fresh mount and ignores a late response from the previous one', async () => {
    let finish!: (value: ReturnType<typeof workbook>) => void;
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const oldLoad = page.init();
    const oldRequest = read.mock.calls[0][0];
    page.cleanup();
    expect(oldRequest?.aborted).toBe(true);
    editable = false;
    mount();
    await page.init();
    finish(workbook('OBSOLETE'));
    await oldLoad;
    expectOneToolbar();
    expect(button('analysisImportExcelBtn').hidden).toBe(true);
    expect(button('analysisManageRangesBtn').hidden).toBe(true);
    expect(button('analysisExportJsonBtn').disabled).toBe(false);
    expect(button('analysisTableWrap').textContent).toContain('CURRENT');
    expect(button('analysisTableWrap').textContent).not.toContain('OBSOLETE');
  });

  it('does not launch a second read while a slow initial request is pending', async () => {
    let finish!: (value: ReturnType<typeof workbook>) => void;
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = page.init();
    await vi.advanceTimersByTimeAsync(9000);
    page.ensureLoaded();
    expect(read).toHaveBeenCalledTimes(1);
    finish(workbook('SLOW'));
    await pending;
    expect(button('analysisTableWrap').textContent).toContain('SLOW');
  });
});
