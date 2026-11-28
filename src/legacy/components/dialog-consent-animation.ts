import { ensureLegacyApp, ensurePublicApp } from '../core/app-context';

(function () {
  'use strict';

  const App = ensureLegacyApp();
  const PublicApp = ensurePublicApp();
  let activeBurst: HTMLSpanElement | null = null;
  let activeTimer: number | null = null;
  let listenerBound = false;

  const dialogSelector = [
    '.dialog-overlay',
    '.confirm-dialog-overlay',
  ].join(',');

  const directConsentSelector = [
    '[data-confirm-dialog-confirm]',
    '[data-spectrum-upload-overwrite]',
    '[data-spectrum-upload-issue-close]',
  ].join(',');

  const negativeSelector = [
    '[data-confirm-dialog-cancel]',
    '[data-spectrum-upload-skip]',
    '[data-spectrum-detail-close]',
    '[data-spectrum-preview-close]',
    '[aria-label*="关闭"]',
  ].join(',');

  const consentTextPattern = /^(确认|确定|同意|保存|添加|新增|应用|提交|完成|知道了|全部覆盖|覆盖|继续)/;
  const destructiveTextPattern = /(删除|清空|移除)/;

  const getButtonText = (button: Element | null) => (button?.textContent || '').replace(/\s+/g, '').trim();

  const isConsentButton = (button: Element | null): button is HTMLButtonElement => {
    if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
    if (!button.closest(dialogSelector)) return false;
    if (button.matches(negativeSelector)) return false;
    if (button.classList.contains('is-danger') || destructiveTextPattern.test(getButtonText(button))) return false;
    if (button.matches(directConsentSelector)) return true;
    if (button.classList.contains('biz-inventory-primary-btn')) return true;
    if (button.classList.contains('analysis-toolbar-btn-primary')) return true;
    if (button.classList.contains('confirm-dialog-btn') && button.matches('[data-confirm-dialog-confirm]')) return true;
    return consentTextPattern.test(getButtonText(button));
  };

  const cleanupBurst = () => {
    if (activeTimer) {
      window.clearTimeout(activeTimer);
      activeTimer = null;
    }
    activeBurst?.remove();
    activeBurst = null;
  };

  const createBurst = (button: HTMLButtonElement) => {
    cleanupBurst();
    const rect = button.getBoundingClientRect();
    const size = Math.max(42, Math.min(64, Math.max(rect.width, rect.height) * 0.62));
    const burst = document.createElement('span');
    burst.className = 'dialog-consent-burst';
    burst.setAttribute('aria-hidden', 'true');
    burst.style.setProperty('--dialog-consent-x', `${rect.left + (rect.width / 2)}px`);
    burst.style.setProperty('--dialog-consent-y', `${rect.top + (rect.height / 2)}px`);
    burst.style.setProperty('--dialog-consent-size', `${size}px`);
    burst.innerHTML = '<span class="dialog-consent-burst-ring"></span><span class="dialog-consent-burst-mark"></span>';
    document.body.appendChild(burst);
    activeBurst = burst;
    activeTimer = window.setTimeout(cleanupBurst, 720);
  };

  const play = (button: HTMLButtonElement | null) => {
    if (!button || App.animations?.prefersReducedMotion?.()) return false;
    button.classList.remove('is-consent-animating');
    void button.offsetWidth;
    button.classList.add('is-consent-animating');
    createBurst(button);
    window.setTimeout(() => button.classList.remove('is-consent-animating'), 520);
    return true;
  };

  const onClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest('button') ?? null;
    if (isConsentButton(button)) play(button);
  };

  const bind = () => {
    if (listenerBound) return;
    document.addEventListener('click', onClick, true);
    listenerBound = true;
  };

  const cleanup = () => {
    cleanupBurst();
    if (!listenerBound) return;
    document.removeEventListener('click', onClick, true);
    listenerBound = false;
  };

  bind();

  const api = { play, cleanup };
  App.dialogConsentAnimation = api;
  PublicApp.dialogConsentAnimation = api;
}());
