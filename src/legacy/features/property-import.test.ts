// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import { readFileSync } from 'node:fs';
// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import vm from 'node:vm';
// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import { resolve } from 'node:path';
import { cloudStorage } from '../../services/cloud-storage';

vi.mock('../../services/cloud-storage', () => ({ cloudStorage: {
  getPropertyData: vi.fn(), putPropertyData: vi.fn(),
} }));

const vendorExports = {};
const sandbox: any = { module: { exports: vendorExports }, exports: vendorExports, console };
vm.runInNewContext(readFileSync(resolve('public/vendor/xlsx-0.20.3.full.min.js'), 'utf8'), sandbox);
const XLSX = sandbox.module.exports;
const workbook = { project: { sheetNames: ['测试'], activeSheetName: '测试' }, sheets: { raw: { 测试: [{ 型号: 'A', 批次: 'B' }] } } };

async function setup() {
  vi.resetModules();
  document.body.innerHTML = `
    <button id="analysisImportExcelBtn"></button><input id="analysisExcelInput" type="file"><span id="analysisImportStatus"></span>
    <input id="analysisSearchInput"><button id="analysisSelectAllBtn"><span></span></button><span id="analysisSelectionMeta"></span>
    <div id="analysisSheetTabs"></div><div id="analysisPanelCount"></div><button id="analysisSortToggle"></button><div id="analysisTableWrap"></div>
  `;
  window.GJHApp = { constants: {}, utils: { escapeHtml: (v: unknown) => String(v ?? '') }, permissions: { canCurrentUserEditPage: () => true } } as any;
  window.XLSX = XLSX;
  vi.mocked(cloudStorage.getPropertyData).mockResolvedValue({ data: workbook, sourceFileName: 'old.xlsx' });
  await import('./property-analysis');
  return window.GJHApp.propertyAnalysis;
}

function selectFile() {
  const w = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['型号', '批次', '温度', '熔指'], ['NEW', 'B2', 23, 10]]), '测试');
  const bytes = XLSX.write(w, { type: 'array', bookType: 'xlsx' });
  const file = new File([bytes], 'new.xlsx');
  // Explicitly supply arrayBuffer for browser-emulation versions without it.
  file.arrayBuffer = async () => bytes;
  const input = document.getElementById('analysisExcelInput') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change'));
  return file;
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => {
  window.GJHApp?.propertyAnalysis?.cleanup?.();
  vi.clearAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('fast property import', () => {
  it('updates the count, checkbox and cross-sheet selection summary without modifying source rows', async () => {
    vi.useFakeTimers();
    const app = await setup();
    await app.init();
    const count = document.getElementById('analysisPanelCount');
    const selected = document.getElementById('analysisSelectionMeta');
    const checkbox = document.querySelector<HTMLInputElement>('.analysis-row-check');
    expect(count?.textContent).toBe('共 1 条 / 1 种型号');
    expect(selected?.hidden).toBe(true);
    checkbox.click();
    expect(selected?.hidden).toBe(false);
    expect(checkbox.closest('tr')?.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('.analysis-sheet-tab[aria-pressed=true] .analysis-sheet-tab-count')?.textContent).toBe('1');
    selected.click();
    expect(document.querySelector<HTMLInputElement>('.analysis-row-check')?.checked).toBe(false);
    expect(workbook.sheets.raw.测试[0]).toEqual({ 型号: 'A', 批次: 'B' });
  });

  it('shows an empty library only for a successful empty read and hides import for readers', async () => {
    vi.useFakeTimers();
    const app = await setup();
    window.GJHApp.permissions.canCurrentUserEditPage = () => false;
    vi.mocked(cloudStorage.getPropertyData).mockResolvedValue(null);
    await app.init();
    app.ensureLoaded();
    expect(cloudStorage.getPropertyData).toHaveBeenCalledTimes(1);
    expect(document.getElementById('analysisTableWrap')?.textContent).toContain('暂无物性数据');
    expect(document.querySelector('[data-analysis-empty-action="import"]')).toBeNull();
    expect(document.getElementById('analysisImportExcelBtn')?.hidden).toBe(true);
    selectFile();
    await vi.advanceTimersByTimeAsync(1);
    expect(cloudStorage.putPropertyData).not.toHaveBeenCalled();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(cloudStorage.getPropertyData).mockRejectedValueOnce(new Error('unavailable'));
    await app.loadData();
    app.render();
    expect(document.querySelector('[data-analysis-empty-action="retry"]')).toBeTruthy();
    log.mockRestore();
  });

  it('parses the real vendor workbook format without duplicating all sheets', async () => {
    const app = await setup();
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['型号', '批次', '温度', '熔指'], ['A', 'B', 23, 10]]), '测试');
    const data = await app.parseExcelWorkbook({ name: 'a.xlsx', size: 1, arrayBuffer: async () => XLSX.write(w, { type: 'array', bookType: 'xlsx' }) });
    expect(data.sheets.raw.测试[0].型号).toBe('A');
    expect(data.sheets.raw.测试[0].熔指).toBe(10);
    expect(data.sheets.merged).toBeUndefined();
  });

  it('renders each sheet in Excel column order after a JSON round trip, independently of row sorting', async () => {
    vi.useFakeTimers();
    const app = await setup();
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([
      ['型号', '批次', '熔指测试温度', '熔指', '拉伸强度\n[Mpa]', '冲击强度[KJ/M2]', '冲击强度[KJ/M2]', 'T1[3.2mm]', '空参数'],
      ['A', 'B1', '250°', 31.9, 142, 8.1, 8, 0],
      ['C', 'B2', '260°', 19.1, 145, 7.1, 7, 0],
    ]), 'PBT阻燃');
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([
      ['型号', '批次', '熔指测试温度', 'T1[3.2mm]', '熔指', '自定义参数'],
      ['D', 'B3', '260°', 0, 20.3, 12],
    ]), 'PET阻燃');
    const data = await app.parseExcelWorkbook({ name: 'order.xlsx', size: 1, arrayBuffer: async () => XLSX.write(w, { type: 'array', bookType: 'xlsx' }) });
    expect(data.sheets.columnOrder.PBT阻燃).toEqual([
      '型号', '批次', '熔指测试温度', '熔指', '拉伸强度 [Mpa]', '冲击强度[KJ/M²]', 'T1[3.2mm]', '空参数',
    ]);
    expect(data.sheets.raw.PBT阻燃[0]['冲击强度[KJ/M²]']).toEqual([8.1, 8]);
    vi.mocked(cloudStorage.getPropertyData).mockResolvedValue({ data: JSON.parse(JSON.stringify(data)), sourceFileName: 'order.xlsx' });
    await app.init();

    const headers = () => [...document.querySelectorAll('#analysisTableWrap th')].map(th => th.textContent);
    const models = () => [...document.querySelectorAll('#analysisTableWrap tbody tr td:first-child .analysis-cell-main')].map(td => td.textContent);
    const pbtHeaders = ['型号', '批次', '熔指测试温度', '熔指(g/10min)', '拉伸强度 [Mpa]', '冲击强度[KJ/M²]', 'T1[3.2mm]'];
    expect(headers()).toEqual(pbtHeaders);
    expect(models()).toEqual(['C', 'A']);
    document.querySelector<HTMLButtonElement>('#analysisSortToggle')?.click();
    expect(headers()).toEqual(pbtHeaders);
    expect(models()).toEqual(['A', 'C']);
    document.querySelector<HTMLButtonElement>('[data-sheet-name="PET阻燃"]')?.click();
    expect(headers()).toEqual(['型号', '批次', '熔指测试温度', 'T1[3.2mm]', '熔指(g/10min)', '自定义参数']);
    document.querySelector<HTMLButtonElement>('[data-sheet-name="__all_property_sheets__"]')?.click();
    expect(headers()).toEqual([...pbtHeaders, '自定义参数']);
  });

  it('excludes test-board rows and header order only from the combined view', async () => {
    vi.useFakeTimers();
    const app = await setup();
    const data = {
      project: { sheetNames: ['测试板', 'PBT阻燃'], activeSheetName: '测试板' },
      sheets: {
        raw: {
          测试板: [{ 型号: 'ONLY-TEST', 批次: 'TEST-1', 日期: '2026/12/3' }],
          PBT阻燃: [{ 型号: 'PBT-1', 批次: 'B1', 熔指: 12 }],
        },
        columnOrder: { 测试板: ['日期', '批次', '型号'], PBT阻燃: ['型号', '批次', '熔指'] },
      },
    };
    vi.mocked(cloudStorage.getPropertyData).mockResolvedValue({ data, sourceFileName: 'workbook.xlsx' });
    await app.init();

    const headers = () => [...document.querySelectorAll('#analysisTableWrap th')].map(th => th.textContent);
    const rows = () => document.querySelector('#analysisTableWrap tbody')?.textContent;
    expect(rows()).toContain('ONLY-TEST');
    document.querySelector<HTMLButtonElement>('[data-sheet-name="__all_property_sheets__"]')?.click();
    expect(headers()).toEqual(['型号', '批次', '熔指(g/10min)']);
    expect(rows()).not.toContain('ONLY-TEST');
    expect(rows()).toContain('PBT-1');
    document.querySelector<HTMLButtonElement>('#analysisSelectAllBtn')?.click();
    expect(document.querySelector('#analysisSelectionMeta')?.textContent).toBe('已选 1 条');

    const search = document.querySelector<HTMLInputElement>('#analysisSearchInput')!;
    search.value = 'ONLY-TEST';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelector('#analysisTableWrap')?.textContent).toContain('没有找到匹配数据');
    document.querySelector<HTMLButtonElement>('[data-sheet-name="测试板"]')?.click();
    expect(rows()).toContain('ONLY-TEST');
    expect(cloudStorage.putPropertyData).not.toHaveBeenCalled();
  });

  it('orders legacy PBT columns by the template without reimporting the workbook or renaming its keys', async () => {
    vi.useFakeTimers();
    const app = await setup();
    const first = {
      型号: '320G6-B15', 批次: 'A612033', 熔指: [19.1, 20.3, 19.7], '冲击强度[KJ/M²]': [8.1, 8, 7.1, 7, 7.5],
      'T1[3.2mm]': [0, 0, 0], 'T2[3.2mm]': [0, 0, 0], 熔指测试温度: '260°',
      '拉伸强度 [Mpa]': [145, 141, 143], '断裂伸长率 [%]': [1.97, 1.74, 1.89],
      '弯曲强度 [Mpa]': [214, 214, 212], '弯曲模量 [Mpa]': [9457, 9709, 9623], 自定义甲: 5,
    };
    const legacy = {
      project: { sheetNames: ['PBT阻燃'], activeSheetName: 'PBT阻燃' },
      sheets: { raw: { PBT阻燃: [first, { 型号: '320G6-B26', 批次: 'A612032', 自定义乙: 8 }] } },
    };
    vi.mocked(cloudStorage.getPropertyData).mockResolvedValue({ data: legacy, sourceFileName: 'legacy.xlsx' });
    await app.init();
    const headers = () => [...document.querySelectorAll('#analysisTableWrap th')].map(th => th.textContent);
    const expected = [
      '型号', '批次', '熔指测试温度', '熔指(g/10min)', '拉伸强度 [Mpa]', '断裂伸长率 [%]',
      '弯曲强度 [Mpa]', '弯曲模量 [Mpa]', '冲击强度[KJ/M²]', 'T1[3.2mm]', 'T2[3.2mm]', '自定义甲', '自定义乙',
    ];
    expect(headers()).toEqual(expected);
    document.querySelector<HTMLButtonElement>('#analysisSortToggle')?.click();
    expect(headers()).toEqual(expected);
    const firstRow = document.querySelectorAll('#analysisTableWrap tbody tr:first-child td');
    expect(firstRow[2]?.textContent?.trim()).toBe('260°');
    expect(firstRow[4]?.textContent).toContain('[145] [141] [143]');
    expect(cloudStorage.putPropertyData).not.toHaveBeenCalled();
  });

  it('saves and backs up once, prevents duplicate imports, and does not download the workbook again', async () => {
    vi.useFakeTimers();
    const app = await setup();
    await app.init();
    let finish!: (value: boolean) => void;
    vi.mocked(cloudStorage.putPropertyData).mockImplementation(async (_data, _file, progress) => {
      progress?.(50);
      return await new Promise<boolean>(resolve => { finish = resolve; });
    });
    selectFile();
    await vi.advanceTimersByTimeAsync(1);
    expect(document.getElementById('analysisImportStatus')?.textContent).toBe('备份原文件中');
    selectFile();
    app.ensureLoaded();
    expect(cloudStorage.putPropertyData).toHaveBeenCalledTimes(1);
    finish(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(cloudStorage.getPropertyData).toHaveBeenCalledTimes(1);
    expect(document.getElementById('analysisImportStatus')?.textContent).toContain('已同步成功');
    expect((document.getElementById('analysisImportExcelBtn') as HTMLButtonElement).disabled).toBe(false);
  });

  it('does not let a previous workspace import replace the newly loaded table or status', async () => {
    vi.useFakeTimers();
    const app = await setup();
    await app.init();
    let finish!: (value: boolean) => void;
    let progress!: (percent: number) => void;
    vi.mocked(cloudStorage.putPropertyData).mockImplementationOnce((_data, _file, onProgress) => {
      progress = onProgress!;
      return new Promise<boolean>(resolve => { finish = resolve; });
    });
    selectFile();
    await vi.advanceTimersByTimeAsync(1);
    expect(document.getElementById('analysisImportStatus')?.textContent).toBe('保存数据中');
    app.cleanup();
    await app.init();
    progress(50);
    expect(document.getElementById('analysisImportStatus')?.textContent).toContain('读取成功');
    finish(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(document.getElementById('analysisTableWrap')?.textContent).not.toContain('NEW');
    expect(document.getElementById('analysisImportStatus')?.textContent).toContain('读取成功');
  });

  it('reports backup/save failures and re-enables the import button', async () => {
    vi.useFakeTimers();
    const app = await setup();
    await app.init();
    vi.mocked(cloudStorage.putPropertyData).mockResolvedValue(false);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    selectFile();
    await vi.advanceTimersByTimeAsync(1);
    expect(document.getElementById('analysisImportStatus')?.textContent).toContain('同步失败');
    expect((document.getElementById('analysisImportExcelBtn') as HTMLButtonElement).disabled).toBe(false);
    expect(cloudStorage.getPropertyData).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
