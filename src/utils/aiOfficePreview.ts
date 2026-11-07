import { unzipSync, strFromU8 } from 'fflate';
export type OfficeSection = { title?: string; paragraphs?: string[]; rows?: string[][] };
const xml = (text: string) => {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('文档包含不安全 XML，不能预览');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('文档 XML 损坏');
  return doc;
};
const localName = (node: Element) => node.localName.split(':').pop();
const all = (node: Document | Element, name: string) => Array.from(node.getElementsByTagName('*')).filter(item => localName(item) === name);
const text = (node: Document | Element, name = 't') => all(node,name).map(item => item.textContent || '').join('');
export function readOfficePreview(data: Uint8Array, ext: string): OfficeSection[] {
  let total = 0;
  const files = unzipSync(data, { filter: file => {
    const wanted = ext === 'docx' ? file.name === 'word/document.xml'
      : ext === 'xlsx' ? /^xl\/(?:workbook\.xml|_rels\/workbook.xml.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(file.name)
      : /^ppt\/slides\/slide\d+\.xml$/.test(file.name);
    if (!wanted) return false;
    total += file.originalSize;
    if (file.originalSize > 4*1024*1024 || total > 16*1024*1024) throw new Error('文档展开内容过大，请下载原文件查看');
    return true;
  } });
  const get = (name: string) => files[name] ? xml(strFromU8(files[name])) : null;
  if (ext === 'docx') {
    const doc = get('word/document.xml');
    if (!doc) throw new Error('Word 文档缺少正文');
    const body = all(doc,'body')[0];
    return Array.from(body?.children || []).slice(0,1000).flatMap((node): OfficeSection[] => {
      if (localName(node) === 'p') return [{ paragraphs: [text(node)] }];
      if (localName(node) === 'tbl') return [{ rows: all(node,'tr').slice(0,500).map(row => Array.from(row.children).filter(cell => localName(cell) === 'tc').slice(0,30).map(cell => text(cell))) }];
      return [];
    });
  }
  if (ext === 'pptx') {
    return Object.keys(files).sort((a,b) => Number(a.match(/slide(\d+)/)?.[1])-Number(b.match(/slide(\d+)/)?.[1])).slice(0,30).map((name,index) => ({
      title: `第 ${index+1} 页`, paragraphs: all(get(name)!,'p').map(node => text(node)).filter(Boolean),
    }));
  }
  const strings = get('xl/sharedStrings.xml');
  const shared = strings ? all(strings,'si').map(node => text(node)) : [];
  const workbook = get('xl/workbook.xml');
  const rels = get('xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new Error('Excel 文档缺少工作簿信息');
  return all(workbook,'sheet').slice(0,20).map(sheet => {
    const rel = all(rels,'Relationship').find(item => item.getAttribute('Id') === sheet.getAttribute('r:id'));
    const target = rel?.getAttribute('Target') || '';
    const name = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//,'')}`;
    const page = get(name);
    if (!page) return { title: sheet.getAttribute('name') || '工作表', paragraphs: ['此工作表无法提取，请下载原件。'] };
    const rows = all(page,'row').slice(0,500).map(row => {
      const cells: string[] = [];
      for (const cell of all(row,'c')) {
        const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0] || '';
        const column = letters ? [...letters].reduce((sum,char) => sum*26+char.charCodeAt(0)-64,0)-1 : cells.length;
        if (column >= 30) continue;
        const value = all(cell,'v')[0]?.textContent || '';
        const type = cell.getAttribute('t');
        cells[column] = type === 's' ? shared[Number(value)] || '' : type === 'inlineStr' ? text(cell) : type === 'b' ? value === '1' ? '是' : '否' : value;
      }
      return Array.from({ length: Math.min(30,cells.length) },(_,index) => cells[index] || '');
    });
    return { title: sheet.getAttribute('name') || '工作表', rows };
  });
}
