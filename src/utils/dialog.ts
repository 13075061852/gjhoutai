const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

type DialogStackEntry = {
  overlay: HTMLElement;
  onEscape: () => void;
};

const dialogStack: DialogStackEntry[] = [];

export interface DialogBehaviorOptions {
  overlay: HTMLElement;
  card?: HTMLElement | null;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  trapFocus?: boolean;
  restoreFocus?: boolean;
  initialFocus?: HTMLElement | null;
  beforeEscape?: () => boolean;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

/**
 * Attaches consistent keyboard (stacked Escape + Tab focus trap), backdrop click,
 * and focus-restoration lifecycle behavior to a modal overlay.
 */
export function bindDialogBehavior(options: DialogBehaviorOptions): () => void {
  const {
    overlay,
    card = overlay.querySelector<HTMLElement>('.dialog-card') || overlay,
    onClose,
    closeOnBackdrop = true,
    closeOnEscape = true,
    trapFocus = true,
    restoreFocus = true,
    initialFocus,
    beforeEscape,
  } = options;

  const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const entry: DialogStackEntry = {
    overlay,
    onEscape: () => {
      if (beforeEscape?.()) return;
      onClose();
    },
  };
  dialogStack.push(entry);

  const handleBackdropClick = (event: MouseEvent) => {
    if (!closeOnBackdrop) return;
    if (event.target === overlay) onClose();
  };

  const handleKeydown = (event: KeyboardEvent) => {
    if (dialogStack[dialogStack.length - 1] !== entry) return;

    if (event.key === 'Escape' && closeOnEscape) {
      event.preventDefault();
      event.stopPropagation();
      entry.onEscape();
      return;
    }

    if (event.key === 'Tab' && trapFocus && card) {
      const focusables = getFocusableElements(card);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !card.contains(active)) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last || !card.contains(active)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }
  };

  overlay.addEventListener('click', handleBackdropClick);
  document.addEventListener('keydown', handleKeydown);

  if (initialFocus) {
    initialFocus.focus({ preventScroll: true });
  } else if (card) {
    const focusables = getFocusableElements(card);
    focusables[0]?.focus({ preventScroll: true });
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const index = dialogStack.lastIndexOf(entry);
    if (index >= 0) dialogStack.splice(index, 1);
    overlay.removeEventListener('click', handleBackdropClick);
    document.removeEventListener('keydown', handleKeydown);
    if (restoreFocus && previousActive?.isConnected) {
      previousActive.focus({ preventScroll: true });
    }
  };
}
