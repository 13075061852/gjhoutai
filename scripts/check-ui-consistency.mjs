import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const srcRoot = path.join(root, 'src');
const failures = [];

async function collectFiles(directory, extension, output = []) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await collectFiles(target, extension, output);
    else if (entry.name.endsWith(extension)) output.push(target);
  }
  return output;
}

const cssFiles = await collectFiles(srcRoot, '.css');
for (const file of cssFiles) {
  const source = await readFile(file, 'utf8');
  if (/\b(?:linear|radial|conic|repeating-linear|repeating-radial)-gradient\s*\(/i.test(source)) {
    failures.push(`${path.relative(root, file)}: contains a forbidden gradient`);
  }
}

const responsivePath = path.join(srcRoot, 'styles', 'layout', 'responsive.css');
const responsiveSource = await readFile(responsivePath, 'utf8');
const allowedGlobalBreakpoints = new Set(['1200', '980', '720', '480']);
for (const match of responsiveSource.matchAll(/@media\s*\(max-width:\s*(\d+)px\)/g)) {
  if (!allowedGlobalBreakpoints.has(match[1])) {
    failures.push(`src/styles/layout/responsive.css: non-standard global breakpoint ${match[1]}px`);
  }
}

const layoutSource = await readFile(path.join(srcRoot, 'styles', 'layout', 'layout.css'), 'utf8');
const bootingPageRule = layoutSource.match(/\.legacy-shell-booting \.page-section\s*\{[^}]*\}/)?.[0] || '';
if (!/visibility:\s*hidden/.test(bootingPageRule) || !/pointer-events:\s*none/.test(bootingPageRule)) {
  failures.push('src/styles/layout/layout.css: deferred page sections must not flash above the boot loading state');
}

const businessStylesPath = path.join(srcRoot, 'styles', 'pages', 'office-records-base.css');
const businessStylesSource = await readFile(businessStylesPath, 'utf8');
if (/\.biz-(dashboard|order-table|production-table|supplier-table|personnel-archive)(?:-|\b)/.test(businessStylesSource)) {
  failures.push('office-records-base.css: contains retired ERP page styles');
}

const sharedComponentsSource = await readFile(path.join(srcRoot, 'styles', 'components', 'components.css'), 'utf8');
const propertyAnalysisSource = await readFile(path.join(srcRoot, 'styles', 'pages', 'property-analysis.css'), 'utf8');
const propertyToolbarSource = await readFile(path.join(srcRoot, 'styles', 'pages', 'property-toolbar.css'), 'utf8');
const spectrumAnalysisSource = await readFile(path.join(srcRoot, 'styles', 'pages', 'spectrum-analysis.css'), 'utf8');
const themeOverridesSource = await readFile(path.join(srcRoot, 'styles', 'pages', 'theme-overrides.css'), 'utf8');
if (!sharedComponentsSource.includes('.analysis-toolbar-btn')) {
  failures.push('src/styles/components/components.css: missing shared analysis toolbar button styles');
}
if (propertyAnalysisSource.includes('/* ===== Unified button system ===== */')) {
  failures.push('src/styles/pages/property-analysis.css: cross-page button styles must live in components.css');
}
if (!/--property-toolbar-height:\s*42px/.test(propertyToolbarSource)
  || !/:is\(\.analysis-search-lg,\s*\.analysis-toolbar-btn,\s*\.analysis-sheet-tab,\s*\.analysis-action-menu-toggle\)\s*\{[^}]*height:\s*var\(--property-control-height\)/.test(propertyToolbarSource)) {
  failures.push('src/styles/pages/property-toolbar.css: first-row search and action controls must share the canonical toolbar height');
}
const propertyMobileMenuRules = propertyToolbarSource.match(/@media\s*\(max-width:\s*980px\)\s*\{[\s\S]*$/)?.[0] || '';
if (!/\.analysis-action-menu-toggle\s*\{[^}]*display:\s*inline-flex/.test(propertyMobileMenuRules)
  || !/\.analysis-action-menu\s*\{[^}]*display:\s*none/.test(propertyMobileMenuRules)
  || !/\.analysis-action-menu\.is-open\s*\{[^}]*display:\s*grid/.test(propertyMobileMenuRules)) {
  failures.push('src/styles/pages/property-toolbar.css: narrow action menu must be closed by default and expose its toggle');
}
if (!/\.analysis-sheet-tabs\s*\{[^}]*overflow-x:\s*auto/.test(propertyToolbarSource)) {
  failures.push('src/styles/pages/property-toolbar.css: category tabs must remain horizontally scrollable');
}
const hasTranslucentSelectedTableCells = (source) => /\.analysis-table tbody tr\.is-selected td\s*\{[^}]*background:\s*var\(--accent-soft\)/.test(source);
if (hasTranslucentSelectedTableCells(propertyAnalysisSource) || hasTranslucentSelectedTableCells(themeOverridesSource)) {
  failures.push('property analysis: sticky selected cells require an opaque background to prevent scroll-through text');
}
const firstTableColumnRule = propertyAnalysisSource.match(/\.analysis-table th:first-child,\s*\.analysis-table td:first-child\s*\{[^}]*\}/)?.[0] || '';
if (/border-left:\s*1px solid var\(--border\)/.test(firstTableColumnRule)) {
  failures.push('src/styles/pages/property-analysis.css: first table column must not duplicate the outer panel border');
}
const tableScrollRule = propertyAnalysisSource.match(/\.analysis-table-scroll\s*\{[^}]*\}/)?.[0] || '';
const secondStickyColumnRule = propertyAnalysisSource.match(/\.analysis-table th:nth-child\(2\),\s*\.analysis-table td:nth-child\(2\)\s*\{[^}]*\}/)?.[0] || '';
if (/border-top:/.test(tableScrollRule) || /box-shadow:/.test(secondStickyColumnRule)) {
  failures.push('src/styles/pages/property-analysis.css: table separators must use one uniform 1px border without stacked top or sticky-column effects');
}
const spectrumNarrowRules = spectrumAnalysisSource.match(/@media\s*\(max-width:\s*1200px\)\s*\{[\s\S]*?\/\* spectrum narrow layout end \*\//)?.[0] || '';
if (!/\.spectrum-workbench\s*\{[^}]*grid-template-columns:\s*minmax\(0,1fr\)/.test(spectrumNarrowRules)
  || !/\.spectrum-filter-panel\s*\{[^}]*grid-row:\s*1/.test(spectrumNarrowRules)
  || !/\.spectrum-gallery-panel\s*\{[^}]*grid-row:\s*2/.test(spectrumNarrowRules)) {
  failures.push('src/styles/pages/spectrum-analysis.css: narrow workbench must stack filters above the gallery');
}
const spectrumCompactRules = spectrumAnalysisSource.match(/@media\s*\(max-width:\s*980px\)\s*\{[\s\S]*?\/\* spectrum compact spacing end \*\//)?.[0] || '';
if (!/\.spectrum-toolbar-main,\s*\.spectrum-toolbar-actions\s*\{[^}]*gap:\s*8px/.test(spectrumCompactRules)
  || !/\.spectrum-tag-cloud\s*\{[^}]*gap:\s*8px/.test(spectrumCompactRules)
  || !/\.spectrum-page \.spectrum-filter-list\s*\{[^}]*gap:\s*8px[^}]*padding:\s*6px 8px/.test(spectrumCompactRules)
  || !/\.spectrum-page \.spectrum-filter-btn\s*\{[^}]*min-height:\s*30px/.test(spectrumCompactRules)
  || !/\.spectrum-page \.spectrum-selected-block\s*\{[^}]*padding:\s*6px 8px/.test(spectrumCompactRules)
  || !/\.spectrum-selected-actions\s*\{[^}]*gap:\s*8px/.test(spectrumCompactRules)) {
  failures.push('src/styles/pages/spectrum-analysis.css: phone category and selected rows must match the toolbar vertical density');
}
if (!/\.spectrum-page \.spectrum-view-switch\s*\{[^}]*height:\s*40px[^}]*padding:\s*3px/.test(spectrumCompactRules)
  || !/\.spectrum-page \.spectrum-view-switch::before\s*\{[^}]*width:\s*32px[^}]*height:\s*32px/.test(spectrumCompactRules)
  || !/\.spectrum-page \.spectrum-icon-btn\s*\{[^}]*width:\s*32px[^}]*height:\s*32px/.test(spectrumCompactRules)) {
  failures.push('src/styles/pages/spectrum-analysis.css: phone view switch must match the 40px spectrum search control height');
}

const sizeLimits = new Map([
  ['src/legacy/features/office-records/index.ts', 90 * 1024],
  ['src/styles/pages/office-records-base.css', 45 * 1024],
  ['src/styles/pages/office-records.css', 30 * 1024],
]);
for (const [relativePath, limit] of sizeLimits) {
  const fileStat = await stat(path.join(root, relativePath));
  if (fileStat.size > limit) failures.push(`${relativePath}: ${fileStat.size} bytes exceeds ${limit}`);
}

if (failures.length) {
  console.error('UI consistency check failed:');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log(`UI consistency check passed (${cssFiles.length} CSS files).`);
