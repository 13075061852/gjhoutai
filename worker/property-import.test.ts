import { describe, expect, it, vi } from 'vitest';
import { handlePropertyImport } from './property-import';
import type { Env } from './index';

function fixture() {
  let row: any = null;
  let meta: any = null;
  const objects = new Map();
  const DB = {
    prepare(sql: string) {
      let args: any[] = [];
      return {
        bind(...values: any[]) { args = values; return this; },
        async first() { return sql.includes('FROM app_state') ? meta : row; },
        apply() {
          if (sql.includes('INSERT INTO property_data')) row = { data_json: args[0], source_file_name: args[1], backup_key: args[2] };
          if (sql.includes('INSERT INTO app_state')) meta = { value: args[1] };
        },
      };
    },
    async batch(items: any[]) { items.forEach(s => s.apply()); },
  };
  const FILES = { put: vi.fn(async (key, data) => { objects.set(key, data); }), get: vi.fn(async key => objects.get(key) ?? null), delete: vi.fn(async key => { objects.delete(key); }) };
  return { env: { DB, FILES } as unknown as Env, objects, get row() { return row; } };
}
const data = { sheets: { raw: { 测试: [{ 型号: 'A' }] } } };
function formRequest(part = new Blob([JSON.stringify(data)], { type: 'application/json' })) {
  const form = new FormData();
  form.append('data', part, 'data.json');
  form.append('file', new Blob(['original workbook']), 'test.xlsx');
  return new Request('https://example/api/property-data/import', { method: 'PUT', body: form });
}
async function hash(text: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
}

describe('single-request workbook import', () => {
  it('waits for the original backup and commits data and fingerprint together', async () => {
    const f = fixture();
    const response = await handlePropertyImport(formRequest(), f.env, 'user');
    expect(response.status).toBe(200);
    expect(JSON.parse(f.row.data_json)).toEqual(data);
    expect(f.objects.size).toBe(1);
    expect(response.headers.get('server-timing')).toContain('persist;dur=');
    const check = () => handlePropertyImport(new Request(`https://example/api/property-data/import?sha256=${'0'.repeat(64)}&fileName=test.xlsx`), f.env, 'user');
    expect(await (await check()).json()).toEqual({ unchanged: false });
    const url = `https://example/api/property-data/import?sha256=${await hash('original workbook')}&fileName=test.xlsx`;
    expect(await (await handlePropertyImport(new Request(url), f.env, 'user')).json()).toEqual({ unchanged: true });
    f.row.data_json = JSON.stringify({ sheets: { raw: {} } });
    expect(await (await handlePropertyImport(new Request(url), f.env, 'user')).json()).toEqual({ unchanged: false });
  });

  it('requires a fresh import of identical bytes when the saved data lacks column order', async () => {
    const f = fixture();
    await handlePropertyImport(formRequest(), f.env, 'user');
    const format = 'excel-column-order-v1';
    const check = async () => {
      const url = `https://example/api/property-data/import?sha256=${await hash('original workbook')}&fileName=test.xlsx&format=${format}`;
      return (await handlePropertyImport(new Request(url), f.env, 'user')).json();
    };
    expect(await check()).toEqual({ unchanged: false });
    const updated = { sheets: { ...data.sheets, columnOrder: { 测试: ['型号'] } } };
    const response = await handlePropertyImport(formRequest(new Blob([JSON.stringify(updated)], { type: 'application/json' })), f.env, 'user');
    expect(response.status).toBe(200);
    expect(JSON.parse(f.row.data_json)).toEqual(updated);
    expect(await check()).toEqual({ unchanged: true, format });
  });

  it('does not skip when the original backup has disappeared', async () => {
    const f = fixture();
    await handlePropertyImport(formRequest(), f.env, 'user');
    f.objects.clear();
    const url = `https://example/api/property-data/import?sha256=${await hash('original workbook')}&fileName=test.xlsx`;
    expect(await (await handlePropertyImport(new Request(url), f.env, 'user')).json()).toEqual({ unchanged: false });
  });

  it('cleans up the backup if the database transaction fails', async () => {
    const f = fixture();
    vi.spyOn(f.env.DB, 'batch').mockRejectedValue(new Error('disk full'));
    await expect(handlePropertyImport(formRequest(), f.env, 'user')).rejects.toThrow('disk full');
    expect(f.objects.size).toBe(0);
    expect(f.row).toBe(null);
  });

  it('accepts gzip data and bounds the expanded size before JSON parsing', async () => {
    const f = fixture();
    const zipped = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const response = await handlePropertyImport(formRequest(new Blob([zipped], { type: 'application/gzip' })), f.env, 'user');
    expect(response.status).toBe(200);
    const bomb = await new Response(new Blob([' '.repeat(1_900_001)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    expect((await handlePropertyImport(formRequest(new Blob([bomb], { type: 'application/gzip' })), f.env, 'user')).status).toBe(413);
    expect(f.objects.size).toBe(1);
  });
});
