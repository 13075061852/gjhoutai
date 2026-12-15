// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudStorage } from './cloud-storage';
import { hydrateCloudBackedLocalStorage, removeCloudBackedLocalStorageItem, setCloudBackedLocalStorageItem } from './cloud-sync';
import { CLOUD_LOCAL_STORAGE_KEYS } from './local-storage-keys';

vi.mock('./cloud-storage', () => ({ cloudStorage: { getJsonBatch: vi.fn(), putJson: vi.fn(), deleteJson: vi.fn() } }));
afterEach(() => { localStorage.clear(); vi.resetAllMocks(); });

describe('cloud hydration failure safety', () => {
  it('keeps edits made while a login batch is in flight, including directly modified local values', async () => {
    const office = 'gjh-office-records-v1', ash = 'gjh-ash-records-v1';
    vi.mocked(cloudStorage.putJson).mockResolvedValue(true);
    vi.mocked(cloudStorage.getJsonBatch).mockImplementation(async () => {
      setCloudBackedLocalStorageItem(office, 'edited');
      localStorage.setItem(ash, 'draft');
      return { [office]: 'old', [ash]: null };
    });
    expect((await hydrateCloudBackedLocalStorage()).changedKeys).toEqual([]);
    expect(localStorage.getItem(office)).toBe('edited');
    expect(localStorage.getItem(ash)).toBe('draft');
  });

  it('orders writes and deletes to one key and reports only its latest status', async () => {
    const key = 'gjh-office-records-v1';
    const success = vi.fn(), failure = vi.fn();
    window.addEventListener('gjh:cloud-sync-success', success);
    window.addEventListener('gjh:cloud-sync-error', failure);
    try {
      let complete!: (ok: boolean) => void;
      vi.mocked(cloudStorage.putJson).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
      vi.mocked(cloudStorage.deleteJson).mockResolvedValue(true);
      setCloudBackedLocalStorageItem(key, 'first');
      removeCloudBackedLocalStorageItem(key);
      await Promise.resolve();
      expect(cloudStorage.putJson).toHaveBeenCalledWith(key, 'first');
      expect(cloudStorage.deleteJson).not.toHaveBeenCalled();
      vi.mocked(cloudStorage.getJsonBatch).mockResolvedValue({ [key]: 'old' });
      await hydrateCloudBackedLocalStorage();
      expect(localStorage.getItem(key)).toBeNull();
      complete(false);
      await vi.waitFor(() => expect(success).toHaveBeenCalledTimes(1));
      expect(cloudStorage.deleteJson).toHaveBeenCalledWith(key);
      expect(success.mock.calls[0][0].detail).toEqual({ operation: 'delete', key });
      expect(failure).not.toHaveBeenCalled();
      vi.mocked(cloudStorage.putJson).mockRejectedValue(new Error('offline'));
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      setCloudBackedLocalStorageItem(key, 'local');
      await vi.waitFor(() => expect(failure).toHaveBeenCalledTimes(1));
      expect(localStorage.getItem(key)).toBe('local');
    } finally {
      window.removeEventListener('gjh:cloud-sync-success', success);
      window.removeEventListener('gjh:cloud-sync-error', failure);
      vi.restoreAllMocks();
    }
  });
  it('hydrates all keys in one request while retaining empty-record policies', async () => {
    const values = Object.fromEntries(CLOUD_LOCAL_STORAGE_KEYS.map((key) => [key, null as unknown]));
    values['gjh-office-records-v1'] = '[{"id":"office-1"}]';
    localStorage.setItem('gjh-ash-records-v1', 'stale');
    vi.mocked(cloudStorage.getJsonBatch).mockResolvedValue(values);
    const result = await hydrateCloudBackedLocalStorage();
    expect(cloudStorage.getJsonBatch).toHaveBeenCalledTimes(1);
    expect(cloudStorage.getJsonBatch).toHaveBeenCalledWith(CLOUD_LOCAL_STORAGE_KEYS, undefined);
    expect(localStorage.getItem('gjh-office-records-v1')).toBe('[{"id":"office-1"}]');
    expect(localStorage.getItem('gjh-ash-records-v1')).toBeNull();
    expect(result.changedKeys).toContain('gjh-office-records-v1');
  });
  it('does not delete local business data or seed remote permissions after failed reads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(cloudStorage.getJsonBatch).mockRejectedValue(new Error('network'));
    localStorage.setItem('gjh-orders-v1', 'local-orders');
    localStorage.setItem('gjh-role-page-permissions-v1', 'local-permissions');
    const result = await hydrateCloudBackedLocalStorage();
    expect(localStorage.getItem('gjh-orders-v1')).toBe('local-orders');
    expect(cloudStorage.putJson).not.toHaveBeenCalled();
    expect(result.changedKeys).toEqual([]);
    vi.restoreAllMocks();
  });

  it('does not apply late responses after a session is disposed', async () => {
    const controller = new AbortController();
    vi.mocked(cloudStorage.getJsonBatch).mockImplementation(async () => {
      controller.abort();
      return Object.fromEntries(CLOUD_LOCAL_STORAGE_KEYS.map((key) => [key, 'old-user-data']));
    });
    const result = await hydrateCloudBackedLocalStorage(controller.signal);
    expect(result.changedKeys).toEqual([]);
    expect(localStorage.length).toBe(0);
  });
});
