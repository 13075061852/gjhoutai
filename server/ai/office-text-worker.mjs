import { parentPort, workerData } from 'node:worker_threads';
import { unzipSync } from 'fflate';
import { SaxesParser } from 'saxes';

const { bytes, ext, maxChars } = workerData;
const MiB = 1024 * 1024;
const fail = () => { throw new Error('invalid office data'); };
const enabled = value => /^(?:1|true|on)$/i.test(value);
const decoder = new TextDecoder('utf-8', { fatal: true });

// Read only the XML parts needed for ordinary text. No macros, images, inline
// objects, comments, external relationships, formula expressions or network IO.
function openParts() {
  const wanted = ext === 'docx' ? /^word\/document\.xml$/
    : /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/;
  let total = 0;
  const sizes = new Map();
  const parts = unzipSync(bytes, { filter(file) {
    if (!wanted.test(file.name)) return false;
    total += file.originalSize;
    if (sizes.has(file.name) || sizes.size >= 128 || file.originalSize > 4 * MiB || total > 16 * MiB) fail();
    sizes.set(file.name, file.originalSize);
    return true;
  } });
  return (name, { open, close, text }) => {
    if (!parts[name] || parts[name].byteLength !== sizes.get(name)) fail();
    const parser = new SaxesParser();
    let depth = 0;
    parser.on('doctype', fail);
    parser.on('opentag', tag => {
      if (++depth > 128) fail();
      open?.(tag.name.split(':').pop(), tag.attributes);
    });
    parser.on('closetag', tag => {
      depth--;
      close?.(tag.name.split(':').pop());
    });
    if (text) { parser.on('text', text); parser.on('cdata', text); }
    parser.write(decoder.decode(parts[name])).close();
  };
}

const rows = [];
let remaining = maxChars;
let truncated = false;
const append = row => {
  const cost = JSON.stringify(row).length + 1;
  if (rows.length >= 500 || cost > remaining) { truncated = true; remaining = 0; return; }
  rows.push(row);
  remaining -= cost;
};

function word(parse) {
  let body = false, inText = false, paragraph = '', hidden = false, number = 0;
  let table = 0, line = 0, cells = null, cell = null, skip = 0;
  parse('word/document.xml', {
    open(tag, attrs) {
      if (skip || ['del', 'moveFrom', 'drawing', 'object', 'pict'].includes(tag)) { skip++; return; }
      if (tag === 'body') body = true;
      if (!body) return;
      if (tag === 'tbl') { table++; line = 0; }
      if (tag === 'tr') { cells = []; line++; }
      if (tag === 'tc') cell = [];
      if (tag === 'p') { paragraph = ''; number++; }
      if (tag === 'r') hidden = false;
      if (tag === 'vanish') hidden = attrs['w:val'] === undefined || enabled(attrs['w:val']);
      if (tag === 't') inText = true;
      if (tag === 'tab' || tag === 'br') paragraph += ' ';
    },
    text(text) { if (!skip && body && inText && !hidden) paragraph += text; },
    close(tag) {
      if (skip) { skip--; return; }
      if (tag === 'body') body = false;
      if (tag === 't') inText = false;
      if (tag === 'p' && paragraph.trim()) {
        if (cell) cell.push(paragraph.trim());
        else append({ paragraph: number, text: paragraph.trim() });
      }
      if (tag === 'tc' && cells) { cells.push(cell?.join(' ') || ''); cell = null; }
      if (tag === 'tr' && cells) {
        if (cells.some(Boolean)) append({ table, row: line, cells });
        cells = null;
      }
    },
  });
  return { rows, truncated, note: '仅提取 Word 正文段落和表格行。段落序号含表格段落。未核对页码、图像、合并单元格或版式。' };
}

function excel(parse) {
  const sheets = [], links = new Map(), shared = [];
  let hiddenData = false, formulaCount = 0, withoutCache = 0;
  parse('xl/workbook.xml', { open(tag, a) {
    if (tag !== 'sheet') return;
    if (a.state && a.state !== 'visible') { hiddenData = true; return; }
    sheets.push({ name: a.name, id: a['r:id'] });
  } });
  parse('xl/_rels/workbook.xml.rels', { open(tag, a) {
    if (tag !== 'Relationship' || a.TargetMode === 'External') return;
    const path = (a.Target || '').replace(/^\/?xl\//, '');
    if (/^worksheets\/sheet\d+\.xml$/.test(path)) links.set(a.Id, 'xl/' + path);
  } });
  if (sheets.length > 20) truncated = true;
  let stringsRead = false;
  const readString = index => {
    if (!stringsRead) {
      let entry = '', capture = false;
      parse('xl/sharedStrings.xml', {
        open(tag) { if (tag === 'si') entry = ''; if (tag === 't') capture = true; },
        text(text) { if (capture) entry += text; },
        close(tag) { if (tag === 't') capture = false; if (tag === 'si') shared.push(entry); },
      });
      stringsRead = true;
    }
    if (!/^\d+$/.test(index) || shared[index] == null) fail();
    return shared[index];
  };
  for (const sheet of sheets.slice(0, 20)) {
    if (!remaining) { truncated = true; break; }
    const path = links.get(sheet.id);
    if (!path) { truncated = true; continue; }
    let hiddenRow = false, cells = null, cell = null, capture = false;
    const hiddenColumns = new Set();
    parse(path, {
      open(tag, a) {
        if (tag === 'col' && enabled(a.hidden)) {
          const first = Number(a.min), last = Number(a.max);
          if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > 16384 || first > last) fail();
          for (let n = first; n <= last; n++) hiddenColumns.add(n);
          hiddenData = true;
        }
        if (tag === 'row') { hiddenRow = enabled(a.hidden); hiddenData ||= hiddenRow; cells = []; }
        if (tag === 'c' && !hiddenRow && cells) {
          const match = /^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(a.r || '');
          if (!match) { truncated = true; return; }
          const column = [...match[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
          if (!hiddenColumns.has(column)) cell = { ref: a.r, value: '', type: a.t, formula: false };
        }
        if (cell && tag === 'f') cell.formula = true;
        if (cell && (tag === 'v' || (tag === 't' && cell.type === 'inlineStr'))) capture = true;
      },
      text(text) { if (cell && capture) cell.value += text; },
      close(tag) {
        if (tag === 'v' || tag === 't') capture = false;
        if (tag === 'c' && cell) {
          const { ref, type, value, formula } = cell;
          if (formula) { formulaCount++; if (!value) withoutCache++; }
          if (type === 'e') { truncated = true; }
          else if (value.trim() && remaining) {
            const data = type === 's' ? readString(value) : value;
            if (cells.length < 64 && data.length <= 2000) cells.push([ref, data, ...(formula ? ['缓存值'] : [])]);
            else truncated = true;
          }
          cell = null;
        }
        if (tag === 'row' && cells) {
          if (cells.length) append({ sheet: sheet.name, cells });
          cells = null;
        }
      },
    });
  }
  return {
    visibleSheets: sheets.length, rows, truncated: truncated || withoutCache > 0, hiddenData, formulaCount, withoutCache,
    note: '按表名和单元格地址引用。单元格为原始存储值，格式化百分比、日期、单位等需核实。公式只取缓存值，不重算。跳过隐藏表、行、列、图片和错误值。',
  };
}

try {
  const parse = openParts();
  const result = ext === 'xlsx' ? excel(parse) : word(parse);
  parentPort.postMessage({ ...result, readable: rows.length > 0 });
} catch {
  parentPort.postMessage({ error: '无法提取 Office 正文，请检查文档大小、格式或加密状态。' });
}
