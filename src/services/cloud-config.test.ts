import { beforeEach, expect, it, vi } from 'vitest';
import { cloudConfig } from './cloud-config';
import { fetchWithTimeout } from '../utils/fetch';

vi.mock('../utils/fetch', () => ({ fetchWithTimeout: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); });

it('only treats a confirmed empty config as a migration opportunity', async () => {
  vi.mocked(fetchWithTimeout).mockResolvedValueOnce(Response.json({ value: null }));
  expect(await cloudConfig.get()).toBeNull();
  expect(fetchWithTimeout).toHaveBeenCalledWith(expect.stringMatching(/\/api\/config$/), expect.objectContaining({ cache: 'no-store', credentials: 'include' }));
});

it('returns the stored configuration without retired fields', async () => {
  vi.mocked(fetchWithTimeout).mockResolvedValueOnce(Response.json({ value: { aiProvider: 'deepseek', searchProvider: 'old' } }));
  expect(await cloudConfig.get()).toEqual({ aiProvider: 'deepseek' });
});

it.each([401, 403, 500, 503])('rejects HTTP %d without returning empty defaults', async status => {
  vi.mocked(fetchWithTimeout).mockResolvedValueOnce(new Response(null, { status }));
  await expect(cloudConfig.get()).rejects.toThrow(`config_read_failed_${status}`);
});

it.each(['{}', 'null', '{"value":[]}', '{"value":"invalid"}', 'malformed'])('rejects invalid config payload %s', async body => {
  vi.mocked(fetchWithTimeout).mockResolvedValueOnce(new Response(body));
  await expect(cloudConfig.get()).rejects.toThrow();
});

it('propagates connection failures to the page retry action', async () => {
  vi.mocked(fetchWithTimeout).mockRejectedValueOnce(new Error('offline'));
  await expect(cloudConfig.get()).rejects.toThrow('offline');
});
