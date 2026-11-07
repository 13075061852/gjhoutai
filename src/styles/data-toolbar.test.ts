// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const css = readFileSync(new URL('./pages/data-toolbar.css', import.meta.url), 'utf8');
const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
describe('spectrum toolbar geometry, independent of property toolbar', () => {
  it('loads after workspace overrides and removes both row dividers and extra top padding', () => {
    expect(styles.indexOf('./pages/data-toolbar.css')).toBeGreaterThan(styles.indexOf('./pages/workspace-refinements.css'));
    expect(css).toMatch(/\.spectrum-page \.spectrum-toolbar-tags\s*\{\s*border-top: 0;\s*padding-top: 0;/);
  });
  it('shows the tag label with the same 24px width and typography as the category label', () => {
    expect(css).toContain('.spectrum-toolbar-tags { grid-template-columns: 24px minmax(0, 1fr); }');
    expect(css).toMatch(/\.spectrum-toolbar-tags > \.spectrum-toolbar-label \{\s*display: block;\s*flex: 0 0 24px;\s*width: 24px;\s*margin: 0;\s*font-size: 11px;\s*font-weight: 500;\s*color: var\(--muted\);/);
    expect(css).not.toContain('.spectrum-toolbar-label { display: none; }');
  });
  it('shares desktop panel, search, action and tag dimensions while preserving phone layouts', () => {
    expect(css).toContain('@media (min-width: 981px)');
    expect(css).toMatch(/\.spectrum-page \.spectrum-toolbar\s*\{\s*padding: 16px;\s*gap: 12px;/);
    expect(css).toMatch(/\.spectrum-page \.spectrum-search\s*\{\s*height: 42px;/);
    expect(css).toMatch(/\.analysis-toolbar-btn\s*\{\s*height: 42px;\s*min-height: 42px;/);
    expect(css).toMatch(/\.spectrum-page \.spectrum-tag-filter\s*\{\s*height: 28px;/);
    expect(css).not.toContain('background:');
    expect(css).not.toContain('.analysis-page');
    expect(css).not.toContain('.analysis-search-mode-btn');
  });
});
