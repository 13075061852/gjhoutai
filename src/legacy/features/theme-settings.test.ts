// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME_ID, THEME_PRESETS } from '../../utils/themePresets';
import { legacyMarkup } from '../legacyMarkup';
import { applyInitialThemeState } from '../../utils/themeBootstrap';

beforeEach(async () => {
  vi.resetModules(); localStorage.clear();
  document.body.innerHTML = legacyMarkup;
  window.GJHApp = {} as NonNullable<typeof window.GJHApp>;
  await import('./theme-settings');
  window.GJHApp.themeSettings.init();
});
afterEach(() => {
  window.GJHApp?.themeSettings?.cleanup?.();
  document.body.innerHTML = ''; delete document.body.dataset.theme;
  document.documentElement.removeAttribute('style'); localStorage.clear();
});
const choose = (id: string) => document.querySelector<HTMLButtonElement>(`[data-theme-preset="${id}"]`)!;

describe('live global palette selection', () => {
  it('previews and applies every coordinated preset, including sidebar state', () => {
    expect(document.querySelectorAll('.theme-preview-nav')).toHaveLength(THEME_PRESETS.length);
    for (const theme of THEME_PRESETS) {
      choose(theme.id).click();
      expect(localStorage.getItem('gjh-theme-id-v1')).toBe(theme.id);
      expect(document.documentElement.style.getPropertyValue('--sidebar-bg')).toBe(theme.vars['--sidebar-bg']);
      expect(document.documentElement.style.getPropertyValue('--accent')).toBe(theme.vars['--accent']);
      expect(choose(theme.id).getAttribute('aria-pressed')).toBe('true');
      expect(document.querySelectorAll('[data-theme-preset][aria-pressed="true"]')).toHaveLength(1);
    }
  });

  it('restores the same palette after refresh and preserves focus without rebuilding cards', () => {
    const original = choose('rosewood');
    choose('rosewood').focus(); choose('rosewood').click();
    expect(choose('rosewood')).toBe(original);
    expect((document.activeElement as HTMLElement).dataset.themePreset).toBe('rosewood');
    const sidebar = document.documentElement.style.getPropertyValue('--sidebar-bg');
    document.documentElement.removeAttribute('style');
    applyInitialThemeState();
    expect(document.documentElement.style.getPropertyValue('--sidebar-bg')).toBe(sidebar);
  });

  it('keeps a selected font through theme changes and supports reset', () => {
    document.querySelector<HTMLButtonElement>('[data-font-preset="mono"]')!.click();
    const family = document.documentElement.style.getPropertyValue('--app-font-family');
    choose('midnight').click(); choose('green').click();
    expect(document.documentElement.style.getPropertyValue('--app-font-family')).toBe(family);
    document.getElementById('themeResetBtn')!.click();
    expect(document.documentElement.dataset.colorTheme).toBe(DEFAULT_THEME_ID);
    expect(document.documentElement.dataset.fontPreset).toBe('system');
  });

  it('filters light, dark and font choices without changing the active palette', () => {
    const filter = (mode: string) => document.querySelector<HTMLButtonElement>(`[data-appearance="${mode}"]`)!;
    const visible = () => [...document.querySelectorAll<HTMLElement>('[data-theme-preset]')].filter(card => !card.hidden);
    filter('dark').click();
    expect(visible().map(card => card.dataset.themePreset)).toEqual(THEME_PRESETS.filter(p => p.mode === 'dark').map(p => p.id));
    expect(filter('dark').getAttribute('aria-pressed')).toBe('true');
    choose('midnight').click();
    expect(document.getElementById('appearanceCurrent')!.textContent).toContain('午夜蓝');
    filter('light').click();
    expect(visible().every(card => card.dataset.mode === 'light')).toBe(true);
    filter('font').click();
    expect(document.documentElement.dataset.colorTheme).toBe('midnight');
    expect(document.querySelector<HTMLElement>('.font-settings-panel')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.theme-settings-panel')!.hidden).toBe(true);
    document.getElementById('themeResetBtn')!.click();
    expect(filter('all').getAttribute('aria-pressed')).toBe('true');
    expect(visible()).toHaveLength(THEME_PRESETS.length);
  });

  it('does not accumulate click handlers during reinitialization', () => {
    window.GJHApp.themeSettings.init(); window.GJHApp.themeSettings.init();
    const listener = vi.fn(); window.addEventListener('gjh:theme-change', listener);
    choose('indigo').click(); expect(listener).toHaveBeenCalledTimes(1);
    window.GJHApp.themeSettings.cleanup();
    choose('blue').click(); expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener('gjh:theme-change', listener);
  });
});
