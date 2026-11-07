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
  document.body.innerHTML = '<button id="analysisImportExcelBtn"></button><input id="analysisExcelInput" type="file"><span id="analysisImportStatus"></span>';
  window.GJHApp = { constants: {}, utils: { escapeHtml: (v: unknown) => String(v ?? '') } } as any;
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
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.innerHTML = ''; });

describe('fast property import', () => {
  it('parses the real vendor workbook format without duplicating all sheets', async () => {
    const app = await setup();
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['型号', '批次', '温度', '熔指'], ['A', 'B', 23, 10]]), '测试');
    const data = await app.parseExcelWorkbook({ name: 'a.xlsx', size: 1, arrayBuffer: async () => XLSX.write(w, { type: 'array', bookType: 'xlsx' }) });
    expect(data.sheets.raw.测试[0].型号).toBe('A');
    expect(data.sheets.raw.测试[0].熔指).toBe(10);
    expect(data.sheets.merged).toBeUndefined();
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
