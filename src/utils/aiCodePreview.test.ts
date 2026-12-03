// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPreviewBundle, isPreviewableCode, mountAiCodePreview } from './aiCodePreview';
import { renderAiMarkdown } from './aiMarkdown';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('aiCodePreview', () => {
  it('detects previewable HTML and SVG blocks while excluding plain JS/CSS/Python', () => {
    expect(isPreviewableCode('html', '<div>hello</div>')).toBe(true);
    expect(isPreviewableCode('svg', '<svg></svg>')).toBe(true);
    expect(isPreviewableCode('', '<!DOCTYPE html><html><body>hi</body></html>')).toBe(true);
    expect(isPreviewableCode('xml', '<svg viewBox="0 0 10 10"></svg>')).toBe(true);
    expect(isPreviewableCode('js', 'console.log(1)')).toBe(false);
    expect(isPreviewableCode('css', 'body { color: red; }')).toBe(false);
    expect(isPreviewableCode('python', 'print(1)')).toBe(false);
  });

  it('extracts HTML title and combines sibling CSS/JS blocks for multi-block web demos', () => {
    const bundle = buildPreviewBundle(
      'html',
      '<div id="app">Snake</div>',
      { css: ['#app { color: green; }'], js: ['console.log("run");'] },
    );
    expect(bundle.kind).toBe('html');
    expect(bundle.documentHtml).toContain('<style>\n#app { color: green; }\n</style>');
    expect(bundle.documentHtml).toContain('<script>\nconsole.log("run");\n</script>');
    expect(bundle.downloadName).toMatch(/\.html$/);

    const titled = buildPreviewBundle('html', '<!doctype html><html><head><title>贪吃蛇小游戏</title></head><body></body></html>');
    expect(titled.title).toBe('贪吃蛇小游戏');
    expect(titled.downloadName).toBe('贪吃蛇小游戏.html');
  });

  it('opens a strictly sandboxed interactive iframe dialog and supports mode switching and closing', () => {
    const host = document.createElement('div');
    host.innerHTML = `<article class="ai-analysis-turn is-assistant"><div class="ai-analysis-text">${renderAiMarkdown(
      '```html\n<!doctype html><html><head><title>贪吃蛇</title></head><body><canvas id="game"></canvas></body></html>\n```',
    )}</div></article>`;
    document.body.append(host);
    const onFixError = vi.fn();
    const unmount = mountAiCodePreview(host, { onFixError });

    const previewBtn = host.querySelector<HTMLButtonElement>('[data-preview-code]')!;
    previewBtn.click();

    const dialog = document.querySelector<HTMLDialogElement>('dialog.ai-code-preview')!;
    expect(dialog).not.toBeNull();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('.ai-code-preview-title')?.textContent).toBe('贪吃蛇');

    const frame = dialog.querySelector('iframe')!;
    const sandbox = frame.getAttribute('sandbox') || '';
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-same-origin');
    expect(frame.srcdoc).toContain('<canvas id="game"></canvas>');

    dialog.querySelector<HTMLButtonElement>('[data-preview-mode="split"]')!.click();
    expect(dialog.querySelector('.ai-code-preview-body')?.getAttribute('data-mode')).toBe('split');
    expect(dialog.querySelector<HTMLElement>('.ai-code-preview-source')?.hidden).toBe(false);

    dialog.querySelector<HTMLButtonElement>('[data-preview-viewport="mobile"]')!.click();
    expect(dialog.querySelector('.ai-code-preview-stage')?.getAttribute('data-viewport')).toBe('mobile');

    dialog.querySelector<HTMLButtonElement>('[data-preview-close]')!.click();
    expect(document.querySelector('dialog.ai-code-preview')).toBeNull();

    unmount();
  });
});
