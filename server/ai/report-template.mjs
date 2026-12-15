/** Built-in reference structure, not a copy of the customer's sample or scientific claims. */
export const PRODUCT_REPORT_TEMPLATE = 'product-analysis';
export const REPORT_SECTIONS = {
  composition: '候选组分与含量估算', spectra: '所选图谱与原始记录',
  appearance: '样品信息与外观检查', burning: '燃烧试验现场观察', ash: '灼烧残渣与灰分测定',
  ftir: 'FT-IR 谱图对比与分析', tga: 'TGA 热失重分析', dsc: 'DSC 热分析',
  properties: '物性指标与对比', synthesis: '材料体系综合研判', equipment: '测试方法与设备',
};
export const REPORT_GUIDE = `内置 product-analysis 产品分析报告参考模板（蓝白技术报告）：
仅在用户要求产品/材料/样品/竞品分析报告时使用，不强加到普通聊天或数据导出。
create_output_file 传 template="product-analysis"、format="pdf"（用户要求 Word 则 docx），content 为 JSON：
{"title":"实际样品产品分析报告","sampleName":"实际样品名称","metadata":[{"label":"批号","value":"实际批号"}],"summary":"结论摘要（区分实测与推断）","sections":[{"kind":"ftir","description":"测试范围、条件和来源","figureIds":["本轮read_spectrum_image成功返回的id"],"table":{"columns":["指标 / 单位","实测结果","依据"],"rows":[["实际指标","实际值","记录编号"]]},"findings":[{"label":"观察事实","text":"可见证据"},{"label":"分析与限制","text":"有边界的解释"}]}],"limitations":["数据缺口与补测建议"],"sources":["真实记录编号/表名/日期"]}
可用章节 kind 包括 composition / appearance / burning / ash / ftir / tga / dsc / properties / synthesis / equipment。成分报告用 composition 表分样列候选组分、原样含量或界限（wt%）、依据与假设、定性把握。不可定量时列明原因。同一 kind 合为一节。仅保留有事实、表格或已读图片支持的章节，缺项放入 limitations，不编造试验。样品少、内容短时紧凑排版，不固定十页、不单独空封面、不硬凑目录。
metadata 仅填写已知的客户、样品、型号、批号、对比样、测试日期、测试条件、编制单位等，不沿用参考样品信息；生成日期由服务端给出，不冒充检测日期。summary 非必填，无可靠结论则说明证据不足。
图表的 figureIds 只能用本轮已成功读取的谱图 id（含本轮已选且 imageProvided=true 的记录），不能传URL、路径、base64或临时截图。图名和日期由真实记录提供；登记类型不等于图像核验。没有真实图就只做表格/文字，不画示意谱图冒充实测。
科学边界：燃烧照片/现场观察不能确认UL94等级；FTIR基体相似不能确认同一阻燃剂或配方；灰分和TGA残余需注明气氛/温度/时间，不能无证据把差异归为残炭或气氛切换；结晶度必须明确焓值、理论焓来源、质量分数修正和计算口径。外观不能证明力学/电气性能或合格性，无标准及完整测试不得给认证结论。未知设备/参数/助剂不填。`;
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const string = (value, max = 3000) => {
  if (typeof value !== 'string' || value.length > max) fail('报告文字字段类型不正确或过长');
  return value.trim();
};
const strings = (value, count = 30, max = 3000) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > count) fail('报告列表格式无效或条目过多');
  return value.map(item => string(item,max)).filter(Boolean);
};
export function normalizeProductReport(content, { images = new Map() } = {}) {
  let value;
  try { value = JSON.parse(content); } catch { fail('product-analysis 模板内容必须是合法 JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('报告必须是 JSON 对象');
  const metadata = value.metadata ?? [];
  if (!Array.isArray(metadata) || metadata.length > 16) fail('报告 metadata 最多16项');
  const report = {
    template: PRODUCT_REPORT_TEMPLATE,
    title: value.title === undefined ? '产品分析报告' : string(value.title,100),
    sampleName: value.sampleName === undefined ? '' : string(value.sampleName,160),
    metadata: metadata.map(item => { if (!item || typeof item !== 'object') fail('样品信息格式无效'); return { label: string(item.label,40), value: string(item.value,500) }; }).filter(item => item.label && item.value),
    summary: value.summary === undefined ? '' : string(value.summary,5000),
    sections: [], limitations: strings(value.limitations), sources: strings(value.sources,40,600),
    generatedDate: new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date()),
  };
  if (!report.title) fail('报告标题不能为空');
  if (!Array.isArray(value.sections) || value.sections.length > 12) fail('报告 sections 必须为数组，最多12节');
  let rowCount = 0;
  const kinds = new Set();
  for (const source of value.sections) {
    if (!source || !Object.hasOwn(REPORT_SECTIONS,source.kind)) fail('报告章节 kind 不支持');
    if (kinds.has(source.kind)) fail('同类报告章节应合并，不要重复');
    kinds.add(source.kind);
    const findings = source.findings ?? [];
    if (!Array.isArray(findings) || findings.length > 30) fail('每节 findings 最多30项');
    const section = {
      kind: source.kind, title: source.title === undefined ? REPORT_SECTIONS[source.kind] : string(source.title,100),
      description: source.description === undefined ? '' : string(source.description,5000),
      findings: findings.map(item => { if (!item || typeof item !== 'object') fail('分析要点格式无效'); return { label: item.label === undefined ? '' : string(item.label,60), text: string(item.text,5000) }; }).filter(item => item.text),
      figures: [], table: null,
    };
    for (const id of strings(source.figureIds,3,160)) {
      const image = images.get(id);
      if (!image) fail(`谱图 ${id} 未在本轮成功读取；不能插入未知图片`);
      if (!['image/png','image/jpeg'].includes(image.mimeType)) {
        report.limitations.push(`${image.title} 的图片格式暂不支持嵌入，请在会话图谱预览查看原图。`);
        continue;
      }
      section.figures.push(image);
    }
    if (source.table !== undefined) {
      const table = source.table;
      if (!table || !Array.isArray(table.columns) || table.columns.length < 1 || table.columns.length > 6 || !Array.isArray(table.rows) || table.rows.length > 300 || (rowCount += table.rows.length) > 1000) fail('表格需要1–6列，每节最多300行，报告合计最多1000行');
      const columns = table.columns.map(label => string(label,100));
      const rows = table.rows.map(row => {
        if (!Array.isArray(row) || row.length !== columns.length) fail('表格行与列数必须一致');
        return row.map(cell => cell === null ? '未提供' : typeof cell === 'number' && Number.isFinite(cell) ? String(cell) : string(cell,3000));
      });
      if (rows.length) section.table = { columns, rows };
    }
    // Empty template slots are omitted, never printed as fake tests or empty pages.
    if (section.description || section.findings.length || section.figures.length || section.table) report.sections.push(section);
  }
  if (!report.sections.length && !report.summary) fail('没有可写入报告的实际内容');
  report.limitations = [...new Set([...report.limitations,'本报告基于所列记录与已提供资料编制，分析推断不等同于标准检测、阻燃认证或配方确认；未提供的数据与条件不作推定。'])];
  return report;
}
