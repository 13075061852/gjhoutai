import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudStorage } from './cloud-storage';
afterEach(() => vi.unstubAllGlobals());
const file = () => new File(['original workbook'], 'test.xlsx');
const data = { sheets: { raw: { 测试: [{ 型号: 'A' }] } } };
describe('compressed combined uploads', () => {
  it('sends data and original in one compressed multipart request after a tiny hash check', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ unchanged: false })).mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetcher);
    expect(await cloudStorage.putPropertyData(data, file())).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toContain('/property-data/import');
    expect(init.method).toBe('PUT');
    const form = init.body as FormData;
    expect((form.get('file') as File).name).toBe('test.xlsx');
    const compressed = form.get('data') as File;
    expect(compressed.type).toBe('application/gzip');
    const decoded = await new Response(compressed.stream().pipeThrough(new DecompressionStream('gzip'))).json();
    expect(decoded).toEqual(data);
  });
  it('does not upload unchanged data or an unchanged backup again', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ unchanged: true }));
    vi.stubGlobal('fetch', fetcher);
    expect(await cloudStorage.putPropertyData(data, file())).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].method).toBeUndefined();
  });
  it('reuploads a workbook if the hash check does not confirm the new parsed format', async () => {
    const withColumnOrder = { sheets: { ...data.sheets, columnOrder: { 测试: ['型号'] } } };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ unchanged: true })).mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetcher);
    expect(await cloudStorage.putPropertyData(withColumnOrder, file())).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][0]).toContain('format=excel-column-order-v1');
    expect(fetcher.mock.calls[1][1].method).toBe('PUT');
  });
  it('still skips a duplicate when the server confirms the parsed format', async () => {
    const withColumnOrder = { sheets: { ...data.sheets, columnOrder: { 测试: ['型号'] } } };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ unchanged: true, format: 'excel-column-order-v1' }));
    vi.stubGlobal('fetch', fetcher);
    expect(await cloudStorage.putPropertyData(withColumnOrder, file())).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('never retries a failed combined write through the old two-step API', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ unchanged: false })).mockResolvedValueOnce(Response.json({ error: 'failed' }, { status: 500 }));
    vi.stubGlobal('fetch', fetcher);
    expect(await cloudStorage.putPropertyData(data, file())).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
