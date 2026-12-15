import { cloudStorage } from './cloud-storage';
import {
  CLEAR_LOCAL_WHEN_REMOTE_EMPTY_KEYS,
  CLOUD_LOCAL_STORAGE_KEYS,
  SEED_LOCAL_WHEN_REMOTE_EMPTY_KEYS,
} from './local-storage-keys';

const CLOUD_LOCAL_STORAGE_KEY_SET = new Set<string>(CLOUD_LOCAL_STORAGE_KEYS);
const SEED_LOCAL_WHEN_REMOTE_EMPTY_KEY_SET = new Set<string>(SEED_LOCAL_WHEN_REMOTE_EMPTY_KEYS);
const CLEAR_LOCAL_WHEN_REMOTE_EMPTY_KEY_SET = new Set<string>(CLEAR_LOCAL_WHEN_REMOTE_EMPTY_KEYS);

type CloudSyncOperation = 'put' | 'delete' | 'seed';
type CloudHydrationResult = {
  changedKeys: string[];
};

const reportCloudSyncFailure = (operation: CloudSyncOperation, key: string): void => {
  console.warn(`Failed to ${operation} cloud-backed localStorage key "${key}".`);
  window.dispatchEvent(new CustomEvent('gjh:cloud-sync-error', {
    detail: { operation, key },
  }));
};

export function isCloudBackedLocalStorageKey(key: string): boolean {
  return CLOUD_LOCAL_STORAGE_KEY_SET.has(key);
}

// Different keys can sync in parallel. For one key a previous PUT must finish
// before a later PUT or DELETE, even if the connection is slow.
const pending = new Map<string, Promise<void>>();
const revisions = new Map<string, number>();
function enqueueSync(key: string, operation: CloudSyncOperation, value?: string): void {
  revisions.set(key, (revisions.get(key) || 0) + 1);
  const previous = pending.get(key);
  const run = async () => {
    if (previous) await previous;
    let saved = false;
    try {
      saved = operation === 'delete' ? await cloudStorage.deleteJson(key) : await cloudStorage.putJson(key, value!);
    } catch { /* Treat transport errors like unsuccessful HTTP responses. */ }
    // Only the most recent edit represents the current state displayed to the user.
    if (pending.get(key) !== task) return;
    pending.delete(key);
    if (!saved) reportCloudSyncFailure(operation, key);
    else window.dispatchEvent(new CustomEvent('gjh:cloud-sync-success', { detail: { operation, key } }));
  };
  const task = Promise.resolve().then(run);
  pending.set(key, task);
}

export function setCloudBackedLocalStorageItem(key: string, value: string): void {
  localStorage.setItem(key, value);
  if (isCloudBackedLocalStorageKey(key)) enqueueSync(key, 'put', value);
}

export function removeCloudBackedLocalStorageItem(key: string): void {
  localStorage.removeItem(key);
  if (isCloudBackedLocalStorageKey(key)) enqueueSync(key, 'delete');
}

export async function hydrateCloudBackedLocalStorage(signal?: AbortSignal): Promise<CloudHydrationResult> {
  const changedKeys = new Set<string>();
  if (signal?.aborted) return { changedKeys: [] };
  const initial = new Map(CLOUD_LOCAL_STORAGE_KEYS.filter(key => !pending.has(key))
    .map(key => [key, { value: localStorage.getItem(key), revision: revisions.get(key) }]));
  let values: Record<string, unknown>;
  try {
    values = await cloudStorage.getJsonBatch(CLOUD_LOCAL_STORAGE_KEYS, signal);
  } catch (error) {
    if (!signal?.aborted) console.error('Failed to hydrate cloud-backed localStorage.', error);
    // A failed read is not an empty remote record: never clear or seed on network errors.
    return { changedKeys: [] };
  }
  const hydrateKey = (key: string): void => {
    const remoteValue = values[key];
    const before = initial.get(key);
    if (signal?.aborted || !before || revisions.get(key) !== before.revision || localStorage.getItem(key) !== before.value) return;
    if (remoteValue != null) {
      const nextValue = typeof remoteValue === 'string' ? remoteValue : JSON.stringify(remoteValue);
      if (localStorage.getItem(key) !== nextValue) changedKeys.add(key);
      localStorage.setItem(key, nextValue);
      return;
    }
    if (CLEAR_LOCAL_WHEN_REMOTE_EMPTY_KEY_SET.has(key)) {
      if (localStorage.getItem(key) != null) changedKeys.add(key);
      localStorage.removeItem(key);
      return;
    }
    if (SEED_LOCAL_WHEN_REMOTE_EMPTY_KEY_SET.has(key)) {
      const localValue = localStorage.getItem(key);
      if (typeof localValue === 'string') {
        enqueueSync(key, 'seed', localValue);
      }
    }
  };
  CLOUD_LOCAL_STORAGE_KEYS.forEach(hydrateKey);
  return { changedKeys: [...changedKeys] };
}
