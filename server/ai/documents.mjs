/** Deterministic document encoders: the model supplies content, never fake binary/base64. */
import { existsSync } from 'node:fs';
import { normalizeProductReport, PRODUCT_REPORT_TEMPLATE } from './report-template.mjs';
import { renderProductPdf, renderProductDocx } from './report-renderer.mjs';
const types = {
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', html: 'text/html', svg: 'image/svg+xml',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pdf: 'application/pdf',
};
export const OUTPUT_FORMATS = Object.keys(types);
// Keep CSV cells inert when opened by a spreadsheet application (CWE-1236).
const safeCsv = content => content.replace(/(^|[,\r\n])("(?:[^"]|"")*"|[^,\r\n]*)/g, (match, separator, raw) => {
  const quoted = raw.startsWith('"') && raw.endsWith('"');
  const cell = quoted ? raw.slice(1,-1).replace(/""/g,'"') : raw;
  if (!/^[\t ]*[=+\-@]/.test(cell) || /^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(cell.trim())) return match;
  return separator + (quoted ? `"'${raw.slice(1)}` : `'${raw}`);
});
const invalid = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const json = (content) => { try { return JSON.parse(content); } catch { return invalid('结构化文档内容必须是合法 JSON'); } };
export async function encodeDocument({ format, content, template }, context = {}) {
  if (!OUTPUT_FORMATS.includes(format) || typeof content !== 'string' || !content.trim() || Buffer.byteLength(content) > 1024 * 1024) invalid('文件格式不支持、内容为空或超过 1 MB');
  const type = types[format];
  if (template !== undefined) {
    if (template !== PRODUCT_REPORT_TEMPLATE || !['pdf','docx'].includes(format)) invalid('product-analysis 模板仅支持 PDF 或 Word');
    const report = normalizeProductReport(content,context);
    return { type, data: format === 'pdf' ? await renderProductPdf(report) : await renderProductDocx(report) };
  }
  if (['txt','md','csv','json','html','svg'].includes(format)) {
    if (format === 'json') json(content);
    if (format === 'svg' && !/<svg[\s>]/i.test(content)) invalid('SVG 内容缺少 svg 根元素');
    if (format === 'html' && /<table[\s>]/i.test(content)) {
      const alignment = '<style>th,td{text-align:center!important;vertical-align:middle!important}</style>';
      content = content.replace(/<\/head\s*>|$/i, match => alignment + match);
    }
    return { data: Buffer.from(format === 'csv' ? '\uFEFF' + safeCsv(content) : content, 'utf8'), type };
  }
  if (format === 'docx') {
    const { Document, Packer, Paragraph, HeadingLevel, TextRun } = await import('docx');
    const children = content.split('\n').map(line => {
      const heading = line.match(/^(#{1,3})\s+(.+)$/);
      return new Paragraph({ ...(heading ? { heading: [HeadingLevel.HEADING_1,HeadingLevel.HEADING_2,HeadingLevel.HEADING_3][heading[1].length-1] } : {}),
        spacing: { after: 140 }, children: [new TextRun({ text: heading ? heading[2] : line, font: 'Microsoft YaHei' })] });
    });
    return { type, data: await Packer.toBuffer(new Document({ sections: [{ children }] })) };
  }
  if (format === 'xlsx') {
    const value = json(content);
    if (!Array.isArray(value.sheets) || !value.sheets.length || value.sheets.length > 20) invalid('Excel 需要 1–20 个 sheets');
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    let total = 0;
    for (const [index, sheet] of value.sheets.entries()) {
      if (!Array.isArray(sheet.rows) || sheet.rows.length > 5000) invalid('每张表最多 5000 行');
      const name = String(sheet.name || `Sheet${index+1}`).replace(/[\\/*?:\[\]]/g, '').slice(0,31) || `Sheet${index+1}`;
      if (book.getWorksheet(name)) invalid('工作表名称不能重复');
      const page = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
      for (const row of sheet.rows) {
        if (!Array.isArray(row) || row.length > 100 || (total += row.length) > 100000 || row.some(cell => cell !== null && !['string','number','boolean'].includes(typeof cell))) invalid('单元格只支持文字、数字、布尔值或 null，总数不能超过 100000');
        page.addRow(row.map(cell => cell ?? '')).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }
      page.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      page.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF365B83' } };
      page.columns.forEach(column => { column.width = 22; });
      if (page.columnCount && page.rowCount) page.autoFilter = { from: { row: 1, column: 1 }, to: { row: page.rowCount, column: page.columnCount } };
    }
    return { type, data: Buffer.from(await book.xlsx.writeBuffer()) };
  }
  if (format === 'pptx') {
    const value = json(content);
    if (!Array.isArray(value.slides) || !value.slides.length || value.slides.length > 30) invalid('演示文稿需要 1–30 个 slides');
    const { default: PptxGenJS } = await import('pptxgenjs');
    const deck = new PptxGenJS(); deck.layout = 'LAYOUT_WIDE'; deck.author = '广俊塑料科技'; deck.subject = 'AI 分析输出';
    for (const item of value.slides) {
      if (typeof item.title !== 'string' || item.title.length > 100 || !Array.isArray(item.body) || item.body.length > 8 || item.body.some(text => typeof text !== 'string' || text.length > 200)) invalid('每页需要 title（最多100字）及 body 文字列表（最多8项，每项200字）');
      const slide = deck.addSlide(); slide.background = { color: 'F5F7FA' };
      slide.addText(item.title, { x: .6, y: .4, w: 12.1, h: .7, fontFace: 'Microsoft YaHei', fontSize: 26, bold: true, color: '264A70', breakLine: false });
      slide.addText(item.body.map(text => ({ text, options: { breakLine: true } })), { x: .7, y: 1.4, w: 11.9, h: 5.3, fontFace: 'Microsoft YaHei', fontSize: 18, color: '283747', valign: 'top', paraSpaceAfterPt: 14, fit: 'shrink' });
    }
    return { type, data: Buffer.from(await deck.write({ outputType: 'nodebuffer' })) };
  }
  const { default: PDFDocument } = await import('pdfkit');
  const candidates = [process.env.AI_PDF_FONT_PATH, 'C:/Windows/Fonts/simhei.ttf', '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'];
  const font = candidates.find(value => value && existsSync(value));
  if (/[^\x00-\x7f]/.test(content) && !font) invalid('服务器尚未配置中文 PDF 字体，请使用 Word 或 Markdown，或由管理员配置 AI_PDF_FONT_PATH');
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: 'AI 分析报告' } });
  const result = new Promise((resolve, reject) => {
    const chunks = []; doc.on('data', chunk => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
  });
  try {
    if (font) doc.font(font, font.endsWith('wqy-zenhei.ttc') ? 'WenQuanYiZenHei' : font.endsWith('NotoSansCJK-Regular.ttc') ? 'NotoSansCJKsc-Regular' : undefined);
    for (const line of content.split('\n')) {
      const heading = line.match(/^#{1,3}\s+(.+)$/);
      doc.fontSize(heading ? 16 : 10).fillColor(heading ? '#264A70' : '#283747').text(heading ? heading[1] : line || ' ', { lineGap: 5 });
      if (heading) doc.moveDown(.4);
    }
    doc.end();
  } catch (error) { doc.destroy(error); }
  return { type, data: await result };
}
