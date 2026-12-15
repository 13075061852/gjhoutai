import { describe, expect, it } from 'vitest';
// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('./pages/spectrum-mobile.css', import.meta.url), 'utf8');
const responsiveCss = readFileSync(new URL('./layout/responsive.css', import.meta.url), 'utf8');

describe('spectrum responsive layout consolidation', () => {
  it('keeps upload and export available through a two-column phone disclosure', () => {
    const phoneCss = css.slice(css.indexOf('@media (max-width: 720px)'));
    expect(phoneCss).toMatch(/\.spectrum-toolbar-menu-toggle \{\s*display: block;/);
    expect(phoneCss).toContain('.spectrum-toolbar-actions { display: none; }');
    expect(phoneCss).toMatch(/\.is-actions-expanded > \.spectrum-toolbar-actions \{\s*display: grid;[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
  });
  it('keeps wide actions inline and discloses a second-row menu based on available toolbar width', () => {
    expect(css).toContain('container: spectrum-toolbar / inline-size;');
    expect(css).toContain('@media (min-width: 721px)');
    expect(css).toContain('@container spectrum-toolbar (max-width: 900px)');
    expect(css).toContain('.spectrum-toolbar-row { align-items: center; flex-wrap: nowrap; gap: 8px; }');
    expect(css).toContain('.spectrum-toolbar-actions { display: none; }');
    expect(css).toContain('.is-actions-expanded > .spectrum-toolbar-actions');
    expect(css).toContain('display: flex; flex: 1 0 100%; width: 100%;');
    expect(css).toContain('.spectrum-toolbar-menu-toggle { display: none; }');
  });
  it('keeps selection actions inside the gallery header instead of adding an extra toolbar row or empty bar', () => {
    expect(css).not.toContain('.spectrum-toolbar > .spectrum-gallery-controls');
    expect(css).not.toContain('.spectrum-gallery-head { display: none; }');
    expect(css).toMatch(/\.spectrum-gallery-head \{[^}]*display: flex; align-items: center; justify-content: space-between;/);
    expect(css).toMatch(/\.spectrum-gallery-controls \{[^}]*margin: 0 0 0 auto; justify-content: flex-end;/);
    expect(css).toContain('.spectrum-gallery-controls > .spectrum-sort-field { display: none; }');
  });
  it('uses a single consolidated phone media block and keeps legacy spectrum media queries out of responsive.css', () => {
    expect(css.match(/@media\s*\(max-width:\s*720px\)/g)).toHaveLength(1);
    expect(css.match(/@media\s*\(max-width:\s*1200px\)/g)).toHaveLength(1);
    expect(responsiveCss).not.toContain('.spectrum-gallery-head');
    expect(responsiveCss).not.toContain('.spectrum-toolbar{');
    expect(responsiveCss).not.toContain('.spectrum-workbench{');
  });
  it('makes the body-level detail dialog a viewport-wide bottom sheet', () => {
    expect(css).toContain('body .spectrum-compact-detail-dialog.dialog-overlay');
    expect(css).toContain('position: fixed; inset: 0; width: 100%; height: 100dvh;');
    expect(css).toContain('display: flex; align-items: flex-end; justify-content: center;');
    expect(css).toContain('flex: 0 1 auto; width: 100%; min-width: 0; max-width: 100%; max-height: 94dvh;');
    expect(css).toContain('margin: 0; padding: 16px 16px max(16px, env(safe-area-inset-bottom));');
    expect(css).toContain('border: 0; border-radius: 12px 12px 0 0; box-sizing: border-box;');
  });
  it('resets desktop flex bases on vertical toolbar children', () => {
    const phoneCss = css.slice(css.indexOf('@media (max-width: 720px)'));
    for (const name of ['spectrum-toolbar-row', 'spectrum-toolbar-main']) {
      const rule = phoneCss.match(new RegExp(`\\.${name} \\{([^}]+)\\}`))?.[1];
      expect(rule).toContain('flex: 0 0 auto');
      expect(rule).toContain('min-height: 0');
      expect(rule).toContain('height: auto');
    }
  });
  it('renders two cards per row on phones without changing empty states', () => {
    expect(css).toMatch(/\.spectrum-gallery\.is-grid:not\(\.is-empty\) \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    expect(css).toContain('-webkit-line-clamp: 2');
  });
  it('keeps thumbnail height identical regardless of title wrapping', () => {
    expect(css).toMatch(/\.spectrum-gallery\.is-grid \.spectrum-card-image \{[^}]*flex: 0 0 100px; height: 100px; min-height: 100px/);
    expect(css).toMatch(/\.spectrum-gallery\.is-grid \.spectrum-card-image img \{[^}]*object-fit: contain/);
    expect(css).toMatch(/\.spectrum-gallery\.is-grid \.spectrum-card-body \{[^}]*flex: 1 1 0/);
  });
  it('aligns gallery padding with filters without stacked panel spacing', () => {
    expect(css).toMatch(/\.spectrum-gallery-panel \{[^}]*padding: 0;/);
    expect(css).toMatch(/\.spectrum-toolbar \{[^}]*padding: 12px;/);
    expect(css).toMatch(/\.spectrum-gallery \{[^}]*padding: 12px;/);
  });
  it('only expands the toolbar onto extra rows on very narrow phones', () => {
    expect(css).toContain('@media (max-width: 340px)');
    expect(css).not.toContain('420px');
  });
});
