import { ensureLegacyApp, ensurePublicApp } from '../core/app-context';

// Errors stay next to the operation that produced them. Never stack floating
// toasts over the data table, and don't report a successful save on click.
type Feedback = { key?: string; message?: string; tone?: string };

const clear = (key?: string) => {
  document.querySelectorAll<HTMLElement>('.workspace-feedback').forEach(element => {
    if (!key || element.dataset.key === key) element.remove();
  });
};

const show = ({ key, message, tone = 'info' }: Feedback = {}): null => {
  if (tone === 'success') { clear(); return null; }
  if (!message || !['warn', 'error'].includes(tone)) return null;
  const dialog = document.querySelector<HTMLElement>('.dialog-overlay:not([hidden]) :is(.analysis-range-card, .analysis-compare-card, .analysis-report-card)');
  const parent = dialog || document.querySelector<HTMLElement>('.shell > .main');
  if (!parent) return null;
  clear();
  const notice = document.createElement('div');
  notice.className = 'workspace-feedback';
  notice.dataset.key = key || '';
  notice.dataset.tone = tone;
  const text = document.createElement('span');
  text.setAttribute('role', 'alert');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  close.setAttribute('aria-label', '关闭提示');
  close.addEventListener('click', () => notice.remove());
  notice.append(text, close);
  if (dialog) dialog.prepend(notice);
  else parent.insertBefore(notice, parent.querySelector(':scope > .content'));
  text.textContent = message;
  return null;
};

const feedback = (tone: string) => (message: string, options: Feedback = {}) => show({ ...options, message, tone });
const api = {
  show, success: feedback('success'), warn: feedback('warn'), error: feedback('error'), info: feedback('info'),
  close: clear, clear,
};
document.querySelectorAll('.system-notify-stack, .system-notify-item').forEach(element => element.remove());
ensureLegacyApp().notify = api;
ensurePublicApp().notify = api;
