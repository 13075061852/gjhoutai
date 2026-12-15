import { fetchWithTimeout } from '../utils/fetch';
import { withoutRetiredSearchConfig } from '../utils/retiredSearchConfig';

const API_BASE = String(import.meta.env.VITE_STORAGE_API_BASE || '').replace(/\/+$/, '');

const buildUrl = (path: string) => `${API_BASE}${path}`;
const currentDepartment = () => (typeof window === 'undefined' ? '' : String(window.GJHApp?.currentUser?.department || ''));
const shouldSkipAdminConfigRequest = () => {
  const department = currentDepartment();
  return Boolean(department && department !== '系统管理员');
};

export const cloudConfig = {
  // A null result enables legacy migration. Only a confirmed empty server record is safe.
  async get<T>(signal?: AbortSignal): Promise<T | null> {
    if (shouldSkipAdminConfigRequest()) throw new Error('config_read_forbidden');
    const response = await fetchWithTimeout(buildUrl('/api/config'), { credentials: 'include', cache: 'no-store', signal });
    if (!response.ok) throw new Error(`config_read_failed_${response.status}`);
    const payload = await response.json() as { value?: T | null } | null;
    if (payload?.value === null) return null;
    if (!payload?.value || typeof payload.value !== 'object' || Array.isArray(payload.value)) throw new Error('invalid_config_response');
    return withoutRetiredSearchConfig(payload.value);
  },

  async put<T>(value: T): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(buildUrl('/api/config'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value: withoutRetiredSearchConfig(value) }),
      });
      return response.ok;
    } catch {
      return false;
    }
  },

  async clear(): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(buildUrl('/api/config'), {
        method: 'DELETE',
        credentials: 'include',
      });
      return response.ok;
    } catch {
      return false;
    }
  },
};
