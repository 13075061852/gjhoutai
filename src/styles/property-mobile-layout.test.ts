import { describe, expect, it } from 'vitest';
// @ts-expect-error Tests run in Node; browser app intentionally omits @types/node.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('./pages/property-mobile.css', import.meta.url), 'utf8');
const toolbar = readFileSync(new URL('./pages/property-toolbar.css', import.meta.url), 'utf8');

describe('property analysis mobile layout', () => {
  it('toggles forward and reverse sorting with a single button instead of a select', () => {
    const markup = readFileSync(new URL('../legacy/legacyMarkup.ts', import.meta.url), 'utf8');
    const feature = readFileSync(new URL('../legacy/features/property-analysis.ts', import.meta.url), 'utf8');
    expect(markup).toContain('analysisSortToggle');
    expect(markup).not.toContain('analysisSortSelect');
    expect(feature).toContain("refs.sortToggle?.addEventListener('click'");
    expect(feature).toContain("state.sort = state.sort === 'forward' ? 'backward' : 'forward'");
    expect(feature).toContain("refs.sortToggle.textContent = reversed ? '反序' : '正序'");
  });
  it('keeps compare dialog actions readable in a two-column mobile toolbar', () => {
    expect(css).toContain('.analysis-compare-actions { grid-column: 1 / -1; grid-row: 2; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(css).toContain('.analysis-compare-close { position: static; grid-column: 2; grid-row: 1;');
    expect(css).toContain('white-space: nowrap; word-break: normal;');
    expect(css).toContain('gap: 8px; overflow: visible;');
  });

  it('shares control height, corner radius and spacing across desktop and tablet', () => {
    expect(toolbar).toContain('--property-toolbar-height: 42px;');
    expect(toolbar).toContain('.analysis-sheet-tab { --property-control-height: 32px;');
    expect(toolbar.match(/--property-toolbar-height:/g)).toHaveLength(1);
    expect(toolbar).toContain('--property-toolbar-radius: 6px;');
    expect(toolbar).toContain('--property-toolbar-gap: 8px;');
    expect(toolbar).toContain('.analysis-search-lg, .analysis-toolbar-btn, .analysis-sheet-tab, .analysis-action-menu-toggle)');
  });

  it('places tablet actions beside search, above categories, matching phone', () => {
    const tablet = toolbar.split('@media (max-width: 980px) {')[1];
    expect(tablet).toBeTruthy();
    expect(tablet).toContain('grid-template-columns: minmax(0, 1fr) auto;');
    expect(tablet).toContain('.analysis-filter-bottom { display: contents;');
    expect(tablet).toContain('.analysis-search-lg { grid-column: 1; grid-row: 1;');
    expect(tablet).toContain('.analysis-action-group { grid-column: 2; grid-row: 1; position: relative;');
    expect(tablet).toContain('.analysis-sheet-tabs { grid-column: 1 / -1; grid-row: 2;');
  });

  it('keeps search and a single mode toggle on one row', () => {
    expect(toolbar).toContain('grid-template-columns: 16px minmax(0, 1fr) auto');
    expect(toolbar).toContain('grid-template-rows: minmax(0, 1fr);');
    expect(toolbar).toMatch(/#analysisSearchInput \{\s*grid-column: 2;\s*grid-row: 1;/);
    expect(toolbar).toMatch(/\.analysis-search-mode \{\s*grid-column: 3;\s*grid-row: 1;/);
    const markup = readFileSync(new URL('../legacy/legacyMarkup.ts', import.meta.url), 'utf8');
    expect(markup).toContain('data-search-mode-toggle');
    expect(markup).not.toContain('data-search-mode=');
    const feature = readFileSync(new URL('../legacy/features/property-analysis.ts', import.meta.url), 'utf8');
    expect(feature).toContain("state.searchMode = state.searchMode === 'fuzzy' ? 'exact' : 'fuzzy'");
    expect(feature).toContain("button.setAttribute('aria-pressed', String(exact))");
  });

  it('compacts the filter card and removes the internal divider', () => {
    expect(toolbar).toContain('.analysis-filter-bottom { display: contents; border: 0; padding: 0; }');
    expect(toolbar).not.toContain('.analysis-action-group { display: none; }');
    expect(toolbar).toContain('.analysis-action-menu { display: none; position: absolute;');
    expect(toolbar).toContain('.analysis-action-menu.is-open { display: grid; grid-template-columns: minmax(0, 1fr); }');
    expect(toolbar).toContain('.analysis-filter-card > input[hidden] { display: none; }');
    expect(toolbar).toContain('.analysis-action-group { grid-column: 2; grid-row: 1;');
    expect(toolbar).toContain('.analysis-sheet-tabs { grid-column: 1 / -1; grid-row: 2;');
  });
  it('keeps action menu text readable in hovered, selected and disabled states', () => {
    const workspace = readFileSync(new URL('./layout/workspace.css', import.meta.url), 'utf8');
    expect(workspace).toContain('.analysis-toolbar-btn-primary:hover:not(:disabled)');
    expect(workspace).toContain('background: var(--accent-soft); color: var(--accent); border-color: var(--accent);');
    expect(workspace).toContain('.analysis-toolbar-btn:disabled:hover { background: var(--surface-2); color: var(--muted);');
    expect(workspace).toContain('.analysis-toolbar-btn :is(span, i, svg) { color: inherit; }');
  });

  it('centers the entire pagination group on desktop, tablet and phone', () => {
    const shared = css.split('/* One toolbar geometry')[0];
    expect(shared).toContain('.analysis-panel-footer { justify-content: center; }');
    expect(shared).toContain('.analysis-pagination { justify-content: center; margin-inline: auto; }');
    expect(css).toMatch(/\.analysis-page-numbers \{[^}]*flex: 0 1 auto/);
    expect(css).not.toMatch(/\.analysis-page-numbers \{[^}]*flex: 1 1 0/);
  });

  it('keeps navigation arrows fixed and centers compact page numbers without wrapping', () => {
    expect(css).toMatch(/\.analysis-pagination \{[^}]*flex-wrap: nowrap/);
    expect(css).toMatch(/\.analysis-page-numbers \{[^}]*flex-wrap: nowrap[^}]*justify-content: center[^}]*overflow: hidden/);
    expect(css).toMatch(/\.analysis-page-btn \{[^}]*flex: 0 0 36px/);
  });
});
