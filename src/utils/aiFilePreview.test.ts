// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"navigation":{"disableMainFrameNavigation":true,"disableChildPageNavigation":true}}}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountAiFilePreview } from './aiFilePreview';
import { renderAiFileCard } from './aiFiles';
let root: HTMLElement;
let cleanup: () => void;
const file = {name:'分析.json',url:'/gjhoutai/api/ai/files/12345678-1234-1234-1234-123456789abc',type:'application/json',size:12};
const flush = async () => { for(let index=0;index<30;index++) await Promise.resolve(); };
const dialog = () => document.querySelector<HTMLDialogElement>('.ai-file-preview');
beforeEach(() => {
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{"结论":"需复测"}',{headers:{'content-type':'application/json'}})));
  vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:http://localhost/test');
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(() => {});
  document.body.innerHTML = '<div id="thread"></div>'; root = document.getElementById('thread')!;
  root.innerHTML = renderAiFileCard(file); cleanup = mountAiFilePreview(root,value => value);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });
const open = () => root.querySelector<HTMLButtonElement>('[data-ai-file-preview]')!.click();
describe('AI file preview',() => {
  it('opens a labelled dialog, previews JSON and keeps a working download entry',async () => {
    open(); await flush();
    expect(dialog()?.open).toBe(true);
    expect(dialog()?.textContent).toContain('分析.json');
    expect(dialog()?.querySelector('pre')?.textContent).toContain('需复测');
    expect(dialog()?.querySelector('a[download]')?.getAttribute('href')).toBe(file.url);
    expect(fetch).toHaveBeenCalledWith(expect.any(URL),expect.objectContaining({credentials:'include',redirect:'error'}));
  });
  it('restores focus, revokes blob URLs and aborts work on close/unmount',async () => {
    const button = root.querySelector<HTMLButtonElement>('[data-ai-file-preview]')!; button.focus(); open(); await flush();
    dialog()?.querySelector<HTMLButtonElement>('[data-file-close]')?.click();
    expect(dialog()).toBeNull(); expect(document.activeElement).toBe(button); expect(URL.revokeObjectURL).toHaveBeenCalled();
    open(); cleanup(); expect(dialog()).toBeNull();
  });
  it('renders HTML in a no-script isolated frame with resource/network policy',async () => {
    root.innerHTML = renderAiFileCard({...file,name:'报告.html',type:'text/html'});
    vi.mocked(fetch).mockResolvedValue(new Response('<h1>报告</h1><table><tr><th>时间</th><td style="text-align: left !important; vertical-align: top">2026-11-24</td></tr></table><script>alert(1)</script><img src="https://evil.test/x"><form action="/api/delete"></form><meta http-equiv="refresh" content="0;url=https://evil.test">'));
    open(); await flush();
    const frame = dialog()?.querySelector('iframe');
    expect(frame?.getAttribute('sandbox')).toBe('');
    expect(frame?.srcdoc).toContain("default-src 'none'");
    expect(frame?.srcdoc).toContain('<h1>报告</h1>');
    expect(frame?.srcdoc).not.toContain('<script');
    expect(frame?.srcdoc).not.toContain('evil.test');
    const cells = new DOMParser().parseFromString(frame!.srcdoc, 'text/html').querySelectorAll<HTMLElement>('th,td');
    expect(cells).toHaveLength(2);
    for (const cell of cells) {
      expect(cell.style.textAlign).toBe('center');
      expect(cell.style.verticalAlign).toBe('middle');
    }
  });
  it('provides file information and a hex preview for arbitrary binary formats',async () => {
    root.innerHTML = renderAiFileCard({...file,name:'资料.unknown',type:'application/octet-stream'});
    vi.mocked(fetch).mockResolvedValue(new Response(new Uint8Array([1,2,3,255])));
    open(); await flush();
    expect(dialog()?.textContent).toContain('文件信息与二进制预览');
    expect(dialog()?.querySelector('pre')?.textContent).toContain('01 02 03 ff');
  });
  it('does not forward credentials to external file URLs',async () => {
    root.innerHTML = renderAiFileCard({...file,url:'https://external.test/a.txt'}); open(); await flush();
    expect(fetch).toHaveBeenCalledWith(expect.any(URL),expect.objectContaining({credentials:'omit'}));
  });
  it('rejects a fake PDF before embedding HTML in the application origin',async () => {
    root.innerHTML = renderAiFileCard({...file,name:'fake.pdf',type:'text/html'});
    vi.mocked(fetch).mockResolvedValue(new Response('<script>alert(1)</script>'));
    open(); await flush();
    expect(dialog()?.querySelector('iframe')).toBeNull(); expect(dialog()?.textContent).toContain('不是有效的 PDF');
  });
  it('hands large downloads to the browser instead of applying the preview size limit',async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('',{headers:{'content-length':String(25*1024*1024)}}));
    root.querySelector<HTMLAnchorElement>('[data-ai-file-download]')!.click(); await flush();
    expect(root.textContent).toContain('大文件已交由浏览器直接下载');
  });
  it('shows login/missing/size errors without removing the download or retry controls',async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('',{status:404})); open(); await flush();
    expect(dialog()?.textContent).toContain('文件不存在');
    expect(dialog()?.querySelector('a[download]')).not.toBeNull(); expect(dialog()?.querySelector('[data-file-retry]')).not.toBeNull();
  });
  it('preserves inline styles in static HTML preview and allows launching the interactive sandbox runner',async () => {
    root.innerHTML = renderAiFileCard({...file,name:'贪吃蛇.html',type:'text/html'});
    const html = '<!doctype html><html><head><title>贪吃蛇</title><style>body{background:#111}@import url("https://evil.test/x.css");.bg{background-image:url("https://evil.test/a.png")}</style></head><body><canvas id="c"></canvas><script>window.ok=1;</script></body></html>';
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response(html)));
    open(); await flush();
    const staticFrame = dialog()?.querySelector('iframe');
    expect(staticFrame?.getAttribute('sandbox')).toBe('');
    expect(staticFrame?.srcdoc).toContain('background:#111');
    expect(staticFrame?.srcdoc).not.toContain('evil.test');
    expect(staticFrame?.srcdoc).not.toContain('<script');
    const runSandbox = dialog()?.querySelector<HTMLButtonElement>('[data-file-run-sandbox]')!;
    expect(runSandbox.hidden).toBe(false);
    runSandbox.click();
    const runner = document.querySelector<HTMLDialogElement>('dialog.ai-code-preview')!;
    expect(runner).not.toBeNull();
    expect(runner.open).toBe(true);
    expect(runner.querySelector('iframe')?.getAttribute('sandbox')).toContain('allow-scripts');
    expect(runner.querySelector('iframe')?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(runner.querySelector('iframe')?.srcdoc).toContain('window.ok=1');
    runner.querySelector<HTMLButtonElement>('[data-preview-close]')?.click();

    // Direct Run button on the HTML file card launches the sandbox runner in one click.
    root.querySelector<HTMLButtonElement>('[data-ai-file-run]')!.click();
    await flush();
    const directRunner = document.querySelector<HTMLDialogElement>('dialog.ai-code-preview')!;
    expect(directRunner).not.toBeNull();
    expect(directRunner.open).toBe(true);
    directRunner.querySelector<HTMLButtonElement>('[data-preview-close]')?.click();
  });
});
