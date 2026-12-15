import { useLayoutEffect, useMemo, useRef } from 'react';
import { observeContentLayout } from '../utils/contentLayout';
import { legacyMarkup } from '../legacy/legacyMarkup';
import { LOCAL_STORAGE_KEYS } from '../services/local-storage-keys';
import { CURRENT_PAGE_IDS } from '../services/page-permissions';

const NAV_PAGE_KEY = 'sidebar-active-page';
const DEFAULT_PAGE_ID = 'property-analysis';
const workspacePages = new Set<string>(CURRENT_PAGE_IDS);
const TRUSTED_LEGACY_MARKUP = assertTrustedLegacyMarkup(legacyMarkup);
const LEGACY_LOADING_MARKUP = `
  <div class="legacy-loading-state" role="status" aria-live="polite" aria-label="正在加载工作台">
    <span class="legacy-loading-spinner" aria-hidden="true"></span>
    <strong>正在加载工作台</strong>
    <span>正在同步数据与页面配置...</span>
  </div>
`;

export function assertTrustedLegacyMarkup(markup: string) {
  if (/<script\b/i.test(markup) || /\son[a-z]+\s*=/i.test(markup) || /\bhref\s*=\s*["']?\s*javascript:/i.test(markup)) {
    throw new Error('Legacy shell markup contains executable HTML and cannot be injected.');
  }
  return markup;
}

function getInitialPageId() {
  try {
    const stored = localStorage.getItem(NAV_PAGE_KEY) || '';
    return workspacePages.has(stored) ? stored : DEFAULT_PAGE_ID;
  } catch {
    return DEFAULT_PAGE_ID;
  }
}

function getInitialSidebarCollapsed() {
  if (typeof window !== 'undefined' && window.innerWidth <= 980) return true;
  try {
    return localStorage.getItem(LOCAL_STORAGE_KEYS.sidebarCollapsed) === '1';
  } catch {
    return false;
  }
}

export function getInitialLegacyMarkup(booting = true) {
  const pageId = getInitialPageId();
  const sectionId = pageId === 'office-records' ? 'placeholder' : pageId;
  const sectionPattern = new RegExp(`(<section class="[^"]*\\bpage-section)([^"]*" data-page-section="${sectionId}")`);
  const shellClasses = [
    'shell',
    booting ? 'legacy-shell-booting' : '',
    getInitialSidebarCollapsed() ? 'sidebar-collapsed' : '',
    pageId !== 'ai-config' ? 'page-other' : '',
  ].filter(Boolean).join(' ');

  let markup = TRUSTED_LEGACY_MARKUP
    .replace(/\bpage-section active\b/g, 'page-section')
    .replace('class="shell"', `class="${shellClasses}"`)
    .replace(sectionPattern, '$1 active$2');

  if (booting) {
    markup = markup.replace('<div class="content">', `<div class="content">${LEGACY_LOADING_MARKUP}`);
  }

  return markup;
}

export function LegacyShell({ booting = true }: { booting?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  // Avatar updates must not rebuild the live workspace from newer storage values.
  const markup = useMemo(() => ({ __html: getInitialLegacyMarkup(booting) }), [booting]);
  useLayoutEffect(() => {
    const main = root.current?.querySelector<HTMLElement>('.main');
    if (main) return observeContentLayout(main);
  }, [booting]);
  return <div ref={root} dangerouslySetInnerHTML={markup} />;
}
