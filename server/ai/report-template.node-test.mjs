import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeProductReport, REPORT_GUIDE } from './report-template.mjs';
import { encodeDocument } from './documents.mjs';
import { buildSystemPrompt } from './prompt.mjs';
import { reportFont } from './report-renderer.mjs';
import { inlineSpectrumReport } from './spectrum-report.mjs';
const report = {title:'样品产品分析报告',sampleName:'测试样品（非业务数据）',metadata:[{label:'批号',value:'待提供'}],summary:'现有资料不足以确认配方和合格性。',sections:[{kind:'ftir',description:'仅用于模板编码验证，不代表实际测试。',table:{columns:['证据','内容'],rows:[['谱图','未提供']]},findings:[{label:'限制',text:'需要实际读取图像后分析坐标轴和峰位。'}]},{kind:'dsc'}],sources:['测试夹具，不是内部记录']};
test('reference template omits empty slots and contains none of the old sample facts',()=>{
  const value=normalizeProductReport(JSON.stringify(report));
  assert.equal(value.sections.length,1);assert.equal(value.sections[0].title,'FT-IR 谱图对比与分析');
  assert.ok(value.limitations.some(item=>item.includes('不等同于')));
  assert.doesNotMatch(JSON.stringify(value),/西岱尔|18\.30|4115-202FV|INVENIO/);
});
test('template rejects unknown pictures, URLs, unsupported sections and malformed tables',()=>{
  for(const sections of [[{kind:'ftir',figureIds:['https://evil.test/picture.png']}],[{kind:'unknown',description:'x'}],[{kind:'ftir',table:{columns:['A'],rows:[['x','y']]}}],[{kind:'ftir',description:'x'},{kind:'ftir',description:'x'}]]){
    assert.throws(()=>normalizeProductReport(JSON.stringify({...report,sections})),/谱图|kind|列数|合并/);
  }
  assert.throws(()=>normalizeProductReport('not json'),/JSON/);
  assert.throws(()=>normalizeProductReport('{"sections":[]}'),/实际内容/);
});
test('only session-read image bytes may be embedded, with server-owned captions',()=>{
  const image={id:'real-id',title:'原始记录名',date:'2026-10-01',registeredType:'FTIR',mimeType:'image/png',data:Buffer.from('image')};
  const content=JSON.stringify({...report,sections:[{kind:'ftir',figureIds:['real-id']}]});
  assert.throws(()=>normalizeProductReport(content),/未在本轮成功读取/);
  assert.equal(normalizeProductReport(content,{images:new Map([['real-id',image]])}).sections[0].figures[0].title,'原始记录名');
});
test('composition tables retain per-sample bounds, unknowns and the original selection number in Word captions', async () => {
  const image = { id: 'chart', title: '示例 DSC', selectionNumber: 3, registeredType: 'DSC', mimeType: 'image/png',
    data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMwjFsLRwzIHAB8mgnhhdoqtQAAAABJRU5ErkJggg==','base64') };
  const context = { images: new Map([['chart',image]]) };
  const content = JSON.stringify({ title: '材料组成与含量分析报告', sections: [
    { kind: 'composition', table: { columns: ['样品','组分','含量 / wt%','依据','定性把握'],
      rows: [['A','组分一','30–32','示例','中'], ['B','组分二','不可单独定量','缺标定','低']] } },
    { kind: 'dsc', figureIds: ['chart'] },
  ] });
  const normalized = normalizeProductReport(content, context);
  assert.equal(normalized.sections[0].title,'候选组分与含量估算');
  assert.equal(normalized.sections[1].figures[0].selectionNumber,3);
  const { default: JSZip } = await import('jszip');
  const file = await encodeDocument({ format: 'docx', template: 'product-analysis', content }, context);
  const xml = await (await JSZip.loadAsync(file.data)).file('word/document.xml').async('string');
  for (const text of ['选图 3', '示例 DSC', '30–32', '不可单独定量']) assert.ok(xml.includes(text));
});
test('只有完整的行内组分表才补生成报告，保留不可定量项与缺图说明', () => {
  const images = new Map([['s2',{ id: 's2', selectionNumber: 2, mimeType: 'image/png', title: '模拟测试' }]]);
  const answer = ['**样品 B** 依据选图 2 的 DSC 可提出候选，但尚缺焓积分及独立定量依据。',
    '| 样品 | 候选组分 | 含量 / wt% | 证据 |', '| :--- | :--- | ---: | --- |', '| B | PA6 | 不可单独定量 | 选图 2 |',
    '建议补 FTIR 区分酰胺与酯类。'].join('\n');
  const file = inlineSpectrumReport(answer, images, 2);
  assert.equal(file.format, 'pdf');
  const parsed = normalizeProductReport(file.content, { images });
  assert.ok(parsed.summary.startsWith('样品 B'));
  assert.equal(parsed.sections[0].table.rows[0][2], '不可单独定量');
  assert.match(parsed.sections[1].description, /补 FTIR/);
  assert.equal(parsed.sections[2].figures[0].id, 's2');
  assert.match(parsed.limitations[0], /选图 1/);
  assert.match(parsed.sources[0], /选图 2/);
  for (const invalid of ['未能读图', answer.replace('候选组分','牌号'), answer.replace(' | PA6',''), answer + '\n|行未完成',
    answer + '\n![图](https://example.test/x)', answer.replace('含量 / wt%', '指标')]) {
    assert.equal(inlineSpectrumReport(invalid, images, 2), undefined);
  }
  assert.equal(inlineSpectrumReport(answer, new Map(), 2), undefined);
});

test('real PDF/Word encoders accept the built-in template and reject mismatched formats',async()=>{
  const image={id:'test-png',title:'编码验证图（非谱图）',date:'',registeredType:'未核验',mimeType:'image/png',data:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMwjFsLRwzIHAB8mgnhhdoqtQAAAABJRU5ErkJggg==','base64')};
  const context={images:new Map([['test-png',image]])};
  const content=JSON.stringify({...report,sections:[{...report.sections[0],figureIds:['test-png']}]});
  if(reportFont()) { const pdf=await encodeDocument({format:'pdf',template:'product-analysis',content},context);assert.equal(pdf.data.subarray(0,5).toString(),'%PDF-'); }
  else await assert.rejects(encodeDocument({format:'pdf',template:'product-analysis',content},context),/中文字体/);
  const word=await encodeDocument({format:'docx',template:'product-analysis',content},context);assert.equal(word.data.subarray(0,2).toString(),'PK');
  const { default: JSZip } = await import('jszip');
  const archive = await JSZip.loadAsync(word.data);
  const xml = await archive.file('word/document.xml').async('string');
  const cells = [...xml.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map(match => match[1]);
  assert.equal(cells.length,8);
  for (const cell of cells) {
    assert.match(cell, /<w:vAlign w:val="center"\s*\/>/);
    assert.match(cell, /<w:jc w:val="center"\s*\/>/);
  }
  await assert.rejects(encodeDocument({format:'xlsx',template:'product-analysis',content}),/仅支持/);
  await assert.rejects(encodeDocument({format:'pdf',template:'fake',content}),/仅支持/);
});
test('model knows the template and cannot import the reference reports unsupported scientific claims',()=>{
  const prompt=buildSystemPrompt();assert.ok(prompt.includes(REPORT_GUIDE));
  for(const text of ['燃烧照片/现场观察不能确认UL94','FTIR基体相似不能确认','气氛/温度/时间','质量分数修正','不固定十页'])assert.ok(prompt.includes(text));
});
