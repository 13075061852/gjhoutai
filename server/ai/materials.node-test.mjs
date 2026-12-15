import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeProperties, ashReview, materialCalculation, numericRangeCheck, sampleStats } from './materials.mjs';
import { packEvidence, parseMaterialContext, resolveMaterialContext } from './material-context.mjs';

const prop = (sheet, index, model, batch) => ({ sheet, index, model, batch });
const sample = { 型号: 'PA6-30', 批次: 'B1', 测试温度: '250℃', 熔指: [0, 1, 2], '拉伸强度[MPa]': [105, '', 115, '未断'],
  '冲击强度[Mpa]': [3, 5], '漏电起痕(CTI)': 220, 'T1[1.6mm]': [1, 3], 灰份: '30%', '自选等级': '甲' };
const workbook = {
  sheets: { raw: {
    PA: [null, sample, { ...sample, 型号: 'PA6-300', 批次: 'BX' }],
    PA旧: [{ ...sample, 批次: 'B2', 测试温度: '260℃', '拉伸强度[MPa]': [110, 120] }],
  } },
  currentView: { processedData: [{ 型号: 'OTHER' }] },
};
const selection = { kind: 'property', items: [prop('PA旧', 0, 'PA6-30', 'B2'), prop('PA', 0, 'PA6-30', 'B1')] };

test('关联数据只接受受支持的来源与唯一定位键，不接受地址、伪造读数和无界查询', () => {
  assert.equal(parseMaterialContext(undefined), null);
  const locator = { ...selection.items[0], title: '用户标题', 熔指: '伪造', imageUrl: 'https://example.invalid' };
  assert.deepEqual(parseMaterialContext({ kind: 'property', items: [locator], fields: ['熔指', '熔指'] }),
    { kind: 'property', items: [selection.items[0]], fields: ['熔指'] });
  for (const bad of [
    false, {}, { kind: '__proto__', items: [{ id: 'x' }] },
    { kind: 'property', items: [prop('PA', -1, 'PA', '')] },
    { kind: 'property', items: [prop('PA', 1, '', '')] },
    { kind: 'property', items: Array.from({ length: 51 }, (_, i) => prop('PA', i, 'PA', '')) },
    { ...selection, fields: [''] }, { ...selection, fields: new Array(41).fill('x') },
    { kind: 'report', items: [{ id: '../a' }] }, { kind: 'spectrum', items: [{ id: 'x' }, { id: 'x' }] },
    { kind: 'spectrum', items: ['a','b','c','d'].map(id => ({ id })) },
    { kind: 'office', items: [{ id: 'a' }, { id: 'b' }] }, { kind: 'ash', items: [{ id: 'x' }], fields: ['a'] },
  ]) assert.throws(() => parseMaterialContext(bad), /分析来源无效/);
});

test('跨原始分表定位、保持选择顺序，精确核实位置和批号，主表缺少数据也能找到', () => {
  const selected = analyzeProperties(workbook, selection, [
    { model: 'PA6-300', range: '≥130' }, { model: 'pa6-30', metricKey: '拉伸强度[MPa]', unit: 'MPa', range: '≥111' },
  ]);
  assert.deepEqual(selected.records.map(r => r.batch), ['B2', 'B1']);
  assert.equal(selected.referenceRanges.length, 1);
  assert.equal(selected.rangeChecks[0].meanInRange, true);
  assert.equal(selected.rangeChecks[0].individualOutside, true);
  assert.match(selected.rangeChecks[1].review, /读数缺失/);
  const tensile = selected.summary.find(r => r.metric === '拉伸强度[MPa]');
  assert.equal(tensile.repeats[1].n, 2);
  assert.equal(tensile.repeats[1].mean, 110);
  assert.equal(tensile.repeats[1].excluded, 2);
  assert.equal(tensile.descriptiveRowMeans, undefined);
  assert.equal(selected.records[0].measurements['漏电起痕(CTI)'], 220);
  assert.deepEqual(selected.records[0].measurements['T1[1.6mm]'], [1, 3]);
  assert.match(selected.warnings.join(','), /试验条件/);
  assert.match(selected.warnings.join(','), /负荷/);
  assert.match(selected.warnings.join(','), /MPa/);
  assert.equal(selected.summary.some(s => s.metric.includes('冲击')), false);
  assert.equal(analyzeProperties(workbook, { model: 'pa6-30' }).matched, 2);
  assert.equal(analyzeProperties(workbook, { batch: 'B' }).matched, 0);
  assert.equal(analyzeProperties(workbook, { model: 'PA6-30', sheet: 'PA' }).matched, 1);
  assert.equal(analyzeProperties(workbook, { model: 'PA6-30', limit: 1 }).truncated, true);
  assert.throws(() => analyzeProperties(workbook, {}), /请指定/);
  for (const ref of [prop('PA旧', 0, 'PA6-30', 'B3'), prop('PA', 2, 'PA6-30', 'B1'), prop('PA', 0, 'PA6', 'B1')]) {
    assert.throws(() => analyzeProperties(workbook, { items: [ref] }), /重新勾选/);
  }
});

test('按勾选指标收窄，保留试验条件与非数值，冲击旧列只在勾选时展示且不改单位', () => {
  const scoped = fields => analyzeProperties(workbook, { ...selection, fields });
  const subset = scoped(['拉伸强度[MPa]', '自选等级']);
  assert.deepEqual(Object.keys(subset.records[0].measurements), ['拉伸强度[MPa]', '自选等级']);
  assert.equal(subset.records[0].conditions.测试温度, '260℃');
  assert.equal(subset.summary.length, 1);
  const impact = scoped(['冲击强度[KJ/M²]']);
  assert.deepEqual(Object.keys(impact.records[0].measurements), ['冲击强度[Mpa]']);
  assert.equal(impact.summary.length, 0);
  assert.match(scoped(['不存在']).warnings.join(''), /没有可用测量值/);
});

test('无原始分表的历史数据按来源标记，不能冒充用户选中的原始行', () => {
  for (const [old, source] of [[{ currentView: { processedData: [sample] } }, 'currentView.processedData'],
    [{ sheets: { merged: { PA: { k1: sample } } } }, 'sheets.merged']]) {
    const data = analyzeProperties(old, { batch: 'B1' });
    assert.equal(data.source, source);
    assert.equal(data.returned, 1);
    assert.throws(() => analyzeProperties(old, selection), /原始分表/);
  }
});

test('数字范围支持严格开区间、负数和公差，拒绝单位混杂或模糊条件', () => {
  for (const [value, range, expected] of [[10, '>10', false], [10, '>=10', true], [10, '≤ 10', true],
    [9.9, '<10', true], [-3, '-5--2', true], [13, '10～12', false], [9, '10±1', true], [9, '10±0.5', false],
    [21, '20-24', true], [10, '10', null], [10, '10 到 9', null], [21, '20 MPa', null], [12, '≥10(23℃)', null]]) {
    assert.equal(numericRangeCheck(value, range), expected, range);
  }
  const measurement = { model: 'PA6-30', metricKey: '拉伸强度[MPa]', unit: 'MPa', range: '≥112' };
  const check = ranges => analyzeProperties(workbook, { batch: 'B2' }, ranges).rangeChecks[0];
  assert.match(check([measurement, measurement]).review, /多个/);
  assert.match(check([{ ...measurement, unit: 'GPa' }]).review, /单位/);
  assert.match(check([{ ...measurement, unit: 'mPa' }]).review, /单位/);
  const precise = analyzeProperties({ sheets: { raw: { PA: [{ 型号: 'PA6-30', 批次: 0, '拉伸强度[Mpa]': 111.9999999 }] } } },
    { items: [prop('PA', 0, 'PA6-30', '0')] }, [measurement]);
  assert.equal(precise.rangeChecks[0].meanInRange, false);
  assert.equal(check([{ ...measurement, range: '>115' }]).meanInRange, false);
});

test('不截掉大批量选择的测量与统计，无法容纳时明确要求缩小范围', () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ ...sample, 批次: 'B' + i,
    '弯曲强度[MPa]': [230, 231, 224], '弯曲模量[MPa]': [8100, 8076, 8282],
    '断裂伸长率[%]': [1.79, 1.85, 1.86], '拉伸模量[MPa]': [7912, 7995, 8057] }));
  const result = analyzeProperties({ sheets: { raw: { PA: rows } } }, { sheet: 'PA', limit: 50 });
  assert.ok(JSON.stringify(result).length > 40000);
  const data = JSON.parse(packEvidence(result));
  assert.equal(data.records.rows.length, 50);
  assert.equal(data.records.rows[49][4], 'B49');
  assert.equal(data.summary.find(s => s.metric === '弯曲强度[MPa]').repeats.rows[49][0], 50);
  assert.throws(() => packEvidence(result, 400), /明细过多/);
});

test('数值统计零值有效，控制字符、空格、检出限、混合单位不当作实测数值', () => {
  assert.deepEqual(sampleStats([0, '2', 4, null, true, ' ', '＜2', '3 MPa', 'NaN']),
    { n: 3, excluded: 6, mean: 2, min: 0, max: 4, spread: 4, sampleSD: 2 });
  assert.equal(materialCalculation({ operation: 'statistics', values: [2] }).sampleSD, null);
  assert.throws(() => materialCalculation({ operation: 'statistics', values: [null] }));
  assert.throws(() => materialCalculation({ operation: 'statistics', values: Array(301).fill(1) }));
  assert.deepEqual(sampleStats([null, undefined]), { n: 0, excluded: 2 });
});

test('灰分按试样净重复算，未填、倒挂、超量、零分母排除，保留真实零残余', () => {
  const valid = { cupWeight: '11', materialWeight: '10', residueWeight: '13', content: '19.5%' };
  const rows = [valid, { ...valid, residueWeight: 11 }, { ...valid, materialWeight: '' }, { ...valid, materialWeight: 0 },
    { ...valid, residueWeight: 10 }, { ...valid, residueWeight: 22 }];
  const output = ashReview(rows);
  assert.equal(output.tests[0].differenceInPoints, 0.5);
  assert.deepEqual(output.counts, { total: 6, invalid: 4 });
  assert.equal(output.statsPercent.mean, 10);
  assert.equal(output.statsPercent.spread, 20);
  assert.equal(materialCalculation({ operation: 'ash', weighings: rows }).tests[0].ashPercent, 20);
  assert.throws(() => materialCalculation({ operation: 'ash', weighings: [null] }));
});

test('DSC 使用指定参考焓、冷结晶焓和聚合物占比，输入不完整或结果越界停止', () => {
  const p = { operation: 'crystallinity', melting: 38, coldCrystallization: 8, reference: 100, polymerFraction: 0.75, referenceSource: '测试虚拟基准' };
  assert.equal(materialCalculation(p).percent, 40);
  for (const missing of ['coldCrystallization', 'polymerFraction', 'referenceSource', 'melting', 'reference']) {
    assert.throws(() => materialCalculation({ ...p, [missing]: undefined }));
  }
  for (const change of [{ reference: 0 }, { polymerFraction: 75 }, { polymerFraction: 0 }, { coldCrystallization: 39 }, { melting: 189 }]) {
    assert.throws(() => materialCalculation({ ...p, ...change }));
  }
});

test('ΔE76 为试样减标样，保留各方向差值，不代替 ΔE00', () => {
  const out = materialCalculation({ operation: 'color', targetLab: [60, -3, 8], sampleLab: [60, 0, 4] });
  assert.deepEqual([out.deltaL, out.deltaA, out.deltaB, out.deltaE76], [0, 3, -4, 5]);
  assert.match(out.limitation, /ΔE00/);
  assert.throws(() => materialCalculation({ operation: 'color', targetLab: [125, 0, 0], sampleLab: [60, 0, 4] }));
});

test('办事明细保留原始认可序号，灰分和办事记录严格按唯一编号读取', async () => {
  const office = { kind: 'office', items: [{ id: 'OR1' }] };
  const record = { id: 'OR1', tableRows: [['1', ''], ['2', 'PA'], ['3','PBT']], customerApprovedRows: [0, 2] };
  const resolver = records => resolveMaterialContext(office, {}, undefined, { office: ({ id }) => { assert.equal(id, 'OR1'); return { records }; } });
  const evidence = await resolver([record]);
  assert.match(evidence.summary, /有效明细 2 行，已标认可 1 行/);
  assert.match(evidence.block, /"approvedPositions":\[3\]/);
  for (const invalid of [[], [record, record], [{ id: 'OR2' }]]) await assert.rejects(resolver(invalid), /记录未同步/);
  const ash = await resolveMaterialContext({ ...office, kind: 'ash' }, {}, undefined, {
    ash: () => ({ records: [{ id: 'OR1', rows: [{ cupWeight: 10, materialWeight: 5, residueWeight: 12 }] }] }),
  });
  assert.match(ash.summary, /均值 40%/);
  await assert.rejects(resolveMaterialContext(office, {}, AbortSignal.abort()), { name: 'AbortError' });
});

test('多图即使部分读取失败也保留原图和记录的对应关系，不暴露登录凭据或错配图片', async () => {
  const source = { kind: 'spectrum', items: [{ id: 'x' }, { id: 'y' }] };
  const context = { cookie: 'secret', supportsImages: true };
  const spectra = () => ['y','x'].map(id => ({ id, hasImage: true, title: '图' + id, spectrumType: 'DSC' }));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3i0AAAAASUVORK5CYII=', 'base64');
  const fetchImage = async url => url.includes('/x?') ? new Response(null, { status: 403 }) : new Response(png, { headers: { 'content-type': 'image/png' } });
  const result = await resolveMaterialContext(source, context, undefined, { spectra, fetchImage });
  assert.equal(result.images.length, 1);
  assert.match(result.summary, /实际读取 1 张/);
  assert.match(result.block, /"imageNumber":null/);
  assert.match(result.block, /"imageNumber":1/);
  const records = JSON.parse(result.block.split('\n').find(line => line.startsWith('[{')));
  assert.deepEqual(records.map(r => [r.id, r.selectionNumber, r.imageProvided, r.imageNumber]), [['x', 1, false, null], ['y', 2, true, 1]]);
  assert.match(result.summary, /选图 1 未读取/);
  assert.doesNotMatch(result.block, /secret/);
  assert.ok(context.reportImages.has('y'));
  assert.equal(context.reportImages.get('y').selectionNumber, 2);
  await assert.rejects(resolveMaterialContext({ kind: 'spectrum', items: [{ id: 'x' }] }, context, undefined, { spectra, fetchImage }), /未提交模型/);
  await assert.rejects(resolveMaterialContext(source, context, undefined, { spectra: () => [] }), /重新选择/);
});

test('三张同类型图均进入判读，完全重复的原图不能作为独立证据', async () => {
  const ids = ['three', 'one', 'two'];
  const source = { kind: 'spectrum', items: ids.map(id => ({ id })) };
  const context = { cookie: 'secret', supportsImages: true };
  const spectra = () => ids.map(id => ({ id, title: '批次' + id, spectrumType: 'DSC', hasImage: true })).reverse();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3i0AAAAASUVORK5CYII=', 'base64');
  const fetchImage = async () => new Response(png, { headers: { 'content-type': 'image/png' } });
  const result = await resolveMaterialContext(source, context, undefined, { spectra, fetchImage });
  assert.equal(result.images.length, 3);
  assert.deepEqual([...context.reportImages.keys()], ids);
  assert.equal(result.block.match(/"duplicateOf":1/g)?.length, 2);
  assert.match(result.summary, /2 张与前图相同/);
  for (const term of ['对应不清时逐样', '同一种测试', '图上估读', '特征带', '酰胺', '二升温', 'PA6 与 PBT',
    'tga_balance', 'dsc_fraction', '原样质量分数', '不可单独定量', 'create_output_file', 'kind="composition"', 'figureIds']) {
    assert.ok(result.block.includes(term), term);
  }
});

test('TGA 按原样质量复核逐段失重和终残余，传递共享端点的估读上下限', () => {
  const calc = plateaus => materialCalculation({ operation: 'tga_balance', plateaus });
  const data = [
    { label: '阶段一', remainingPct: 98, minPct: 97, maxPct: 99 },
    { label: '阶段二', remainingPct: 32, minPct: 31.5, maxPct: 32.5 },
    { label: '终点', remainingPct: 30, minPct: 29.5, maxPct: 30.5 },
  ];
  const result = calc(data);
  assert.deepEqual(result.stages.map(row => row.lossPct), [2, 66, 2]);
  assert.deepEqual(result.stages.map(row => row.lossRangePct), [[1, 3], [64.5, 67.5], [1, 3]]);
  assert.deepEqual(result.residueRangePct, [29.5, 30.5]);
  assert.equal(result.totalLossPct + result.residuePct, 100);
  assert.match(result.limitation, /不是单一组分/);
  const overlap = calc([{ label: 'A', remainingPct: 21, minPct: 18, maxPct: 24 }, { label: 'B', remainingPct: 20, minPct: 19, maxPct: 28 }]);
  assert.deepEqual(overlap.stages[1].lossRangePct, [0, 5]);
  assert.deepEqual(overlap.residueRangePct, [19, 24]);
  assert.equal(calc([{ label: '终点', remainingPct: 0 }]).residuePct, 0);
  for (const bad of [[], [null], [data[1], data[0]], [data[0], data[0]], [{ label: 'x', remainingPct: 101 }],
    [{ label: 'x', remainingPct: 1, minPct: 2, maxPct: 3 }], [{ label: 'x', remainingPct: 10, minPct: 0 }], [{ label: 'x', remainingPct: NaN }]]) {
    assert.throws(() => calc(bad), /平台|增重|剩余质量/);
  }
});

test('碳酸钙仅按独立证实的完整反应折算，残余与 CaO 冲突时停止', () => {
  const calc = (calciumCarbonate, final = 20) => materialCalculation({ operation: 'tga_balance', plateaus: [
    { label: 'A', remainingPct: 24.401, minPct: 24, maxPct: 25 }, { label: 'B', remainingPct: 20 },
    { label: 'C', remainingPct: final },
  ], calciumCarbonate });
  const valid = { endPlateau: 'B', identitySource: '独立验证样例', lossSource: '逸出气体与标样验证样例', completeIsolatedLoss: true };
  const result = calc(valid);
  assert.equal(result.calciumCarbonate.wtPct, 10.009);
  assert.equal(result.calciumCarbonate.retainedCaOPct, 5.608);
  assert.ok(result.calciumCarbonate.wtRangePct[0] < 10 && result.calciumCarbonate.wtRangePct[1] > 11);
  assert.equal(calc().calciumCarbonate, undefined);
  for (const invalid of [null, { ...valid, endPlateau: 'D' }, { ...valid, lossSource: '' }, { ...valid, completeIsolatedLoss: false }]) {
    assert.throws(() => calc(invalid), /独立物相证据/);
  }
  assert.throws(() => calc(valid, 2), /CaO 超出终残余/);
  assert.equal(calc(valid, 5.7).calciumCarbonate.wtRangePct, undefined);
});

test('DSC 不把结晶度误作配比，只有独立结晶度依据才能反推条件含量区间', () => {
  const params = { operation: 'dsc_fraction', melting: 35, coldCrystallization: 5, reference: 100, referenceSource: '虚拟算例' };
  const unbounded = materialCalculation(params);
  assert.equal(unbounded.lowerBoundPct, 30);
  assert.equal(unbounded.wtRangePct, undefined);
  const range = { min: .4, max: .6, source: '独立试验' };
  assert.deepEqual(materialCalculation({ ...params, phaseCrystallinity: range }).wtRangePct, [50, 75]);
  for (const values of [{ coldCrystallization: undefined }, { melting: 4 }, { reference: 20 }, { referenceSource: '  ' },
    { phaseCrystallinity: { ...range, source: '' } }, { phaseCrystallinity: { ...range, min: .1, max: .2 } },
    { phaseCrystallinity: { ...range, min: 45, max: 70 } }]) {
    assert.throws(() => materialCalculation({ ...params, ...values }), /结晶度|参考焓/);
  }
});

test('配方复核区分重量份和百分比，未给批量不虚构，合计错误不自动归一化', () => {
  const components = [{ name: '树脂', amount: 100 }, { name: '母粒', amount: 25, activeFraction: 0.3 }];
  const calc = options => materialCalculation({ operation: 'formulation', components, ...options });
  const output = calc({ basis: 'parts', batchKg: 50 });
  assert.equal(output.components[0].massKg, 40);
  assert.equal(output.components[1].massKg, 10);
  assert.equal(output.components[1].activeWtPercentOfBatch, 6);
  assert.equal(output.components[1].activeMassKg, 3);
  assert.equal(calc({ basis: 'parts' }).components[0].massKg, undefined);
  const error = calc({ basis: 'wt%', batchKg: 50 });
  assert.equal(error.balanced, false);
  assert.equal(error.differenceTo100, -25);
  assert.equal(error.components, undefined);
  assert.throws(() => calc({ basis: 'wt%', components: [components[0], components[0]] }));
  assert.throws(() => calc({ basis: 'parts', batchKg: -5 }));
  assert.throws(() => calc({ basis: 'volume' }));
  assert.throws(() => calc({ basis: 'parts', components: [components[0], { ...components[1], activeFraction: 30 }] }));
});

test('配色记录独立分析，版本号和类别变化时停止，不附带送样认可判断', async () => {
  const source = parseMaterialContext({ kind: 'coloring', items: [{ id: 'OR-01', updatedAt: 'v1' }] });
  const record = { type: 'coloring', id: 'OR-01', tableRows: [['1','色差']], updatedAt: 'v1' };
  const resolve = patch => resolveMaterialContext(source, {}, undefined, { office: () => ({ records: [{ ...record, ...patch }] }) });
  const result = await resolve({});
  assert.match(result.summary, /配色记录/);
  assert.doesNotMatch(result.block, /approvedPositions/);
  await assert.rejects(resolve({ type: 'sampling' }), /类别/);
  await assert.rejects(resolve({ updatedAt: 'v2' }), /已更新/);
  const legacy = ashReview([{ cup: 10, material: 4, remainingWeight: 11, ashContent: '25%' }]);
  assert.equal(legacy.tests[0].differenceInPoints, 0);
});
