export type MaterialKind = 'property' | 'spectrum' | 'report' | 'office' | 'coloring' | 'ash';
export type MaterialItem = { id?: string; title?: string; sheet?: string; index?: number; model?: string; batch?: string; updatedAt?: string };
export type MaterialContext = { kind: MaterialKind; items: MaterialItem[]; fields?: string[] };

type SourceConfig = { page: string; name: string; unit: string; max: number; icon: string; goals: readonly (readonly [string, string])[] };
export const SPECTRUM_REPORT = '请按样品分析所选原图，生成《材料组成与含量分析报告》PDF。结合可见的 FTIR、DSC 或 TGA 证据，列出候选组分、原样含量范围（wt%）、计算依据及把握程度。不同批次分开，无法定量时说明原因和补测建议。';
export const SAMPLE_RELATIONS = [
  ['按图中信息判断', ''],
  ['同一样品联合判读', '我确认图谱来自同一份样品，请联合判读。若标识冲突，请指出并暂缓合并。'],
  ['不同样品分别分析', '这些图谱来自不同样品，请逐样分析，分别核算含量并比较差异。'],
] as const;

// Only the built-in task (with an optional explicit sample grouping) opts in
// to automatic PDF creation. Free-form questions can request other formats.
export const isSpectrumReportPrompt = (question: string) => SAMPLE_RELATIONS.some(([, relation]) =>
  question === [SPECTRUM_REPORT, relation].filter(Boolean).join('\n'));

export const MATERIAL_SOURCES: Record<MaterialKind, SourceConfig> = {
  property: { page: 'property-analysis', name: '物性分析', unit: '条', max: 50, icon: 'ti-table-search',
    goals: [
      ['批次对比', '逐项对比所选物性记录，列出型号、批次、试验条件、平行样均值和波动。指出不能直接比较的指标，按优先级推荐复测项。'],
      ['规格复核', '用相同完整型号的检测范围逐项复核选中记录。区分超出范围、符合范围和条件不足，列出实测值、范围来源及复核方法。'],
      ['异常排查', '找出所选记录中最值得排查的差异。区分测量波动、原料差异与加工影响，每种假设列出证据、反证和最小复测方案。'],
    ] },
  spectrum: { page: 'spectrum-analysis', name: '图谱分析', unit: '张', max: 3, icon: 'ti-chart-line',
    goals: [
      ['成分报告', SPECTRUM_REPORT],
      ['含量复核', '按样品复核各组分含量和质量平衡。标出读数来源、计算式、质量基准与估读范围。区分可独立定量、只能给合计或界限、无法定量的项目，说明还需要哪些标定或补测数据。'],
      ['逐图核验', '逐张核对所选原图的坐标轴、单位、图例和登记类型，对比可读的特征峰、热转变或失重阶段。说明材料候选、易混体系、测试条件差异和最有区分力的复测。'],
    ] },
  report: { page: 'inspection-reports', name: '检测报告', unit: '份', max: 1, icon: 'ti-files',
    goals: [
      ['解读报告', '按页提取报告中的样品、批次、检测方法、条件、单位、结果与原文结论。标明页码，列出缺页、文字错位和需要人工复核的内容。'],
      ['核对物性', '依据报告正文中的准确型号和批次，核对平台原始物性分表。逐项对照方法、单位和数值，遇到不唯一或无法提取的记录请停止匹配并说明。'],
      ['客户摘要', '把有页码依据的报告内容整理成可对客户说明的简短摘要。保留适用范围与限制，不包含内部备注、成本、配方或未证实的承诺。'],
    ] },
  office: { page: 'office-records', name: '送样记录', unit: '条', max: 1, icon: 'ti-clipboard-list',
    goals: [
      ['项目复盘', '按所选项目的送样明细整理目标、试样差异、已记录的客户认可和待复核项。未勾选不代表拒绝。提出下一轮可验证的调整建议。'],
      ['试样计划', '根据已有送样数据设计下一轮小试，区分对照组、单一变化因素、观察指标与验收依据。没有数值依据时明确缺项。'],
      ['跟进清单', '将项目明细转成内部跟进清单，分开已确认事实、需要客户补充的信息和待复测事项。不要代填承诺日期。'],
    ] },
  coloring: { page: 'office-records', name: '配色记录', unit: '条', max: 1, icon: 'ti-bulb',
    goals: [
      ['配色复盘', '根据所选配色明细逐版对照树脂底色、色母或颜料、添加量、成型条件与观察结果，找出可以验证的变化。未记录的颜色偏向不要猜测。'],
      ['色差复核', '按配色记录中的标样和试样 L*、a*、b* 核对光源、观察者、测量几何和厚度，支持时复算 ΔE*ab（1976）及偏色方向。说明缺项，不能代替客户指定色差公式。'],
      ['打样方案', '按配色目标制定下一轮单因素打样方案。已有配方口径与批量明确时用材料计算工具复核各组分用量，未提供时只列验证步骤和要补的数据。'],
    ] },
  ash: { page: 'office-records', name: '灰份检测', unit: '条', max: 1, icon: 'ti-clipboard-list',
    goals: [
      ['灰份复算', '逐个坩埚核对试样净重、空重和灼烧后总重，复算灰份百分比，列出与记录的差异、有效样本数、均值和极差。说明异常与复测建议。'],
      ['排查波动', '排查各坩埚结果的离散原因。分开称量、取样、灼烧条件和材料组成，列出先后复核步骤。'],
      ['关联批次', '根据明确批号查对应物性记录，注明匹配范围和差异。不要直接由灰份推断玻纤含量。'],
    ] },
} as const;

const valid = (v: unknown, n: number): v is string => typeof v === 'string' && v.length <= n && !/[\u0000-\u001f]/.test(v);
export function parseMaterialContext(value: unknown): MaterialContext | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, items, fields } = value as MaterialContext;
  if (typeof kind !== 'string' || !Object.hasOwn(MATERIAL_SOURCES, kind) || !Array.isArray(items)
    || !items.length || items.length > MATERIAL_SOURCES[kind].max) return;
  const clean: MaterialItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== 'object') return;
    let ref: MaterialItem;
    if (kind === 'property') {
      const { sheet, index, model, batch } = item;
      if (!valid(sheet, 100) || !sheet.trim() || !Number.isSafeInteger(index) || index! < 0 ||
        !valid(model, 150) || !valid(batch, 150) || !(model.trim() || batch.trim())) return;
      ref = { sheet, index, model, batch };
    } else {
      if (!valid(item.id, 160) || !item.id.trim() || (['spectrum', 'report'].includes(kind) && !/^[a-zA-Z0-9_-]+$/.test(item.id))) return;
      ref = { id: item.id };
      if (['office', 'coloring', 'ash'].includes(kind) && item.updatedAt !== undefined) {
        if (!valid(item.updatedAt, 64) || !item.updatedAt.trim()) return;
        ref.updatedAt = item.updatedAt;
      }
    }
    const key = JSON.stringify(ref);
    if (seen.has(key)) return;
    seen.add(key);
    if (typeof item.title === 'string') ref.title = item.title.trim().slice(0, 160);
    clean.push(ref);
  }
  if (fields != null && (kind !== 'property' || !Array.isArray(fields) || fields.length > 40 ||
    !fields.every(field => valid(field, 120) && field.trim()))) return;
  return { kind, items: clean, ...(fields?.length ? { fields: [...new Set(fields)] } : {}) };
}

export const materialLabel = (item: MaterialItem) => item.title || [item.model, item.batch].filter(Boolean).join(' / ') || item.id || '未命名';
export const materialTitle = (context: MaterialContext) => {
  const { name, unit } = MATERIAL_SOURCES[context.kind];
  if (context.kind === 'spectrum' && context.items.length > 1) return name + ' · ' + context.items.length + ' 张 · ' + materialLabel(context.items[0]) + ' 等';
  return name + ' · ' + (context.items.length === 1 ? materialLabel(context.items[0]) : context.items.length + ' ' + unit + '记录');
};

// Display labels are local history metadata only. The service reads the authoritative records by key.
export function materialRequest(context: MaterialContext) {
  const parsed = parseMaterialContext(context);
  if (!parsed) throw new Error('关联记录已失效，请返回原页面重新选择。');
  return { ...parsed, items: parsed.items.map(({ title, ...locator }) => locator) };
}
