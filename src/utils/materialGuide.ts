import { escapeHtml } from './html';
import { MATERIAL_SOURCES, SAMPLE_RELATIONS, SPECTRUM_REPORT, materialLabel, materialTitle, type MaterialContext } from './materialContext';

export type Guide = { title: string; detail: string; icon: string; question: string; inputs: string[][] };
export const CONSULTATIONS: Guide[][] = [
  [
    { title: '选材与替代', detail: '按工况筛选，比较替代风险', icon: 'ti-flask',
      question: '请按硬约束筛选材料或替代牌号，比较候选方案的优缺点、加工适配与成本影响，列出核验资料和样件验证计划。',
      inputs: [['零件与用途','例如户外连接器、薄壁壳体'],['现用材料与工艺','树脂、牌号、增强体系、成型方法'],['使用工况','温度、湿度、介质、载荷、壁厚'],['必须满足的要求','尺寸、强度、阻燃等级、外观、成本或客户规范']] },
    { title: '注塑缺陷诊断', detail: '从现象定位原因，设计试模', icon: 'ti-adjustments',
      question: '请针对注塑缺陷，按可能性和排查成本列出原因、证据与反证，给出一次只改变一个因素的试模步骤、观察指标和停止条件。',
      inputs: [['材料与零件','牌号、色号、壁厚、浇口位置'],['缺陷与分布','银丝、缩痕、翘曲或开裂，位置和出现比例'],['当前条件','干燥、料温、模温、保压和周期'],['正常对照与近期变化','批次、回料比例、设备、模具或环境']] },
    { title: '改性与挤出', detail: '配方平衡、分散与工艺验证', icon: 'ti-settings',
      question: '请分析基体和各组分的作用及制约。用材料计算工具复核配比合计，给出总投料量时换算各组分质量。区分材料、分散和加工因素，安排带对照的最小验证方案。',
      inputs: [['基体和现有配方','各组分重量份或质量百分数、总投料 kg、母粒有效含量'],['目标与短板','要提高的指标、不可牺牲的性能'],['设备与工艺','喂料、挤出、排气、造粒与干燥情况'],['已有现象','断条、黑点、析出、批次波动或测试值']] },
    { title: '配色与色差', detail: '复算 ΔE，定位颜色漂移', icon: 'ti-bulb',
      question: '先核实测试条件，再用材料计算工具复算 ΔE*ab（1976），解释明度和偏色方向，提出小样验证顺序。未指定公差时不判合格。',
      inputs: [['材料与颜色','树脂、底色、色母比例及试样厚度'],['标样 L*、a*、b*','依次填写三个数值'],['试样 L*、a*、b*','依次填写三个数值'],['测量条件与公差','光源、观察者角度、测量几何及客户判定方式']] },
    { title: '客户技术答复', detail: '将检测依据整理为客户能直接理解的回复', icon: 'ti-file-text',
      question: '请写一份简明的客户技术答复，分开已验证结果、适用边界和待确认事项。隐去内部数据、配方和无关客户信息，不承诺未验证的性能。',
      inputs: [['客户问题','客户希望解决什么问题'],['产品与用途','材料、应用场景与当前限制'],['可对外说明的证据','实测结果、规格或已确认的资料']] },
  ],
  [
    { title: '批次稳定性', detail: '比较波动与复测优先级', icon: 'ti-chart-bar',
      question: '按原始分表核对型号与批次，分开平行测量和不同批次，计算均值、极差及样本标准差。注明缺失项、不可比较条件及最小复测计划。',
      inputs: [['完整型号','填写平台实际型号'],['批次和工作表','指定批次或分表范围'],['关注指标','例如拉伸强度、弯曲模量、熔体流动速率'],['判定依据','客户范围、单位和测试条件']] },
    { title: '图谱成分报告', detail: 'FTIR、DSC、TGA 联判与含量估算', icon: 'ti-chart-line',
      question: '优先使用本次上传的图谱。没有附件时，按指定编号或牌号检索并读取实际原图。' + SPECTRUM_REPORT,
      inputs: [['图谱来源','图谱库准确编号、牌号或本次上传的附件'],['样品与批次','哪些图来自同一份样品，哪些需要分别分析'],['已知条件','气氛、升温程序、制样方式、标定或灰分数据']] },
    { title: '灰分复核', detail: '按坩埚复算，核查称量差异', icon: 'ti-clipboard-list',
      question: '请用材料计算工具按空坩埚重、试样净重、灼烧后总重复算灰分，标明无效称量、离散度和需要复核的步骤，不把灰分直接当作玻纤含量。',
      inputs: [['样品或批号','平台批号或样品名称'],['称量数据','每组按空重、试样净重、灼烧后总重填写，注明单位'],['测试条件','灼烧方法、温度、时长与恒重情况']] },
    { title: 'DSC 结晶度', detail: '热史、参考焓和质量分数修正', icon: 'ti-chart-line',
      question: '请核对 DSC 的升温段、焓值基准与参考来源，资料充分后用材料计算工具复算结晶度，给出公式、代入过程和结果限制。不要补造缺失参数。',
      inputs: [['树脂与升温程序','目标聚合物，首次或二次升温'],['熔融焓与冷结晶焓','按试样总质量计的两个焓值，单位 J/g'],['完全结晶参考焓及来源','目标聚合物参考值 J/g，注明出处'],['目标聚合物质量分数','输入 0 到 1 的分数，注明配方依据']] },
    { title: '检测报告复核', detail: '核对页码、单位、判定依据与证据缺口', icon: 'ti-files',
      question: '读取指定报告正文，逐项核对测试标准、试样条件、单位和结论。给出原文页码并标明缺失、截断或需要核验的字段。',
      inputs: [['报告标识','平台报告标题，或说明使用本次上传的附件'],['需核对的内容','指定性能、批次、页码或客户规格']] },
  ],
];

export function buildConsultation(guide: Guide, values: string[]) {
  const details = guide.inputs.flatMap(([label], i) => values[i]?.trim() ? [label + '　' + values[i].trim()] : []);
  return [guide.question, ...details].join('\n');
}

export function sourceCard(context: MaterialContext) {
  const meta = MATERIAL_SOURCES[context.kind];
  const spectra = context.kind === 'spectrum';
  const labels = context.items.map((item, index) => {
    const extra = item.sheet ? item.sheet + ' · 记录 ' + (item.index! + 1) : item.id;
    return `<li><strong>${spectra ? '选图 ' + (index + 1) + '　' : ''}${escapeHtml(materialLabel(item))}</strong><span>${escapeHtml(extra || '')}</span></li>`;
  }).join('');
  return `<div class="material-source-header">
    <span class="ai-analysis-sample-icon"><i class="ti ${meta.icon}" aria-hidden="true"></i></span>
    <div><h2>${escapeHtml(spectra ? '图谱分析 · 已选 ' + context.items.length + ' 张' : context.items.length > 1 ? materialTitle(context) : meta.name)}</h2><p>每次发送都会重读${spectra ? '所选原图' : '资料'}交给当前模型，公开搜索已关闭。</p></div>
    <button type="button" data-source-back>返回来源</button>
  </div>
  <div class="material-source-goals" role="group" aria-label="分析目标">
    ${meta.goals.map(([label], i) => `<button type="button" data-source-goal="${i}" aria-pressed="${i === 0}">${label}</button>`).join('')}
  </div>
  ${spectra && context.items.length > 1 ? `<label class="material-sample-relation">样品关系
    <select data-sample-relation>${SAMPLE_RELATIONS.map(([label], i) => `<option value="${i}">${label}</option>`).join('')}</select>
  </label>` : ''}
  <ol class="material-source-list">${labels}</ol>
  ${spectra ? '<p class="material-source-fields">可在问题中补充样品编号、气氛切换、升降温程序或标定数据。无法定量的项目会说明原因。</p>' : ''}
  ${context.fields?.length ? '<p class="material-source-fields">对比指标　' + escapeHtml(context.fields.join('、')) + '</p>' : ''}`;
}
