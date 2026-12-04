import type { Env } from './index';
import { readLimitedBody, RequestError } from './security';
import { getPropertyImportFormat } from '../src/utils/property-import-format';

const META_KEY = '__property_import_v1__';
const MAX_DATA = 1_900_000;
const MAX_FORM = 16 * 1024 * 1024;
const digest = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
const textHash = (s: string) => digest(new TextEncoder().encode(s));
const json = (value: unknown, status = 200, timing = '') => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(timing ? { 'server-timing': timing } : {}) },
});

/** Called only after the existing session, origin and edit-permission checks. */
export async function handlePropertyImport(request: Request, env: Env, userId: string): Promise<Response> {
  const started = performance.now();
  if (request.method === 'GET') {
    const url = new URL(request.url);
    const hash = url.searchParams.get('sha256') || '';
    if (!/^[a-f0-9]{64}$/.test(hash)) return json({ error: 'invalid_file_hash' }, 400);
    const meta = await env.DB.prepare('SELECT value FROM app_state WHERE key = ?1').bind(META_KEY).first<{ value: string }>();
    const row = await env.DB.prepare('SELECT data_json, source_file_name, backup_key FROM property_data WHERE id = 1').first<{ data_json: string; source_file_name: string; backup_key: string }>();
    const format = url.searchParams.get('format');
    let unchanged = false;
    if (meta && row) {
      const saved = JSON.parse(meta.value) as { fileHash: string; dataHash: string; backupKey: string; fileName: string; format?: string };
      unchanged = saved.fileHash === hash && saved.fileName === url.searchParams.get('fileName')
        && saved.fileName === row.source_file_name && saved.backupKey === row.backup_key
        && (!format || saved.format === format) && saved.dataHash === await textHash(row.data_json);
      // Never skip an upload when its original backup is missing.
      if (unchanged) unchanged = Boolean(await env.FILES.get(row.backup_key));
    }
    return json(unchanged && format ? { unchanged, format } : { unchanged });
  }
  if (request.method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data;')) return json({ error: 'multipart_required' }, 415);
  let bytes: Uint8Array;
  try {
    bytes = await readLimitedBody(request, MAX_FORM);
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    throw error;
  }
  const received = performance.now();
  const form = await new Response(bytes, { headers: { 'content-type': request.headers.get('content-type')! } }).formData();
  const file = form.get('file');
  const dataPart = form.get('data');
  if (!file || typeof file === 'string' || !dataPart || typeof dataPart === 'string') return json({ error: 'invalid_import_parts' }, 400);
  if (!/\.xlsx?$/i.test(file.name)) return json({ error: 'invalid_workbook_extension' }, 400);
  const stream = dataPart.type === 'application/gzip' ? dataPart.stream().pipeThrough(new DecompressionStream('gzip')) : dataPart.stream();
  let serialized: string;
  let format: string | undefined;
  try {
    const expanded = await readLimitedBody(new Request('https://import.invalid', { method: 'PUT', body: stream, duplex: 'half' } as RequestInit), MAX_DATA);
    const data: unknown = JSON.parse(new TextDecoder().decode(expanded));
    if (!data || typeof data !== 'object' || !('sheets' in data)) return json({ error: 'invalid_property_data' }, 400);
    serialized = JSON.stringify(data);
    format = getPropertyImportFormat(data);
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    return json({ error: 'invalid_import_data' }, 400);
  }
  const fileName = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').slice(0, 255);
  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const fileHash = await digest(fileBytes);
  const backupKey = `property-analysis/backups/${crypto.randomUUID()}-${fileName}`;
  const parsed = performance.now();
  await env.FILES.put(backupKey, fileBytes, { httpMetadata: { contentType: file.type || 'application/octet-stream' } });
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO property_data (id, data_json, source_file_name, backup_key, updated_at)
        VALUES (1, ?1, ?2, ?3, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET data_json=excluded.data_json, source_file_name=excluded.source_file_name, backup_key=excluded.backup_key, updated_at=CURRENT_TIMESTAMP`).bind(serialized, fileName, backupKey),
      env.DB.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES (?1, ?2, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP`).bind(META_KEY, JSON.stringify({ fileHash, fileName, backupKey, format, dataHash: await textHash(serialized) })),
      env.DB.prepare('INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, CURRENT_TIMESTAMP)').bind(crypto.randomUUID(), userId, 'property_data.import', 'property_data', '1'),
    ]);
  } catch (error) {
    await env.FILES.delete(backupKey);
    throw error;
  }
  const finished = performance.now();
  const timing = { receiveMs: Math.round(received - started), decodeMs: Math.round(parsed - received), persistMs: Math.round(finished - parsed), receivedBytes: bytes.length };
  console.info('[property-import]', JSON.stringify(timing));
  return json({ ok: true, timing }, 200, `receive;dur=${timing.receiveMs},decode;dur=${timing.decodeMs},persist;dur=${timing.persistMs}`);
}
