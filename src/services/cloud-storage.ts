import { parseJsonMaybe } from '../utils/json';
import { fetchWithTimeout, UPLOAD_FETCH_TIMEOUT_MS } from '../utils/fetch';
import { getPropertyImportFormat } from '../utils/property-import-format';

const API_BASE = String(import.meta.env.VITE_STORAGE_API_BASE || '').replace(/\/+$/, '');

const buildUrl = (path: string) => `${API_BASE}${path}`;

const dataUrlToBlob = (dataUrl: string): Blob => {
  const match = String(dataUrl).match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!match) throw new Error('Invalid data URL');
  const mime = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  const binary = isBase64 ? atob(payload) : decodeURIComponent(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
};

const parseJson = async <T>(response: Response, emptyValue: 'missing' | 'json-null' = 'missing'): Promise<T | null> => {
  if (emptyValue === 'missing' && (response.status === 204 || response.status === 404)) return null;
  if (!response.ok) {
    throw new Error(`Storage request failed: HTTP ${response.status}`);
  }
  const text = await response.text();
  if (emptyValue === 'missing' ? !text.trim() : text.trim() === 'null') return null;
  const payload = parseJsonMaybe<T>(text);
  if (payload == null) {
    throw new Error('Storage response is not valid JSON');
  }
  return payload;
};

export const cloudStorage = {
  async getPropertyData<T>(signal?: AbortSignal): Promise<{ data: T; sourceFileName: string } | null> {
    const response = await fetchWithTimeout(buildUrl('/api/property-data'), { credentials: 'include', signal });
    // This endpoint returns the JSON literal null when no workbook has been imported.
    return await parseJson<{ data: T; sourceFileName: string }>(response, 'json-null');
  },

  async putPropertyData<T>(data: T, sourceFile: File | null = null, onProgress?: (percent: number) => void): Promise<boolean> {
    try {
      if (sourceFile && sourceFile.size <= 14 * 1024 * 1024) {
        // A small hash check avoids re-sending an unchanged workbook and backup.
        let supported = true;
        if (globalThis.crypto?.subtle) {
          const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await sourceFile.arrayBuffer())), (b) => b.toString(16).padStart(2, '0')).join('');
          const format = getPropertyImportFormat(data);
          const params = new URLSearchParams({ sha256: hash, fileName: sourceFile.name });
          if (format) params.set('format', format);
          const check = await fetchWithTimeout(buildUrl(`/api/property-data/import?${params}`), { credentials: 'include' });
          supported = check.status !== 404 && check.status !== 405;
          if (supported && !check.ok) return false;
          if (supported) {
            const result = await check.json();
            // Older servers may report a hash match without checking the parsed format.
            if (result.unchanged === true && (!format || result.format === format)) {
              onProgress?.(100);
              return true;
            }
          }
        }
        if (supported) {
          const form = new FormData();
          const json = new Blob([JSON.stringify(data)], { type: 'application/json' });
          if (typeof CompressionStream !== 'undefined') {
            const compressed = await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
            form.append('data', new Blob([compressed], { type: 'application/gzip' }), 'data.json.gz');
          } else {
            form.append('data', json, 'data.json');
          }
          form.append('file', sourceFile);
          const combined = await fetchWithTimeout(buildUrl('/api/property-data/import'), {
            method: 'PUT', credentials: 'include', body: form,
          }, UPLOAD_FETCH_TIMEOUT_MS);
          // Fall back only when talking to an older server, never after a failed write.
          if (combined.status !== 404 && combined.status !== 405) {
            console.info('[property-analysis] upload server timing', combined.headers.get('server-timing'));
            if (!combined.ok) return false;
            onProgress?.(100);
            return true;
          }
        }
      }
      const response = await fetchWithTimeout(buildUrl('/api/property-data'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data, sourceFileName: sourceFile?.name || '' }),
      });
      if (!response.ok) return false;
      onProgress?.(50);
      if (sourceFile) {
        const backup = await fetchWithTimeout(buildUrl(`/api/property-data/backup?fileName=${encodeURIComponent(sourceFile.name)}`), {
          method: 'PUT',
          credentials: 'include',
          headers: { 'content-type': sourceFile.type || 'application/octet-stream' },
          body: sourceFile,
        }, UPLOAD_FETCH_TIMEOUT_MS);
        if (!backup.ok) return false;
      }
      onProgress?.(100);
      return true;
    } catch {
      return false;
    }
  },

  async getJson<T>(key: string): Promise<T | null> {
    const response = await fetchWithTimeout(buildUrl(`/api/state/${encodeURIComponent(key)}`), { credentials: 'include' });
    const payload = await parseJson<{ value: T }>(response);
    return payload?.value ?? null;
  },

  async getJsonBatch(keys: readonly string[], signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (!keys.length) return {};
    const params = new URLSearchParams();
    [...new Set(keys)].forEach((key) => params.append('key', key));
    const response = await fetchWithTimeout(buildUrl(`/api/state?${params}`), { credentials: 'include', signal });
    // Compatibility with older API deployments only; failed/forbidden reads must never look empty.
    if (response.status === 404 || response.status === 405) {
      return Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await cloudStorage.getJson(key)])));
    }
    const payload = await parseJson<{ values: Record<string, unknown> }>(response);
    if (!payload?.values || keys.some((key) => !Object.hasOwn(payload.values, key))) throw new Error('Incomplete state batch');
    return payload.values;
  },

  async putJson<T>(key: string, value: T extends null ? never : T): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(buildUrl(`/api/state/${encodeURIComponent(key)}`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value }),
      });
      return response.ok;
    } catch {
      return false;
    }
  },

  async deleteJson(key: string): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(buildUrl(`/api/state/${encodeURIComponent(key)}`), {
        method: 'DELETE',
        credentials: 'include',
      });
      return response.ok;
    } catch {
      return false;
    }
  },

  async getDataUrl(namespace: string, key: string, optimized = false): Promise<string | null> {
    try {
      const response = await fetchWithTimeout(buildUrl(`/api/blob/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}${optimized ? '' : '?format=original'}`), {
        credentials: 'include',
        headers: { Accept: optimized ? 'image/webp' : '*/*' },
      });
      if (response.status === 204) return null;
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => resolve(typeof reader.result === 'string' ? reader.result : null));
        reader.addEventListener('error', () => resolve(null));
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  },

  async putDataUrl(namespace: string, key: string, dataUrl: string): Promise<boolean> {
    try {
      const blob = dataUrlToBlob(dataUrl);
      const upload = await fetchWithTimeout(buildUrl(`/api/blob/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': blob.type || 'application/octet-stream' },
        body: blob,
      }, UPLOAD_FETCH_TIMEOUT_MS);
      return upload.ok;
    } catch {
      return false;
    }
  },

  async deleteBlob(namespace: string, key: string): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(buildUrl(`/api/blob/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`), {
        method: 'DELETE',
        credentials: 'include',
      });
      return response.ok;
    } catch {
      return false;
    }
  },

  async listInspectionReports(limit = 100): Promise<any[] | null> {
    try {
      const response = await fetchWithTimeout(buildUrl(`/api/inspection-reports?limit=${encodeURIComponent(String(limit))}`), {
        credentials: 'include',
      });
      const payload = await parseJson<{ items: any[] }>(response);
      return Array.isArray(payload?.items) ? payload.items : null;
    } catch {
      return null;
    }
  },

  async createInspectionReport(payload: {
    file: File;
    title?: string;
    category?: string;
    notes?: string;
  }): Promise<{ id: string } | null> {
    try {
      const form = new FormData();
      form.append('file', payload.file);
      form.append('title', payload.title || '');
      form.append('category', payload.category || '');
      form.append('notes', payload.notes || '');
      const response = await fetchWithTimeout(buildUrl('/api/inspection-reports'), {
        method: 'POST',
        credentials: 'include',
        body: form,
      }, UPLOAD_FETCH_TIMEOUT_MS);
      return await parseJson<{ id: string }>(response);
    } catch {
      return null;
    }
  },

  async replaceInspectionReport(id: string, payload: {
    file: File;
    title?: string;
    category?: string;
    notes?: string;
  }): Promise<boolean> {
    let replacementId = '';
    try {
      const form = new FormData();
      form.append('file', payload.file);
      form.append('title', payload.title || '');
      form.append('category', payload.category || '');
      form.append('notes', payload.notes || '');
      const createResponse = await fetchWithTimeout(buildUrl('/api/inspection-reports'), {
        method: 'POST',
        credentials: 'include',
        body: form,
      }, UPLOAD_FETCH_TIMEOUT_MS);
      const created = await parseJson<{ id: string }>(createResponse);
      if (!created?.id) return false;
      replacementId = created.id;

      const deleteResponse = await fetchWithTimeout(buildUrl(`/api/inspection-reports/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        credentials: 'include',
      });
      if (deleteResponse.ok) return true;

      await fetchWithTimeout(buildUrl(`/api/inspection-reports/${encodeURIComponent(created.id)}`), {
        method: 'DELETE',
        credentials: 'include',
      });
      return false;
    } catch {
      if (replacementId) {
        try {
          await fetchWithTimeout(buildUrl(`/api/inspection-reports/${encodeURIComponent(replacementId)}`), {
            method: 'DELETE',
            credentials: 'include',
          });
        } catch {
          // The refresh path will expose any replacement file that could not be rolled back.
        }
      }
      return false;
    }
  },

  getInspectionReportFileUrl(id: string): string {
    return buildUrl(`/api/inspection-reports/${encodeURIComponent(id)}/file`);
  },

  async getInspectionReportFileBlob(id: string, signal?: AbortSignal): Promise<Blob | null> {
    try {
      const response = await fetchWithTimeout(this.getInspectionReportFileUrl(id), {
        signal,
        credentials: 'include',
      });
      if (!response.ok) return null;
      return await response.blob();
    } catch {
      return null;
    }
  },

  async deleteInspectionReport(id: string): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(buildUrl(`/api/inspection-reports/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        credentials: 'include',
      });
      return response.ok;
    } catch {
      return false;
    }
  },
};
