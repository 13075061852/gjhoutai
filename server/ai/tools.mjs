/**
 * 结构化业务查询 + 受控变更预览工具集。
 * 不接受任意 SQL，变更只能由用户在独立确认接口提交。
 */
import { Type } from 'typebox';
import { outputFileTools } from './files.mjs';
import { projectTools } from './project-tools.mjs';
import { businessWriteTools } from './write-tools.mjs';
import { spectrumImageTools, buildSpectrumListing } from './spectrum-tools.mjs';
import { analyzeStoredProperties, packEvidence } from './material-context.mjs';
import { materialCalculation, propertySources } from './materials.mjs';
import { readInspectionReport } from './report-reader.mjs';
import { createHash } from 'node:crypto';
const rowRef = (row) => `row-${createHash('sha256').update(JSON.stringify(row)).digest('hex')}`;
import {
  countRows,
  filterRows,
  getPropertyData,
  listAshRecords,
  listInspectionReports,
  listOfficeRecords,
  propertyFields,
  propertyRows,
  reportRanges,
  sheetNames,
  sheetRows,
  spectrumOverview,
  spectrumRecords,
} from './data.mjs';

import { config } from './config.mjs';

const MAX_TEXT_CHARS = 24_000;

/** 页面内可点击/可预览的同源地址（浏览器带 Cookie 直接访问）。 */
export const appUrl = (path) => `${config.appBasePath}${path}`;

const textResult = (value, details = {}) => {
  let text = typeof value === 'string' ? value : JSON.stringify(value, null, 1);
  if (text.length > MAX_TEXT_CHARS) text = `${text.slice(0, MAX_TEXT_CHARS)}\n…（结果已截断，请缩小查询范围）`;
  return { content: [{ type: 'text', text }], details };
};

const failure = (message) => ({
  content: [{ type: 'text', text: `查询失败：${message}` }],
  details: { error: true },
  isError: true,
});

const guard = async (run) => {
  try {
    return await run();
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
};

const limitSchema = Type.Optional(Type.Integer({
  minimum: 1,
  maximum: 200,
  description: '返回条数上限，默认 30，最大 200',
}));

const spectrumListResult = (params, context = {}) => {
  const result = buildSpectrumListing(spectrumRecords(), params, { question: context.question, includeImages: params.includeImages === true });
  return textResult(result, result.spectrumGallery ? { spectrumGallery: result.spectrumGallery } : undefined);
};

const businessToolsBase = [
  {
    name: 'data_overview',
    label: '数据概况',
    description: '查看平台当前可分析的数据概况：物性表更新时间、行数、字段、分表名称，图谱库概览，以及检测报告、办事记录和灰份记录条数。用于确认真实数据范围与字段。',
    promptSnippet: 'data_overview: 了解当前数据范围与更新时间',
    promptGuidelines: ['在不确定数据范围时先调用 data_overview。'],
    parameters: Type.Object({}, { additionalProperties: false }),
    execute: () => guard(() => {
      const property = getPropertyData();
      const rows = propertyRows();
      return textResult({
        propertyData: {
          sourceFileName: property?.sourceFileName ?? '',
          updatedAt: property?.updatedAt ?? '',
          rowCount: rows.length,
          rowCountScope: '仅当前视图。其他型号或批次请按原始分表分析，勿把当前视图视作全部。',
          worksheetCounts: propertySources(property?.data).map(({ sheet, rows }) => ({ sheet, count: rows.length })),
          fields: propertyFields(),
          sheets: sheetNames(),
        },
        inspectionReportCount: countRows('inspection_reports'),
        spectrumLibrary: spectrumOverview(),
        officeRecords: listOfficeRecords({ limit: 1 }).total,
        ashRecords: listAshRecords({}).total,
      });
    }),
  },
  {
    name: 'list_spectrum_records',
    label: '查询图谱记录',
    description: '查询「图谱分析」图谱库的编号、标题、登记类型（FTIR/TGA/DSC）、分类、日期和标签。仅在用户要看图或需要分析图片时传 includeImages=true；名称、标签等元数据修改只查询记录。登记信息未做图像识别。',
    promptSnippet: 'list_spectrum_records: 查询图谱库里的 FTIR/TGA/DSC 谱图记录',
    promptGuidelines: [
      '用户提到图谱、谱图、红外、FTIR、TGA、DSC 时先调用本工具，不要凭记忆回答有没有。',
      '不要把图谱库记录与检测报告、数据识别记录混为一谈。',
      '需要看图或分析图像时按型号查全类型候选，用read_spectrum_image核对坐标轴；无法读取则注明未核验。spectrumGallery为界面按类型各选一张。',
    ],
    parameters: Type.Object({
      keyword: Type.Optional(Type.String({ description: '型号、编号、标题、分类、标签或备注关键字，例如 320G6-B1S' })),
      type: Type.Optional(Type.String({ description: '仅按登记类型筛选：FTIR、TGA或DSC，不代表实际图像类型；查型号时优先不传，避免漏掉误标记录' })),
      category: Type.Optional(Type.String({ description: '分类，例如 广俊、中蓝、长春、宝理' })),
      tag: Type.Optional(Type.String({ description: '标签，例如 320、PBT、阻燃剂' })),
      includeImages: Type.Optional(Type.Boolean({ description: '用户要查看图谱图片或任务需要图像分析时设为 true；找记录、核对数量、改标签/名称等元数据时省略。' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => spectrumListResult(params)),
  },
  {
    name: 'analyze_material_properties',
    label: '核对物性与批次统计',
    description: '跨原始工作表按完整型号、批次或表名精确筛选，至少提供一项。覆盖主视图外记录。返回表名与位置、各次实测值、重复测量均值、离散度、测试条件、参考范围和可比性缺项。仅读取，不用于修改定位。',
    parameters: Type.Object({
      model: Type.Optional(Type.String({ maxLength: 150 })),
      batch: Type.Optional(Type.String({ maxLength: 150 })),
      sheet: Type.Optional(Type.String({ maxLength: 100 })),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => {
      const { model, batch, sheet, limit } = params;
      const result = packEvidence(analyzeStoredProperties({ model, batch, sheet, limit }), MAX_TEXT_CHARS);
      return textResult(result);
    }),
  },
  {
    name: 'calculate_polymer_metrics',
    label: '复算材料指标',
    description: 'statistics 计算同条件实测值的均值、极差和样本标准差。ash 复核坩埚灰分。tga_balance 用 plateaus 复算单样 TG 分段失重及终残余。dsc_fraction 用 melting、coldCrystallization、reference、referenceSource 复核独立相含量下界，有独立 phaseCrystallinity 才可估范围。crystallinity 用已知 polymerFraction 计算 DSC 结晶度。color 计算同条件 CIELAB 色差 ΔE76。formulation 按重量份或质量百分数复核配比、批量及有效成分用量。只用用户或已查证数据。',
    parameters: Type.Object({
      operation: Type.String({ enum: ['statistics', 'ash', 'crystallinity', 'color', 'formulation', 'tga_balance', 'dsc_fraction'] }),
      plateaus: Type.Optional(Type.Array(Type.Object({
        label: Type.String({ minLength: 1, maxLength: 100, description: '平台标识，注明可读的温度、时间、气氛或阶段' }),
        remainingPct: Type.Number({ minimum: 0, maximum: 100, description: '相对初始质量的剩余百分数，非累计失重或 DTG' }),
        minPct: Type.Optional(Type.Number({ minimum: 0, maximum: 100, description: '剩余百分数估读下限，与 maxPct 配对' })),
        maxPct: Type.Optional(Type.Number({ minimum: 0, maximum: 100, description: '剩余百分数估读上限' })),
      }, { additionalProperties: false }), { minItems: 1, maxItems: 12, description: '同一条 TG 曲线，从初始 100% 之后依次至终平台，不能合并不同样品。' })),
      calciumCarbonate: Type.Optional(Type.Object({
        endPlateau: Type.String({ minLength: 1, maxLength: 100, description: '该独立阶段终点的 plateaus.label' }),
        identitySource: Type.String({ minLength: 1, maxLength: 300, description: '确认 CaCO₃ 的独立证据' }),
        lossSource: Type.String({ minLength: 1, maxLength: 300, description: '确认该段仅为 CaCO₃ 完全分解逸出 CO₂ 的证据' }),
        completeIsolatedLoss: Type.Boolean(),
      }, { additionalProperties: false, description: '仅 tga_balance 可选。身份、独立失重或完全分解任一未证实时必须省略，不能只凭温区指定。' })),
      phaseCrystallinity: Type.Optional(Type.Object({
        min: Type.Number({ exclusiveMinimum: 0, maximum: 1 }), max: Type.Number({ exclusiveMinimum: 0, maximum: 1 }),
        source: Type.String({ minLength: 1, maxLength: 300, description: '独立于本次焓、同条件目标物相的结晶度依据。没有依据就省略整个 phaseCrystallinity。' }),
      }, { additionalProperties: false })),
      basis: Type.Optional(Type.String({ enum: ['parts', 'wt%'], description: 'parts 为重量份，wt% 为 0–100 质量百分数，不混用' })),
      components: Type.Optional(Type.Array(Type.Object({
        name: Type.String({ minLength: 1, maxLength: 80 }), amount: Type.Number({ minimum: 0 }),
        activeFraction: Type.Optional(Type.Number({ minimum: 0, maximum: 1, description: '该组分内的有效成分质量分数，未知时省略' })),
      }, { additionalProperties: false }), { minItems: 2, maxItems: 30 })),
      batchKg: Type.Optional(Type.Number({ description: '总投料量 kg，需用户明确提供' })),
      values: Type.Optional(Type.Array(Type.Number(), { maxItems: 300 })),
      weighings: Type.Optional(Type.Array(Type.Object({
        cupWeight: Type.Number({ description: '空坩埚重' }), materialWeight: Type.Number({ description: '试样净重' }),
        residueWeight: Type.Number({ description: '灼烧后的坩埚加残余物总重' }),
      }), { maxItems: 100 })),
      melting: Type.Optional(Type.Number({ description: '熔融焓绝对值 J/g' })),
      coldCrystallization: Type.Optional(Type.Number({ description: '冷结晶焓绝对值 J/g' })),
      reference: Type.Optional(Type.Number({ description: '100% 结晶的目标纯聚合物参考焓 J/g' })),
      referenceSource: Type.Optional(Type.String({ maxLength: 300 })),
      polymerFraction: Type.Optional(Type.Number({ description: '目标聚合物质量分数 0 到 1' })),
      targetLab: Type.Optional(Type.Array(Type.Number(), { minItems: 3, maxItems: 3, description: '标样 L*,a*,b*' })),
      sampleLab: Type.Optional(Type.Array(Type.Number(), { minItems: 3, maxItems: 3, description: '试样 L*,a*,b*' })),
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => textResult(materialCalculation(params))),
  },
  {
    name: 'query_property_rows',
    label: '查询物性打版记录',
    description: '按型号、批号或任意关键字查询物性/打版表（主表 processedData）里的记录。型号和批号是模糊匹配，关键字会匹配该行任意字段。',
    promptSnippet: 'query_property_rows: 按型号/批号/关键字查询物性打版记录',
    promptGuidelines: ['本工具只查主视图，按精确型号或批次做材料分析优先使用 analyze_material_properties。'],
    parameters: Type.Object({
      model: Type.Optional(Type.String({ description: '型号，模糊匹配，例如 320G6-B1S' })),
      batch: Type.Optional(Type.String({ description: '批号，模糊匹配，例如 A608011' })),
      keyword: Type.Optional(Type.String({ description: '任意关键字，匹配该行所有字段' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => {
      const matched = filterRows(propertyRows(), params);
      return textResult({
        total: propertyRows().length,
        returned: matched.length,
        rowRefs: matched.map((row, index) => ({ rowRef: rowRef(row), rowIndex: index, model: row['型号'], batch: row['批号'] ?? row['批次'], date: row['日期'] })),
        rows: matched,
      });
    }),
  },
  {
    name: 'query_sheet_rows',
    label: '查询分表数据',
    description: '查询物性数据文件中某个分表的记录。可用分表见 data_overview 的 sheets 字段，例如 测试板、PBT阻燃、PET阻燃、无卤、尼龙、原料、竞品。',
    promptSnippet: 'query_sheet_rows: 查询指定分表的记录',
    promptGuidelines: ['回答分表相关问题时先用 data_overview 确认分表名称。'],
    parameters: Type.Object({
      sheet: Type.String({ description: '分表名称，例如 测试板' }),
      variant: Type.Optional(Type.Union([Type.Literal('merged'), Type.Literal('raw')], {
        description: 'merged（合并后，默认）或 raw（原始表）',
      })),
      keyword: Type.Optional(Type.String({ description: '任意关键字过滤' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => {
      const sheet = sheetRows(params.sheet, params.variant ?? 'merged')
        ?? (!params.variant ? sheetRows(params.sheet, 'raw') : null);
      if (!sheet) return failure(`没有找到分表「${params.sheet}」，可用分表：${sheetNames().join('、')}`);
      const matched = filterRows(sheet.rows, { keyword: params.keyword, limit: params.limit });
      return textResult({
        sheet: sheet.sheet,
        variant: sheet.variant,
        total: sheet.rows.length,
        returned: matched.length,
        rowRefs: matched.map((row, index) => ({ rowRef: rowRef(row), rowIndex: index, model: row['型号'], batch: row['批号'] ?? row['批次'], date: row['日期'] })),
        rows: matched,
      });
    }),
  },
  {
    name: 'list_inspection_reports',
    label: '查询检测报告',
    description: '列出检测报告库中的报告（标题、分类、文件名、备注、时间），可按标题或备注关键字过滤。仅返回报告元信息，不返回 PDF 内容。',
    promptSnippet: 'list_inspection_reports: 查询检测报告元信息',
    parameters: Type.Object({
      keyword: Type.Optional(Type.String({ description: '标题、分类、文件名或备注关键字' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => {
      const reports = listInspectionReports(params);
      return textResult({
        hint: 'openUrl 是报告文件地址，用 Markdown 链接给出，例如 [文件名](openUrl)；工具不返回 PDF 正文。',
        reports: reports.map((report) => ({
          ...report,
          openUrl: appUrl(`/api/inspection-reports/${encodeURIComponent(report.id)}/file`),
        })),
      });
    }),
  },
  {
    name: 'list_office_records',
    label: '查询办事记录',
    description: '查询「办事记录」页面的送样/配色/灰份等记录：项目名、日期、类型、明细表的列名与数据行。可按类型、项目、日期区间或关键字过滤，并返回已有记录类型与总数。',
    promptSnippet: 'list_office_records: 查询办事记录（送样/配色/灰份）与明细表',
    parameters: Type.Object({
      keyword: Type.Optional(Type.String({ description: '项目名、型号、日期或明细内容的任意关键字' })),
      type: Type.Optional(Type.String({ description: '记录类型，例如 sampling' })),
      project: Type.Optional(Type.String({ description: '项目名称关键字，例如 定润' })),
      dateFrom: Type.Optional(Type.String({ description: '起始日期 YYYY-MM-DD' })),
      dateTo: Type.Optional(Type.String({ description: '结束日期 YYYY-MM-DD' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => textResult(listOfficeRecords(params))),
  },
  {
    name: 'list_ash_records',
    label: '查询灰份记录',
    description: '查询「办事记录」页面里的灰份检测记录（客户/名称、日期、批号、每个坩埚的杯重/料重/残重/灰份含量）。可按名称、批号或关键字过滤。',
    promptSnippet: 'list_ash_records: 查询灰份检测记录与每行含量',
    parameters: Type.Object({
      keyword: Type.Optional(Type.String({ description: '客户名称、批号、日期或任意关键字' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => textResult(listAshRecords(params))),
  },
  {
    name: 'query_report_ranges',
    label: '查询报告判定范围',
    description: '查询物性分析页生成报告时使用的型号指标判定范围（型号 + 指标 + 上下限，例如 320G5-B7 灰份 23.0~27.0）。可按型号或关键字过滤。',
    promptSnippet: 'query_report_ranges: 查询型号指标的判定范围',
    promptGuidelines: ['回答「某型号某指标合格范围」时用本工具，不要用物性记录反推。'],
    parameters: Type.Object({
      model: Type.Optional(Type.String({ description: '型号关键字，例如 320G5-B7' })),
      keyword: Type.Optional(Type.String({ description: '指标或其他关键字，例如 灰份' })),
      limit: limitSchema,
    }, { additionalProperties: false }),
    execute: (_id, params) => guard(() => textResult(reportRanges(params))),
  },
];

export const businessToolsFor = (context = {}) => [
  {
    name: 'read_inspection_report',
    label: '提取检测报告正文',
    description: '根据 list_inspection_reports 返回的精确 id 读取检测报告 PDF 文字层和页码。每次最多 20 页、18000 字，需检查 truncated 和空白页。扫描件、图表和印章不能靠文字层判断。',
    parameters: Type.Object({
      id: Type.String({ minLength: 1, maxLength: 160 }), startPage: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })),
    }, { additionalProperties: false }),
    execute: (_id, params, signal) => guard(async () => textResult(JSON.stringify(await readInspectionReport(context, params, signal)))),
  },
  ...businessToolsBase.map(tool => tool.name === 'list_spectrum_records'
    ? { ...tool, execute: (_id, params) => guard(() => spectrumListResult(params, context)) } : tool),
  ...spectrumImageTools(context), ...projectTools(context), ...businessWriteTools(context), ...outputFileTools(context),
];
export const businessTools = businessToolsFor();
