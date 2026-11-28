import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createOutputStore, outputFileTools } from './files.mjs';
import { encodeDocument } from './documents.mjs';

test('generated files persist across store instances, keep UTF-8 names and isolate accounts', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(),'gjh-output-'));
  try {
    const store = createOutputStore(dir);
    const file = await store.save('u1',{ name:'../../材料报告.docx',format:'md',content:'# 材料分析\n实测值，不编造数据。' });
    assert.equal(file.name,'材料报告.md');
    const restored = await createOutputStore(dir).read('u1',file.id);
    assert.equal(restored.data.toString(),'# 材料分析\n实测值，不编造数据。');
    assert.equal(await store.read('u2',file.id),null);
    assert.equal(await store.read('u1','../anything'),null);
    await assert.rejects(store.save('../u2',{ name:'a',format:'txt',content:'data' }),/账号/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test('document encoders produce real Office/PDF files and reject invalid schemas', async () => {
  for (const [format,content] of [
    ['docx','# 分析报告\n结论：需复测'],
    ['xlsx',JSON.stringify({sheets:[{name:'数据',rows:[['型号','数值'],['320G6',23.5]]}]})],
    ['pptx',JSON.stringify({slides:[{title:'分析',body:['结论','依据']}]})],
  ]) {
    const { data } = await encodeDocument({ format,content });
    assert.equal(data.subarray(0,2).toString(),'PK');
    assert.ok(data.length > 1000);
    if (format === 'xlsx') {
      const { default: ExcelJS } = await import('exceljs');
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(data);
      book.getWorksheet('数据').eachRow(row => row.eachCell(cell => {
        assert.equal(cell.alignment.horizontal,'center');
        assert.equal(cell.alignment.vertical,'middle');
      }));
    }
  }
  const html = await encodeDocument({format:'html',content:'<!doctype html><html><head></head><body><table><tr><td>320</td></tr></table></body></html>'});
  assert.match(html.data.toString(), /text-align:center!important;vertical-align:middle!important.*<\/head>/);
  const csv = await encodeDocument({ format:'csv',content:'型号,数值\n=HYPERLINK("x"),-1.25\n"@SUM(1)",3' });
  assert.match(csv.data.toString(), /'=HYPERLINK/);
  assert.match(csv.data.toString(), /"'@SUM\(1\)"/);
  assert.match(csv.data.toString(), /,-1\.25/);
  const pdf = await encodeDocument({ format:'pdf',content:'# Report\nValid PDF output.' });
  assert.equal(pdf.data.subarray(0,5).toString(),'%PDF-');
  await assert.rejects(encodeDocument({format:'json',content:'oops'}),/JSON/);
  await assert.rejects(encodeDocument({format:'xlsx',content:'{"sheets":[{"rows":[[{"formula":"BAD"}]]}]}'}),/单元格/);
  await assert.rejects(encodeDocument({format:'pptx',content:'{"slides":[]}'}),/slides/);
  await assert.rejects(encodeDocument({format:'txt',content:' '}),/为空/);
  await assert.rejects(encodeDocument({format:'exe',content:'bad'}),/格式/);
});
test('output tool requires a real authenticated context and caps files per run', async () => {
  const tool = outputFileTools()[0];
  assert.equal((await tool.execute('call',{name:'a',format:'txt',content:'secret'})).isError,true);
  const limited = outputFileTools({ user:{id:'u1'},generatedFiles:8 })[0];
  assert.equal((await limited.execute('call',{name:'a',format:'txt',content:'secret'})).isError,true);
});
