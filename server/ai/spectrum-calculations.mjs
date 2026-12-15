// These functions operate on readings supplied by the user/model, never on pixels.
// Keep the nominal mass balance separate from chemical component assignments.
const round = x => Number(x.toPrecision(8));
const pct = x => Number.isFinite(x) && x >= 0 && x <= 100;
const named = x => typeof x === 'string' && x.trim().length > 0;

function carbonateEstimate(stages, residue, evidence) {
  const step = stages.find(stage => stage.to === evidence?.endPlateau);
  if (!step || step.lossPct <= 0 || !named(evidence.identitySource) || !named(evidence.lossSource) ||
      evidence.completeIsolatedLoss !== true) {
    throw new Error('碳酸钙折算需要准确的阶段终点名、独立物相证据及完全分解且该段仅释放其 CO₂ 的依据。否则只算分段失重。');
  }
  const ratio = 100.09 / 44.01;
  const wtPct = step.lossPct * ratio;
  const oxide = wtPct - step.lossPct;
  if (wtPct > 100 || oxide > residue.remainingPct + 1e-8) {
    throw new Error('按 CaCO₃ 折算超出原样质量或所需 CaO 超出终残余。请核对重叠失重、读图精度和反应归属。');
  }
  const range = step.lossRangePct?.map(value => round(value * ratio));
  const invalidRange = range && (range[1] > 100 || step.lossRangePct[1] * (ratio - 1) > residue.minPct + 1e-8);
  return {
    endPlateau: step.to, identitySource: evidence.identitySource, lossSource: evidence.lossSource,
    formula: 'CaCO₃ → CaO + CO₂。原样碳酸钙质量分数 = 该段 CO₂ 失重百分数 × 100.09 / 44.01。',
    wtPct: round(wtPct), retainedCaOPct: round(oxide),
    ...(range && !invalidRange ? { wtRangePct: range } : {}),
    limitation: '仅为给定归属成立且 CaO 全部保留的条件估算。生成的 CaO 已在终残余中，不能与原始碳酸钙重复相加。' +
      (invalidRange ? '估读范围的边界和残余或总量约束冲突，请核对读数后再报区间。' : ''),
  };
}

export function tgaBalance({ plateaus, calciumCarbonate }) {
  if (!Array.isArray(plateaus) || !plateaus.length || plateaus.length > 12) {
    throw new Error('请按测试顺序给出 1–12 个 TG 剩余质量平台，起点按原样 100% 计，不重复输入。');
  }
  const labels = new Set();
  const points = [{ label: '原样', remainingPct: 100, minPct: 100, maxPct: 100 }];
  for (const item of plateaus) {
    if (!named(item?.label) || labels.has(item.label.trim())) throw new Error('请给每个 TG 平台标注不同的温度、时间或阶段。');
    const { remainingPct, minPct, maxPct } = item;
    const bounded = minPct !== undefined || maxPct !== undefined;
    if (!pct(remainingPct) || (bounded && (!pct(minPct) || !pct(maxPct) || minPct > remainingPct || maxPct < remainingPct))) {
      throw new Error('TG 剩余质量需在 0–100% 内，给出估读范围时必须同时提供包围读数的上下限。');
    }
    if (remainingPct > points.at(-1).remainingPct) throw new Error('出现增重，无法按连续失重计算。请核对氧化、浮力、气氛和纵轴是否为剩余质量。');
    const label = item.label.trim();
    labels.add(label);
    points.push({ label, remainingPct, minPct: minPct ?? remainingPct, maxPct: maxPct ?? remainingPct });
  }
  // Enforce monotonicity on overlapping reading ranges without changing the readings.
  for (let i = 1; i < points.length; i++) points[i].maxPct = Math.min(points[i].maxPct, points[i-1].maxPct);
  for (let i = points.length - 2; i > 0; i--) points[i].minPct = Math.max(points[i].minPct, points[i+1].minPct);
  const stages = points.slice(1).map((point, i) => {
    const prev = points[i];
    const min = Math.max(0, prev.minPct - point.maxPct);
    const max = prev.maxPct - point.minPct;
    return { from: prev.label, to: point.label, lossPct: round(prev.remainingPct - point.remainingPct),
      ...(min < max ? { lossRangePct: [round(min), round(max)] } : {}) };
  });
  const last = points.at(-1);
  return {
    basis: '以原样初始质量为 100%，所有阶段按同一基准计算。',
    formula: '阶段失重 = 上一平台剩余质量 − 当前平台剩余质量。各段名义失重与终残余合计为 100%。',
    stages, residuePct: last.remainingPct, totalLossPct: round(100 - last.remainingPct),
    ...(last.minPct < last.maxPct ? { residueRangePct: [last.minPct, last.maxPct] } : {}),
    ...(calciumCarbonate !== undefined ? { calciumCarbonate: carbonateEstimate(stages, last, calciumCarbonate) } : {}),
    limitation: '失重段不是单一组分。需要结合气氛、分解反应与其他图谱归属。范围仅传播所给读数上下限，未提供范围的值按输入值计算。相邻段共享端点，不累加各段上限或下限。',
  };
}

export function dscFraction({ melting, coldCrystallization, reference, referenceSource, phaseCrystallinity }) {
  if (![melting, coldCrystallization, reference].every(Number.isFinite) || coldCrystallization < 0 ||
      melting <= coldCrystallization || reference <= 0 || !named(referenceSource)) {
    throw new Error('需可单独归属的同次升温正净焓、冷结晶焓绝对值、完全结晶参考焓及来源。按试样总质量计实测焓，单位 J/g。');
  }
  const product = (melting - coldCrystallization) / reference;
  if (!(product > 0 && product <= 1 + 1e-10)) throw new Error('净焓与参考焓不相容，核对积分、质量基准、参考焓及物相归属。');
  const result = {
    formula: 'w × Xc = (ΔHm − |ΔHcc|) / ΔHm⁰。w 为该相占原样的质量分数，Xc 为该相自身的结晶度。',
    netEnthalpyJg: round(melting - coldCrystallization), referenceSource, product: round(product),
  };
  if (phaseCrystallinity === undefined) {
    return { ...result, lowerBoundPct: round(product * 100),
      limitation: '仅由 Xc ≤ 1 推出的条件下界。焓可完全归属于该相、参考焓与归一化基准适用时才成立。没有独立结晶度依据，不能把下界当实测含量或估计中心值。' };
  }
  const { min, max, source } = phaseCrystallinity ?? {};
  if (![min, max].every(Number.isFinite) || min <= 0 || min > max || max > 1 || !named(source)) {
    throw new Error('独立结晶度范围应满足 0 < min ≤ max ≤ 1，并注明同条件的独立来源，不能从本次焓循环推算。');
  }
  if (product > max + 1e-10) throw new Error('给定的结晶度范围要求质量分数超过 100%，请核对独立依据和焓值。');
  return { ...result, phaseCrystallinity, wtRangePct: [round(Math.min(1, product / max) * 100), round(Math.min(1, product / min) * 100)],
    limitation: '仅在峰独立、焓基准及外部结晶度范围适用于该样品时成立。与物理上限 100% 取交集，未含积分、热史和参考焓误差。' };
}
