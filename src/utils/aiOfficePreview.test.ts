// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readOfficePreview } from './aiOfficePreview';
const zip = (files: Record<string,string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name,text]) => [name,strToU8(text)])));
describe('offline Office content preview',() => {
  it('extracts Word paragraphs and tables without rendering arbitrary XML as HTML',() => {
    const data = zip({'word/document.xml':'<w:document xmlns:w="word"><w:body><w:p><w:r><w:t>分析结论</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>型号</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'});
    const result = readOfficePreview(data,'docx');
    expect(result[0].paragraphs).toEqual(['分析结论']); expect(result[1].rows).toEqual([['型号']]);
  });
  it('resolves workbook names, shared strings, sparse cells and cached numbers without evaluating formulas',() => {
    const data = zip({
      'xl/workbook.xml':'<workbook xmlns:r="rel"><sheets><sheet name="物性" r:id="r1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml':'<sst><si><t>型号</t></si></sst>',
      'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1"><f>DANGEROUS()</f><v>123</v></c></row></sheetData></worksheet>',
    });
    expect(readOfficePreview(data,'xlsx')).toEqual([{title:'物性',rows:[['型号','','123']]}]);
  });
  it('sorts slides numerically and rejects XML entities',() => {
    const data = zip({'ppt/slides/slide10.xml':'<slide><p><t>第十页</t></p></slide>','ppt/slides/slide2.xml':'<slide><p><t>第二页</t></p></slide>'});
    expect(readOfficePreview(data,'pptx')[0].paragraphs).toEqual(['第二页']);
    expect(() => readOfficePreview(zip({'word/document.xml':'<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><document>&x;</document>'}),'docx')).toThrow(/XML/);
  });
});
