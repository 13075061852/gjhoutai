import { dscFraction, tgaBalance } from './spectrum-calculations.mjs';

/** Read-only analysis of the same raw worksheets shown on the property page. */
const text = value => String(value ?? '').trim();
const exact = value => text(value).normalize('NFKC').toUpperCase();
const round = value => Number(value.toPrecision(8));
const cleanRows = rows => Array.isArray(rows) ? rows.filter(row => row && typeof row === 'object' && !Array.isArray(row)) : [];
const identity = row => ({ model: text(row.型号) || text(row.牌号), batch: text(row.批次) || text(row.批号) });
const numeric = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function sampleStats(values) {
  const xs = values.map(numeric).filter(v => v !== null);
  if (!xs.length) return { n: 0, excluded: values.length };
  const avg = xs.reduce((s, x) => s + x / xs.length, 0);
  const sd = xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - avg) ** 2, 0) / (xs.length - 1)) : null;
  const min = xs.reduce((a, x) => Math.min(a, x)), max = xs.reduce((a, x) => Math.max(a, x));
  if (![avg, min, max, max - min, sd ?? 0].every(Number.isFinite)) throw new Error('数值超出可计算范围');
  // Keep mean precision at specification boundaries. Rounding for display must
  // not move a measurement to the other side of a strict customer limit.
  return { n: xs.length, excluded: values.length - xs.length, mean: Number(avg.toPrecision(15)), min, max, spread: round(max - min), sampleSD: sd === null ? null : round(sd) };
}

export function ashReview(rows) {
  const tests = cleanRows(rows).map((r, index) => {
    const tare = numeric(r.cupWeight ?? r.cup), sample = numeric(r.materialWeight ?? r.material), gross = numeric(r.residueWeight ?? r.remainingWeight);
    const raw = { position: index + 1, cupWeight: tare, materialWeight: sample, residueWeight: gross, recorded: text(r.content ?? r.ashContent) };
    if ([tare, sample, gross].includes(null)) return { ...raw, issue: '缺有效称量值，未复算' };
    if (sample <= 0 || tare < 0 || gross < tare) return { ...raw, issue: '称量顺序或试样质量异常，未计入均值' };
    const pct = (gross - tare) / sample * 100;
    if (!Number.isFinite(pct) || pct > 100 + 1e-8) return { ...raw, issue: '残重超过试样质量，核对称量及灼烧反应，未计入均值' };
    const recorded = numeric(raw.recorded.replace(/[%％]$/, ''));
    return { ...raw, ashPercent: round(pct), ...(recorded !== null ? { differenceInPoints: round(pct - recorded) } : {}) };
  });
  return {
    formula: '灰分(%) = (灼烧后含坩埚总重 − 空坩埚重) / 试样净重 × 100，三项质量使用同一单位',
    counts: { total: tests.length, invalid: tests.filter(t => t.issue).length },
    statsPercent: sampleStats(tests.map(t => t.ashPercent)), tests,
    limitation: '仅复核称量与离散度。未确认灼烧方法、温度、恒重和组分时，灰分不能直接当作玻纤含量。',
  };
}

export function materialCalculation(params) {
  const { operation, values } = params;
  if (operation === 'tga_balance') return tgaBalance(params);
  if (operation === 'dsc_fraction') return dscFraction(params);
  if (operation === 'formulation') {
    const { basis, batchKg, components } = params;
    if (!['parts', 'wt%'].includes(basis) || !Array.isArray(components) || components.length < 2 || components.length > 30 ||
      (batchKg != null && (!Number.isFinite(batchKg) || batchKg <= 0))) {
      throw new Error('需注明统一的重量份或质量百分数口径、2–30 个组分。如指定总投料量，需为正数，单位 kg。');
    }
    const names = new Set();
    let total = 0;
    for (const c of components) {
      const label = text(c?.name);
      if (!label || names.has(exact(label)) || !Number.isFinite(c.amount) || c.amount < 0 ||
          (c.activeFraction != null && (!Number.isFinite(c.activeFraction) || c.activeFraction < 0 || c.activeFraction > 1))) {
        throw new Error('请核对组分名是否重复、用量是否非负、有效成分质量分数是否在 0 到 1 之间。');
      }
      names.add(exact(label));
      total += c.amount;
    }
    if (total <= 0 || !Number.isFinite(total)) throw new Error('总重量份必须为有限正数。');
    if (basis === 'wt%' && Math.abs(total - 100) > 1e-6) {
      return { basis, total: round(total), differenceTo100: round(100 - total), balanced: false,
        issue: '质量百分数合计不为 100%，请核对缺项或重复。没有自动补足、归一化或推算投料。' };
    }
    return {
      basis, total: round(total), balanced: true, batchKg: batchKg ?? null,
      formula: '质量分数 = 该组分用量 / 总用量。组分投料 = 总投料 × 质量分数。有效成分按另行提供的含量折算。',
      limitation: '仅复算用户给出的配比。投料量未计损耗、含水率和加工挥发，不代表成品组成或配方适用性。',
      components: components.map(c => {
        const share = c.amount / total;
        return { name: text(c.name), amount: c.amount, wtPercent: round(100 * share),
          ...(batchKg != null ? { massKg: round(batchKg * share) } : {}),
          ...(c.activeFraction != null ? { activeWtPercentOfBatch: round(100 * share * c.activeFraction),
            ...(batchKg != null ? { activeMassKg: round(batchKg * share * c.activeFraction) } : {}) } : {}) };
      }),
    };
  }
  if (operation === 'statistics') {
    if (!Array.isArray(values) || !values.length || values.length > 300 || values.some(x => !Number.isFinite(x))) throw new Error('请提供 1 到 300 个同条件的实测数值');
    return { ...sampleStats(values), formula: '算术平均值，极差为最大减最小，样本标准差分母 n−1，单值不计算标准差' };
  }
  if (operation === 'ash') {
    if (!Array.isArray(params.weighings) || !params.weighings.length || params.weighings.length > 100 ||
        cleanRows(params.weighings).length !== params.weighings.length) throw new Error('请提供各坩埚的三项称量值');
    return ashReview(params.weighings);
  }
  if (operation === 'crystallinity') {
    const { melting, coldCrystallization, reference, polymerFraction, referenceSource } = params;
    if (![melting, coldCrystallization, reference, polymerFraction].every(Number.isFinite)
      || melting < 0 || coldCrystallization < 0 || reference <= 0 || polymerFraction <= 0 || polymerFraction > 1
      || !text(referenceSource)) throw new Error('需同次升温的熔融焓和冷结晶焓绝对值、完全结晶参考焓及来源、目标聚合物质量分数 (0,1]。不得默认无冷结晶或无填料。');
    const xc = (melting - coldCrystallization) / (reference * polymerFraction) * 100;
    if (!Number.isFinite(xc) || xc < 0 || xc > 100 + 1e-8) throw new Error('结果超出 0–100%，请核对基线、热史、归一化质量、积分和参考焓');
    return { percent: round(xc), formula: '(ΔHm − |ΔHcc|) / (w × ΔHm⁰) × 100%', referenceSource, basis: '实测焓按复合材料总质量计，参考焓按目标纯聚合物质量计，单位均为 J/g。需独立确认参考值和物相归属。' };
  }
  if (operation === 'color') {
    const { targetLab, sampleLab } = params;
    if (![targetLab, sampleLab].every(lab => Array.isArray(lab) && lab.length === 3 && lab.every(Number.isFinite) && lab[0] >= 0 && lab[0] <= 100)) throw new Error('需同一测量条件下的两组 L*、a*、b*，L* 为 0 到 100');
    const d = sampleLab.map((v, i) => v - targetLab[i]);
    if (!Number.isFinite(Math.hypot(...d))) throw new Error('色差数值超出范围');
    return { deltaL: round(d[0]), deltaA: round(d[1]), deltaB: round(d[2]), deltaE76: round(Math.hypot(...d)),
      formula: '试样减标样，ΔE*ab = √(ΔL*² + Δa*² + Δb*²)', limitation: 'CIELAB 1976，不能作为 ΔE00。核对光源、观察者、测量几何、底色和试片厚度。无客户公差不判合格。' };
  }
  throw new Error('未知的材料计算');
}

export function propertySources(data) {
  const raw = data?.sheets?.raw;
  const sheets = Object.entries(raw || {}).filter(([, rows]) => Array.isArray(rows));
  if (sheets.length) return sheets.map(([sheet, rows]) => ({ sheet, rows: cleanRows(rows) }));
  const merged = Object.entries(data?.sheets?.merged || {});
  if (merged.length) return merged.map(([sheet, rows]) => ({ sheet, rows: cleanRows(Array.isArray(rows) ? rows : Object.values(rows ?? {})) }));
  return [{ sheet: '当前视图', rows: cleanRows(data?.currentView?.processedData) }];
}

const isMetric = key => /熔指|流动速率|拉伸|断裂|弯曲|冲击|灰[分份]|密度|收缩|模量|硬度|水分|含水率|热变形|维卡|MFR|MVR|漏电起痕|CTI|灼热丝|阻燃|燃烧|^T[12][[(]|耐热|软化点|电阻|介电|吸水|透光率|雾度|黄变|色差|伸长率/i.test(key);
const isCondition = key => /测试温度|试验温度|熔指温度|^温度|负荷|载荷|砝码|试验方法|测试方法|测试标准|试验标准|缺口类型|试样厚度|调湿|含水状态|测试速度|试验速度|预处理/.test(key);
const shortValue = value => Array.isArray(value) ? value.slice(0, 16).map(v => typeof v === 'number' ? v : text(v).slice(0, 80)) : typeof value === 'number' ? value : text(value).slice(0, 128);
const normMetric = key => text(key).normalize('NFKC').replace(/\s+/g, '').replaceAll('灰份','灰分').toLowerCase();

// The UI combines legacy impact headings under one selection. Preserve the original
// heading and unit here, and never compare an MPa column as if it were kJ/m².
const fieldIdentity = key => normMetric(key).replace(/^冲击强度\[mpa\]$/, '冲击强度[kj/m2]');
const unitIdentity = value => text(value).normalize('NFKC').replace(/\s+/g, '')
  .replace(/^Mpa$/, 'MPa').replace(/^[kK]J\/[mM]2$/, 'kJ/m2');
const metricUnit = key => unitIdentity(key).match(/[\[(]([^\]()]+)[\])]$/)?.[1] || '';
const meltMetric = key => /熔指|流动速率|MFR|MVR/i.test(key);
const meltComparable = row => Object.keys(row.conditions).some(k => /温度/.test(k))
  && Object.keys(row.conditions).some(k => /载荷|负荷|砝码/.test(k));

// Accepted forms are deliberately narrow. A textual condition, two partly
// specified ranges or an unlabelled number cannot establish a test limit.
export function numericRangeCheck(value, input) {
  if (!Number.isFinite(value)) return null;
  const range = text(input).normalize('NFKC').replace(/\s+/g, '').replace(/[−]/g, '-');
  const bound = range.match(/^(>=|<=|≥|≤|>|<|=)([+-]?\d+(?:\.\d+)?)$/);
  if (bound) {
    const n = numeric(bound[2]);
    if (n === null) return null;
    if (bound[1] === '>') return value > n;
    if (bound[1] === '<') return value < n;
    if (bound[1] === '=') return value === n;
    return ['>=', '≥'].includes(bound[1]) ? value >= n : value <= n;
  }
  const interval = range.match(/^([+-]?\d+(?:\.\d+)?)([-~—–至到±])([+-]?\d+(?:\.\d+)?)$/);
  if (!interval) return null;
  const a = numeric(interval[1]), b = numeric(interval[3]);
  if (a === null || b === null) return null;
  const [low, high] = interval[2] === '±' ? [a - b, a + b] : [a, b];
  if (low > high || !Number.isFinite(low) || !Number.isFinite(high)) return null;
  return value >= low - Number.EPSILON * Math.abs(low) && value <= high + Number.EPSILON * Math.abs(high);
}

function screenRanges(records, stats, ranges) {
  const checks = [];
  for (const [metric, samples] of stats) {
    const limits = ranges.filter(r => normMetric(r.metricKey) === normMetric(metric));
    if (!limits.length) continue;
    for (const sample of samples) {
      const row = records[sample.record - 1];
      const matched = limits.filter(limit => exact(limit.model) === exact(row.model));
      if (!matched.length) continue;
      const ref = matched[0];
      const check = { record: sample.record, metric, mean: sample.mean, range: ref.range, unit: ref.unit };
      const unit = unitIdentity(metricUnit(metric));
      const inside = numericRangeCheck(sample.mean, ref.range);
      if (matched.length !== 1) checks.push({ ...check, review: '匹配多个范围，核对版本' });
      else if (!unit || !ref.unit || unitIdentity(ref.unit) !== unit) checks.push({ ...check, review: '原表与范围的单位缺失或不一致' });
      else if (sample.excluded || inside === null) checks.push({ ...check, review: '读数缺失或范围格式未识别' });
      else if (meltMetric(metric) && !meltComparable(row)) checks.push({ ...check, review: '需补充流动试验温度与负荷' });
      else {
        const extremes = [sample.min, sample.max].map(v => numericRangeCheck(v, ref.range));
        checks.push({ ...check, meanInRange: inside, individualOutside: extremes.includes(false) });
      }
    }
  }
  return checks;
}

/** Row positions are zero-based in the browser's non-empty record array, never Excel line numbers. */
export function analyzeProperties(data, params = {}, ranges = []) {
  const sheets = propertySources(data);
  const source = data?.sheets?.raw && Object.values(data.sheets.raw).some(Array.isArray) ? 'sheets.raw'
    : Object.keys(data?.sheets?.merged || {}).length ? 'sheets.merged' : 'currentView.processedData';
  const rows = [];
  let matched = 0;
  if (params.items) {
    const lookup = new Map(sheets.map(s => [s.sheet, s.rows]));
    if (source !== 'sheets.raw') throw new Error('原始分表已变更，请刷新物性分析后重新选择。');
    for (const ref of params.items) {
      const row = lookup.get(ref.sheet)?.[ref.index];
      if (!row || identity(row).model !== ref.model || identity(row).batch !== ref.batch) throw new Error('所选物性记录与当前工作表不一致，请刷新后重新勾选，未用近似批次替代。');
      rows.push({ sheet: ref.sheet, index: ref.index, row });
    }
    matched = rows.length;
  } else {
    const limit = Math.max(1, Math.min(50, Math.floor(Number(params.limit) || 20)));
    const model = exact(params.model), batch = exact(params.batch), sheetName = exact(params.sheet);
    if (!model && !batch && !sheetName) throw new Error('请指定型号、批次或工作表');
    for (const { sheet, rows: all } of sheets) {
      if (sheetName && exact(sheet) !== sheetName) continue;
      all.forEach((row, index) => {
        const label = identity(row);
        if (model && exact(label.model) !== model || batch && exact(label.batch) !== batch) return;
        matched++;
        if (rows.length < limit) rows.push({ sheet, index, row });
      });
    }
  }
  const warnings = new Set();
  if (matched > rows.length) warnings.add('命中结果已限量，以下统计仅覆盖返回的记录，未按时间排序。');
  const requested = params.fields?.map(fieldIdentity).filter(Boolean) || [];
  const stats = new Map();
  const records = rows.map(({ row, sheet, index }, i) => {
    const conditions = Object.create(null), measurements = Object.create(null);
    for (const [key, value] of Object.entries(row)) {
      if (value == null || value === '' || key.startsWith('__')) continue;
      if (isCondition(key)) { conditions[key] = shortValue(value); continue; }
      if (/^(型号|批次|牌号|批号|日期|检测日期)$/.test(key)) continue;
      if (requested.length ? !requested.includes(fieldIdentity(key)) : !isMetric(key)) continue;
      const name = key.slice(0, 100);
      measurements[name] = shortValue(value);
      if (!isMetric(key)) continue;
      if (/冲击.*mpa/i.test(name)) {
        warnings.add('冲击强度原表标注 MPa，需核实单位。未改写为 kJ/m² 或纳入跨行统计。');
        continue;
      }
      const values = Array.isArray(value) ? value : [value];
      const s = sampleStats(values);
      if (values.length > 16) warnings.add('单元格只展示前 16 个原始值，均值按该单元格所有有效值计算。');
      if (s.excluded) warnings.add('非数值、带比较符或混有单位的读数保留原文，未当作数值或零计算。');
      if (!s.n) continue;
      if (!stats.has(name)) stats.set(name, []);
      stats.get(name).push({ record: i + 1, ...s });
    }
    return { record: i + 1, sheet, position: index + 1, ...identity(row), date: text(row.日期 || row.检测日期), conditions, measurements };
  });
  const summary = [];
  for (const [metric, samples] of stats) {
    const related = samples.map(s => records[s.record - 1]);
    const melt = meltMetric(metric);
    const missingMeltConditions = melt && related.some(r => !meltComparable(r));
    if (missingMeltConditions) {
      warnings.add('熔体流动缺温度或负荷，不能直接排名，MFR 与 MVR 不可直接混比。');
    }
    const signatures = new Set(related.map(r => JSON.stringify(Object.entries(r.conditions).sort())));
    if (signatures.size > 1) warnings.add('记录间存在不同的试验条件或缺项，应先分组复测。');
    const repeat = samples.filter(s => s.n > 1 || s.excluded);
    const singleModel = related[0].model && related.every(r => exact(r.model) === exact(related[0].model));
    if (related.length > 1 && related.some(r => !Object.keys(r.conditions).length)) {
      warnings.add('部分行没有试验条件，统计结果仅供描述，未确认可比性。');
    }
    summary.push({ metric, measuredRows: samples.length, missingRows: rows.length - samples.length,
      ...(repeat.length ? { repeats: repeat } : {}),
      ...(samples.length > 1 && signatures.size === 1 && singleModel && !missingMeltConditions
        ? { descriptiveRowMeans: sampleStats(samples.map(s => s.mean)) } : {}) });
  }
  const models = new Set(records.map(r => exact(r.model)).filter(Boolean));
  const applicable = Array.isArray(ranges) ? ranges.filter(r => r && models.has(exact(r.model)) &&
    (!requested.length || requested.includes(fieldIdentity(r.metricKey)))) : [];
  if (rows.length && records.some(r => !Object.keys(r.measurements).length)) warnings.add('部分记录没有可用测量值，请核对字段名或重新选择指标。');
  if (applicable.length > 60) warnings.add('匹配的检测范围超过 60 项，需分型号复核。');
  const rangeChecks = screenRanges(records, stats, applicable);
  return {
    source, matched, returned: rows.length, truncated: matched > rows.length,
    basis: 'position 是分表记录序号，不是 Excel 行号。重复测量先逐行求均值，行间仅描述分布，不能替代同条件验证。保留原字段单位。rangeChecks 只比较数值，meanInRange 指行均值在范围内，individualOutside 表示存在超出范围的单值。未列条目未判定。需人工核对试验方法、条件、范围版本和判定口径，不代表放行。',
    warnings: [...warnings], records, summary, rangeChecks,
    referenceRanges: applicable.slice(0, 60).map(({ model, metricKey, item, unit, range }) => ({ model, metricKey, item, unit, range })),
  };
}
