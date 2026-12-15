import { Worker } from 'node:worker_threads';
import { listInspectionReports } from './data.mjs';
import { config } from './config.mjs';

const MAX_BYTES = 12 * 1024 * 1024;
export const reportId = /^[a-zA-Z0-9_-]{1,160}$/;

// Run one bounded parser per attachment, sequentially within each analysis.
// No business credentials, paths or model settings are passed to the parser.
async function parseDocument(bytes, format, options, signal) {
  signal?.throwIfAborted();
  const data = Uint8Array.from(bytes);
  return new Promise((resolve, reject) => {
    const script = format === 'PDF' ? './pdf-text-worker.mjs' : './office-text-worker.mjs';
    const worker = new Worker(new URL(script, import.meta.url), {
      workerData: { bytes: data, ...options }, transferList: [data.buffer],
      resourceLimits: { maxOldGenerationSizeMb: 192, stackSizeMb: 4 }, execArgv: [], env: {},
    });
    const cancel = () => done(new DOMException('已取消读取 ' + format, 'AbortError'));
    const timer = setTimeout(() => done(new Error(format + ' 解析超时，请提供较短的文字版资料。')), 12000);
    let settled = false;
    function done(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      void worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    signal?.addEventListener('abort', cancel, { once: true });
    worker.once('error', () => done(new Error(format + ' 解析失败，请检查文件格式。')));
    worker.once('exit', () => done(new Error(format + ' 解析未完成。')));
    worker.once('message', result => {
      if (result.error) return done(new Error(result.error));
      done(null, result);
    });
  });
}

export async function extractOfficeText(bytes, ext, { signal } = {}) {
  signal?.throwIfAborted();
  if (!['xlsx', 'docx'].includes(ext) || !bytes?.length || bytes.length > 8 * 1024 * 1024 ||
      bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4) {
    throw new Error('仅支持 8 MB 以内的 XLSX 或 DOCX。');
  }
  return parseDocument(bytes, ext.toUpperCase(), { ext, maxChars: 24000 }, signal);
}

export async function extractReportText(bytes, { signal, startPage = 1 } = {}) {
  signal?.throwIfAborted();
  if (!Number.isInteger(startPage) || startPage < 1 || startPage > 10000) throw new Error('PDF 起始页无效');
  if (!bytes?.length || bytes.length > MAX_BYTES || Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-') {
    throw new Error('文件不是可读取的 PDF，或超过 12 MB。');
  }
  const result = await parseDocument(bytes, 'PDF', { startPage, maxPages: 20, maxChars: 18000 }, signal);
  if (!result.pages.length) throw new Error('起始页超过报告页数');
  const readable = result.pages.some(page => page.text.trim());
  return {
    ...result, readable, blankPages: result.pages.filter(page => !page.text.trim()).map(page => page.page),
    note: readable ? '仅提取 PDF 文字层，按页引用。表格排版、曲线、印章和图片需核对原件。'
      : '本段没有可提取的文字，可能为扫描件。未识别图表或数值，请上传清晰的页面图片或提供文字版。',
  };
}

export async function readInspectionReport(context, params, signal, { list = listInspectionReports, fetchFile = fetch } = {}) {
  signal?.throwIfAborted();
  if (!context.cookie || typeof params.id !== 'string' || !reportId.test(params.id)) throw new Error('请登录并选择有效的检测报告。');
  const reports = list({ id: params.id });
  if (reports.length !== 1 || reports[0].id !== params.id) throw new Error('未找到唯一的报告，请刷新后重新选择。');
  if ((context.reportReads ?? 0) >= 3) throw new Error('本轮报告读取已达 3 次，请缩小范围。');
  context.reportReads = (context.reportReads ?? 0) + 1;
  const path = '/api/inspection-reports/' + encodeURIComponent(params.id) + '/file';
  const timeout = AbortSignal.timeout(20000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const result = await fetchFile('http://127.0.0.1:8788' + path, {
    headers: { cookie: context.cookie, accept: 'application/pdf' }, signal: requestSignal,
    redirect: 'error', cache: 'no-store',
  });
  if (!result.ok || !result.body || !/^application\/pdf(?:;|$)/i.test(result.headers.get('content-type') || '')) {
    await result.body?.cancel().catch(() => {});
    throw new Error('未能读取报告，请核对登录权限和 PDF 文件。');
  }
  if (Number(result.headers.get('content-length')) > MAX_BYTES) {
    await result.body.cancel().catch(() => {});
    throw new Error('报告超过 12 MB，请提供需要分析的页面。');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of result.body) {
    requestSignal.throwIfAborted();
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error('报告超过 12 MB，请提供需要分析的页面。');
    chunks.push(chunk);
  }
  const document = await extractReportText(Buffer.concat(chunks, size), { startPage: params.startPage, signal: requestSignal });
  return { report: reports[0], openUrl: config.appBasePath + path, ...document };
}
