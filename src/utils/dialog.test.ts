// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindDialogBehavior } from './dialog';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('bindDialogBehavior', () => {
  it('closes only the topmost stacked dialog on Escape and restores focus', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();

    const firstOverlay = document.createElement('div');
    firstOverlay.innerHTML = '<div class="dialog-card"><button type="button" id="firstBtn">First</button></div>';
    const secondOverlay = document.createElement('div');
    secondOverlay.innerHTML = '<div class="dialog-card"><button type="button" id="secondBtn">Second</button></div>';
    document.body.append(firstOverlay, secondOverlay);

    const onCloseFirst = vi.fn();
    const onCloseSecond = vi.fn();

    const cleanupFirst = bindDialogBehavior({ overlay: firstOverlay, onClose: onCloseFirst });
    const cleanupSecond = bindDialogBehavior({ overlay: secondOverlay, onClose: onCloseSecond });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onCloseSecond).toHaveBeenCalledTimes(1);
    expect(onCloseFirst).toHaveBeenCalledTimes(0);

    cleanupSecond();
    secondOverlay.remove();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onCloseFirst).toHaveBeenCalledTimes(1);

    cleanupFirst();
    firstOverlay.remove();
    expect(document.activeElement).toBe(trigger);
  });

  it('supports beforeEscape interception for nested popovers', () => {
    const overlay = document.createElement('div');
    overlay.innerHTML = '<div class="dialog-card"><button type="button">OK</button></div>';
    document.body.append(overlay);

    let popoverOpen = true;
    const onClose = vi.fn();
    const cleanup = bindDialogBehavior({
      overlay,
      onClose,
      beforeEscape: () => {
        if (!popoverOpen) return false;
        popoverOpen = false;
        return true;
      },
    });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popoverOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(0);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
