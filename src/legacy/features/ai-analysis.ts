/**
 * AI 分析页面（服务端 pi 内核）。
 *
 * 页面只做三件事：发问题、订阅事件流、把增量渲染成结果。
 * 取数、模型调用、密钥都在服务端，页面不接触数据查询。
 */
import { getLegacyApp } from '../core/app-context';
import { AiCloudHistory } from '../../utils/aiCloudHistory';
import { MATERIAL_SOURCES, SAMPLE_RELATIONS, SPECTRUM_REPORT, isSpectrumReportPrompt, materialLabel, materialTitle, parseMaterialContext, type MaterialContext } from '../../utils/materialContext';
import type { AnalysisEntryOptions } from '../../utils/aiEntry';
import { buildConsultation, CONSULTATIONS, sourceCard, type Guide } from '../../utils/materialGuide';
import { aiAnalysis, type AiAttachment, type AiModelOption, type AiRunEvent, type AiUsage, type AiSpectrumGallery } from '../../services/ai-analysis';
import { renderAiMarkdown } from '../../utils/aiMarkdown';
import { formatAiResponseMetrics } from '../../utils/aiResponseMetrics';
import { parseAiProjectAction, renderAiProjectActions, type AiProjectAction } from '../../utils/aiProjectActions';
import { parseBusinessProposal, renderBusinessActions } from '../../utils/aiBusinessActions';
import { submitBusinessAction, type BusinessProposal } from '../../services/business-actions';
import { refreshBusinessData } from '../../utils/refreshBusinessData';
import { patchAiChildren, patchAiTurn } from '../../utils/aiStreamDom';
import { mountAiImagePreview } from '../../utils/aiImagePreview';
import { mountAiFilePreview } from '../../utils/aiFilePreview';
import { mountAiCodePreview } from '../../utils/aiCodePreview';
import { parseAiFile, renderAiFileCard, type AiFile } from '../../utils/aiFiles';
import '../../styles/pages/ai-files.css';
import '../../styles/pages/ai-analysis.css';
import '../../styles/pages/ai-business-actions.css';
import { isSpectrumMetadataTask, parseSpectrumGallery, selectSpectrumGalleries, spectrumImagePrefixes, renderSpectrumGalleries } from '../../utils/aiSpectrumGallery';

(function () {
  'use strict';

  const App = getLegacyApp();
  if (!App) return;

  let sessionsKey = ''; // Bound to the authenticated account on init; never import unowned v1 history.
  let modelPrefKey = '';
  let webSearchPrefKey = '';
  let activeRunKey = '';
  const MAX_SESSIONS = 20;
  const PAINT_INTERVAL_MS = 110;
  const MAX_RECONNECTS = 2;

  // 示例问题只使用页面真实存在的字段与页面：物性表（型号/批次/灰份/拉伸强度）、
  // 图谱库（FTIR/TGA/DSC、编号/分类/日期）、检测报告（标题/分类/时间/文件）、
  // 办事记录中的灰份检测（名称/批号/坩埚灰份）。不要写入不存在的模块或字段。
  const SAMPLES = [
    { title: '查物性记录', detail: '汇总近期批次与检测指标', icon: 'ti-table-search', question: '最近 20 条物性记录，按日期列出型号、批次、灰份和拉伸强度。' },
    { title: '查材料图谱', detail: '检索并展示近期 DSC 图谱', icon: 'ti-chart-line', question: '找一下最近的 DSC 图谱，列出编号、分类和日期，并把图片展示出来。' },
    { title: '查检测报告', detail: '查找报告与原始文件', icon: 'ti-files', question: '最近有哪些检测报告？列出标题、分类、时间和可以打开的文件。' },
    { title: '查灰份记录', detail: '按批号查看各坩埚灰份', icon: 'ti-clipboard-list', question: '最近的灰份检测记录有哪些？列出名称、批号和各坩埚的灰份含量。' },
    { title: '生成产品报告', detail: '根据实测数据整理 PDF 分析报告', icon: 'ti-file-text', question: '我想使用内置产品分析参考模板生成 PDF 报告。请先确认我要分析的型号或样品，再根据实际查询到的资料组织章节，区分实测与推断，不补造缺失试验。' },
  ];

  type ToolStep = { id?: string; name: string; status: 'running' | 'done' | 'error' | 'stopped'; result?: string; args?: unknown };
  type TurnState = 'streaming' | 'done' | 'error' | 'stopped';
  type Turn = {
    role: 'user' | 'assistant';
    text: string;
    thinking?: string;
    attachments?: AiAttachment[];
    artifacts?: AiFile[];
    retiredBusinessChange?: boolean;
    businessProposals?: BusinessProposal[];
    projectActions?: AiProjectAction[];
    spectrumGalleries?: AiSpectrumGallery[];
    /** 工具调用前的说明（模型偶尔会输出，单独降级展示，不混进正式回答）。 */
    plan?: string;
    tools: ToolStep[];
    state: TurnState;
    error?: string;
    notice?: string;
    usage?: AiUsage | null;
    startedAt?: number;
    firstTextAt?: number;
    finishedAt?: number;
  };
  type Session = { id: string; title: string; turns: Turn[]; updatedAt: number; materialContext?: MaterialContext };
  type RunningTask = { runId: string; sessionId: string; lastSeq: number; controller: AbortController };
  type FollowupChip = { label: string; prompt: string; icon: string };

  let sessions: Session[] = [];
  let cloudHistory: AiCloudHistory<Session> | null = null;
  let historyReady: Promise<void> = Promise.resolve();
  let historyLoading = false;
  let historyStatus = '正在读取云端历史…';
  let historyQuery = '';
  let activeId = '';
  let deleteCandidateId = '';
  let renamingId = '';
  let running: RunningTask | null = null;
  let lastPaint = 0;
  let paintTimer = 0;
  let bindings: AbortController | null = null;
  let modelOptions: AiModelOption[] = [];
  let defaultModelInput: string[] = [];
  let webSearchEnabled = true;
  let guideSection = 0;
  let selectedGuide: Guide | undefined;
  let pendingSessionId = '';
  let sourceSupport: 'checking' | 'available' | 'outdated' | 'unavailable' = 'checking';
  let modelReady: Promise<void> = Promise.resolve();
  let unmountImagePreview: (() => void) | null = null;
  let unmountFilePreview: (() => void) | null = null;
  let unmountCodePreview: (() => void) | null = null;
  let refs: Record<string, any> = {};
  const copyResetState = new WeakMap<HTMLButtonElement, { html: string; label: string; timer: number }>();

  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const escapeHtml = (value: unknown) => App.utils?.escapeHtml?.(value) ?? String(value ?? '');
  const markdown = (value: string, galleries: AiSpectrumGallery[] = [], artifacts: AiFile[] = [], hideSpectrumImages = false) => renderAiMarkdown(value, { copyTables: true, resolveUrl: aiAnalysis.resolveAssetUrl, managedSpectrumPrefixes: spectrumImagePrefixes(galleries), managedFileUrls: artifacts.map(file => file.url), hideSpectrumImages });
  const uid = () => (typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `ai-${Date.now()}-${Math.random().toString(16).slice(2)}`);

  const formatTime = (value: number) => {
    const date = new Date(value);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const formatTokens = (usage?: AiUsage | null) => {
    const total = Number(usage?.totalTokens || 0);
    if (!total) return '';
    const parts = [`${total.toLocaleString('zh-CN')} tokens`];
    if (usage?.input) parts.push(`输入 ${usage.input}`);
    if (usage?.output) parts.push(`输出 ${usage.output}`);
    return parts.join(' · ');
  };

  const buildSessionTitle = (prompt: string, attachments: AiAttachment[] = []) => {
    const clean = String(prompt || '').replace(/\s+/g, ' ').trim();
    if (!clean) return (attachments[0]?.name || '附件分析').slice(0, 28);
    const stripped = clean.replace(/^(?:请帮我|帮我|请问|请|我想|查一下|找一下|看一下|看看)\s*/u, '').trim();
    const candidate = stripped.length >= 2 ? stripped : clean;
    return candidate.length > 28 ? `${candidate.slice(0, 27)}…` : candidate;
  };

  const activeSession = () => sessions.find((item) => item.id === activeId) || null;
  const activeSource = () => activeSession()?.materialContext;

  const isAiPageActive = () => Boolean(document.querySelector('.ai-analysis-page.active'));

  const syncRunningNavBadge = (active: boolean) => {
    const navBtn = document.querySelector<HTMLElement>('.sidebar .nav-item[data-page="ai-analysis"]');
    if (!navBtn) return;
    if (active) navBtn.dataset.aiRunning = '1';
    else delete navBtn.dataset.aiRunning;
  };

  const saveActiveRunSnapshot = (task: RunningTask | null) => {
    if (!activeRunKey) return;
    try {
      if (!task || !task.runId) sessionStorage.removeItem(activeRunKey);
      else sessionStorage.setItem(activeRunKey, JSON.stringify({ runId: task.runId, sessionId: task.sessionId, lastSeq: task.lastSeq, updatedAt: Date.now() }));
    } catch { /* sessionStorage unavailable */ }
  };

  const readActiveRunSnapshot = (): { runId: string; sessionId: string; lastSeq: number; updatedAt: number } | null => {
    if (!activeRunKey) return null;
    try {
      const raw = sessionStorage.getItem(activeRunKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.runId || !parsed?.sessionId) return null;
      if (Date.now() - Number(parsed.updatedAt || 0) > 15 * 60_000) {
        sessionStorage.removeItem(activeRunKey);
        return null;
      }
      return { runId: String(parsed.runId), sessionId: String(parsed.sessionId), lastSeq: Math.max(0, Number(parsed.lastSeq) || 0), updatedAt: Number(parsed.updatedAt) || 0 };
    } catch {
      return null;
    }
  };

  const loadSessions = (cloud?: unknown) => {
    try {
      if (!sessionsKey) return [];
      const raw = cloud === undefined ? localStorage.getItem(sessionsKey) : null;
      const parsed = cloud ?? (raw ? JSON.parse(raw) : []);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item: any) => item && typeof item.id === 'string' && Array.isArray(item.turns))
        .map((item: any) => ({
          id: item.id,
          title: String(item.title || '历史分析'),
          materialContext: parseMaterialContext(item.materialContext),
          updatedAt: Number(item.updatedAt) || Date.now(),
          turns: item.turns
            .filter((turn: any) => turn && (turn.role === 'user' || turn.role === 'assistant'))
            .map((turn: any) => ({
              role: turn.role,
              text: String(turn.text || ''),
              thinking: turn.thinking ? String(turn.thinking) : '',
              attachments: Array.isArray(turn.attachments) ? turn.attachments : [],
              artifacts: Array.isArray(turn.artifacts) ? turn.artifacts.map(parseAiFile).filter(Boolean).slice(-8) : [],
              plan: turn.plan ? String(turn.plan) : '',
              tools: Array.isArray(turn.tools) ? turn.tools.map((tool: ToolStep) => ({ ...tool, status: tool.status === 'running' ? 'stopped' : tool.status })) : [],
              state: turn.state === 'streaming' ? 'stopped' : (turn.state || 'done'),
              error: turn.error,
              usage: turn.usage ?? null,
              startedAt: Number(turn.startedAt) || undefined,
              firstTextAt: Number(turn.firstTextAt) || undefined,
              finishedAt: Number(turn.finishedAt) || undefined,
              projectActions: Array.isArray(turn.projectActions) ? turn.projectActions.map(parseAiProjectAction).filter(Boolean) : [],
              retiredBusinessChange: Boolean(turn.retiredBusinessChange || turn.proposals?.length),
              businessProposals: Array.isArray(turn.businessProposals) ? turn.businessProposals.map(parseBusinessProposal).filter(Boolean) : [],
              spectrumGalleries: Array.isArray(turn.spectrumGalleries) ? turn.spectrumGalleries.map(parseSpectrumGallery).filter(Boolean).slice(-10) : [],
            })),
        }));
    } catch {
      return [];
    }
  };

  const persistSessions = (deletedId?: string) => {
    if (!sessionsKey) return;
    try {
      const trimmed = [...sessions]
        .filter(session => session.turns.length)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_SESSIONS)
        .map((session) => ({ ...session, turns: session.turns.slice(-40) }));
      cloudHistory?.save(trimmed, deletedId);
      localStorage.setItem(sessionsKey, JSON.stringify(trimmed));
    } catch {
      /* 存储不可用时不影响本次分析 */
    }
  };

  const createSession = (): Session => ({ id: uid(), title: '新分析', turns: [], updatedAt: Date.now() });

  const refreshRefs = () => {
    refs = {
      shell: el('aiAnalysisShell'),
      title: el('aiAnalysisTitle'),
      sessions: el('aiAnalysisSessions'),
      newBtn: el('aiAnalysisNewBtn'),
      historyBtn: el('aiAnalysisHistoryBtn'),
      history: el('aiAnalysisHistory') as HTMLDialogElement | null,
      historyClose: el('aiAnalysisHistoryClose'),
      historySearch: el<HTMLInputElement>('aiAnalysisHistorySearch'),
      samples: el('aiAnalysisSamples'),
      welcome: document.querySelector('.ai-analysis-welcome'),
      guideDialog: el<HTMLDialogElement>('aiGuideDialog'),
      source: el('aiMaterialSource'),
      sourceStrip: el('aiSourceStrip'),
      pending: el<HTMLButtonElement>('aiPendingSource'),
      thread: el('aiAnalysisThread'),
      latest: el<HTMLButtonElement>('aiAnalysisLatest'),
      empty: el('aiAnalysisEmpty'),
      form: el('aiAnalysisForm') as HTMLFormElement | null,
      input: el('aiAnalysisInput') as HTMLTextAreaElement | null,
      attachments: el('aiAnalysisAttachments'),
      attachBtn: el('aiAnalysisAttachBtn') as HTMLButtonElement | null,
      fileInput: el('aiAnalysisFileInput') as HTMLInputElement | null,
      webSearchToggle: el<HTMLButtonElement>('aiAnalysisWebSearchToggle'),
      visionBadge: el('aiAnalysisVisionBadge'),
      sendBtn: el('aiAnalysisSendBtn') as HTMLButtonElement | null,
      model: el<HTMLSelectElement>('aiAnalysisModel'),
      modelWarning: el('aiAnalysisModelWarning'),
      stopBtn: el('aiAnalysisStopBtn') as HTMLButtonElement | null,
    };
  };

  const MAX_ATTACHMENTS = 4;
  const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
  type PendingAttachment = { file: File; preview: string; status?: 'idle' | 'uploading' | 'done' | 'error' };
  let pendingAttachments: PendingAttachment[] = [];
  let uploading = false;
  const localImages = new Map<string, string>();
  const drafts = new Map<string, { text: string; files: PendingAttachment[] }>();
  const releaseFiles = (files: PendingAttachment[]) => files.forEach(({ preview }) => {
    if (preview) URL.revokeObjectURL(preview);
  });
  let uploadDoneCount = 0;
  let uploadTotalCount = 0;
  let attachmentError = '';

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
    return `${Math.round(bytes / 104857.6) / 10} MB`;
  };

  const updateLatest = () => {
    const thread = refs.thread;
    if (thread && refs.latest) refs.latest.hidden = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  };

  const scrollThread = (force = false) => {
    const thread = refs.thread as HTMLElement | null;
    if (!thread || thread.hidden) return;
    const nearBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 160;
    if (force || nearBottom) thread.scrollTop = thread.scrollHeight;
    updateLatest();
  };

  const toolQuery = (tool: ToolStep) => {
    const args = tool.args && typeof tool.args === 'object' ? tool.args as Record<string, unknown> : null;
    if (!args) return '';
    const preferred = args.query ?? args.keyword ?? args.model ?? args.pattern ?? args.sheet ?? args.category ?? args.tag ?? args.name ?? args.id;
    const value = typeof preferred === 'string' && preferred.trim()
      ? preferred.trim()
      : String(Object.values(args).find((item) => typeof item === 'string' && item.trim()) || '').trim();
    return value.length > 56 ? `${value.slice(0, 55)}…` : value;
  };

  const SEARCH_TOOLS = new Set(['web_search', 'url_context']);

  const groupTools = (tools: ToolStep[]) => {
    const groups: { name: string; items: ToolStep[]; first: number }[] = [];
    tools.forEach((tool, index) => {
      const last = groups[groups.length - 1];
      if (last && last.name === tool.name && SEARCH_TOOLS.has(tool.name)) last.items.push(tool);
      else groups.push({ name: tool.name, items: [tool], first: index });
    });
    return groups;
  };

  const groupStatus = (items: ToolStep[]): ToolStep['status'] => {
    if (items.some((tool) => tool.status === 'running')) return 'running';
    if (items.some((tool) => tool.status === 'done')) return 'done';
    if (items.some((tool) => tool.status === 'error')) return 'error';
    return 'stopped';
  };

  const groupHint = (items: ToolStep[]) => {
    const queries = items.map(toolQuery).filter(Boolean).join('、');
    return queries.length > 56 ? `${queries.slice(0, 55)}…` : queries;
  };

  const toolIcon = (name: string) => {
    if (name === 'web_search') return 'ti-world-search';
    if (name === 'url_context') return 'ti-file-search';
    if (name.includes('spectrum')) return 'ti-chart-line';
    if (name.includes('report_ranges')) return 'ti-clipboard-list';
    if (name.includes('inspection')) return 'ti-files';
    if (name.includes('office') || name.includes('ash')) return 'ti-clipboard-list';
    if (name.startsWith('query_sheet')) return 'ti-table';
    if (name.startsWith('query_property')) return 'ti-table-search';
    return 'ti-database-edit';
  };

  const renderTools = (turn: Turn, turnIndex: number) => {
    if (!turn.tools.length) return { control: '', panel: '' };
    const executing = turn.state === 'streaming' && turn.tools.some((tool) => tool.status === 'running');
    const failures = turn.tools.filter((tool) => tool.status === 'error').length;
    const stopped = turn.tools.filter((tool) => tool.status === 'stopped').length;
    const names = new Set(turn.tools.map((tool) => tool.name));
    const sameTool = names.size === 1 && turn.tools.length > 1;
    const label = executing ? (sameTool ? `正在执行 ${turn.tools.length} 次${aiAnalysis.toolLabel(turn.tools[0].name)}` : `正在执行 ${turn.tools.length} 项工具调用`)
      : turn.state === 'stopped' ? `已停止 · ${turn.tools.length} 项工具调用`
      : failures || stopped ? `已执行 ${turn.tools.length} 项工具调用`
      : sameTool ? `已完成 ${turn.tools.length} 次${aiAnalysis.toolLabel(turn.tools[0].name)}`
      : `已完成 ${turn.tools.length} 项工具调用`;
    const indicator = executing ? '<span class="ai-execution-pulse" aria-hidden="true"></span>' : '';
    const control = `<button class="ai-analysis-tools-summary" type="button" data-tools-toggle aria-expanded="${executing}" aria-controls="ai-tools-${turnIndex}">${indicator}<span>${label}</span>${failures ? `<span class="ai-analysis-tools-failures">${failures} 项失败</span>` : ''}<i class="ti ti-chevron-right ai-analysis-tools-chevron" aria-hidden="true"></i></button>`;
    const panel = `<details class="ai-analysis-tools" id="ai-tools-${turnIndex}" data-disclosure="tools" data-executing="${executing}" ${executing ? 'open' : ''}>
      <summary hidden>${label}${failures ? ` · ${failures} 项失败` : ''}</summary>
      <div class="ai-analysis-tools-list">${groupTools(turn.tools).map((group) => {
      const status = groupStatus(group.items);
      const state = status === 'running' ? '进行中' : status === 'error' ? '失败' : status === 'stopped' ? '已停止' : '已完成';
      const stateClass = status === 'running' ? 'is-running' : status === 'error' ? 'is-error' : status === 'stopped' ? 'is-stopped' : 'is-done';
      const statusIcon = status === 'running' ? 'ai-tool-running' : status === 'error' ? 'ti ti-alert-triangle' : status === 'stopped' ? 'ti ti-player-stop-filled' : 'ti ti-check';
      const hint = group.items.length > 1 ? groupHint(group.items) : toolQuery(group.items[0]);
      const label = escapeHtml(aiAnalysis.toolLabel(group.name));
      const line = `<i class="ti ${toolIcon(group.name)} ai-tool-kind" aria-hidden="true"></i><span class="ai-analysis-tool-label">${label}</span><span class="ai-analysis-tool-hint">${escapeHtml(hint)}</span><span class="ai-analysis-tool-state" title="${state}"><span class="${statusIcon}" aria-hidden="true"></span><span class="ai-sr-only">${state}</span></span>`;
      const result = group.items.length === 1 ? group.items[0].result : undefined;
      if (!result) return `<div class="ai-analysis-tool ${stateClass}" data-ui-key="tool-${group.first}"><div class="ai-analysis-tool-line">${line}</div></div>`;
      return `<details class="ai-analysis-tool ${stateClass}" data-disclosure="tool-${group.first}"><summary class="ai-analysis-tool-line" aria-label="${label}，${state}，展开结果">${line}<i class="ti ti-chevron-right ai-analysis-tool-chevron" aria-hidden="true"></i></summary><pre>${escapeHtml(result)}</pre></details>`;
    }).join('')}${turn.plan ? `<details class="ai-analysis-plan" data-disclosure="plan"><summary>处理过程</summary><p>${escapeHtml(turn.plan)}</p></details>` : ''}</div></details>`;
    return { control, panel };
  };

  const renderThinking = (turn: Turn, executing: boolean) => {
    const content = turn.thinking?.trim();
    if (!content) return '';
    const active = turn.state === 'streaming' && !turn.text && !executing;
    return `<details class="ai-analysis-thinking" data-disclosure="thinking" data-thinking-active="${active}" ${active ? 'open' : ''}>
      <summary><i class="ti ti-bulb" aria-hidden="true"></i><span>${active ? '正在深度思考…' : '已深度思考'}</span><i class="ti ti-chevron-right ai-analysis-thinking-chevron" aria-hidden="true"></i></summary>
      <div class="ai-analysis-thinking-body">${escapeHtml(content)}</div>
    </details>`;
  };

  const buildFollowups = (turn: Turn, isLastTurn: boolean): FollowupChip[] => {
    if (!isLastTurn || running || turn.state !== 'done' || turn.text.trim().length < 20) return [];
    if ((turn.businessProposals || []).some((item) => item.status === 'pending')) return [];
    if ((turn.projectActions || []).some((item) => item.status === 'pending')) return [];
    const names = new Set(turn.tools.map((tool) => tool.name));
    const source = activeSource();
    if (source) {
      const question = activeSession()?.turns.at(-2)?.text || '';
      const goals = MATERIAL_SOURCES[source.kind].goals.filter(([, prompt]) => !question.includes(prompt))
        .map(([label, prompt]) => ({ label, prompt, icon: MATERIAL_SOURCES[source.kind].icon }));
      if (source.kind === 'spectrum' && source.items.length > 1 && !question.includes(SAMPLE_RELATIONS[1][1])) {
        goals.push({ label: '同一样品联判', prompt: SPECTRUM_REPORT + '\n' + SAMPLE_RELATIONS[1][1], icon: MATERIAL_SOURCES.spectrum.icon });
      }
      return goals;
    }
    if (names.has('analyze_material_properties') || names.has('query_property_rows') || names.has('query_sheet_rows')) {
      return [
        { label: '查看相关图谱', prompt: '基于以上型号，查询对应的 DSC、TGA、FTIR 图谱并展示。', icon: 'ti-chart-line' },
        { label: '整理对比表格', prompt: '把上述查询结果整理成横向对比表格，标出差异最大的关键指标。', icon: 'ti-table' },
        { label: '生成产品报告', prompt: '基于以上已查数据，使用内置产品分析参考模板生成 PDF 报告。', icon: 'ti-file-text' },
      ];
    }
    if (names.has('list_spectrum_records') || names.has('read_spectrum_image')) {
      return [
        { label: '关联物性数据', prompt: '查询上述图谱对应型号的物性记录，结合谱图特征总结性能表现。', icon: 'ti-table-search' },
        { label: '总结特征峰差异', prompt: '对照以上核验的图谱，总结主要特征峰/热转变温度与可能差异原因。', icon: 'ti-bulb' },
      ];
    }
    if (names.has('list_ash_records') || names.has('list_office_records')) {
      return [
        { label: '分析数据波动', prompt: '统计以上记录的数值波动与异常项，给出复测或工艺关注建议。', icon: 'ti-chart-bar' },
        { label: '导出 Excel 表格', prompt: '将以上已查询的记录整理并导出为 Excel（xlsx）文件。', icon: 'ti-file-spreadsheet' },
      ];
    }
    if (names.has('read_inspection_report') || names.has('list_inspection_reports')) {
      return [
        { label: '查对应物性记录', prompt: '查询以上检测报告对应型号在平台中的物性打版记录。', icon: 'ti-table-search' },
        { label: '导出报告清单', prompt: '将以上检测报告按分类与时间整理并导出为 Excel（xlsx）文件。', icon: 'ti-file-spreadsheet' },
      ];
    }
    if (turn.text.trim().length >= 120) {
      return [
        { label: '提炼核心要点', prompt: '把上述结论提炼成 3-5 条可直接发给同事的简明要点。', icon: 'ti-list-check' },
        { label: '整理成对比表格', prompt: '把以上分析内容整理成结构化表格，方便横向对照。', icon: 'ti-table' },
      ];
    }
    return [];
  };

  const renderMessageImage = (id: string, address: string, title: string) => {
    const url = escapeHtml(address), name = escapeHtml(title);
    return `<a class="ai-analysis-message-image" data-upload-id="${escapeHtml(id)}" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="打开图片：${name}"><img src="${url}" alt="${name}" loading="lazy" decoding="async"></a><button hidden class="ai-image-retry" type="button" title="${name}"><span>${name}</span>图片加载失败 · 重试</button>`;
  };

  const renderUserAttachment = (attachment: AiAttachment) => {
    if (attachment.kind === 'image' && attachment.url) return renderMessageImage(attachment.id, aiAnalysis.resolveAssetUrl(attachment.url), attachment.name || '附件');
    return renderAiFileCard(attachment, aiAnalysis.resolveAssetUrl);
  };

  const renderTurnSource = (source: MaterialContext) => {
    if (source.kind === 'spectrum') {
      const figures = source.items.map((item, index) => {
        const title = '选图 ' + (index + 1) + '　' + materialLabel(item);
        const id = item.id!;
        return `<figure>${renderMessageImage('spectrum:' + id, aiAnalysis.spectrumOriginalUrl(id), title)}
          <figcaption>${escapeHtml(title)}<small>${escapeHtml(id)}</small></figcaption></figure>`;
      }).join('');
      return `<details class="material-turn-source material-turn-spectra" data-disclosure="selected-spectra"><summary>查看图谱库原图 · ${source.items.length} 张</summary>
        <div class="material-turn-figures">${figures}</div></details>`;
    }
    return `<details class="material-turn-source"><summary>${escapeHtml(materialTitle(source))}</summary>
      ${source.items.map(item => `<div>${escapeHtml([materialLabel(item), item.sheet, item.id].filter(Boolean).join(' · '))}</div>`).join('')}
      ${source.fields?.length ? `<div>${escapeHtml(source.fields.join('、'))}</div>` : ''}</details>`;
  };

  const renderTurn = (turn: Turn, index: number, allTurns: Turn[] = activeSession()?.turns || []) => {
    const source = activeSource();
    if (turn.role === 'user') {
      const sourceTag = source && index === 0 ? renderTurnSource(source) : '';
      return `<article class="ai-analysis-turn is-user" data-turn="${index}">
        <div class="ai-analysis-bubble">${sourceTag}${turn.attachments?.length ? `<div class="ai-analysis-message-attachments">${turn.attachments.map(renderUserAttachment).join('')}</div>` : ''}<div class="ai-analysis-text">${escapeHtml(turn.text).replace(/\n/g, '<br>')}</div></div>
      </article>`;
    }
    const tools = renderTools(turn, index);
    const evidence = turn.tools.filter(tool => tool.result && (tool.name === 'read_user_document' ||
      (source && tool.status === 'done' && (tool.args as { selected?: number })?.selected))).map(tool => tool.result).join(' ');
    const executing = turn.tools.some((tool) => tool.status === 'running');
    const stateText = turn.state === 'error' ? '未完成' : turn.state === 'stopped' ? '已停止'
      : turn.state === 'streaming' ? turn.notice || (executing ? '' : turn.text ? '正在生成' : turn.thinking ? '正在思考' : turn.tools.length ? '正在整理回答' : '正在处理') : '';
    const state = stateText ? `<span class="ai-analysis-state" role="status">${turn.state === 'streaming' ? '<span class="ai-status-dot" aria-hidden="true"></span>' : ''}${escapeHtml(stateText)}</span>` : '';
    const question = allTurns.slice(0, index).reverse().find(item => item.role === 'user')?.text || '';
    const isLastTurn = index === allTurns.length - 1;
    const missingPdf = source?.kind === 'spectrum' && turn.state === 'done' && isSpectrumReportPrompt(question)
      && !turn.artifacts?.some(file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    const proposals = turn.businessProposals || [];
    const metadataTask = isSpectrumMetadataTask(question, proposals.some(proposal => proposal.dataset === 'spectrum_records'));
    const galleries = metadataTask ? [] : selectSpectrumGalleries(turn.spectrumGalleries || [], question);
    const body = (turn.text ? markdown(turn.text, galleries, turn.artifacts, metadataTask) : '')
      + (turn.state === 'streaming' ? '' : renderSpectrumGalleries(galleries, aiAnalysis.resolveAssetUrl));
    const foldExplanation = metadataTask && proposals.length > 0 && (turn.text.trim().length > 100 || body.includes('<table>'));
    const error = turn.error ? `<div class="ai-analysis-error"><i class="ti ti-alert-triangle" aria-hidden="true"></i><span>${escapeHtml(turn.error)}</span></div>` : '';
    const tokens = formatTokens(turn.usage);
    const metrics = formatAiResponseMetrics(turn, turn.state === 'done' ? turn.usage?.output : undefined);
    const stats = [tokens ? `${Number(turn.usage?.totalTokens || 0).toLocaleString('zh-CN')} tokens` : '', ...metrics].filter(Boolean).join(' · ');
    const statsTitle = [tokens, '耗时为发送至结束；速率为最后一轮回答首段文字至结束的平均输出速度（含传输），非模型纯推理速度。'].filter(Boolean).join(' · ');
    const usage = stats && turn.state !== 'streaming' ? `<span class="ai-analysis-usage" title="${escapeHtml(statsTitle)}">${escapeHtml(stats)}</span>` : '';
    const copyBtn = turn.text ? `<button class="ai-analysis-copy-answer" type="button" data-copy-answer="${index}" aria-label="复制回答"><i class="ti ti-copy" aria-hidden="true"></i><span>复制</span></button>` : '';
    const retryBtn = (turn.state === 'error' || turn.state === 'stopped')
      ? `<button class="ai-analysis-action-btn ai-analysis-retry-answer" type="button" data-retry="${index}" aria-label="重试本次分析"><i class="ti ti-refresh" aria-hidden="true"></i><span>重试</span></button>`
      : (turn.state === 'done' && isLastTurn && turn.text
        ? `<button class="ai-analysis-action-btn ai-analysis-regenerate-answer" type="button" data-regenerate="${index}" aria-label="重新生成回答"><i class="ti ti-refresh" aria-hidden="true"></i><span>重新生成</span></button>`
        : '');
    const showActions = turn.state !== 'streaming' && Boolean(copyBtn || retryBtn || usage);
    const actions = showActions ? `<div class="ai-analysis-response-actions">${copyBtn}${retryBtn}${usage}</div>` : '';
    const followups = buildFollowups(turn, isLastTurn);
    const followupsHtml = followups.length
      ? `<div class="ai-analysis-followups" aria-label="推荐追问">${followups.map((item) => `<button class="ai-analysis-followup-chip" type="button" data-followup="${escapeHtml(item.prompt)}"><i class="ti ${item.icon}" aria-hidden="true"></i><span>${escapeHtml(item.label)}</span></button>`).join('')}</div>`
      : '';
    return `<article class="ai-analysis-turn is-assistant" data-turn="${index}" data-state="${turn.state}" aria-busy="${turn.state === 'streaming'}">
      <div class="ai-analysis-bubble">
        <div class="ai-analysis-head">
          ${state}
          ${tools.control}
        </div>
        ${tools.panel}
        ${evidence ? `<div class="material-evidence"><i class="ti ti-database-edit" aria-hidden="true"></i>${escapeHtml(evidence)}</div>` : ''}
        ${renderThinking(turn, executing)}
        <div class="ai-analysis-text">${foldExplanation ? '' : body}</div>
        ${turn.artifacts?.length ? `<section class="ai-output-files" aria-label="生成的文件"><div class="ai-output-files-heading"><span>生成文件</span><span>${turn.artifacts.length} 个</span></div>${turn.artifacts.map(file => renderAiFileCard(file, aiAnalysis.resolveAssetUrl)).join('')}</section>` : ''}
        ${missingPdf && isLastTurn ? `<div class="material-source-fields">本轮未收到 PDF 文件。
          <button type="button" class="ai-analysis-followup-chip" data-followup="请根据本次所选原图核对上轮组分表，使用产品分析模板补生成 PDF 文件。无法生成时说明原因。">补生成 PDF</button></div>` : ''}
        ${renderAiProjectActions(turn.projectActions || [], turn.state === 'streaming')}
        ${renderBusinessActions(proposals, turn.state === 'streaming')}
        ${foldExplanation && turn.state !== 'streaming' ? `<details class="ai-business-explanation"><summary>查看 AI 说明</summary><div class="ai-analysis-text">${body}</div></details>` : ''}
        ${turn.retiredBusinessChange ? '<p class="ai-analysis-state">历史业务变更卡片已失效，请重新准备。</p>' : ''}
        ${error}${actions}${followupsHtml}
      </div>
    </article>`;
  };

  const updateSessionTitle = () => {
    if (!refs.title) return;
    const session = activeSession();
    refs.title.textContent = session?.turns.length ? session.title : 'Gjun AI';
    refs.title.title = refs.title.textContent;
  };

  const renderThread = () => {
    const thread = refs.thread as HTMLElement | null;
    if (!thread) return;
    const session = activeSession();
    const turns = session?.turns || [];
    const html = turns.map((turn, index) => renderTurn(turn, index, turns)).join('');
    if (thread.dataset.renderedSession !== session?.id) {
      thread.innerHTML = html;
      thread.dataset.renderedSession = session?.id || '';
    } else {
      patchAiChildren(thread, html);
    }
    thread.querySelectorAll<HTMLElement>('[data-turn]').forEach((article) => {
      article.querySelector('[data-tools-toggle]')?.setAttribute('aria-expanded', String(Boolean(article.querySelector<HTMLDetailsElement>('.ai-analysis-tools')?.open)));
    });
    if (refs.empty) (refs.empty as HTMLElement).hidden = turns.length > 0;
    renderSource();
    updateSessionTitle();
    scrollThread(turns.length <= 1);
  };

  /** 流式期间只重绘最后一条助手气泡，避免整页重排。 */
  const paintStreaming = (force = false) => {
    const now = Date.now();
    if (!force && now - lastPaint < PAINT_INTERVAL_MS) {
      if (!paintTimer) {
        paintTimer = window.setTimeout(() => {
          paintTimer = 0;
          paintStreaming(true);
        }, PAINT_INTERVAL_MS);
      }
      return;
    }
    lastPaint = now;
    const session = activeSession();
    const index = session ? session.turns.length - 1 : -1;
    const turn = session && index >= 0 ? session.turns[index] : null;
    if (!session || !turn) return;
    const node = refs.thread?.querySelector(`[data-turn="${index}"]`) as HTMLElement | null;
    if (!node) {
      renderThread();
      return;
    }
    const thread = refs.thread as HTMLElement;
    const following = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 160;
    const disclosures = new Map([...node.querySelectorAll<HTMLDetailsElement>('details[data-disclosure]')].map((details) => [
      details.dataset.disclosure, { open: details.open, executing: details.dataset.executing, thinkingActive: details.dataset.thinkingActive },
    ]));
    const scrollPositions = [...node.querySelectorAll<HTMLElement>('.markdown-table-wrap, .ai-code-block pre, .ai-analysis-thinking-body')].map((element) => ({ left: element.scrollLeft, top: element.scrollTop }));
    patchAiTurn(node, renderTurn(turn, index, session.turns));
    thread.querySelectorAll<HTMLElement>(`[data-turn="${index}"] .markdown-table-wrap, [data-turn="${index}"] .ai-code-block pre, [data-turn="${index}"] .ai-analysis-thinking-body`).forEach((element, position) => {
      element.scrollLeft = scrollPositions[position]?.left || 0;
      element.scrollTop = scrollPositions[position]?.top || 0;
    });
    thread.querySelectorAll<HTMLDetailsElement>(`[data-turn="${index}"] details[data-disclosure]`).forEach((details) => {
      const previous = disclosures.get(details.dataset.disclosure);
      if (!previous) return;
      // A new execution phase opens the group; completion always folds it once.
      // Between transitions, preserve the user's manual expand/collapse choice.
      if (details.dataset.disclosure === 'tools' && previous.executing !== details.dataset.executing) {
        details.open = details.dataset.executing === 'true';
        return;
      }
      if (details.dataset.disclosure === 'thinking' && previous.thinkingActive !== details.dataset.thinkingActive) {
        details.open = details.dataset.thinkingActive === 'true';
        return;
      }
      details.open = previous.open;
    });
    const group = thread.querySelector<HTMLDetailsElement>(`[data-turn="${index}"] .ai-analysis-tools`);
    thread.querySelector(`[data-turn="${index}"] [data-tools-toggle]`)?.setAttribute('aria-expanded', String(Boolean(group?.open)));
    if (following) scrollThread(true);
    else updateLatest();
  };

  const renderSessions = () => {
    const list = refs.sessions as HTMLElement | null;
    if (!list) return;
    const query = historyQuery.trim().toLowerCase();
    const allItems = sessions.filter((session) => session.turns.length || drafts.has(session.id)).sort((a, b) => b.updatedAt - a.updatedAt);
    const items = query
      ? allItems.filter((session) => session.title.toLowerCase().includes(query)
        || session.materialContext?.items.some(item => [materialLabel(item), item.sheet, item.id].join(' ').toLowerCase().includes(query))
        || drafts.get(session.id)?.text.toLowerCase().includes(query)
        || drafts.get(session.id)?.files.some(({ file }) => file.name.toLowerCase().includes(query))
        || session.turns.some((turn) => turn.text.toLowerCase().includes(query)
          || turn.attachments?.some((file) => file.name?.toLowerCase().includes(query))))
      : allItems;
    const statusBanner = `<div class="ai-analysis-session-empty" role="status">${escapeHtml(historyStatus)}</div>`;
    if (!allItems.length) {
      list.innerHTML = `${statusBanner}<div class="ai-analysis-session-empty">还没有分析记录。<br>发送问题后，会自动保存到云端。</div>`;
      return;
    }
    if (!items.length) {
      list.innerHTML = `${statusBanner}<div class="ai-analysis-session-empty">没有找到包含「${escapeHtml(historyQuery.trim())}」的历史分析。</div>`;
      return;
    }
    list.innerHTML = statusBanner + items.map((session) => {
      const roundCount = session.turns.filter((turn) => turn.role === 'user').length;
      if (renamingId === session.id) {
        return `<div class="ai-analysis-session-row${session.id === activeId ? ' is-active' : ''}">
          <form class="ai-analysis-session-rename-form" data-rename-form="${escapeHtml(session.id)}">
            <input type="text" data-rename-input value="${escapeHtml(session.title)}" maxlength="60" aria-label="修改分析标题" />
            <button class="is-primary" type="submit">保存</button>
            <button type="button" data-cancel-session-rename>取消</button>
          </form>
        </div>`;
      }
      return `<div class="ai-analysis-session-row${session.id === activeId ? ' is-active' : ''}">
          <button class="ai-analysis-session" type="button" data-session="${escapeHtml(session.id)}"${running || historyLoading ? ' disabled' : ''}${session.id === activeId ? ' aria-current="true"' : ''}>
            <span class="ai-analysis-session-title">${escapeHtml(session.title)}</span>
            <span class="ai-analysis-session-meta"><span class="ai-analysis-session-time">${formatTime(session.updatedAt)}</span><span>·</span><span>${roundCount ? roundCount + ' 轮' : '本页草稿'}</span></span>
          </button>
          <button class="ai-analysis-session-rename" type="button" data-rename-session="${escapeHtml(session.id)}" aria-label="重命名分析：${escapeHtml(session.title)}" title="重命名"${running || historyLoading ? ' disabled' : ''}><i class="ti ti-pencil" aria-hidden="true"></i></button>
          <button class="ai-analysis-session-delete" type="button" data-delete-session="${escapeHtml(session.id)}" aria-label="删除分析：${escapeHtml(session.title)}" title="删除分析"${running || historyLoading ? ' disabled' : ''}><i class="ti ti-trash" aria-hidden="true"></i></button>
          ${deleteCandidateId === session.id ? `<div class="ai-analysis-delete-confirm" role="alert"><p>删除这条分析记录？<span>将从云端及其他设备的历史中删除，无法恢复。</span></p><div><button type="button" data-cancel-session-delete>取消</button><button class="is-danger" type="button" data-confirm-session-delete="${escapeHtml(session.id)}">删除</button></div></div>` : ''}
        </div>`;
    }).join('');
  };

  const renderSamples = () => {
    const box = refs.samples as HTMLElement | null;
    if (!box) return;
    refs.welcome?.querySelectorAll('[data-guide-section]').forEach((tab: HTMLElement) => {
      tab.setAttribute('aria-pressed', String(Number(tab.dataset.guideSection) === guideSection));
    });
    const guides = CONSULTATIONS[guideSection];
    box.innerHTML = (guides || SAMPLES).map((sample, i) => `<button class="ai-analysis-sample" type="button" ${guides
      ? `data-guide-index="${i}" aria-haspopup="dialog" aria-label="${sample.title}，补充分析条件"`
      : `data-sample="${escapeHtml(sample.question)}" aria-label="${sample.title}，填入问题「${escapeHtml(sample.question)}」"`}>
      <span class="ai-analysis-sample-icon"><i class="ti ${sample.icon}" aria-hidden="true"></i></span>
      <span class="ai-analysis-sample-copy"><strong>${sample.title}</strong><span>${sample.detail}</span></span>
      <i class="ti ti-arrow-up-right" aria-hidden="true"></i>
    </button>`).join('');
  };

  const openGuide = (guide: Guide) => {
    const dialog = refs.guideDialog as HTMLDialogElement | null;
    if (!dialog || !guide) return;
    selectedGuide = guide;
    dialog.innerHTML = `<form>
      <header><h2 id="aiGuideTitle">${guide.title}</h2>
        <button type="button" class="ai-analysis-action" data-guide-close aria-label="关闭提问模板"><i class="ti ti-x" aria-hidden="true"></i></button></header>
      <p>只填已知条件。生成的问题可继续编辑，确认后再发送。</p>
      ${guide.inputs.map(([label, hint], i) => `<label>${label}<textarea rows="2" maxlength="1200" name="condition-${i}" placeholder="${escapeHtml(hint)}"></textarea></label>`).join('')}
      <footer><button type="button" class="ai-analysis-action" data-guide-close>取消</button>
        <button type="submit" class="ai-analysis-action ai-analysis-new">填入问题</button></footer>
    </form>`;
    dialog.showModal();
    dialog.querySelector('textarea')?.focus();
  };

  const renderSource = () => {
    const source = activeSource();
    const submitted = Boolean(activeSession()?.turns.length);
    if (!refs.source || !refs.sourceStrip || !refs.welcome) return;
    refs.welcome.hidden = Boolean(source);
    refs.source.hidden = !source || submitted;
    refs.source.innerHTML = source && !submitted ? sourceCard(source) : '';
    refs.sourceStrip.hidden = !source;
    refs.sourceStrip.innerHTML = source ? `<i class="ti ${MATERIAL_SOURCES[source.kind].icon}" aria-hidden="true"></i>
      <span>${escapeHtml(materialTitle(source))}</span>
      <button type="button" data-source-remove title="${submitted ? '新建不关联资料的对话' : '移除关联资料'}">${submitted ? '新开对话' : '移除关联'}</button>` : '';
    if (source && !submitted) updateSelectedGoal();
  };

  const updateSelectedGoal = () => {
    const source = activeSource();
    if (!source) return;
    refs.source?.querySelectorAll('[data-source-goal]').forEach((btn: HTMLButtonElement) => {
      const prompt = MATERIAL_SOURCES[source.kind].goals[Number(btn.dataset.sourceGoal)]?.[1];
      btn.setAttribute('aria-pressed', String(Boolean(prompt && refs.input?.value.includes(prompt))));
    });
    const relation = refs.source?.querySelector('[data-sample-relation]');
    if (relation) relation.value = String(Math.max(0, SAMPLE_RELATIONS.findIndex(([, prompt]) => prompt && refs.input?.value.includes(prompt))));
  };

  const getSelectedModelInput = () => {
    const selected = modelOptions.find((model) => model.id === refs.model?.value);
    if (selected?.input?.length) return selected.input;
    return defaultModelInput;
  };

  const updateVisionBadge = () => {
    const badge = refs.visionBadge as HTMLElement | null;
    if (!badge) return;
    const input = getSelectedModelInput();
    if (!input.length) {
      badge.hidden = true;
      return;
    }
    const supportsImage = input.includes('image');
    badge.hidden = false;
    badge.classList.toggle('is-vision', supportsImage);
    badge.title = supportsImage ? '当前模型支持识别图片与谱图' : '当前模型仅支持纯文本，不支持图片输入';
    badge.innerHTML = supportsImage
      ? '<i class="ti ti-photo" aria-hidden="true"></i><span>识图</span>'
      : '<span>纯文本</span>';
  };

  const updateWebSearchToggle = () => {
    const button = refs.webSearchToggle as HTMLButtonElement | null;
    if (!button) return;
    const enabled = webSearchEnabled && !activeSource();
    button.classList.toggle('is-active', enabled);
    button.setAttribute('aria-pressed', String(enabled));
    button.title = activeSource() ? '关联资料的对话已停用公开搜索' : enabled ? '已开启联网搜索，点击可关闭' : '已关闭联网搜索，仅查平台内部数据';
  };

  const hasModelImageConflict = () => {
    const input = getSelectedModelInput();
    return input.length > 0 && !input.includes('image') &&
      (activeSource()?.kind === 'spectrum' || pendingAttachments.some(({ file }) => file.type.startsWith('image/')));
  };

  // Older AI services ignore materialContext and would answer a generic
  // question without reading the selection. Require the explicit capability.
  const sourceUnavailable = () => Boolean(activeSource()) && sourceSupport !== 'available';

  const setComposerState = () => {
    const busy = Boolean(running) || historyLoading;
    const hasDraft = Boolean(refs.input?.value.trim() || pendingAttachments.length);
    const imageConflict = hasModelImageConflict();
    if (refs.sendBtn) (refs.sendBtn as HTMLButtonElement).disabled = busy || uploading || !hasDraft || imageConflict || sourceUnavailable();
    if (refs.model) refs.model.disabled = busy || uploading || modelOptions.length < 2;
    if (refs.webSearchToggle) refs.webSearchToggle.disabled = busy || uploading || Boolean(activeSource());
    if (refs.modelWarning) {
      refs.modelWarning.hidden = !imageConflict && !sourceUnavailable();
      if (sourceUnavailable()) {
        refs.modelWarning.innerHTML = sourceSupport === 'checking' ? '正在检查关联分析服务…' :
          (sourceSupport === 'outdated' ? 'AI 服务版本尚未支持关联分析，请更新服务后重试。' : '无法连接关联分析服务，草稿已保留。') +
          '<button type="button" data-source-recheck>重新检查</button>';
      } else {
        refs.modelWarning.textContent = activeSource()?.kind === 'spectrum'
          ? '核验原图需要识图模型，请切换模型或移除图谱关联。' : '当前模型不支持图片，请切换模型或移除图片。';
      }
    }
    refs.shell?.querySelectorAll('[data-source-remove], [data-source-goal], [data-sample-relation], [data-guide-index]').forEach((button: HTMLButtonElement) => {
      button.disabled = busy || uploading;
    });
    if (refs.pending) {
      const pending = pendingSessionId && sessions.find(item => item.id === pendingSessionId && drafts.has(item.id));
      refs.pending.hidden = !pending;
      refs.pending.disabled = busy || uploading;
      refs.pending.textContent = pending ? (busy || uploading ? '当前任务结束后可打开草稿 · ' : '打开待分析草稿 · ') + pending.title : '';
    }
    refs.form?.setAttribute('aria-busy', String(busy || uploading));
    if (refs.stopBtn) (refs.stopBtn as HTMLButtonElement).hidden = !running;
    if (refs.attachBtn) (refs.attachBtn as HTMLButtonElement).disabled = busy || uploading;
    if (refs.newBtn) (refs.newBtn as HTMLButtonElement).disabled = busy || uploading;
    refs.sessions?.querySelectorAll('button').forEach((button: HTMLButtonElement) => { button.disabled = busy || uploading; });
    if (refs.shell) refs.shell.classList.toggle('is-busy', busy);
    if (refs.shell) refs.shell.classList.toggle('is-uploading', uploading);
    updateVisionBadge();
    updateWebSearchToggle();
    syncRunningNavBadge(Boolean(running));
  };

  const loadModelOptions = async (signal: AbortSignal) => {
    const select = refs.model as HTMLSelectElement | null;
    if (!select) return;
    const option = (label: string, value: string) => Object.assign(document.createElement('option'), { textContent: label, value });
    modelOptions = [];
    defaultModelInput = [];
    sourceSupport = 'checking';
    select.replaceChildren(option('默认模型', ''));
    setComposerState();
    const result = await aiAnalysis.health(signal).catch(() => null);
    if (signal.aborted) return;
    if (!result?.model?.ready) {
      sourceSupport = 'unavailable';
      setComposerState();
      return;
    }
    sourceSupport = result.capabilities?.materialContext === 1 ? 'available' : 'outdated';
    const { model } = result;
    modelOptions = model.options || [];
    defaultModelInput = Array.isArray(model.input) ? model.input : [];
    const displayName = (id: string, name?: string) => {
      if (name && name !== id) return name;
      if (id === 'deepseek-flash') return 'DeepSeek V4.1 Flash';
      if (id === 'deepseek-v4-pro') return 'DeepSeek V4 Pro';
      return id;
    };
    const choices = modelOptions.map(item => option(displayName(item.id, item.name), item.id));
    select.replaceChildren(...(choices.length ? choices : [option(displayName(model.modelId, model.name), '')]));
    let savedModel = '';
    try { savedModel = modelPrefKey ? (localStorage.getItem(modelPrefKey) || '') : ''; } catch { /* ignore */ }
    select.value = modelOptions.some(item => item.id === savedModel) ? savedModel
      : modelOptions.some(item => item.id === model.modelId) ? model.modelId
      : modelOptions[0]?.id || '';
    setComposerState();
  };

  const resizeInput = () => {
    const input = refs.input as HTMLTextAreaElement | null;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.max(34, Math.min(128, input.scrollHeight))}px`;
    input.style.overflowY = input.scrollHeight > 128 ? 'auto' : 'hidden';
  };

  const ensureSession = () => {
    let session = activeSession();
    if (session) return session;
    session = sessions[0] || createSession();
    if (!sessions.includes(session)) sessions.unshift(session);
    activeId = session.id;
    return session;
  };

  const applyEvent = (session: Session, turn: Turn, event: AiRunEvent, task?: RunningTask) => {
    if (task && typeof event.seq === 'number' && event.seq > task.lastSeq) {
      task.lastSeq = event.seq;
      saveActiveRunSnapshot(task);
    }
    const isVisible = activeId === session.id;
    switch (event.type) {
      case 'text':
        if (event.delta && !turn.firstTextAt) turn.firstTextAt = Date.now();
        turn.text += event.delta || '';
        turn.notice = '';
        if (isVisible) paintStreaming();
        return true;
      case 'thinking':
        if (event.delta) {
          turn.thinking = (turn.thinking || '') + event.delta;
          if (isVisible) paintStreaming();
        }
        return true;
      case 'tool_start':
        turn.firstTextAt = undefined;
        // 工具调用前的说明单独归档，正式回答与取数过程分开呈现。
        if (!turn.tools.length && turn.text.trim()) {
          turn.plan = [turn.plan, turn.text.trim()].filter(Boolean).join('\n');
          turn.text = '';
        }
        turn.notice = '';
        turn.tools.push({ id: event.toolCallId, name: event.name, status: 'running', args: event.args ?? undefined });
        if (isVisible) paintStreaming(true);
        return true;
      case 'tool_end': {
        const step = [...turn.tools].reverse().find((item) => item.status === 'running' && (event.toolCallId && item.id ? item.id === event.toolCallId : item.name === event.name));
        if (step) {
          step.status = event.isError ? 'error' : 'done';
          step.result = event.result;
        } else {
          turn.tools.push({ id: event.toolCallId, name: event.name, status: event.isError ? 'error' : 'done', result: event.result, args: undefined });
        }
        if (event.name === 'create_output_file' && !event.isError) {
          const artifact = parseAiFile(event.artifact);
          if (artifact) turn.artifacts = [...(turn.artifacts || []).filter(file => file.id !== artifact.id), artifact].slice(-8);
        }
        if (event.name === 'list_spectrum_records' && !event.isError) {
          const gallery = parseSpectrumGallery(event.spectrumGallery);
          if (gallery) {
            turn.spectrumGalleries = [...(turn.spectrumGalleries || []).filter(item => item.scopeKey !== gallery.scopeKey), gallery].slice(-10);
          }
        }
        if (event.name === 'prepare_project_lifecycle' && !event.isError) {
          const action = parseAiProjectAction(event.projectAction);
          if (action && action.threadId === session.id) turn.projectActions = [...(turn.projectActions || []).filter(item => item.id !== action.id), action];
        }
        if (event.name === 'prepare_business_change' && !event.isError) {
          const proposal = parseBusinessProposal(event.proposal);
          if (proposal && proposal.threadId === session.id) turn.businessProposals = [...(turn.businessProposals || []).filter(item => item.id !== proposal.id), proposal];
        }
        if (isVisible) paintStreaming(true);
        return true;
      }
      case 'usage':
        turn.usage = event.usage;
        if (isVisible) paintStreaming(true);
        return true;
      case 'status':
        turn.notice = event.status === 'retrying' ? `正在重试 · 第 ${event.attempt || 1} 次`
          : event.status === 'compacting' ? '正在整理上下文' : event.status === 'timeout' ? '任务超时，正在停止'
          : event.status === 'attachments' ? `已读取 ${event.files || 0} 个附件${event.images ? `（含 ${event.images} 张图片）` : ''}` : '';
        if (isVisible) paintStreaming(true);
        return true;
      case 'done':
        turn.finishedAt = Date.now();
        turn.state = event.status === 'completed' ? 'done' : event.status === 'aborted' ? 'stopped' : 'error';
        if (event.status === 'failed') turn.error = event.error || '分析未完成，请重试。';
        else if (event.status === 'aborted') turn.error = '';
        else turn.error = '';
        turn.notice = '';
        if (event.usage) turn.usage = event.usage;
        turn.tools.forEach((item) => { if (item.status === 'running') item.status = 'stopped'; });
        session.updatedAt = Date.now();
        persistSessions();
        renderSessions();
        if (isVisible) paintStreaming(true);
        if (!isAiPageActive()) {
          if (event.status === 'completed') App.notify?.success?.('AI 分析已完成，可切换至「AI 分析」查看结果。', { key: 'ai-bg-done' });
          else if (event.status === 'failed') App.notify?.error?.('AI 分析未完成，请返回查看详情。', { key: 'ai-bg-error' });
        }
        return true;
      default:
        return false;
    }
  };

  const isNonRetryableStreamError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error || '');
    return /登录状态已失效|不存在或已过期|401|404/.test(message);
  };

  const streamWithReconnect = async (session: Session, turn: Turn, task: RunningTask) => {
    let attempts = 0;
    for (;;) {
      const seqBefore = task.lastSeq;
      try {
        await aiAnalysis.stream(task.runId, (event) => {
          if (running === task) applyEvent(session, turn, event, task);
        }, { signal: task.controller.signal, ...(task.lastSeq > 0 ? { from: task.lastSeq } : {}) });
        if (turn.state !== 'streaming') return;
        // Stream reached EOF without done: retry only if events were already flowing.
        if (task.controller.signal.aborted || running !== task || task.lastSeq === 0 || attempts >= MAX_RECONNECTS) {
          throw new Error('连接已中断，分析未完整结束，请重试。');
        }
      } catch (error) {
        if (task.controller.signal.aborted || running !== task || isNonRetryableStreamError(error) || task.lastSeq === 0 || attempts >= MAX_RECONNECTS) {
          throw error;
        }
      }
      attempts = task.lastSeq > seqBefore ? 1 : attempts + 1;
      turn.notice = `连接波动，正在续传（${attempts}/${MAX_RECONNECTS}）…`;
      if (activeId === session.id) paintStreaming(true);
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(resolve, 600 * attempts);
        task.controller.signal.addEventListener('abort', () => {
          window.clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        }, { once: true });
      });
    }
  };

  const runAnalysis = async (question: string, attachments: AiAttachment[] = [], modelId: string = refs.model?.value || '') => {
    const context = cloudHistory;
    if (historyLoading) await historyReady;
    if (cloudHistory !== context) return;
    const session = ensureSession();
    const prompt = String(question || '').trim();
    if ((!prompt && !attachments.length) || running || sourceUnavailable()) return;

    const controller = new AbortController();
    const task: RunningTask = { runId: '', sessionId: session.id, lastSeq: 0, controller };
    running = task;
    session.turns.push({ role: 'user', text: prompt || '（仅附件）', attachments, tools: [], state: 'done' });
    const turn: Turn = { role: 'assistant', text: '', thinking: '', tools: [], state: 'streaming', usage: null, startedAt: Date.now() };
    session.turns.push(turn);
    if (session.turns.filter((item) => item.role === 'user').length === 1) {
      session.title = session.materialContext ? materialTitle(session.materialContext).slice(0, 60) : buildSessionTitle(prompt, attachments);
    }
    session.updatedAt = Date.now();
    renderThread();
    scrollThread(true);
    renderSessions();
    persistSessions();

    setComposerState();
    try {
      // Always collect the run ID, even if Stop was pressed while POST was pending,
      // so a just-created server run cannot be orphaned by cancelling its response.
      const run = await aiAnalysis.start(prompt || '请看附件内容。', {
        threadId: session.id,
        attachments,
        ...(modelId ? { modelId } : {}),
        ...(session.materialContext ? { materialContext: session.materialContext, webSearch: false } : webSearchEnabled ? {} : { webSearch: false }),
      });
      task.runId = run.id;
      saveActiveRunSnapshot(task);
      if (controller.signal.aborted || running !== task) {
        void aiAnalysis.abort(run.id).catch(() => {});
        controller.signal.throwIfAborted();
        return;
      }
      await streamWithReconnect(session, turn, task);
    } catch (error) {
      const aborted = controller.signal.aborted;
      turn.finishedAt = Date.now();
      turn.state = aborted ? 'stopped' : 'error';
      turn.error = aborted ? '' : (error instanceof Error ? error.message : '分析失败，请稍后重试。');
      turn.notice = '';
      turn.tools.forEach((tool) => { if (tool.status === 'running') tool.status = 'stopped'; });
      if (running === task && activeId === session.id) paintStreaming(true);
    } finally {
      if (running === task) {
        running = null;
        saveActiveRunSnapshot(null);
        session.updatedAt = Date.now();
        persistSessions();
        renderSessions();
        setComposerState();
        if (activeId === session.id) paintStreaming(true);
      }
    }
  };

  const resumeSavedRun = async () => {
    const saved = readActiveRunSnapshot();
    if (!saved || running || typeof aiAnalysis.getRun !== 'function') return;
    const session = sessions.find((item) => item.id === saved.sessionId);
    if (!session) {
      saveActiveRunSnapshot(null);
      return;
    }
    const info = await aiAnalysis.getRun(saved.runId).catch(() => null);
    if (!info) {
      saveActiveRunSnapshot(null);
      return;
    }
    const lastTurn = session.turns[session.turns.length - 1];
    if (!lastTurn || lastTurn.role !== 'assistant' || (lastTurn.state === 'done' && info.status !== 'running')) {
      saveActiveRunSnapshot(null);
      return;
    }
    activeId = session.id;
    lastTurn.state = 'streaming';
    lastTurn.notice = '已恢复进行中的分析…';
    const controller = new AbortController();
    const task: RunningTask = { runId: saved.runId, sessionId: session.id, lastSeq: saved.lastSeq, controller };
    running = task;
    renderThread();
    setComposerState();
    try {
      await streamWithReconnect(session, lastTurn, task);
    } catch (error) {
      const aborted = controller.signal.aborted;
      lastTurn.finishedAt = Date.now();
      lastTurn.state = aborted ? 'stopped' : 'error';
      lastTurn.error = aborted ? '' : (error instanceof Error ? error.message : '分析连接已中断，请重试。');
      lastTurn.notice = '';
      lastTurn.tools.forEach((tool) => { if (tool.status === 'running') tool.status = 'stopped'; });
    } finally {
      if (running === task) {
        running = null;
        saveActiveRunSnapshot(null);
        session.updatedAt = Date.now();
        persistSessions();
        renderSessions();
        setComposerState();
        if (activeId === session.id) paintStreaming(true);
      }
    }
  };

  const stopAnalysis = () => {
    if (!running) return;
    if (running.runId) void aiAnalysis.abort(running.runId).catch(() => {});
    saveActiveRunSnapshot(null);
    running.controller.abort();
  };

  const submit = async () => {
    const input = refs.input as HTMLTextAreaElement | null;
    const context = bindings;
    if (historyLoading) await historyReady;
    if (historyLoading || !input || context !== bindings || running || uploading || hasModelImageConflict() || sourceUnavailable()) return;
    const value = input.value.trim();
    if (!value && !pendingAttachments.length) return;
    const files = [...pendingAttachments];
    const modelId = refs.model?.value || '';
    input.value = '';
    resizeInput();
    if (!files.length) {
      void runAnalysis(value);
      return;
    }
    const signal = bindings!.signal;
    uploading = true;
    uploadDoneCount = 0;
    uploadTotalCount = files.length;
    attachmentError = '';
    files.forEach((item) => { item.status = 'uploading'; });
    renderAttachments();
    setComposerState();
    try {
      const uploaded = await uploadAttachments(files, signal);
      if (signal.aborted) return;
      uploaded.forEach(({ id }, index) => {
        const preview = files[index].preview;
        if (!preview) return;
        localImages.set(id, preview);
        // Bound the lifetime of local fallbacks without persisting private image bytes.
        if (localImages.size > 12) {
          const oldest = localImages.keys().next().value!;
          URL.revokeObjectURL(localImages.get(oldest)!);
          localImages.delete(oldest);
        }
      });
      pendingAttachments = [];
      uploadDoneCount = 0;
      uploadTotalCount = 0;
      renderAttachments();
      void runAnalysis(value, uploaded, modelId);
    } catch (error) {
      if (signal.aborted) return;
      // Upload failed before a conversation was sent: keep both files and the question.
      // Do not overwrite text the user has typed while the upload was pending.
      pendingAttachments.forEach((item) => { if (item.status === 'uploading') item.status = 'idle'; });
      if (!input.value) input.value = value;
      resizeInput();
      setAttachmentError(error instanceof Error ? error.message : '附件上传失败');
    } finally {
      if (signal.aborted) return;
      uploading = false;
      renderAttachments();
      uploadDoneCount = 0;
      uploadTotalCount = 0;
      setComposerState();
    }
  };

  /** 并行上传已选附件并实时反馈进度（任一失败则整体不上发，保留待重试）。 */
  const uploadAttachments = async (files: PendingAttachment[], signal: AbortSignal): Promise<AiAttachment[]> => {
    const results = await Promise.allSettled(files.map(async (item) => {
      try {
        const result = await aiAnalysis.upload(item.file, { signal });
        signal.throwIfAborted();
        item.status = 'done';
        uploadDoneCount += 1;
        renderAttachments();
        return result;
      } catch (error) {
        if (signal.aborted) throw error;
        item.status = 'error';
        renderAttachments();
        throw error;
      }
    }));
    return results.map((result) => {
      if (result.status === 'rejected') throw result.reason;
      return result.value;
    });
  };

  const setAttachmentError = (message: string) => {
    attachmentError = message;
    renderAttachments();
  };

  const renderAttachments = () => {
    const strip = refs.attachments as HTMLElement | null;
    if (!strip) return;
    const chips = pendingAttachments.map((item, index) => {
      const preview = item.preview
        ? `<img src="${escapeHtml(item.preview)}" alt="${escapeHtml(item.file.name)}">`
        : `<i class="ti ${item.file.type.startsWith('image/') ? 'ti-photo' : 'ti-file-text'}" aria-hidden="true"></i>`;
      const stateClass = item.status === 'uploading' ? ' is-uploading' : item.status === 'done' ? ' is-uploaded' : item.status === 'error' ? ' is-failed' : '';
      const statusBadge = item.status === 'uploading'
        ? '<span class="ai-analysis-attachment-status" aria-label="上传中"><span class="ai-tool-running" aria-hidden="true"></span></span>'
        : item.status === 'done'
          ? '<span class="ai-analysis-attachment-status" aria-label="已上传"><i class="ti ti-check" aria-hidden="true"></i></span>'
          : item.status === 'error'
            ? '<span class="ai-analysis-attachment-status" aria-label="上传失败"><i class="ti ti-alert-triangle" aria-hidden="true"></i></span>'
            : '';
      return `<span class="ai-analysis-attachment${stateClass}" data-attachment-index="${index}">${preview}<span class="ai-analysis-attachment-name">${escapeHtml(item.file.name)}</span><span class="ai-analysis-attachment-size">${formatBytes(item.file.size)}</span>${statusBadge}<button class="ai-analysis-attachment-remove" type="button" data-remove-attachment="${index}" aria-label="移除附件 ${escapeHtml(item.file.name)}"${uploading ? ' disabled' : ''}><i class="ti ti-x" aria-hidden="true"></i></button></span>`;
    }).join('');
    const progress = uploading && uploadTotalCount > 0
      ? `<p class="ai-analysis-upload-progress" role="status"><span class="ai-tool-running" aria-hidden="true"></span><span>正在上传附件 ${uploadDoneCount}/${uploadTotalCount}…</span></p>`
      : '';
    strip.innerHTML = `${chips}${progress}${attachmentError ? `<p class="ai-analysis-attachment-error" data-attachment-error>${escapeHtml(attachmentError)}</p>` : ''}`;
    strip.hidden = pendingAttachments.length === 0 && !attachmentError && !progress;
    setComposerState();
  };

  const addAttachments = (files: File[]) => {
    if (uploading) return;
    const room = MAX_ATTACHMENTS - pendingAttachments.length;
    if (room <= 0) {
      setAttachmentError(`一次最多 ${MAX_ATTACHMENTS} 个附件`);
      return;
    }
    const candidates = files.slice(0, room);
    const accepted = candidates.filter((file) => file.size > 0 && file.size <= MAX_ATTACHMENT_BYTES);
    pendingAttachments.push(...accepted.map((file) => ({
      file,
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : '',
      status: 'idle' as const,
    })));
    attachmentError = files.length > room
      ? `一次最多 ${MAX_ATTACHMENTS} 个附件，已保留前 ${accepted.length} 个`
      : accepted.length < candidates.length ? `已跳过超过 ${formatBytes(MAX_ATTACHMENT_BYTES)} 的文件` : '';
    renderAttachments();
  };

  const removeAttachment = (index: number) => {
    const [removed] = pendingAttachments.splice(index, 1);
    if (removed?.preview) URL.revokeObjectURL(removed.preview);
    attachmentError = '';
    renderAttachments();
  };

  const clearAttachments = () => {
    pendingAttachments.forEach((item) => { if (item.preview) URL.revokeObjectURL(item.preview); });
    pendingAttachments = [];
    attachmentError = '';
    renderAttachments();
  };

  const deleteSession = (id: string) => {
    if (running || uploading || id !== deleteCandidateId || !sessions.some((session) => session.id === id)) return;
    const wasActive = activeId === id;
    releaseFiles(drafts.get(id)?.files || []);
    drafts.delete(id);
    sessions = sessions.filter((session) => session.id !== id);
    deleteCandidateId = '';
    if (renamingId === id) renamingId = '';
    if (wasActive) {
      activeId = [...sessions].filter((session) => session.turns.length).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id || '';
      ensureSession();
      if (paintTimer) window.clearTimeout(paintTimer);
      paintTimer = 0;
      clearAttachments();
      restoreDraft();
      renderThread();
    }
    persistSessions(id);
    renderSessions();
    setComposerState();
    (refs.sessions?.querySelector('[aria-current="true"]') || refs.historyClose)?.focus();
  };

  const commitRenameSession = (id: string, nextTitle: string) => {
    const clean = nextTitle.replace(/\s+/g, ' ').trim();
    const session = sessions.find((item) => item.id === id);
    renamingId = '';
    if (session && clean && clean !== session.title) {
      session.title = clean.slice(0, 60);
      session.updatedAt = Math.max(Date.now(), session.updatedAt + 1);
      updateSessionTitle();
      persistSessions();
    }
    renderSessions();
  };

  const closeHistory = () => {
    deleteCandidateId = '';
    renamingId = '';
    historyQuery = '';
    if (refs.historySearch) refs.historySearch.value = '';
    const dialog = refs.history as HTMLDialogElement | null;
    if (dialog?.open) dialog.close();
    refs.historyBtn?.setAttribute('aria-expanded', 'false');
  };

  const saveDraft = () => {
    const text = refs.input?.value || '';
    const current = activeSession();
    if (!current || (!text && !pendingAttachments.length && (!current.materialContext || current.turns.length))) return;
    drafts.set(activeId, { text, files: pendingAttachments });
    if (!current.turns.length) {
      current.title = (current.materialContext ? materialTitle(current.materialContext) : text.trim() || pendingAttachments[0]?.file.name || '未发送').slice(0, 60);
      current.updatedAt = Date.now();
    }
  };

  const restoreDraft = () => {
    if (pendingSessionId === activeId) pendingSessionId = '';
    const draft = drafts.get(activeId);
    drafts.delete(activeId);
    if (refs.input) refs.input.value = draft?.text || '';
    pendingAttachments = draft?.files || [];
    attachmentError = '';
    renderSource();
    renderAttachments();
    resizeInput();
    setComposerState();
  };

  const startFreshSession = () => {
    if (running || uploading || historyLoading) return;
    saveDraft();
    const session = createSession();
    sessions = sessions.filter((item) => item.turns.length || drafts.has(item.id));
    sessions.unshift(session);
    activeId = session.id;
    persistSessions();
    renderSessions();
    renderThread();
    restoreDraft();
  };

  const retryTurnAt = (assistantIndex: number) => {
    if (running || uploading || historyLoading || sourceUnavailable()) return;
    const session = activeSession();
    if (!session) return;
    let userIndex = -1;
    for (let i = Math.min(assistantIndex, session.turns.length) - 1; i >= 0; i -= 1) {
      if (session.turns[i].role === 'user') {
        userIndex = i;
        break;
      }
    }
    if (userIndex < 0) return;
    const userTurn = session.turns[userIndex];
    const prompt = userTurn.text === '（仅附件）' ? '' : userTurn.text;
    const attachments = userTurn.attachments ? [...userTurn.attachments] : [];
    const input = getSelectedModelInput();
    if (input.length && !input.includes('image') && (session.materialContext?.kind === 'spectrum' || attachments.some(file => file.kind === 'image'))) {
      App.notify?.warn?.('请切换到支持识图的模型后重试。');
      return;
    }
    // If retrying/regenerating the latest turn pair, replace it cleanly instead of duplicating user bubbles.
    if (assistantIndex === session.turns.length - 1 && userIndex === assistantIndex - 1) {
      session.turns.splice(userIndex, 2);
      renderThread();
    }
    void runAnalysis(prompt, attachments);
  };

  const bind = () => {
    bindings = new AbortController();
    const options = { signal: bindings.signal };
    if (refs.thread) {
      refs.latest?.addEventListener('click', () => scrollThread(true), options);
      refs.thread.addEventListener('scroll', updateLatest, { ...options, passive: true });
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(updateLatest);
        observer.observe(refs.thread);
        options.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
      }
      refs.thread.addEventListener('error', (event) => {
        const image = event.target;
        if (!(image instanceof HTMLImageElement)) return;
        const link = image.closest<HTMLAnchorElement>('a[data-upload-id]');
        if (!link) return;
        const local = localImages.get(link.dataset.uploadId || '');
        if (local && image.src !== local) {
          image.src = local;
          return;
        }
        link.hidden = true;
        const retry = link.nextElementSibling;
        if (retry instanceof HTMLButtonElement) retry.hidden = false;
      }, { ...options, capture: true });
      unmountImagePreview = mountAiImagePreview(refs.thread);
      unmountFilePreview = mountAiFilePreview(refs.thread, aiAnalysis.resolveAssetUrl, { onFixError: (prompt) => draftPrompt(prompt) });
      unmountCodePreview = mountAiCodePreview(refs.thread, { onFixError: (prompt) => draftPrompt(prompt) });
    }
    refs.form?.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    }, options);
    refs.guideDialog?.addEventListener('submit', (event: SubmitEvent) => {
      event.preventDefault();
      if (!selectedGuide || running || uploading) return;
      const inputs = (event.target as HTMLFormElement).querySelectorAll('textarea');
      const question = buildConsultation(selectedGuide, [...inputs].map(input => input.value));
      refs.guideDialog.close();
      draftPrompt([refs.input?.value?.trimEnd(), question].filter(Boolean).join('\n'));
    }, options);
    refs.guideDialog?.addEventListener('close', () => {
      selectedGuide = undefined;
      refs.guideDialog?.replaceChildren();
    }, options);
    refs.pending?.addEventListener('click', () => {
      if (running || uploading || historyLoading || !drafts.has(pendingSessionId)) return;
      saveDraft();
      activeId = pendingSessionId;
      restoreDraft();
      renderSessions();
      renderThread();
      refs.input?.focus();
    }, options);
    refs.stopBtn?.addEventListener('click', stopAnalysis, options);
    refs.webSearchToggle?.addEventListener('click', () => {
      if (running || uploading || activeSource()) return;
      webSearchEnabled = !webSearchEnabled;
      try { if (webSearchPrefKey) localStorage.setItem(webSearchPrefKey, webSearchEnabled ? '1' : '0'); } catch { /* ignore */ }
      updateWebSearchToggle();
    }, options);
    refs.historyBtn?.addEventListener('click', () => {
      if (!running && !uploading && !historyLoading && cloudHistory) {
        const context = cloudHistory;
        historyStatus = '正在读取云端历史…';
        historyLoading = true;
        setComposerState();
        void context.refresh().then((items) => {
          if (cloudHistory !== context) return;
          const emptyDrafts = sessions.filter(item => !item.turns.length && (item.id === activeId || drafts.has(item.id)));
          sessions = loadSessions(items);
          sessions.unshift(...emptyDrafts.filter(draft => !sessions.some(item => item.id === draft.id)));
          if (!activeSession()) {
            activeId = '';
            ensureSession();
            clearAttachments();
            restoreDraft();
          }
          historyStatus = '历史对话已保存到云端';
          renderThread();
        }).catch(() => {
          if (cloudHistory === context) historyStatus = '云端同步失败，暂显示本机备份；关闭后重试。';
        }).finally(() => {
          if (cloudHistory !== context) return;
          historyLoading = false;
          renderSessions();
          setComposerState();
        });
      }
      renderSessions();
      setComposerState();
      (refs.history as HTMLDialogElement | null)?.showModal();
      refs.historyBtn?.setAttribute('aria-expanded', 'true');
    }, options);
    refs.historyClose?.addEventListener('click', closeHistory, options);
    refs.historySearch?.addEventListener('input', () => {
      historyQuery = refs.historySearch?.value || '';
      renderSessions();
    }, options);
    refs.history?.addEventListener('close', () => {
      deleteCandidateId = '';
      renamingId = '';
      historyQuery = '';
      if (refs.historySearch) refs.historySearch.value = '';
      refs.historyBtn?.setAttribute('aria-expanded', 'false');
      refs.historyBtn?.focus();
    }, options);
    refs.history?.addEventListener('click', (event: MouseEvent) => {
      if (event.target === refs.history) closeHistory();
    }, options);
    refs.newBtn?.addEventListener('click', () => {
      startFreshSession();
      (refs.input as HTMLTextAreaElement | null)?.focus();
    }, options);
    refs.shell?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement)?.closest?.('button') as HTMLButtonElement | null;
      if (!button) return;
      if (button.hasAttribute('data-guide-close')) { refs.guideDialog.close(); return; }
      if (button.hasAttribute('data-guide-section')) {
        guideSection = Number(button.dataset.guideSection);
        renderSamples();
        setComposerState();
        return;
      }
      if (running || uploading || historyLoading) return;
      if (button.hasAttribute('data-guide-index')) {
        openGuide(CONSULTATIONS[guideSection]?.[Number(button.dataset.guideIndex)]);
        return;
      }
      const source = activeSource();
      if (source && button.hasAttribute('data-source-recheck')) {
        modelReady = loadModelOptions(options.signal);
        return;
      }
      if (source && button.hasAttribute('data-source-back')) {
        void App.navigation?.showPage?.(MATERIAL_SOURCES[source.kind].page);
        return;
      }
      if (source && button.hasAttribute('data-source-remove')) {
        const session = activeSession()!;
        if (session.turns.length) { startFreshSession(); return; }
        const goals = MATERIAL_SOURCES[source.kind].goals;
        delete session.materialContext;
        session.title = '新分析';
        renderSource();
        const current = String(refs.input?.value || '');
        const goal = goals.find(([, prompt]) => current.includes(prompt));
        const content = goal ? current.replace(goal[1], '').trim() : current;
        draftPrompt(source.kind === 'spectrum' ? removeSampleRelation(content) : content);
        return;
      }
      if (source && button.hasAttribute('data-source-goal')) {
        const goals = MATERIAL_SOURCES[source.kind].goals;
        const template = goals[Number(button.dataset.sourceGoal)]?.[1];
        if (!template) return;
        const current = String(refs.input?.value || '');
        const old = goals.find(([, prompt]) => current.includes(prompt));
        draftPrompt(old ? current.replace(old[1], template) : [current.trimEnd(), template].filter(Boolean).join('\n'));
        return;
      }
      if (!button.hasAttribute('data-sample')) return;
      // Changing a starter replaces the previous template, never a handwritten draft.
      const draft = (refs.input?.value || '') as string;
      const lastLine = draft.split('\n').at(-1);
      const prefix = SAMPLES.some(({ question }) => question === lastLine)
        ? draft.slice(0, draft.lastIndexOf('\n') + 1)
        : draft && !draft.endsWith('\n') ? draft + '\n' : draft;
      draftPrompt(prefix + (button.getAttribute('data-sample') || ''));
    }, options);
    refs.sessions?.addEventListener('submit', (event) => {
      const form = (event.target as HTMLElement)?.closest?.('[data-rename-form]') as HTMLFormElement | null;
      if (!form) return;
      event.preventDefault();
      const id = form.getAttribute('data-rename-form') || '';
      const input = form.querySelector<HTMLInputElement>('[data-rename-input]');
      commitRenameSession(id, input?.value || '');
    }, options);
    refs.sessions?.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !renamingId) return;
      event.stopPropagation();
      event.preventDefault();
      renamingId = '';
      renderSessions();
    }, options);
    refs.sessions?.addEventListener('click', (event) => {
      if (running || uploading || historyLoading) return;
      const target = event.target as HTMLElement;
      const rename = target?.closest?.('[data-rename-session]') as HTMLButtonElement | null;
      if (rename) {
        deleteCandidateId = '';
        renamingId = rename.getAttribute('data-rename-session') || '';
        renderSessions();
        const input = refs.sessions?.querySelector('[data-rename-input]') as HTMLInputElement | null;
        input?.focus();
        input?.select();
        return;
      }
      if (target?.closest?.('[data-cancel-session-rename]')) {
        renamingId = '';
        renderSessions();
        return;
      }
      const remove = target?.closest?.('[data-delete-session]') as HTMLButtonElement | null;
      if (remove) {
        renamingId = '';
        deleteCandidateId = remove.getAttribute('data-delete-session') || '';
        renderSessions();
        refs.sessions?.querySelector('[data-cancel-session-delete]')?.focus();
        return;
      }
      if (target?.closest?.('[data-cancel-session-delete]')) {
        const id = deleteCandidateId;
        deleteCandidateId = '';
        renderSessions();
        [...(refs.sessions?.querySelectorAll('[data-delete-session]') || [])].find((button: HTMLElement) => button.getAttribute('data-delete-session') === id)?.focus();
        return;
      }
      const confirmed = target?.closest?.('[data-confirm-session-delete]') as HTMLButtonElement | null;
      if (confirmed) {
        deleteSession(confirmed.getAttribute('data-confirm-session-delete') || '');
        return;
      }
      const button = (event.target as HTMLElement)?.closest?.('[data-session]') as HTMLElement | null;
      if (!button || running) return;
      const session = sessions.find((item) => item.id === button.getAttribute('data-session'));
      if (!session) return;
      saveDraft();
      activeId = session.id;
      restoreDraft();
      renderSessions();
      renderThread();
      closeHistory();
    }, options);
    refs.input?.addEventListener('input', () => { resizeInput(); updateSelectedGoal(); setComposerState(); }, options);
    refs.source?.addEventListener('change', (event: Event) => {
      const select = event.target;
      if (!(select instanceof HTMLSelectElement) || !select.hasAttribute('data-sample-relation') || activeSource()?.kind !== 'spectrum') return;
      const relation = SAMPLE_RELATIONS[Number(select.value)]?.[1];
      draftPrompt([removeSampleRelation(refs.input.value), relation].filter(Boolean).join('\n'), false);
    }, options);
    refs.model?.addEventListener('change', () => {
      try { if (modelPrefKey && refs.model?.value) localStorage.setItem(modelPrefKey, refs.model.value); } catch { /* ignore */ }
      setComposerState();
    }, options);
    refs.attachBtn?.addEventListener('click', () => {
      if (running || uploading) return;
      refs.fileInput?.click();
    }, options);
    refs.fileInput?.addEventListener('change', () => {
      const input = refs.fileInput as HTMLInputElement;
      addAttachments([...input.files || []]);
      input.value = '';
    }, options);
    refs.attachments?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement)?.closest?.('[data-remove-attachment]') as HTMLElement | null;
      if (!button || running || uploading) return;
      removeAttachment(Number(button.getAttribute('data-remove-attachment')) || 0);
      setComposerState();
    }, options);
    const dropZone = refs.form as HTMLFormElement | null;
    const setDragging = (active: boolean) => dropZone?.classList.toggle('is-dragging', active);
    dropZone?.addEventListener('dragover', (event) => {
      if (running || uploading || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setDragging(true);
    }, options);
    dropZone?.addEventListener('dragleave', () => setDragging(false), options);
    dropZone?.addEventListener('drop', (event) => {
      setDragging(false);
      if (running || uploading || !event.dataTransfer?.files?.length) return;
      event.preventDefault();
      addAttachments([...event.dataTransfer.files]);
      setComposerState();
    }, options);
    refs.input?.addEventListener('paste', (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files || [])];
      if (running || uploading || !files.length) return;
      event.preventDefault();
      addAttachments(files);
      setComposerState();
    }, options);
    refs.input?.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      submit();
    }, options);
    refs.thread?.addEventListener('click', async (event) => {
      const reload = (event.target as HTMLElement).closest<HTMLButtonElement>('.ai-image-retry');
      if (reload) {
        const link = reload.previousElementSibling as HTMLAnchorElement;
        reload.hidden = true;
        link.hidden = false;
        link.querySelector('img')!.src = link.href;
        return;
      }
      const followup = (event.target as HTMLElement)?.closest?.('[data-followup]') as HTMLButtonElement | null;
      if (followup) {
        if (running) return;
        draftPrompt(followup.getAttribute('data-followup') || '');
        return;
      }
      const businessButton = (event.target as HTMLElement)?.closest<HTMLButtonElement>('[data-business-action]');
      if (businessButton) {
        if (businessButton.disabled || running) return;
        const session = activeSession();
        const proposal = session?.turns.flatMap(turn => turn.businessProposals || []).find(item => item.id === businessButton.dataset.businessId);
        if (!session || !proposal || proposal.threadId !== session.id || proposal.status !== 'pending' || proposal.submitting || Date.parse(proposal.expiresAt) <= Date.now()) return;
        proposal.submitting = true; proposal.error = ''; renderThread();
        try {
          const result = await submitBusinessAction(proposal.id, session.id, businessButton.dataset.businessAction === 'cancel' ? 'cancel' : 'commit');
          const next = parseBusinessProposal(result.proposal);
          if (!next || next.id !== proposal.id || next.threadId !== session.id) throw new Error('Invalid response');
          Object.assign(proposal, next);
          if (next.status === 'committed') {
            try { await refreshBusinessData(result); } catch { proposal.error = '数据已提交，页面刷新失败，请重新加载页面。'; }
          }
        } catch { proposal.error = '提交未确认，请检查操作状态或重新准备。'; }
        finally { proposal.submitting = false; persistSessions(); if (activeId === session.id) renderThread(); }
        return;
      }
      const actionButton = (event.target as HTMLElement)?.closest<HTMLButtonElement>('[data-project-action]');
      if (actionButton) {
        if (actionButton.disabled || running) return;
        const session = activeSession();
        const action = session?.turns.flatMap(turn => turn.projectActions || []).find(item => item.id === actionButton.dataset.projectActionId);
        if (!session || !action || action.threadId !== session.id || action.status !== 'pending' || action.submitting) return;
        action.submitting = true;
        action.error = '';
        renderThread();
        try { Object.assign(action, await aiAnalysis.submitProjectAction(action.id, session.id, actionButton.dataset.projectAction === 'cancel' ? 'cancel' : 'confirm')); }
        catch { action.error = '提交失败或确认已失效，请查询实际状态后重新准备。'; }
        finally { action.submitting = false; persistSessions(); if (activeId === session.id) renderThread(); }
        return;
      }
      const toggle = (event.target as HTMLElement)?.closest?.('[data-tools-toggle]') as HTMLButtonElement | null;
      if (toggle) {
        const panel = toggle.closest('[data-turn]')?.querySelector<HTMLDetailsElement>('.ai-analysis-tools');
        if (panel) {
          panel.open = !panel.open;
          toggle.setAttribute('aria-expanded', String(panel.open));
        }
        return;
      }
      const copy = (event.target as HTMLElement)?.closest?.('[data-copy-code], [data-copy-answer], [data-copy-table]') as HTMLButtonElement | null;
      if (copy) {
        const answer = copy.hasAttribute('data-copy-answer');
        const table = copy.hasAttribute('data-copy-table')
          ? copy.parentElement?.nextElementSibling?.querySelector('table') : null;
        const code = table ? Array.from(table.rows, row => Array.from(row.cells, cell => {
          const value = (cell.textContent || '').replace(/[\t\n\r]+/g, ' ').trim();
          // Keep spreadsheet formulas inert when pasting untrusted model output.
          return /^[=+@-]/.test(value) && !Number.isFinite(Number(value)) ? "'" + value : value;
        }).join('\t')).join('\n') : answer ? activeSession()?.turns[Number(copy.getAttribute('data-copy-answer'))]?.text || '' : copy.closest('.ai-code-block')?.querySelector('pre code')?.textContent || '';
        const prev = copyResetState.get(copy) || { html: copy.innerHTML, label: copy.getAttribute('aria-label') || (answer ? '复制回答' : '复制代码'), timer: 0 };
        if (prev.timer) window.clearTimeout(prev.timer);
        try {
          const copied = App.utils?.copyText ? await App.utils.copyText(code) : await navigator.clipboard.writeText(code).then(() => true);
          if (!copied) throw new Error('copy_failed');
          copy.textContent = '已复制';
          copy.setAttribute('aria-label', table ? '表格已复制' : answer ? '回答已复制' : '代码已复制');
        } catch {
          copy.textContent = '复制失败';
          copy.setAttribute('aria-label', table ? '复制失败，请手动选择表格' : answer ? '复制失败，请手动选择回答' : '复制失败，请手动选择代码');
        }
        prev.timer = window.setTimeout(() => {
          if (!copy.isConnected) return;
          copy.innerHTML = prev.html;
          copy.setAttribute('aria-label', prev.label);
          copyResetState.delete(copy);
        }, 2000);
        copyResetState.set(copy, prev);
        return;
      }
      const retry = (event.target as HTMLElement)?.closest?.('[data-retry], [data-regenerate]') as HTMLElement | null;
      if (retry) {
        const rawIndex = retry.getAttribute('data-retry') ?? retry.getAttribute('data-regenerate');
        const turnIndex = rawIndex !== null && rawIndex !== '' ? Number(rawIndex) : (activeSession()?.turns.length || 1) - 1;
        retryTurnAt(turnIndex);
      }
    }, options);
  };

  const init = () => {
    refreshRefs();
    const root = refs.shell as HTMLElement | null;
    if (!root || root.dataset.aiBound === '1') return;
    root.dataset.aiBound = '1';

    const userId = String(App.currentUser?.id || '');
    sessionsKey = userId ? `gjh-ai-analysis-sessions-v2:${encodeURIComponent(userId)}` : '';
    modelPrefKey = userId ? `gjh-ai-analysis-model-v1:${encodeURIComponent(userId)}` : 'gjh-ai-analysis-model-v1';
    webSearchPrefKey = userId ? `gjh-ai-analysis-websearch-v1:${encodeURIComponent(userId)}` : 'gjh-ai-analysis-websearch-v1';
    activeRunKey = userId ? `gjh-ai-analysis-active-run-v1:${encodeURIComponent(userId)}` : '';
    try {
      const savedWeb = webSearchPrefKey ? localStorage.getItem(webSearchPrefKey) : null;
      webSearchEnabled = savedWeb === null ? true : savedWeb !== '0';
    } catch {
      webSearchEnabled = true;
    }

    sessions = loadSessions();
    cloudHistory?.dispose();
    historyLoading = Boolean(userId);
    historyStatus = '正在读取云端历史…';
    historyQuery = '';
    renamingId = '';
    const context = userId ? new AiCloudHistory<Session>(userId, sessionsKey, sessions, (message) => {
      if (cloudHistory !== context) return;
      historyStatus = message;
      renderSessions();
    }) : null;
    cloudHistory = context;
    activeId = sessions[0]?.id || '';
    deleteCandidateId = '';
    ensureSession();
    running = null;

    renderSamples();
    renderSessions();
    renderThread();
    setComposerState();
    resizeInput();
    bind();
    if (bindings) modelReady = loadModelOptions(bindings.signal);
    historyReady = context ? context.initialize(sessions).then((items) => {
      if (cloudHistory !== context) return;
      const deferred = sessions.filter(item => !item.turns.length && drafts.has(item.id));
      sessions = loadSessions(items);
      activeId = sessions[0]?.id || '';
      ensureSession();
      sessions.push(...deferred);
      historyLoading = false;
      renderSessions();
      renderThread();
      setComposerState();
      void resumeSavedRun();
    }) : Promise.resolve();
    return historyReady;
  };

  const cleanup = () => {
    unmountImagePreview?.();
    unmountImagePreview = null;
    unmountFilePreview?.();
    unmountFilePreview = null;
    unmountCodePreview?.();
    unmountCodePreview = null;
    if (refs.guideDialog?.open) refs.guideDialog.close();
    refs.guideDialog?.replaceChildren();
    selectedGuide = undefined;
    guideSection = 0;
    pendingSessionId = '';
    closeHistory();
    stopAnalysis();
    saveActiveRunSnapshot(null);
    syncRunningNavBadge(false);
    const session = activeSession();
    session?.turns.forEach((turn) => {
      if (turn.state === 'streaming') turn.state = 'stopped';
      turn.tools.forEach((tool) => { if (tool.status === 'running') tool.status = 'stopped'; });
    });
    persistSessions();
    cloudHistory?.dispose();
    cloudHistory = null;
    historyLoading = false;
    historyQuery = '';
    renamingId = '';
    uploading = false;
    localImages.forEach((url) => URL.revokeObjectURL(url));
    localImages.clear();
    drafts.forEach(({ files }) => releaseFiles(files));
    drafts.clear();
    if (refs.input) refs.input.value = '';
    clearAttachments();
    running = null;
    bindings?.abort();
    bindings = null;
    if (paintTimer) window.clearTimeout(paintTimer);
    paintTimer = 0;
    sessions = [];
    activeId = '';
    renderSource();
    sessionsKey = '';
    modelPrefKey = '';
    webSearchPrefKey = '';
    activeRunKey = '';
    if (refs.shell) delete refs.shell.dataset.aiBound;
  };

  const removeSampleRelation = (text: string) =>
    SAMPLE_RELATIONS.reduce((draft, [, prompt]) => prompt ? draft.replace(prompt, '') : draft, text).trim();

  const draftPrompt = (question: string, focus = true) => {
    if (refs.input) {
      refs.input.value = question;
      updateSelectedGoal();
      resizeInput();
      setComposerState();
      if (focus) refs.input.focus();
    }
  };

  const openWithPrompt = async (question: string, options: AnalysisEntryOptions = {}) => {
    const source = parseMaterialContext(options.materialContext);
    if (options.materialContext && !source) return;
    if (running || uploading || historyLoading) {
      const draft = createSession();
      draft.materialContext = source;
      draft.title = (source ? materialTitle(source) : question).slice(0, 60);
      sessions.unshift(draft);
      drafts.set(draft.id, { text: question, files: [] });
      pendingSessionId = draft.id;
      renderSessions();
      setComposerState();
      return;
    }
    const current = activeSession();
    const direct = options.startSpectrumReport && source?.kind === 'spectrum' && question === SPECTRUM_REPORT;
    if (!direct && source && current && !current.turns.length && JSON.stringify(source) === JSON.stringify(current.materialContext)) {
      refs.input?.focus();
      return;
    }
    if ((source || options.newSession !== false) &&
      (current?.turns.length || current?.materialContext || pendingAttachments.length || refs.input?.value)) startFreshSession();
    if (source) {
      ensureSession().materialContext = source;
      renderSource();
      if (refs.empty) refs.empty.scrollTop = 0;
    }
    draftPrompt(question, !direct);
    if (!direct) return;
    // Only an explicit report click may start a run. Never auto-send a restored,
    // edited, queued or detached draft when model discovery finishes.
    const target = activeSession();
    const controller = bindings;
    await modelReady;
    if (!target || target !== activeSession() || target.turns.length || target.materialContext !== source ||
        !controller || controller !== bindings || controller.signal.aborted || !refs.shell?.closest('.ai-analysis-page.active') ||
        refs.input?.value !== question || pendingAttachments.length || !getSelectedModelInput().includes('image')) return;
    await submit();
  };

  App.aiAnalysis = { init, cleanup, run: runAnalysis, stop: stopAnalysis, draftPrompt, openWithPrompt, attach: addAttachments };
})();
