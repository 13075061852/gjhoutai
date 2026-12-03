import { Close, CodeBrackets, Column, Devices, Download, Eyes, FullScreen, OffScreen, Play, Refresh } from '@icon-park/svg';

const HTML_LANGS = new Set(['html', 'htm', 'xhtml']);
const SVG_LANGS = new Set(['svg']);
const STYLE_LANGS = new Set(['css']);
const SCRIPT_LANGS = new Set(['js', 'javascript']);

export function isPreviewableCode(language: string, code: string): boolean {
  const lang = String(language || '').trim().toLowerCase();
  const trimmed = String(code || '').trim();
  if (!trimmed) return false;
  if (HTML_LANGS.has(lang) || SVG_LANGS.has(lang)) return true;
  if (lang === 'xml' && /^<svg[\s>]/i.test(trimmed)) return true;
  if (!lang && (/^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed) || /^<svg[\s>]/i.test(trimmed))) {
    return true;
  }
  return false;
}

export function extractPreviewTitle(code: string, fallback = 'HTML 实时预览'): string {
  const match = String(code || '').match(/<title[^>]*>([^<]{1,80})<\/title>/i);
  const title = match?.[1]?.replace(/\s+/g, ' ').trim();
  return title || fallback;
}

function escapeScriptClose(value: string): string {
  return value.replace(/<\/script>/gi, '<\\/script>');
}

function buildErrorBridgeScript(nonce: string): string {
  const safeNonce = JSON.stringify(nonce);
  return `<script>(function(){var n=${safeNonce};function send(m){try{parent.postMessage({__gjhPreviewError:n,message:String(m||'')},'*');}catch(_){}}window.addEventListener('error',function(e){send(e.message||'运行出错');});window.addEventListener('unhandledrejection',function(e){var r=e.reason;send(r&&r.message?r.message:String(r||'未处理的异步错误'));});})();</script>`;
}

export type PreviewBundle = {
  kind: 'html' | 'svg';
  title: string;
  sourceCode: string;
  downloadName: string;
  downloadMime: string;
  documentHtml: string;
};

/**
 * Assemble a runnable standalone HTML document from an HTML or SVG code block.
 * If the HTML block is a fragment and sibling CSS/JS blocks exist in the same
 * assistant turn, automatically combine them so multi-block web demos run directly.
 */
export function buildPreviewBundle(
  language: string,
  code: string,
  siblings: { css?: string[]; js?: string[] } = {},
  nonce = '',
): PreviewBundle {
  const lang = String(language || '').trim().toLowerCase();
  const trimmed = String(code || '').trim();
  const isSvg = SVG_LANGS.has(lang) || (/^<svg[\s>]/i.test(trimmed) && !HTML_LANGS.has(lang));
  const bridge = nonce ? buildErrorBridgeScript(nonce) : '';
  const metaHead = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">${bridge}`;

  if (isSvg) {
    const title = extractPreviewTitle(trimmed, 'SVG 图形预览');
    const documentHtml = `<!doctype html><html lang="zh-CN"><head>${metaHead}<title>${title.replace(/</g, '&lt;')}</title><style>html,body{margin:0;padding:0;min-height:100%;display:grid;place-items:center;background:#fff;box-sizing:border-box}body{padding:24px}svg{max-width:100%;height:auto;display:block}</style></head><body>${trimmed}</body></html>`;
    return {
      kind: 'svg',
      title,
      sourceCode: code,
      downloadName: `${title.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 48) || 'preview'}.svg`,
      downloadMime: 'image/svg+xml;charset=utf-8',
      documentHtml,
    };
  }

  const title = extractPreviewTitle(trimmed, 'HTML 实时预览');
  const hasStyle = /<style[\s>]/i.test(trimmed);
  const hasScript = /<script[\s>]/i.test(trimmed);
  const extraCss = !hasStyle && siblings.css?.length
    ? `<style>\n${siblings.css.join('\n\n')}\n</style>`
    : '';
  const extraJs = !hasScript && siblings.js?.length
    ? `<script>\n${escapeScriptClose(siblings.js.join('\n\n'))}\n</script>`
    : '';

  let documentHtml: string;
  if (/<html[\s>]/i.test(trimmed) || /^<!doctype\s+html/i.test(trimmed)) {
    documentHtml = trimmed;
    if (/<head[\s>]/i.test(documentHtml)) {
      documentHtml = documentHtml.replace(/<head([^>]*)>/i, `<head$1>${metaHead}${extraCss}`);
    } else if (/<html[^>]*>/i.test(documentHtml)) {
      documentHtml = documentHtml.replace(/<html([^>]*)>/i, `<html$1><head>${metaHead}${extraCss}</head>`);
    } else {
      documentHtml = `${metaHead}${extraCss}${documentHtml}`;
    }
    if (extraJs) {
      if (/<\/body>/i.test(documentHtml)) {
        documentHtml = documentHtml.replace(/<\/body>/i, `${extraJs}</body>`);
      } else {
        documentHtml += extraJs;
      }
    }
  } else {
    documentHtml = `<!doctype html><html lang="zh-CN"><head>${metaHead}<title>${title.replace(/</g, '&lt;')}</title>${extraCss}</head><body>${trimmed}${extraJs}</body></html>`;
  }

  const safeSlug = title.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'preview';
  return {
    kind: 'html',
    title,
    sourceCode: code,
    downloadName: `${safeSlug}.html`,
    downloadMime: 'text/html;charset=utf-8',
    documentHtml,
  };
}

function collectSiblingAssets(block: HTMLElement): { css: string[]; js: string[] } {
  const turn = block.closest('.ai-analysis-turn');
  if (!turn) return { css: [], js: [] };
  const css: string[] = [];
  const js: string[] = [];
  turn.querySelectorAll<HTMLElement>('.ai-code-block').forEach((node) => {
    if (node === block) return;
    const lang = (node.dataset.codeLang || '').toLowerCase();
    const content = node.querySelector('pre code')?.textContent || '';
    if (!content.trim()) return;
    if (STYLE_LANGS.has(lang)) css.push(content);
    else if (SCRIPT_LANGS.has(lang)) js.push(content);
  });
  return { css, js };
}

function triggerDownload(content: string, mime: string, filename: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type AiCodePreviewOptions = {
  onFixError?: (prompt: string) => void;
};

export type OpenAiCodePreviewParams = {
  language: string;
  code: string;
  title?: string;
  siblings?: { css?: string[]; js?: string[] };
  trigger?: HTMLElement | null;
  onFixError?: (prompt: string) => void;
};

let closeActiveCodePreview: (() => void) | null = null;

/** Open a standalone isolated sandbox preview dialog for HTML/SVG source code. */
export function openAiCodePreview(params: OpenAiCodePreviewParams): () => void {
  const { language, code, siblings, trigger, onFixError } = params;
  if (!String(code || '').trim()) return () => {};
  const icon = (renderer: typeof Close) => renderer({ size: 16, strokeWidth: 2, fill: 'currentColor' });

  closeActiveCodePreview?.();
  const previousFocus = document.activeElement as HTMLElement | null;
  const controller = new AbortController();
  const { signal } = controller;
  const nonce = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const bundle = buildPreviewBundle(language, code, siblings || {}, nonce);
  const displayTitle = params.title?.trim() || bundle.title;

  let mode: 'preview' | 'code' | 'split' = 'preview';
  let viewport: 'desktop' | 'tablet' | 'mobile' = 'desktop';
  let fullscreen = false;
  let lastError = '';

  const dialog = document.createElement('dialog');
  dialog.className = 'ai-code-preview';
  dialog.setAttribute('aria-label', `实时预览：${displayTitle}`);
  dialog.innerHTML = `<header class="ai-code-preview-head">
      <div class="ai-code-preview-title-group">
        <span class="ai-code-preview-badge">${bundle.kind.toUpperCase()}</span>
        <strong class="ai-code-preview-title"></strong>
      </div>
      <div class="ai-code-preview-tabs" role="tablist" aria-label="预览视图">
        <button type="button" role="tab" data-preview-mode="preview" aria-selected="true" class="is-active">${icon(Eyes)}<span>预览</span></button>
        <button type="button" role="tab" data-preview-mode="split" aria-selected="false">${icon(Column)}<span>分屏</span></button>
        <button type="button" role="tab" data-preview-mode="code" aria-selected="false">${icon(CodeBrackets)}<span>代码</span></button>
      </div>
      <div class="ai-code-preview-tools">
        <div class="ai-code-preview-viewports" role="group" aria-label="视口宽度">
          <button type="button" data-preview-viewport="desktop" class="is-active" aria-pressed="true" title="自适应宽屏">桌面</button>
          <button type="button" data-preview-viewport="tablet" aria-pressed="false" title="平板宽度 (768px)">平板</button>
          <button type="button" data-preview-viewport="mobile" aria-pressed="false" title="手机宽度 (390px)">${icon(Devices)}<span>手机</span></button>
        </div>
        <button type="button" data-preview-reload title="重新运行" aria-label="重新运行">${icon(Refresh)}<span>重跑</span></button>
        <button type="button" data-preview-download title="下载独立文件" aria-label="下载文件">${icon(Download)}<span>下载</span></button>
        <button type="button" data-preview-fullscreen title="切换全屏" aria-label="切换全屏">${icon(FullScreen)}</button>
        <button type="button" data-preview-close title="关闭预览" aria-label="关闭预览" autofocus>${icon(Close)}</button>
      </div>
    </header>
    <div class="ai-code-preview-body" data-mode="preview">
      <div class="ai-code-preview-stage" data-viewport="desktop">
        <iframe class="ai-code-preview-frame" title="${displayTitle.replace(/"/g, '&quot;')}" sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock allow-downloads"></iframe>
      </div>
      <div class="ai-code-preview-source" hidden>
        <pre><code></code></pre>
      </div>
    </div>
    <footer class="ai-code-preview-footer">
      <span class="ai-code-preview-status" role="status">${icon(Play)}<span>已在隔离沙箱中运行（无法访问主站登录态与数据）</span></span>
      <button type="button" class="ai-code-preview-fix" data-preview-fix hidden>发给 AI 修复报错</button>
    </footer>`;

  dialog.querySelectorAll('svg').forEach((svg) => { svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); });
  const titleNode = dialog.querySelector<HTMLElement>('.ai-code-preview-title')!;
  titleNode.textContent = displayTitle;
  titleNode.title = displayTitle;

  const body = dialog.querySelector<HTMLElement>('.ai-code-preview-body')!;
  const stage = dialog.querySelector<HTMLElement>('.ai-code-preview-stage')!;
  const frame = dialog.querySelector('iframe')!;
  const sourcePane = dialog.querySelector<HTMLElement>('.ai-code-preview-source')!;
  const sourceCodeEl = sourcePane.querySelector('code')!;
  const statusEl = dialog.querySelector<HTMLElement>('.ai-code-preview-status span')!;
  const fixBtn = dialog.querySelector<HTMLButtonElement>('[data-preview-fix]')!;
  const fsBtn = dialog.querySelector<HTMLButtonElement>('[data-preview-fullscreen]')!;
  sourceCodeEl.textContent = bundle.sourceCode;

  const resetStatus = () => {
    lastError = '';
    dialog.classList.remove('has-runtime-error');
    statusEl.textContent = '已在隔离沙箱中运行（无法访问主站登录态与数据）';
    fixBtn.hidden = true;
  };

  const loadFrame = () => {
    resetStatus();
    frame.srcdoc = bundle.documentHtml;
  };

  const syncMode = () => {
    body.dataset.mode = mode;
    stage.hidden = mode === 'code';
    sourcePane.hidden = mode === 'preview';
    dialog.querySelectorAll<HTMLButtonElement>('[data-preview-mode]').forEach((btn) => {
      const active = btn.dataset.previewMode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    const vpGroup = dialog.querySelector<HTMLElement>('.ai-code-preview-viewports');
    if (vpGroup) vpGroup.hidden = mode === 'code';
  };

  const syncViewport = () => {
    stage.dataset.viewport = viewport;
    dialog.querySelectorAll<HTMLButtonElement>('[data-preview-viewport]').forEach((btn) => {
      const active = btn.dataset.previewViewport === viewport;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  };

  const close = () => {
    if (signal.aborted) return;
    controller.abort();
    frame.srcdoc = '';
    if (dialog.open) dialog.close();
    dialog.remove();
    if (closeActiveCodePreview === close) closeActiveCodePreview = null;
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    else if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  closeActiveCodePreview = close;

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as { __gjhPreviewError?: string; message?: string } | null;
    if (!data || data.__gjhPreviewError !== nonce) return;
    lastError = String(data.message || '脚本运行异常');
    dialog.classList.add('has-runtime-error');
    statusEl.textContent = `运行报错：${lastError}`;
    fixBtn.hidden = !onFixError;
  }, { signal });

  frame.addEventListener('load', () => {
    if (mode !== 'code') frame.focus();
  }, { signal });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) { close(); return; }
    const target = event.target as HTMLElement;
    const modeBtn = target.closest<HTMLButtonElement>('[data-preview-mode]');
    if (modeBtn?.dataset.previewMode) {
      mode = modeBtn.dataset.previewMode as typeof mode;
      syncMode();
      return;
    }
    const vpBtn = target.closest<HTMLButtonElement>('[data-preview-viewport]');
    if (vpBtn?.dataset.previewViewport) {
      viewport = vpBtn.dataset.previewViewport as typeof viewport;
      syncViewport();
      return;
    }
    if (target.closest('[data-preview-reload]')) {
      loadFrame();
      return;
    }
    if (target.closest('[data-preview-download]')) {
      triggerDownload(
        bundle.kind === 'svg' ? bundle.sourceCode : bundle.documentHtml.replace(buildErrorBridgeScript(nonce), ''),
        bundle.downloadMime,
        params.title?.trim() && /\.(?:html?|svg)$/i.test(params.title.trim()) ? params.title.trim() : bundle.downloadName,
      );
      return;
    }
    if (target.closest('[data-preview-fullscreen]')) {
      fullscreen = !fullscreen;
      dialog.classList.toggle('is-fullscreen', fullscreen);
      fsBtn.innerHTML = icon(fullscreen ? OffScreen : FullScreen);
      fsBtn.querySelectorAll('svg').forEach((svg) => { svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); });
      fsBtn.title = fullscreen ? '退出全屏' : '切换全屏';
      fsBtn.setAttribute('aria-label', fullscreen ? '退出全屏' : '切换全屏');
      return;
    }
    if (target.closest('[data-preview-fix]') && lastError && onFixError) {
      const prompt = `刚才预览「${displayTitle}」时出现运行报错：${lastError}。请定位原因并给出修复后的完整可运行代码。`;
      close();
      onFixError(prompt);
      return;
    }
    if (target.closest('[data-preview-close]')) {
      close();
    }
  }, { signal });

  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); }, { signal });
  dialog.addEventListener('close', close, { signal });

  document.body.append(dialog);
  dialog.showModal();
  syncMode();
  syncViewport();
  loadFrame();
  return close;
}

/** Delegated live preview dialog for HTML/SVG code blocks in AI answers. */
export function mountAiCodePreview(root: HTMLElement, options: AiCodePreviewOptions = {}): () => void {
  const binding = new AbortController();
  let closeCurrent: (() => void) | null = null;

  root.addEventListener('click', (event) => {
    const button = (event.target as Element)?.closest<HTMLButtonElement>('[data-preview-code]');
    if (!button || !root.contains(button)) return;
    const block = button.closest<HTMLElement>('.ai-code-block');
    if (!block) return;
    const code = block.querySelector('pre code')?.textContent || '';
    const lang = block.dataset.codeLang || '';
    if (!code.trim()) return;
    event.preventDefault();
    closeCurrent = openAiCodePreview({
      language: lang,
      code,
      siblings: collectSiblingAssets(block),
      trigger: button,
      onFixError: options.onFixError,
    });
  }, { signal: binding.signal });

  return () => {
    binding.abort();
    closeCurrent?.();
  };
}
