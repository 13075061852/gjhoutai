// Some vision providers return the report inline without calling the file tool.
// Accept only a complete, simple Markdown composition table in the final answer.
// Never turn progress text, code, an image error or a partial table into a report.
const plain = line => line.trim().replace(/^(?:#{1,6}\s+|>\s*)/, '').replaceAll('**', '').replaceAll('__', '').replaceAll('\x60', '');
const cells = line => line.replace(/^\||\|$/g, '').split('|').map(plain);

export function inlineSpectrumReport(text, images, selectedCount) {
  if (!images?.size || !text || text.length > 20000 || /[\x60]{3}|\\\||!\[|https?:\/\/|<\/?[a-z][^>]*>/i.test(text)) return;
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const header = lines.findIndex((line, i) => line.includes('|') && /成分|组分|候选物|物相/.test(line)
    && /含量|质量分数|占比|wt\s*[%％]/i.test(line) && lines[i+1]?.includes('|'));
  if (header < 0) return;
  const columns = cells(lines[header]), separators = cells(lines[header+1]);
  if (columns.length < 3 || columns.length > 6 || columns.some(c => !c || c.length > 100) ||
      separators.length !== columns.length || !separators.every(s => /^:?-{2,}:?$/.test(s))) return;
  const rows = [];
  let end = header + 2;
  while (lines[end]?.includes('|')) {
    const row = cells(lines[end++]);
    if (row.length !== columns.length || row.some(cell => cell.length > 3000) || !row[0] || rows.length >= 300) return;
    rows.push(row);
  }
  const summary = lines.slice(0,header).map(plain).join('\n');
  const findings = lines.slice(end).map(plain).join('\n');
  if (!rows.length || summary.length > 5000 || findings.length > 5000 || (summary + findings).includes('|') ||
      !/选图\s*\d|FT.?IR|TGA|DSC|红外|热重|熔融|失重|峰组/i.test(text) || (summary + findings).length < 24) return;
  const originals = [...images.values()];
  const missing = Array.from({ length: selectedCount }, (_,i) => i+1).filter(n => !originals.some(o => o.selectionNumber === n));
  const title = '材料组成与含量分析报告';
  const report = {
    title, summary,
    sections: [
      { kind: 'composition', table: { columns, rows } },
      ...(findings ? [{ kind: 'synthesis', description: findings }] : []),
      { kind: 'spectra', figureIds: originals.map(o => o.id) },
    ],
    sources: originals.map(o => '选图 ' + o.selectionNumber + '　' + String(o.title || '').slice(0,300) + '（' + o.id + '）'),
    limitations: missing.length ? ['选图 ' + missing.join('、') + ' 未成功读取，不作为图像证据。'] : [],
  };
  return { name: title, format: 'pdf', template: 'product-analysis', content: JSON.stringify(report) };
}
