export type AiFile = { id?: string; name: string; url: string; type?: string; size?: number; createdAt?: number };
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
export const fileExtension = (name: string) => name.match(/\.([a-z0-9]{1,12})$/i)?.[1]?.toLowerCase() || '';
export const fileBytes = (size: number) => size < 1024 ? `${size} B` : size < 1024*1024 ? `${(size/1024).toFixed(1)} KB` : `${(size/1024/1024).toFixed(1)} MB`;
export const isAiFileHref = (url: string) => /\/api\/(?:blob|inspection-reports|ai\/(?:uploads|files))\//.test(url)
  || /\/api\/property-data\/backup/.test(url)
  || /\.(?:pdf|docx?|xlsx?|pptx?|csv|tsv|json|md|txt|log|html?|xml|ya?ml|zip|rar|7z|tar|gz|svg|mp[34]|wav|ogg|webm|py|js|ts|css|sql)(?:[?#]|$)/i.test(url);
export function parseAiFile(value: unknown): AiFile | null {
  if (!value || typeof value !== 'object') return null;
  const file = value as Record<string, unknown>;
  if (typeof file.id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(file.id) || typeof file.name !== 'string' || !file.name || file.name.length > 200
    || typeof file.url !== 'string' || !new RegExp(`^/[a-zA-Z0-9/_-]*api/ai/files/${file.id}$`).test(file.url)
    || typeof file.size !== 'number' || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > 8*1024*1024) return null;
  return { id: file.id, name: file.name, url: file.url, size: file.size, type: typeof file.type === 'string' ? file.type : '', createdAt: typeof file.createdAt === 'number' ? file.createdAt : undefined };
}
export function renderAiFileCard(file: AiFile, resolve: (value: string) => string = value => value): string {
  const url = resolve(file.url);
  if (!url || /[\u0000-\u0020]/.test(url) || !/^(?:https?:\/\/|\/(?!\/)|\.{1,2}\/)/i.test(url)) return '';
  const name = escape(file.name || '文件');
  const ext = fileExtension(file.name);
  const runnable = ['html', 'htm', 'svg'].includes(ext);
  const meta = [ext ? ext.toUpperCase() : '文件', typeof file.size === 'number' ? fileBytes(file.size) : '', runnable ? '支持沙箱运行、预览与下载' : '支持预览与下载'].filter(Boolean).join(' · ');
  const runBtn = runnable ? `<button type="button" class="is-run" data-ai-file-run aria-label="沙箱运行 ${name}"><i class="ti ti-player-play" aria-hidden="true"></i><span>运行</span></button>` : '';
  return `<span class="ai-file-card" role="group" aria-label="文件：${name}" data-file-url="${escape(url)}" data-file-name="${name}" data-file-type="${escape(file.type || '')}"${typeof file.size === 'number' ? ` data-file-size="${file.size}"` : ''}>
    <span class="ai-file-card-icon" aria-hidden="true"><i class="ti ti-file-text"></i></span>
    <span class="ai-file-card-info"><button type="button" class="ai-file-card-name" data-ai-file-preview title="${name}">${name}</button><span class="ai-file-card-meta">${escape(meta)}</span></span>
    <span class="ai-file-card-actions">${runBtn}<button type="button" data-ai-file-preview aria-label="预览 ${name}"><i class="ti ti-eye" aria-hidden="true"></i><span>预览</span></button><a href="${escape(url)}" download="${name}" data-ai-file-download aria-label="下载 ${name}"><i class="ti ti-download" aria-hidden="true"></i><span>下载</span></a></span>
    <span class="ai-file-card-status" role="status" hidden></span>
  </span>`;
}
