import { Close, Download, FileText, Play, Refresh } from '@icon-park/svg';
import { fileBytes, fileExtension, type AiFile } from './aiFiles';
import { renderAiMarkdown } from './aiMarkdown';
import { openAiCodePreview } from './aiCodePreview';
const MAX_BYTES = 20*1024*1024;
const TEXT = new Set(['txt','md','markdown','csv','tsv','json','log','xml','yaml','yml','html','htm','svg','js','jsx','ts','tsx','css','py','sql','ini','conf']);
export async function fetchAiFile(file: AiFile, signal: AbortSignal, credentials: RequestCredentials = 'same-origin'): Promise<Blob> {
  const url = new URL(file.url,location.href);
  if (!['http:','https:'].includes(url.protocol)) throw new Error('文件地址无效');
  const response = await fetch(url, { credentials, signal, redirect: 'error' });
  if (!response.ok) throw new Error(response.status === 401 ? '登录已失效，请重新登录后重试' : response.status === 404 ? '文件不存在或附件已过期' : `文件读取失败（${response.status}）`);
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('文件超过 20 MB 预览上限，请直接下载原文件');
  if (!response.body) throw new Error('浏览器不支持读取文件，请直接下载');
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) { size += value.length; if (size > MAX_BYTES) throw new Error('文件超过 20 MB 预览上限，请直接下载原文件'); parts.push(new Uint8Array(value)); }
    }
  } finally { await reader.cancel(); }
  return new Blob(parts, { type: file.type || response.headers.get('content-type') || 'application/octet-stream' });
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; document.body.append(anchor); anchor.click(); anchor.remove();
  // Safari needs the URL alive after the click; not part of preview cleanup.
  setTimeout(() => URL.revokeObjectURL(url),60000);
}
function sanitizeInlineStyles(doc: Document): string {
  return [...doc.querySelectorAll('style')]
    .map((node) => (node.textContent || '')
      .replace(/@import\b[^;]*(?:;|$)/gi, '')
      .replace(/url\(\s*(['"]?)(?!data:image\/(?:png|jpeg|gif|webp);base64,)[^)]+\1\s*\)/gi, 'none')
      .replace(/<\/style/gi, '<\\/style'))
    .filter((css) => css.trim())
    .join('\n');
}
function safeHtmlFrame(content: string): string {
  const doc = new DOMParser().parseFromString(content,'text/html');
  const extractedStyles = sanitizeInlineStyles(doc);
  doc.querySelectorAll('script,iframe,object,embed,base,meta,link,form,style').forEach(node => node.remove());
  doc.querySelectorAll('*').forEach(node => {
    for (const attribute of [...node.attributes]) {
      if (/^on/i.test(attribute.name) || ['href','srcset','action','formaction'].includes(attribute.name)) node.removeAttribute(attribute.name);
      if (attribute.name === 'src' && !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(attribute.value)) node.removeAttribute('src');
    }
  });
  doc.querySelectorAll<HTMLElement>('th,td').forEach(cell => {
    cell.style.setProperty('text-align', 'center', 'important');
    cell.style.setProperty('vertical-align', 'middle', 'important');
  });
  const baseStyle = extractedStyles
    ? `<style>${extractedStyles}</style>`
    : '<style>body{font:14px/1.7 sans-serif;padding:20px;color:#283747;overflow-wrap:anywhere}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #d8dfe7;padding:8px}pre{white-space:pre-wrap}</style>';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">${baseStyle}</head><body>${doc.body.innerHTML}</body></html>`;
}
export type AiFilePreviewOptions = {
  onFixError?: (prompt: string) => void;
};
export function mountAiFilePreview(root: HTMLElement, resolve: (value: string) => string, options: AiFilePreviewOptions = {}): () => void {
  const binding = new AbortController();
  let closeCurrent: (() => void) | null = null;
  const apiOrigin = new URL(resolve('/gjhoutai/api/ai/files/check'),location.href).origin;
  const trusted = (value: string) => { try { return [location.origin,apiOrigin].includes(new URL(value,location.href).origin); } catch { return false; } };
  const icon = (render: typeof Close) => render({ size: 18, strokeWidth: 2, fill: 'currentColor' });
  const open = (file: AiFile, link: HTMLElement) => {
    closeCurrent?.();
    const previousFocus = document.activeElement as HTMLElement | null;
    const controller = new AbortController();
    const { signal } = controller;
    const dialog = document.createElement('dialog');
    dialog.className = 'ai-file-preview'; dialog.setAttribute('aria-label', `文件预览：${file.name}`);
    dialog.innerHTML = `<header class="ai-file-preview-head"><span class="ai-file-card-icon" aria-hidden="true">${icon(FileText)}</span><div class="ai-file-preview-heading"><strong></strong><span class="ai-file-card-meta"></span></div><a class="ai-file-preview-download" download>${icon(Download)}<span>下载原件</span></a><button type="button" data-file-close aria-label="关闭文件预览" autofocus>${icon(Close)}</button></header><div class="ai-file-preview-toolbar"><span role="status">正在读取文件…</span><div class="ai-file-preview-toolbar-actions"><button type="button" class="is-run" data-file-run-sandbox hidden>${icon(Play)}<span>沙箱运行</span></button><button type="button" data-file-retry>${icon(Refresh)}<span>重新加载</span></button></div></div><div class="ai-file-preview-content" aria-busy="true"></div><footer class="ai-file-preview-footer">预览仅用于查看，不执行文件内的脚本、宏和公式。原始文件以下载内容为准。</footer>`;
    dialog.querySelectorAll('svg').forEach(svg => svg.setAttribute('aria-hidden','true'));
    const content = dialog.querySelector<HTMLElement>('.ai-file-preview-content')!;
    const status = dialog.querySelector<HTMLElement>('[role="status"]')!;
    const runSandboxBtn = dialog.querySelector<HTMLButtonElement>('[data-file-run-sandbox]')!;
    const metadata = dialog.querySelector<HTMLElement>('.ai-file-card-meta')!;
    const save = dialog.querySelector<HTMLAnchorElement>('.ai-file-preview-download')!;
    save.href = file.url; save.download = file.name;
    dialog.querySelector('strong')!.textContent = file.name;
    metadata.textContent = [fileExtension(file.name).toUpperCase() || '文件', file.size === undefined ? '' : fileBytes(file.size)].filter(Boolean).join(' · ');
    let objectUrl = '';
    let blob: Blob | null = null;
    let runnableSource: { language: string; code: string } | null = null;
    let currentTask: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout>;
    const revoke = () => { if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = ''; };
    const close = () => {
      if (signal.aborted) return;
      currentTask?.abort(); clearTimeout(timeout); controller.abort(); revoke();
      if (dialog.open) dialog.close(); dialog.remove(); closeCurrent = null;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); else if (link.isConnected) link.focus({ preventScroll: true });
    };
    closeCurrent = close;
    const load = async () => {
      currentTask?.abort(); clearTimeout(timeout); revoke(); blob = null; runnableSource = null; runSandboxBtn.hidden = true;
      const task = new AbortController(); currentTask = task;
      const active = () => !signal.aborted && !task.signal.aborted && currentTask === task;
      timeout = setTimeout(() => task.abort(new Error('文件读取超时，请重新加载或下载原件')),30000);
      content.replaceChildren(); content.classList.remove('has-frame'); content.setAttribute('aria-busy','true'); status.textContent = '正在读取文件…';
      try {
        blob = await fetchAiFile(file,task.signal,trusted(file.url) ? 'include' : 'omit');
        if (!active()) return;
        metadata.textContent = `${fileExtension(file.name).toUpperCase() || '文件'} · ${fileBytes(blob.size)}`;
        const ext = fileExtension(file.name);
        const mime = blob.type.split(';')[0];
        objectUrl = URL.createObjectURL(blob);
        if (['docx','xlsx','pptx'].includes(ext)) {
          const { readOfficePreview } = await import('./aiOfficePreview');
          const sections = readOfficePreview(new Uint8Array(await blob.arrayBuffer()),ext);
          if (!active()) return;
          if (!sections.length) throw new Error('没有可提取的文档正文，请下载原文件');
          for (const section of sections) {
            if (section.title) { const title = document.createElement('h2'); title.textContent = section.title; content.append(title); }
            for (const text of section.paragraphs || []) { const paragraph = document.createElement('p'); paragraph.textContent = text || '\u00a0'; content.append(paragraph); }
            if (section.rows?.length) {
              const wrap = document.createElement('div'); wrap.className = 'markdown-table-wrap'; wrap.tabIndex = 0;
              const table = document.createElement('table');
              section.rows.forEach((row,index) => { const tr = document.createElement('tr'); row.forEach(value => { const cell = document.createElement(index ? 'td' : 'th'); cell.textContent = value; tr.append(cell); }); table.append(tr); });
              wrap.append(table); content.append(wrap);
            }
          }
          status.textContent = 'Office 内容预览：最多20个工作表 / 30页幻灯片、每表前500行30列；复杂排版、图表、图片请下载原件查看。';
        } else if (ext === 'pdf' || mime === 'application/pdf') {
          if (!new TextDecoder().decode(await blob.slice(0,5).arrayBuffer()).startsWith('%PDF-')) throw new Error('文件不是有效的 PDF，请下载原件检查');
          if (!active()) return;
          revoke(); objectUrl = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
          const frame = document.createElement('iframe'); frame.title = 'PDF 文件预览'; frame.src = objectUrl; content.classList.add('has-frame'); content.append(frame);
          status.textContent = 'PDF 预览；若当前浏览器无法内嵌显示，请下载原件查看。';
        } else if (/^image\//.test(mime) || /^(png|jpg|jpeg|gif|webp|avif|bmp|svg)$/.test(ext)) {
          // Always use image context for SVG: scripts and external documents cannot execute.
          if (ext === 'svg' && mime !== 'image/svg+xml') { revoke(); objectUrl = URL.createObjectURL(new Blob([await blob.text()], { type: 'image/svg+xml' })); }
          const image = document.createElement('img'); image.alt = file.name; image.src = objectUrl; content.append(image); status.textContent = '图片预览';
          image.addEventListener('error',() => { status.textContent = '图片无法解码，请下载原件查看'; },{ signal });
        } else if (/^(audio|video)\//.test(mime) || /^(mp3|mp4|wav|ogg|webm)$/.test(ext)) {
          const media = document.createElement(mime.startsWith('audio/') || ['mp3','wav','ogg'].includes(ext) ? 'audio' : 'video'); media.controls = true; media.preload = 'metadata'; media.src = objectUrl; content.append(media); status.textContent = '媒体预览（不自动播放）';
          media.addEventListener('error',() => { status.textContent = '浏览器不支持此媒体编码，请下载原件播放'; },{ signal });
        } else if (TEXT.has(ext) || /^text\//.test(mime) || /json|xml/.test(mime)) {
          const raw = await blob.text(); const truncated = raw.length > 300000; const text = raw.slice(0,300000);
          if (!active()) return;
          if (['html','htm','md','markdown'].includes(ext)) {
            const frame = document.createElement('iframe'); frame.title = '文档内容预览'; frame.setAttribute('sandbox',''); frame.srcdoc = safeHtmlFrame(['md','markdown'].includes(ext) ? renderAiMarkdown(text) : text); content.classList.add('has-frame'); content.append(frame);
            if (['html', 'htm'].includes(ext)) {
              runnableSource = { language: 'html', code: raw };
              runSandboxBtn.hidden = false;
              status.textContent = /<script[\s>]/i.test(raw)
                ? '当前为静态预览（脚本未运行）；点击右侧「沙箱运行」可交互体验'
                : 'HTML 静态预览；点击右侧「沙箱运行」可打开多视口与分屏预览';
            } else {
              status.textContent = truncated ? '文本内容预览（仅前300000字符，下载可查看完整文件）' : '文本内容预览';
            }
          } else {
            const pre = document.createElement('pre');
            let formatted = text; if (ext === 'json' && !truncated) { try { formatted = JSON.stringify(JSON.parse(text),null,2); } catch { /* show original invalid JSON */ } }
            pre.textContent = formatted; content.append(pre);
            status.textContent = truncated ? '文本内容预览（仅前300000字符，下载可查看完整文件）' : '文本内容预览';
          }
        } else {
          const bytes = new Uint8Array(await blob.slice(0,512).arrayBuffer());
          const heading = document.createElement('h2'); heading.textContent = '文件信息与二进制预览';
          const description = document.createElement('p'); description.textContent = `格式：${ext.toUpperCase() || '未知'}；类型：${mime || '未知'}；大小：${fileBytes(blob.size)}。此格式暂不支持内容排版预览，可下载原件使用对应软件打开。`;
          const pre = document.createElement('pre'); pre.textContent = Array.from({length:Math.ceil(bytes.length/16)},(_,row) => `${(row*16).toString(16).padStart(8,'0')}  ${[...bytes.slice(row*16,row*16+16)].map(value => value.toString(16).padStart(2,'0')).join(' ')}`).join('\n');
          content.append(heading,description,pre); status.textContent = '文件信息及前512字节预览，不代表已解析文件内容';
        }
      } catch (error) {
        if (signal.aborted || currentTask !== task) return;
        status.textContent = task.signal.aborted ? '读取已停止或超时，请重新加载或下载原件' : '预览暂不可用';
        const message = document.createElement('p'); message.className = 'ai-file-preview-error'; message.textContent = error instanceof Error ? error.message : '文件加载失败'; content.replaceChildren(message);
      } finally { if (currentTask === task) { clearTimeout(timeout); content.setAttribute('aria-busy','false'); } }
    };
    save.addEventListener('click',event => { if (blob) { event.preventDefault(); download(blob,file.name); } },{ signal });
    dialog.querySelector('[data-file-close]')!.addEventListener('click',close,{ signal });
    runSandboxBtn.addEventListener('click',() => {
      if (!runnableSource) return;
      const source = runnableSource;
      close();
      openAiCodePreview({ language: source.language, code: source.code, title: file.name, trigger: link, onFixError: options.onFixError });
    },{ signal });
    dialog.querySelector('[data-file-retry]')!.addEventListener('click',() => { content.classList.remove('has-frame'); void load(); },{ signal });
    dialog.addEventListener('cancel',event => { event.preventDefault(); close(); },{ signal });
    dialog.addEventListener('close',close,{ signal });
    dialog.addEventListener('click',event => { if (event.target === dialog) close(); },{ signal });
    document.body.append(dialog); dialog.showModal(); void load();
  };
  root.addEventListener('click', async event => {
    const target = (event.target as Element)?.closest?.<HTMLElement>('[data-ai-file-run], [data-ai-file-preview], [data-ai-file-download], a.ai-file-link');
    if (!target || !root.contains(target)) return;
    const card = target.closest<HTMLElement>('[data-file-url]');
    const file: AiFile = { url: card?.dataset.fileUrl || (target as HTMLAnchorElement).href, name: card?.dataset.fileName || target.textContent?.trim() || '文件', type: card?.dataset.fileType, size: card?.dataset.fileSize ? Number(card.dataset.fileSize) : undefined };
    if (!trusted(file.url) && target.hasAttribute('data-ai-file-download')) return; // External downloads are native links, never credentialed fetches.
    event.preventDefault();
    if (target.hasAttribute('data-ai-file-run')) {
      const status = card?.querySelector<HTMLElement>('[role="status"]');
      if (target.getAttribute('aria-busy') === 'true') return;
      const task = new AbortController();
      const cancel = () => task.abort(); binding.signal.addEventListener('abort',cancel,{ once:true });
      const timeout = setTimeout(cancel,30000);
      target.setAttribute('aria-busy','true');
      if (status) { status.hidden = false; status.textContent = '正在启动沙箱预览…'; }
      try {
        const blob = await fetchAiFile(file,task.signal,trusted(file.url) ? 'include' : 'omit');
        const code = await blob.text();
        if (!binding.signal.aborted) {
          if (status) { status.hidden = true; status.textContent = ''; }
          const ext = fileExtension(file.name);
          openAiCodePreview({ language: ext === 'svg' ? 'svg' : 'html', code, title: file.name, trigger: target, onFixError: options.onFixError });
        }
      } catch (error) {
        if (status) status.textContent = `${error instanceof Error ? error.message : '运行预览失败'}，可点击预览或下载原件。`;
      } finally { clearTimeout(timeout); binding.signal.removeEventListener('abort',cancel); target.removeAttribute('aria-busy'); }
      return;
    }
    if (!target.hasAttribute('data-ai-file-download')) { open(file,target); return; }
    const status = card?.querySelector<HTMLElement>('[role="status"]');
    if (target.getAttribute('aria-busy') === 'true') return;
    const task = new AbortController();
    const cancel = () => task.abort(); binding.signal.addEventListener('abort',cancel,{ once:true });
    const timeout = setTimeout(cancel,30000);
    target.setAttribute('aria-busy','true');
    if (status) { status.hidden = false; status.textContent = '正在准备下载…'; }
    try {
      const blob = await fetchAiFile(file,task.signal,'include');
      if (!binding.signal.aborted) { download(blob,file.name); if (status) status.textContent = '已发起下载'; }
    } catch (error) {
      if (!binding.signal.aborted && error instanceof Error && error.message.includes('20 MB')) {
        const native = document.createElement('a'); native.href = file.url; native.download = file.name; native.target = '_blank'; native.rel = 'noopener noreferrer'; document.body.append(native); native.click(); native.remove();
        if (status) status.textContent = '大文件已交由浏览器直接下载';
      } else if (status) status.textContent = `${error instanceof Error ? error.message : '下载失败'}，可点击预览后使用“下载原件”。`;
    } finally { clearTimeout(timeout); binding.signal.removeEventListener('abort',cancel); target.removeAttribute('aria-busy'); }
  },{ signal: binding.signal });
  return () => { binding.abort(); closeCurrent?.(); };
}
