// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cloudStorage } from '../../services/cloud-storage';
import { legacyMarkup } from '../legacyMarkup';
import { escapeHtml } from '../../utils/html';

vi.mock('../../services/cloud-storage', () => ({ cloudStorage: { getJsonBatch: vi.fn() } }));
const gallery = { 'gjh-spectrum-user-images-v2': [
  { id: 'a', title: 'PBT 阻燃', category: 'PBT', spectrumType: 'DSC', tags: ['阻燃'] },
] };
const find = (selector: string) => document.querySelector<HTMLElement>(selector);

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  document.body.innerHTML = legacyMarkup;
  window.GJHApp = {
    utils: { escapeHtml, readJson: (_key: string, fallback: unknown) => fallback, writeJson: vi.fn() },
    permissions: { canCurrentUserEditPage: () => true },
  } as any;
  await import('./spectrum-analysis');
});

afterEach(() => {
  window.GJHApp.spectrumAnalysis.cleanup();
  document.body.innerHTML = '';
});

it('retries a failed gallery read without treating it as an empty library', async () => {
  vi.mocked(cloudStorage.getJsonBatch).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
  await window.GJHApp.spectrumAnalysis.init();
  expect(find('[data-gallery-action="upload"]')).toBeNull();
  find('[data-gallery-action="retry"]').click();
  await vi.waitFor(() => expect(find('[data-gallery-action="upload"]')).toBeTruthy());
  expect(find('.spectrum-page')?.classList.contains('is-empty-library')).toBe(true);
  expect(find('[data-gallery-action="import"]')).toBeTruthy();
});

it('图谱报告使用勾选次序，直接分析和编辑要求走不同入口', async () => {
  const openWithPrompt = vi.fn();
  window.GJHApp.aiAnalysis = { openWithPrompt };
  vi.mocked(cloudStorage.getJsonBatch).mockResolvedValueOnce({ 'gjh-spectrum-user-images-v2':
    ['a','b','c'].map(id => ({ id, title: '样品' + id, spectrumType: 'DSC' })) });
  await window.GJHApp.spectrumAnalysis.init();
  expect(find('#spectrumAiBtn').hidden).toBe(true);
  for (const id of ['b','c','a']) find('[data-spectrum-id="' + id + '"]').click();
  expect(find('#spectrumAiEditBtn').hidden).toBe(false);
  find('#spectrumAiBtn').click();
  find('#spectrumAiBtn').click();
  await vi.waitFor(() => expect((find('#spectrumAiBtn') as HTMLButtonElement).disabled).toBe(false));
  expect(openWithPrompt).toHaveBeenCalledTimes(1);
  expect(openWithPrompt.mock.calls[0][1]).toEqual({ startSpectrumReport: true, materialContext: {
    kind: 'spectrum', items: ['b','c','a'].map(id => ({ id, title: '样品' + id + ' · DSC' })),
  } });
  find('#spectrumAiEditBtn').click();
  expect(openWithPrompt.mock.calls[1][1].startSpectrumReport).toBe(false);
});

it('resets chart filters without losing selections and shows readers a read-only inspector', async () => {
  window.GJHApp.permissions.canCurrentUserEditPage = () => false;
  vi.mocked(cloudStorage.getJsonBatch).mockResolvedValueOnce(gallery);
  await window.GJHApp.spectrumAnalysis.init();
  find('.spectrum-card').click();
  expect(find('#spectrumUploadBtn')?.hidden).toBe(true);
  expect(find('#spectrumDeleteSelectedBtn')?.hidden).toBe(true);
  expect(find('.spectrum-editor-actions')?.hidden).toBe(true);
  expect((find('.spectrum-editor-form [name="title"]') as HTMLInputElement).readOnly).toBe(true);
  find('[data-spectrum-mode="TGA"]').click();
  expect(find('[data-spectrum-mode="TGA"]')?.getAttribute('aria-pressed')).toBe('true');
  find('[data-gallery-action="reset"]').click();
  expect(find('[data-spectrum-mode="ALL"]')?.getAttribute('aria-pressed')).toBe('true');
  expect(find('.spectrum-card')?.getAttribute('aria-pressed')).toBe('true');
});
