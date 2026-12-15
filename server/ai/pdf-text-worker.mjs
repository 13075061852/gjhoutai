import { parentPort, workerData } from 'node:worker_threads';
import { getDocumentProxy } from 'unpdf';

// Parse a bounded number of pages in a disposable worker. No rendering or embedded scripts.
const { bytes, startPage, maxPages, maxChars } = workerData;
try {
  const pdf = await getDocumentProxy(bytes, { isEvalSupported: false, useSystemFonts: false, stopAtErrors: true, verbosity: 0 });
  const pages = [];
  let remaining = maxChars;
  let clipped = false;
  for (let n = startPage; n <= Math.min(pdf.numPages, startPage + maxPages - 1) && remaining > 0; n++) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    const text = items.map(item => typeof item.str === 'string' ? item.str + (item.hasEOL ? '\n' : ' ') : '')
      .join('').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
    if (text.length > remaining) clipped = true;
    pages.push({ page: n, text: text.slice(0, remaining) });
    remaining -= text.length;
    page.cleanup();
  }
  const totalPages = pdf.numPages;
  await pdf.loadingTask?.destroy();
  parentPort.postMessage({ pages, totalPages, truncated: clipped || startPage > 1 || pages.length < totalPages });
} catch {
  parentPort.postMessage({ error: '无法提取 PDF 文字，文件可能已加密或损坏。' });
}
