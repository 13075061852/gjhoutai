import { ensureLegacyApp, ensurePublicApp } from '../core/app-context';
import { bindDialogBehavior } from '../../utils/dialog';
import { escapeHtml } from '../../utils/html';

(function () {
  'use strict';

  const App = ensureLegacyApp();
  const PublicApp = ensurePublicApp();
  let activeDialog: {
    overlay: HTMLDivElement;
    cleanup: () => void;
    resolve: (value: boolean) => void;
  } | null = null;

  const normalizeDeleteMessage = (message: unknown) => {
    const text = String(message ?? '').trim();
    if (!text) return '删除后无法恢复，请确认是否继续。';
    if (text.includes('\n')) return text;
    const match = text.match(/^(.+?[？?])\s*(.+)$/);
    if (!match) return text;
    return `${match[1]}\n${match[2]}`;
  };

  const closeActive = (value = false) => {
    if (!activeDialog) return;
    const { overlay, cleanup, resolve } = activeDialog;
    activeDialog = null;
    cleanup();
    overlay.remove();
    resolve(value);
  };

  const open = ({
    title = '确认操作',
    message = '此操作执行后无法撤销。',
    confirmText = '确认',
    cancelText = '取消',
    variant = 'danger',
    icon = variant === 'danger' ? 'ti-alert-triangle' : 'ti-info-circle',
  } = {} as any): Promise<boolean> => new Promise((resolve) => {
    closeActive(false);

    const isDanger = variant === 'danger';
    const overlay = document.createElement('div');
    overlay.className = 'confirm-dialog-overlay dialog-overlay';
    overlay.innerHTML = `
      <div class="confirm-dialog-card dialog-card" role="dialog" aria-modal="true" aria-labelledby="confirmDialogTitle" aria-describedby="confirmDialogMessage">
        <div class="confirm-dialog-icon${isDanger ? '' : ' is-primary'}"><i class="ti ${escapeHtml(icon)}" aria-hidden="true"></i></div>
        <div class="confirm-dialog-main">
          <h2 class="confirm-dialog-title" id="confirmDialogTitle">${escapeHtml(title)}</h2>
          <p class="confirm-dialog-message" id="confirmDialogMessage">${escapeHtml(message)}</p>
        </div>
        <div class="confirm-dialog-actions">
          <button class="confirm-dialog-btn" type="button" data-confirm-dialog-cancel>${escapeHtml(cancelText)}</button>
          <button class="confirm-dialog-btn ${isDanger ? 'is-danger' : 'is-primary'}" type="button" data-confirm-dialog-confirm>${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('[data-confirm-dialog-cancel]')) {
        closeActive(false);
        return;
      }
      if (target.closest('[data-confirm-dialog-confirm]')) closeActive(true);
    };

    document.body.appendChild(overlay);
    const confirmButton = overlay.querySelector<HTMLElement>('[data-confirm-dialog-confirm]');
    const cleanupBehavior = bindDialogBehavior({
      overlay,
      onClose: () => closeActive(false),
      initialFocus: confirmButton,
    });
    const cleanup = () => {
      overlay.removeEventListener('click', onClick);
      cleanupBehavior();
    };

    activeDialog = { overlay, cleanup, resolve };
    overlay.addEventListener('click', onClick);
  });

  const confirmDelete = (options = {} as any) => open({
    title: options.title || '确认删除',
    message: normalizeDeleteMessage(options.message || '删除后无法恢复，请确认是否继续。'),
    confirmText: options.confirmText || '确认删除',
    cancelText: options.cancelText || '取消',
    variant: 'danger',
    icon: options.icon || 'ti-trash',
  });

  PublicApp.confirmDialog = { open, confirmDelete, close: () => closeActive(false) };
  App.confirmDialog = PublicApp.confirmDialog;
}());
