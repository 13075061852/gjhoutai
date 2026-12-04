// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./layout/workspace.css', import.meta.url), 'utf8');
describe('floating sidebar card', () => {
  it('uses a compact expanded width without widening the collapsed rail', () => {
    const base = readFileSync(new URL('./foundation/base.css', import.meta.url), 'utf8');
    expect(base).toContain('--sidebar:200px;');
    expect(base).toContain('.shell.sidebar-collapsed{--sidebar:72px}');
  });
  it('uses the page gutter, full border and matching panel radius without clipping the footer', () => {
    const sidebar = css.match(/\.app \.shell \.sidebar\s*\{([^}]+)\}/)?.[1] || '';
    expect(sidebar).toContain('margin: var(--workspace-page-pad) 0 var(--workspace-page-pad) var(--workspace-page-pad)');
    expect(sidebar).toContain('height: calc(100% - 2 * var(--workspace-page-pad))');
    expect(sidebar).toContain('border: 1px solid var(--sidebar-border)');
    expect(sidebar).toContain('border-radius: 10px');
    expect(sidebar).toContain('overflow: hidden');
  });
  it('animates just the desktop width and keeps text mounted for the fade', () => {
    const desktop = css.slice(css.indexOf('/* The desktop rail'), css.indexOf('/* Keep the existing tablet rail'));
    expect(desktop).toContain('flex: 0 0 auto');
    expect(desktop).toContain('transition: width var(--sidebar-duration) var(--sidebar-ease)');
    expect(desktop).toContain('transition: opacity 140ms');
    expect(desktop).toContain('opacity: 0');
    expect(desktop).not.toContain('display: none');
    expect(desktop).toContain('prefers-reduced-motion: reduce');
    expect(desktop).toContain('html[data-reduced-motion="1"]');
  });
  it('restores the edge-to-edge phone drawer and keeps it completely offscreen when closed', () => {
    const mobile = css.slice(css.indexOf('/* Phones retain the edge-to-edge drawer;')).split('@media (max-width: 600px)')[0];
    expect(mobile).toContain('@media (max-width: 720px)');
    expect(mobile).toContain('inset: 0 auto 0 0');
    expect(mobile).toContain('margin: 0');
    expect(mobile).toContain('height: 100%');
    expect(mobile).toContain('max-height: 100%');
    expect(mobile).toContain('border: 0');
    expect(mobile).toContain('border-radius: 0');
    expect(mobile).toContain('transform: translateX(-100%)');
    expect(mobile).not.toContain('calc(-100%');
  });
});
