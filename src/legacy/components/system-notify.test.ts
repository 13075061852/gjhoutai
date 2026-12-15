// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { ensureLegacyApp, ensurePublicApp } from '../core/app-context';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

it('keeps both app APIs silent outside a workspace without timers or floating toasts', async () => {
  vi.resetModules();
  await import('./system-notify');
  const timer = vi.spyOn(window, 'setTimeout');
  const app = ensureLegacyApp();
  const publicApp = ensurePublicApp();
  expect(app.notify).toBe(publicApp.notify);
  for (const method of ['success', 'warn', 'error', 'info']) {
    expect(app.notify[method]('操作结果', { key: 'test', duration: 1000 })).toBeNull();
  }
  expect(app.notify.show({ title: '系统提示', message: '消息', tone: 'error' })).toBeNull();
  expect(() => app.notify.close('test')).not.toThrow();
  expect(timer).not.toHaveBeenCalled();
  expect(document.querySelector('.system-notify-stack, .system-notify-item')).toBeNull();
});

it('surfaces one dismissible inline error without interpreting user text as HTML', async () => {
  document.body.innerHTML = '<div class="shell"><main class="main"><div class="content"></div></main></div>';
  vi.resetModules();
  await import('./system-notify');
  const api = ensureLegacyApp().notify;
  api.warn('检查文件');
  api.error('<b>导入失败</b>');
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('<b>导入失败</b>');
  expect(document.querySelector('b')).toBeNull();
  document.querySelector<HTMLButtonElement>('[aria-label="关闭提示"]')!.click();
  expect(document.querySelector('.workspace-feedback')).toBeNull();
  document.body.insertAdjacentHTML('beforeend', '<div class="dialog-overlay"><div class="analysis-range-card"></div></div>');
  api.warn('请先填写型号');
  expect(document.querySelector('.analysis-range-card [role="alert"]')?.textContent).toBe('请先填写型号');
  api.success('已保存');
  expect(document.querySelector('.workspace-feedback')).toBeNull();
});

it('cleans up existing toasts on initialization without removing confirmation dialogs', async () => {
  document.body.innerHTML = '<div class="system-notify-stack"><div class="system-notify-item"></div></div><div class="confirm-dialog-card"></div>';
  vi.resetModules();
  await import('./system-notify');
  expect(document.querySelector('.system-notify-stack, .system-notify-item')).toBeNull();
  expect(document.querySelector('.confirm-dialog-card')).not.toBeNull();
});
