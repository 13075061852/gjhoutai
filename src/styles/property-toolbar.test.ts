import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
// @ts-expect-error Tests run in Node; the browser app omits @types/node.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('./pages/property-toolbar.css', import.meta.url), 'utf8');
const feature = readFileSync(new URL('../legacy/features/property-analysis.ts', import.meta.url), 'utf8');

describe('canonical property toolbar geometry', () => {
  it('matches spectrum row heights: 42px search/actions and 32px category controls', () => {
    expect(css.match(/--property-toolbar-height:/g)).toHaveLength(1);
    expect(css).toContain('--property-toolbar-height: 42px;');
    expect(css).toContain('--property-control-height: var(--property-toolbar-height);');
    expect(css).toContain('.analysis-sheet-tab { --property-control-height: 32px;');
    expect(css).toMatch(/:is\(\.analysis-search-lg, \.analysis-toolbar-btn, \.analysis-sheet-tab, \.analysis-action-menu-toggle\) \{[^}]*height: var\(--property-control-height\);[^}]*min-height: var\(--property-control-height\);[^}]*max-height: var\(--property-control-height\);/);
  });
  it('uses one CSS breakpoint without moving the menu at runtime', () => {
    const breakpoints: string[] = [];
    postcss.parse(css).walkAtRules('media', rule => { if (rule.params.includes('width')) breakpoints.push(rule.params); });
    expect(breakpoints).toEqual(['(max-width: 980px)']);
    expect(feature).not.toContain('ensureMobileActionMenu');
    expect(feature).not.toContain('mobileActionMenu?.appendChild');
    expect(css).toContain('clamp(80px, calc((100cqi - 280px) / 6), 96px)');
    expect(css).toContain('@container property-toolbar (max-width: 660px)');
    expect(css).toContain('clip-path: inset(50%)');
    expect(css).toContain('clip-path: none');
  });
  it('keeps search/actions on one desktop row and removes empty desktop slots', () => {
    expect(css).toContain('grid-template-columns: minmax(0, 1fr) auto;');
    expect(css).toContain('grid-template-columns: repeat(6, var(--property-action-width));');
    expect(css).toContain('.analysis-action-menu.is-readonly');
    expect(css).toContain('grid-template-columns: repeat(4, var(--property-action-width));');
    expect(css).toContain('.analysis-filter-card > input[hidden] { display: none; }');
    expect(css).toMatch(/\.analysis-filter-bottom \{[^}]*flex-wrap: nowrap;[^}]*border-top: 0; padding-top: 0;/);
    expect(css).not.toContain('border-top: 1px');
    expect(css).toContain(':focus-visible');
    expect(css).not.toContain('!important');
  });
  it('does not allow responsive toolbar geometry to return to legacy files', () => {
    const legacy = ['pages/property-mobile.css', 'layout/responsive.css', 'pages/property-analysis.css', 'layout/workspace.css', 'pages/data-toolbar.css'];
    const toolbar = /\.(?:analysis-filter-(?:card|top|bottom)|analysis-search(?:-lg|-mode|-mode-btn)?|analysis-action-(?:group|menu|menu-toggle)|analysis-sheet-tabs?|analysis-status-row)(?![\w-])/;
    for (const file of legacy) {
      postcss.parse(readFileSync(new URL('./' + file, import.meta.url), 'utf8')).walkRules(rule => {
        if (!toolbar.test(rule.selector)) return;
        let parent = rule.parent;
        while (parent && parent.type !== 'root') {
          if (parent.type === 'atrule' && parent.name === 'media') {
            rule.walkDecls(decl => {
              expect(/^(?:height|min-height|max-height|display|grid-.+|flex(?:-.+)?|gap|padding(?:-.+)?)$/.test(decl.prop), `${file}: ${rule.selector} ${decl.prop}`).toBe(false);
            });
          }
          parent = parent.parent;
        }
      });
    }
  });
});
