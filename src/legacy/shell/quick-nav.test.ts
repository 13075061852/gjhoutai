// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindQuickNav } from './quick-nav';
import { workspaceSidebarMarkup } from './workspace-markup';

const quickNavFixture = `
<button id="quickNavTrigger" type="button"><kbd>Ctrl K</kbd></button>
<dialog class="quick-nav" id="quickNav">
  <div class="quick-nav-search">
    <input type="search" role="combobox" aria-expanded="true" aria-controls="quickNavResults" />
    <button type="button" aria-label="关闭搜索"></button>
  </div>
  <div id="quickNavResults" role="listbox"></div>
  <p class="quick-nav-empty" role="status" hidden>未找到匹配的页面</p>
</dialog>`;

const navigate = vi.fn();
const allowed = new Set<string>();
let events: AbortController;
let dialog: HTMLDialogElement;
let input: HTMLInputElement;
const key = (name: string, options: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options });
  input.dispatchEvent(e);
  return e;
};
const search = (query: string) => {
  input.value = query;
  input.dispatchEvent(new Event('input'));
};
beforeEach(() => {
  document.body.innerHTML = workspaceSidebarMarkup + quickNavFixture;
  events = new AbortController();
  dialog = document.querySelector('dialog')!;
  input = dialog.querySelector('input')!;
  allowed.clear();
  allowed.add('spectrum-analysis'); allowed.add('property-analysis');
  const defs = {
    'property-analysis': { title: '物性分析', desc: '比对数据' },
    'spectrum-analysis': { title: '图谱分析', desc: 'DSC / TGA' },
    'ai-config': { title: '配置中心' },
  };
  bindQuickNav(defs, id => allowed.has(id), navigate, events.signal);
});
afterEach(() => {
  events.abort();
  navigate.mockReset();
  document.body.replaceChildren();
});

describe('keyboard navigation', () => {
  it('filters on names and capabilities without exposing inaccessible pages', () => {
    expect(key('k', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(dialog.open).toBe(true);
    expect(dialog.querySelectorAll('[role="option"]')).toHaveLength(2);
    expect(dialog.textContent).not.toContain('配置中心');
    search('dsc');
    expect(input.getAttribute('aria-activedescendant')).toBe('quick-spectrum-analysis');
    key('Enter', { isComposing: true });
    expect(navigate).not.toHaveBeenCalled();
    key('Enter');
    expect(navigate).toHaveBeenCalledWith('spectrum-analysis');
    expect(dialog.open).toBe(false);
  });
  it('wraps keyboard selection, rechecks changed permissions and handles no matches', () => {
    document.getElementById('quickNavTrigger')!.click();
    key('ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe('quick-spectrum-analysis');
    allowed.delete('spectrum-analysis');
    key('Enter');
    expect(navigate).not.toHaveBeenCalled();
    search('无此页面');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    expect(dialog.querySelector<HTMLElement>('[role="status"]')?.hidden).toBe(false);
    key('Enter');
    expect(navigate).not.toHaveBeenCalled();
    search('物性');
    dialog.querySelector<HTMLElement>('[role="option"] span')!.click();
    expect(navigate).toHaveBeenCalledWith('property-analysis');
  });
  it('respects other dialogs and releases the shortcut on teardown', () => {
    const modal = document.createElement('dialog');
    document.body.append(modal);
    modal.showModal();
    expect(key('k', { metaKey: true }).defaultPrevented).toBe(false);
    modal.close();
    key('k', { metaKey: true });
    expect(dialog.open).toBe(true);
    events.abort();
    expect(dialog.open).toBe(false);
    expect(key('k', { ctrlKey: true }).defaultPrevented).toBe(false);
  });
});
