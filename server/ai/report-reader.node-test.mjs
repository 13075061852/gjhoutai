import { test } from 'node:test';
import assert from 'node:assert/strict';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, Table, TableRow, TableCell } from 'docx';
import { zipSync, strToU8 } from 'fflate';
import { extractOfficeText, extractReportText, readInspectionReport } from './report-reader.mjs';
import { resolveMaterialContext } from './material-context.mjs';

const makePdf = pages => new Promise((resolve, reject) => {
  const document = new PDFDocument({ autoFirstPage: false });
  const chunks = [];
  document.on('data', part => chunks.push(part));
  document.on('error', reject);
  document.on('end', () => resolve(Buffer.concat(chunks)));
  for (const line of pages) {
    document.addPage();
    if (line) document.text(line);
  }
  document.end();
});

test('PDF 文字层逐页标识，区分空白页，按起始页继续提取且不虚构扫描内容', async () => {
  const bytes = await makePdf(['TEST-PBT', '', 'Tensile strength 115 MPa']);
  const doc = await extractReportText(bytes);
  assert.equal(doc.totalPages, 3);
  assert.deepEqual(doc.pages.map(p => p.page), [1, 2, 3]);
  assert.deepEqual(doc.blankPages, [2]);
  assert.match(doc.pages[2].text, /115 MPa/);
  assert.equal(doc.truncated, false);
  const tail = await extractReportText(bytes, { startPage: 3 });
  assert.equal(tail.truncated, true);
  assert.equal(tail.pages[0].page, 3);
  await assert.rejects(extractReportText(bytes, { startPage: 4 }), /超过报告页数/);
  const blank = await extractReportText(await makePdf(['']));
  assert.equal(blank.readable, false);
  assert.match(blank.note, /没有可提取的文字/);
  const summary = await resolveMaterialContext({ kind: 'report', items: [{ id: 'A' }] }, {}, undefined, { report: () => blank });
  assert.match(summary.summary, /提取 0 页/);
});

test('长报告限制页数并标记截断，超大、格式错误、损坏及取消不会被视为有效报告', async () => {
  const long = await extractReportText(await makePdf(Array.from({ length: 21 }, (_, i) => 'Record ' + (i + 1))));
  assert.equal(long.totalPages, 21);
  assert.equal(long.pages.length, 20);
  assert.equal(long.truncated, true);
  const large = await extractReportText(await makePdf(Array(13).fill('A record 123.56 MPa '.repeat(100))));
  assert.equal(large.truncated, true);
  assert.equal(large.pages.reduce((n, p) => n + p.text.length, 0), 18000);
  await assert.rejects(extractReportText(Buffer.from('abc')), /PDF/);
  await assert.rejects(extractReportText(Buffer.from('%PDF-1.5 broken')), /无法提取/);
  await assert.rejects(extractReportText(Buffer.alloc(12 * 1024 * 1024 + 1)), /12 MB/);
  await assert.rejects(extractReportText(null, { startPage: 0 }), /起始页/);
  await assert.rejects(extractReportText(null, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  const controller = new AbortController();
  const pending = extractReportText(await makePdf(['page']), { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /取消/);
});

test('报告仅按唯一 ID 通过主服务的登录校验读取，禁用重定向，阻止文件地址替换，限制次数', async () => {
  const pdf = await makePdf(['Report GJ-01']);
  const context = { cookie: 'gjh_session=dummy' };
  const options = {
    list: ({ id }) => [{ id, title: 'Test report' }],
    fetchFile: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:8788/api/inspection-reports/id1/file');
      assert.equal(init.headers.cookie, context.cookie);
      assert.equal(init.redirect, 'error');
      return new Response(pdf, { headers: { 'content-type': 'application/pdf; charset=binary' } });
    },
  };
  const report = await readInspectionReport(context, { id: 'id1', url: 'https://example.invalid' }, undefined, options);
  assert.match(report.pages[0].text, /GJ-01/);
  assert.match(report.openUrl, /\/api\/inspection-reports\/id1\/file$/);
  assert.doesNotMatch(JSON.stringify(report), /dummy|example.invalid/);
  assert.equal(context.reportReads, 1);
  await assert.rejects(readInspectionReport({ ...context, reportReads: 3 }, { id: 'id1' }, undefined, options), /已达 3 次/);
  await assert.rejects(readInspectionReport({}, { id: 'id1' }, undefined, options), /登录/);
  await assert.rejects(readInspectionReport(context, { id: '../outside' }, undefined, options), /登录/);
  for (const records of [[], [{ id: 'id2' }], [{ id: 'id1' }, { id: 'id1' }]]) {
    await assert.rejects(readInspectionReport(context, { id: 'id1' }, undefined, { ...options, list: () => records }), /唯一/);
  }
});

test('无权限、返回 HTML、声明或流式实际大小超限均拒绝解析', async () => {
  for (const [response, expected] of [
    [new Response(null, { status: 403 }), /登录权限/],
    [new Response('login', { headers: { 'content-type': 'text/html' } }), /登录权限/],
    [new Response('%PDF-', { headers: { 'content-type': 'application/pdf', 'content-length': '20000000' } }), /12 MB/],
    [new Response(Buffer.alloc(13 * 1024 * 1024), { headers: { 'content-type': 'application/pdf' } }), /12 MB/],
  ]) {
    const deps = { list: () => [{ id: 'R' }], fetchFile: async () => response };
    await assert.rejects(readInspectionReport({ cookie: 'login' }, { id: 'R' }, undefined, deps), expected);
  }
});

test('XLSX 识别中文表名和真实单元格，不执行公式，不提取隐藏表、行、列和外链', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('PA66 增强');
  sheet.addRow(['试样', '拉伸强度 [MPa]', '计算值', '价格（隐藏列）']);
  sheet.addRow(['B002', 112, { formula: 'B2*2', result: 224 }, '私有价格']);
  sheet.addRow(['B003', 0, { formula: 'B3*900' }]);
  sheet.addRow(['内部对照组', 100]);
  sheet.getRow(4).hidden = true;
  sheet.getColumn(4).hidden = true;
  sheet.getCell('A5').value = { text: '资料名称', hyperlink: 'https://example.invalid/private' };
  workbook.addWorksheet('不展示的表', { state: 'veryHidden' }).addRow(['未发布数据']);
  const data = await extractOfficeText(await workbook.xlsx.writeBuffer(), 'xlsx');
  assert.equal(data.visibleSheets, 1);
  assert.equal(data.hiddenData, true);
  assert.equal(data.formulaCount, 2);
  assert.equal(data.withoutCache, 1);
  assert.equal(data.truncated, true);
  assert.equal(data.rows[0].sheet, 'PA66 增强');
  assert.deepEqual(data.rows[1].cells, [['A2', 'B002'], ['B2', '112'], ['C2', '224', '缓存值']]);
  assert.deepEqual(data.rows[2].cells, [['A3', 'B003'], ['B3', '0']]);
  assert.doesNotMatch(JSON.stringify(data), /不展示的表|未发布数据|内部对照组|价格|B2\*2|B3\*900|example.invalid/);
});

test('DOCX 分开引用技术要求段落和规格表行，保留空单元格', async () => {
  const word = new Document({ sections: [{ children: [
    new Paragraph('PBT 材料复核要求'), new Table({ rows: [new TableRow({
      children: ['拉伸强度', '', '120 MPa'].map(text => new TableCell({ children: [new Paragraph(text)] })),
    })] }),
  ] }] });
  const doc = await extractOfficeText(await Packer.toBuffer(word), 'docx');
  assert.deepEqual(doc.rows, [{ paragraph: 1, text: 'PBT 材料复核要求' },
    { table: 1, row: 1, cells: ['拉伸强度', '', '120 MPa'] }]);
  assert.equal(doc.truncated, false);
  assert.equal(doc.readable, true);
});

test('Office 提取标记截断，拒绝伪造文档、DTD、过大的展开内容和旧版二进制表', async () => {
  const doc = xml => zipSync({ 'word/document.xml': strToU8(xml) });
  const body = '<w:p><w:r><w:t>试验材料</w:t></w:r></w:p>'.repeat(700);
  const long = await extractOfficeText(doc('<w:document><w:body>' + body + '</w:body></w:document>'), 'docx');
  assert.equal(long.truncated, true);
  assert.equal(long.rows.length, 500);
  await assert.rejects(extractOfficeText(doc('<!DOCTYPE foo><foo/>'), 'docx'), /Office/);
  await assert.rejects(extractOfficeText(doc('x'.repeat(4 * 1024 * 1024 + 1)), 'docx'), /Office/);
  await assert.rejects(extractOfficeText(doc('<root/>'), 'xlsx'), /Office/);
  await assert.rejects(extractOfficeText(Buffer.from('xls'), 'xls'), /仅支持/);
});
