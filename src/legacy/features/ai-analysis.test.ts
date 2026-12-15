// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"navigation":{"disableMainFrameNavigation":true,"disableChildPageNavigation":true}}}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyMarkup } from '../legacyMarkup';

const api = vi.hoisted(() => ({ start: vi.fn(), getRun: vi.fn(), stream: vi.fn(), abort: vi.fn(), health: vi.fn(), upload: vi.fn(), history: vi.fn(), saveHistory: vi.fn(), submitProjectAction: vi.fn(), spectrumOriginalUrl: (id: string) => '/api/blob/spectrum/' + id + '?format=original', resolveAssetUrl: (url: string) => url, toolLabel: (name: string) => name === 'web_search' ? '联网搜索' : '读取数据概况' }));
vi.mock('../../services/ai-analysis', () => ({ aiAnalysis: api }));
const businessActions = vi.hoisted(() => ({ submit: vi.fn(), refresh: vi.fn() }));
vi.mock('../../services/business-actions', () => ({ submitBusinessAction: businessActions.submit }));
vi.mock('../../utils/refreshBusinessData', () => ({ refreshBusinessData: businessActions.refresh }));
vi.mock('../../utils/aiImageFiles', () => ({
  fetchAiImageFile: async () => new File(['png'], '图谱.png', { type: 'image/png' }),
  downloadAiImageFile: vi.fn(),
  shareAiImageFile: async () => 'unsupported',
}));
let app: any;
const flush = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };
const element = (id: string) => document.getElementById(id)!;
const done = { type: 'done', status: 'completed', seq: 3, at: 1 };

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = legacyMarkup;
  app = { currentUser: { id: 'test-user', department: '系统管理员' }, utils: { escapeHtml: (value: unknown) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'), markdownLite: (value: string) => `<p>${value}</p>` } };
  window.GJHApp = app;
  const cloud = new Map<string, Map<string, any>>();
  api.history.mockImplementation(async (owner: string) => JSON.parse(JSON.stringify([...(cloud.get(owner)?.values() || [])])));
  api.saveHistory.mockImplementation(async (owner: string, items: any[], deleted: string[] = [], migrate = false) => {
    const records = cloud.get(owner) || new Map();
    cloud.set(owner, records);
    for (const item of items) if (!migrate || !records.has(item.id)) records.set(item.id, JSON.parse(JSON.stringify(item)));
    for (const id of deleted) records.delete(id);
  });
  api.start.mockResolvedValue({ id: 'run1' });
  api.abort.mockResolvedValue(true);
  api.upload.mockImplementation(async (file: File) => ({ id: `up-${file.name}`, name: file.name, type: file.type, size: file.size, kind: file.type.startsWith('image/') ? 'image' : 'binary', url: `/gjhoutai/api/ai/uploads/up-${file.name}` }));
  api.health.mockResolvedValue({ capabilities: { materialContext: 1 }, model: { ready: true, modelId: 'server-model' } });
  businessActions.refresh.mockResolvedValue(undefined);
  api.stream.mockImplementation(async (_id, onEvent) => {
    onEvent({ type: 'tool_start', name: 'web_search', seq: 1, at: 1 });
    onEvent({ type: 'tool_end', name: 'web_search', isError: false, result: '官方来源', seq: 2, at: 1 });
    onEvent({ type: 'text', delta: '服务端回答', seq: 3, at: 1 });
    onEvent(done);
  });
  await import('./ai-analysis');
  await app.aiAnalysis.init();
});
afterEach(async () => { app.aiAnalysis.cleanup(); await flush(); document.body.innerHTML = ''; });

describe('single rewritten AI workspace', () => {
  it('copies rows as spreadsheet-safe tab-separated text', async () => {
    app.utils.copyText = vi.fn().mockResolvedValue(true);
    api.stream.mockImplementationOnce(async (_id, emit) => {
      emit({ type: 'text', delta: '|名称|值|\n|---|---|\n|A|-2.5|\n|B|=1+2|', seq: 1, at: 1 });
      emit(done);
    });
    await app.aiAnalysis.run('表格');
    document.querySelector<HTMLButtonElement>('[data-copy-table]')!.click();
    await flush();
    expect(app.utils.copyText).toHaveBeenCalledWith("名称\t值\nA\t-2.5\nB\t'=1+2");
  });

  it('isolates session drafts, searches attachment names and retries missing images', async () => {
    await app.aiAnalysis.run('第一轮', [{ id: 'a', name: 'FTIR.png', kind: 'image', url: '/missing.png' }]);
    const image = document.querySelector<HTMLImageElement>('.ai-analysis-message-image img')!;
    image.dispatchEvent(new Event('error'));
    const retry = document.querySelector<HTMLButtonElement>('.ai-image-retry')!;
    expect(retry.hidden).toBe(false);
    retry.click();
    expect(retry.hidden).toBe(true);
    app.aiAnalysis.draftPrompt('待补充');
    app.aiAnalysis.attach([new File(['a'], '待发.txt')]);
    element('aiAnalysisNewBtn').click();
    const input = element('aiAnalysisInput') as HTMLTextAreaElement;
    expect(input.value).toBe('');
    expect(element('aiAnalysisAttachments').hidden).toBe(true);
    const search = element('aiAnalysisHistorySearch') as HTMLInputElement;
    search.value = 'ftir';
    search.dispatchEvent(new Event('input'));
    document.querySelector<HTMLButtonElement>('[data-session]')!.click();
    expect(input.value).toBe('待补充');
    expect(element('aiAnalysisAttachments').textContent).toContain('待发.txt');
  });

  it('locks navigation while uploading and falls back to the local image only in memory', async () => {
    app.aiAnalysis.attach([new File(['img'], '图.png', { type: 'image/png' })]);
    const url = document.querySelector<HTMLImageElement>('#aiAnalysisAttachments img')!.src;
    element('aiAnalysisSendBtn').click();
    expect((element('aiAnalysisNewBtn') as HTMLButtonElement).disabled).toBe(true);
    await flush();
    const image = document.querySelector<HTMLImageElement>('.ai-analysis-message-image img')!;
    image.dispatchEvent(new Event('error'));
    expect(image.src).toBe(url);
    expect(JSON.stringify(localStorage)).not.toContain(url);
  });

  it('切换模型后下一条消息使用选中的模型，纯文本模型保留待发图片', async () => {
    app.aiAnalysis.cleanup();
    api.health.mockResolvedValue({ model: { ready: true, modelId: 'deepseek-flash', options: [
      { id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash', input: ['text', 'image'] },
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', input: ['text'] },
    ] } });
    await app.aiAnalysis.init();
    await flush();
    const model = element('aiAnalysisModel') as HTMLSelectElement;
    const send = element('aiAnalysisSendBtn') as HTMLButtonElement;
    await import('../components/custom-select');
    app.customSelects.enhanceAll(element('aiAnalysisForm'));
    expect(model.classList.contains('is-custom-select-native')).toBe(false);
    expect(element('aiAnalysisForm').querySelector('.custom-select-trigger')).toBeNull();
    expect(model.value).toBe('deepseek-flash');
    expect(model.disabled).toBe(false);
    model.value = 'deepseek-v4-pro';
    model.dispatchEvent(new Event('change'));
    await app.aiAnalysis.run('用 Pro 回答');
    expect(api.start).toHaveBeenLastCalledWith('用 Pro 回答', expect.objectContaining({ modelId: 'deepseek-v4-pro' }));
    app.aiAnalysis.draftPrompt('看这张图');
    app.aiAnalysis.attach([new File(['image'], 'sample.png', { type: 'image/png' })]);
    expect(send.disabled).toBe(true);
    expect(element('aiAnalysisModelWarning').hidden).toBe(false);
    expect(api.upload).not.toHaveBeenCalled();
    model.value = 'deepseek-flash';
    model.dispatchEvent(new Event('change'));
    expect(send.disabled).toBe(false);
    expect(element('aiAnalysisModelWarning').hidden).toBe(true);
    send.click();
    await flush();
    expect(api.start).toHaveBeenLastCalledWith('看这张图', expect.objectContaining({ modelId: 'deepseek-flash' }));
  });

  it('旧版服务只有默认模型时显示易读名称', async () => {
    app.aiAnalysis.cleanup();
    api.health.mockResolvedValue({ model: { ready: true, modelId: 'deepseek-flash', name: 'deepseek-flash' } });
    await app.aiAnalysis.init();
    await flush();
    const model = element('aiAnalysisModel') as HTMLSelectElement;
    expect(model.options).toHaveLength(1);
    expect(model.selectedOptions[0]?.textContent).toBe('DeepSeek V4.1 Flash');
    expect(model.disabled).toBe(true);
  });

  it('isolates browser history on account switches and does not import unowned old history', async () => {
    localStorage.setItem('gjh-ai-analysis-sessions-v1', JSON.stringify([{ id:'unowned',title:'旧账户私密',turns:[],updatedAt:1 }]));
    await app.aiAnalysis.run('账户A私密问题');
    app.aiAnalysis.cleanup();
    app.currentUser = { id:'other-user',department:'测试部' };
    app.aiAnalysis.init();
    expect(document.getElementById('aiAnalysisThread')?.textContent).not.toContain('账户A私密问题');
    expect(document.getElementById('aiAnalysisHistory')?.textContent).not.toContain('旧账户私密');
    await app.aiAnalysis.run('账户B问题');
    expect(localStorage.getItem('gjh-ai-analysis-sessions-v2:test-user')).toContain('账户A私密问题');
    expect(localStorage.getItem('gjh-ai-analysis-sessions-v2:other-user')).not.toContain('账户A私密问题');
  });
  it('persists server-generated file cards through history reloads without duplicate Markdown links', async () => {
    const artifact = { id:'12345678-1234-1234-1234-123456789abc',name:'分析.xlsx',type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',size:1024,url:'/gjhoutai/api/ai/files/12345678-1234-1234-1234-123456789abc' };
    api.stream.mockImplementation(async (_id,onEvent) => {
      onEvent({type:'tool_end',name:'create_output_file',toolCallId:'file1',isError:false,artifact,seq:1,at:1});
      onEvent({type:'text',delta:`文件已生成：[分析.xlsx](${artifact.url})`,seq:2,at:1});
      onEvent(done);
    });
    await app.aiAnalysis.run('导出表格');
    expect(document.querySelectorAll('.ai-output-files .ai-file-card')).toHaveLength(1);
    expect(document.querySelectorAll('.ai-analysis-text .ai-file-card')).toHaveLength(0);
    expect(document.querySelector('.ai-output-files [data-ai-file-download]')?.getAttribute('href')).toBe(artifact.url);
    app.aiAnalysis.cleanup(); await app.aiAnalysis.init();
    expect(document.querySelectorAll('.ai-output-files .ai-file-card')).toHaveLength(1);
    expect(document.querySelector('.ai-output-files')?.textContent).toContain('分析.xlsx');
  });
  it('keeps empty sends inactive and enables text, suggestions and attachments', () => {
    const send = element('aiAnalysisSendBtn') as HTMLButtonElement;
    const input = element('aiAnalysisInput') as HTMLTextAreaElement;
    expect(send.disabled).toBe(true);
    input.value = '   ';
    input.dispatchEvent(new Event('input'));
    expect(send.disabled).toBe(true);
    app.aiAnalysis.draftPrompt('查一下图谱');
    expect(send.disabled).toBe(false);
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(send.disabled).toBe(true);
    app.aiAnalysis.attach([new File(['test'], 'data.csv', { type: 'text/csv' })]);
    expect(send.disabled).toBe(false);
    (document.querySelector('[data-remove-attachment]') as HTMLButtonElement).click();
    expect(send.disabled).toBe(true);
    expect(element('aiAnalysisAttachBtn').querySelector('.ti-plus-plain')).not.toBeNull();
    expect(send.querySelector('.ti-arrow-up')).not.toBeNull();
    expect(document.querySelectorAll('.ai-analysis-capability')).toHaveLength(2);
  });
  it('上传附件后随提问发送，并在双方气泡里展示图片与文件', async () => {
    const image = new File([new Uint8Array([1, 2, 3])], '图谱.png', { type: 'image/png' });
    const sheet = new File([new Uint8Array([4, 5])], '测试数据.xlsx', { type: '' });
    app.aiAnalysis.attach([image, sheet]);
    expect(document.querySelectorAll('.ai-analysis-attachment')).toHaveLength(2);
    expect(element('aiAnalysisSendBtn').disabled).toBe(false);
    (element('aiAnalysisInput') as HTMLTextAreaElement).value = '看看这两个文件';
    (element('aiAnalysisForm') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await flush();
    expect(api.upload).toHaveBeenCalledTimes(2);
    expect(api.start).toHaveBeenCalledWith('看看这两个文件', expect.objectContaining({
      attachments: [expect.objectContaining({ id: 'up-图谱.png' }), expect.objectContaining({ id: 'up-测试数据.xlsx' })],
    }));
    expect(document.querySelector('.ai-analysis-message-image img')?.getAttribute('src')).toBe('/gjhoutai/api/ai/uploads/up-图谱.png');
    expect(document.querySelector('.is-user .ai-file-card')?.textContent).toContain('测试数据.xlsx');
    expect(element('aiAnalysisAttachments').hidden).toBe(true);
    expect(api.resolveAssetUrl).toBeTypeOf('function');
  });

  it('图谱由结构化结果确保三类各一张，模型漏DSC或重复FTIR也不影响，并保存到历史', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_end', name: 'list_spectrum_records', isError: false, result: '{截断的工具文本', spectrumGallery: {
        mode: 'one_per_type', scopeKey: '4830bkf', query: { keyword: '4830bkf', category: '', tag: '' },
        requestedTypes: ['DSC', 'TGA', 'FTIR'], missingTypes: [],
        entries: ['DSC', 'TGA', 'FTIR'].map(type => ({ id: type.toLowerCase(), title: `4830BKF ${type}`, date: '2026-10-20', registeredType: type, typeVerified: false, imageUrl: `/gjhoutai/api/blob/spectrum/${type.toLowerCase()}` })),
      } });
      emit({ type: 'text', delta: '找到三类图谱。\n\n![TGA](/gjhoutai/api/blob/spectrum/tga)\n\n![FTIR](/gjhoutai/api/blob/spectrum/ftir)\n\n![灰份FTIR](/gjhoutai/api/blob/spectrum/ftir-ash)' });
      emit(done);
    });
    await app.aiAnalysis.run('查一下长春4830bkf的图谱');
    const images = () => [...document.querySelectorAll('.is-assistant .ai-analysis-text img')];
    expect(images().map(image => image.getAttribute('src'))).toEqual(['/gjhoutai/api/blob/spectrum/dsc', '/gjhoutai/api/blob/spectrum/tga', '/gjhoutai/api/blob/spectrum/ftir']);
    expect(document.querySelector('.ai-spectrum-gallery')?.textContent).toContain('4830BKF DSC');
    expect(document.querySelector('img[src$="ftir-ash"]')).toBeNull();
    app.aiAnalysis.cleanup(); app.aiAnalysis.init();
    expect(images()).toHaveLength(3);
  });

  it('没有正文图片时也直接展示工具返回的完整类型图谱', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_end', name: 'list_spectrum_records', isError: false, spectrumGallery: {
        mode: 'one_per_type', scopeKey: 'model', query: { keyword: '型号', category: '', tag: '' }, requestedTypes: ['DSC', 'TGA', 'FTIR'], missingTypes: [],
        entries: ['DSC', 'TGA', 'FTIR'].map(type => ({ id: type.toLowerCase(), title: type, date: '', registeredType: type, typeVerified: false, imageUrl: `/gjhoutai/api/blob/spectrum/${type.toLowerCase()}` })),
      } });
      emit({ type: 'text', delta: '仅输出文字，未插入图片链接。' }); emit(done);
    });
    await app.aiAnalysis.run('查型号图谱');
    expect(document.querySelectorAll('.ai-spectrum-gallery img')).toHaveLength(3);
  });

  it('业务变更先展示卡片并在用户确认后提交', async () => {
    let proposal: any;
    api.stream.mockImplementation(async (_id, emit) => {
      const threadId = api.start.mock.calls.at(-1)![1].threadId;
      proposal = { id: '12345678-1234-1234-1234-123456789abc', threadId, dataset: 'ash_records', operation: 'create', label: '灰份记录', count: 1, pageId: 'office-records', expiresAt: new Date(Date.now()+600_000).toISOString(), status: 'pending', changes: [{ id: 'ASH-1', before: null, after: { name: '测试材料', rows: [{ content: '25%' }] } }] };
      emit({ type: 'tool_end', name: 'prepare_business_change', isError: false, proposal, seq: 1, at: 1 });
      emit({ type: 'text', delta: '已准备好。\n\n| 名称 | 灰份含量 |\n| --- | --- |\n| 测试材料 | 25% |', seq: 2, at: 1 });
      emit(done);
    });
    await app.aiAnalysis.run('帮我录入灰份');
    expect(businessActions.submit).not.toHaveBeenCalled();
    expect(element('aiAnalysisThread').textContent).toContain('待确认，尚未写入');
    expect(businessActions.refresh).not.toHaveBeenCalled();
    businessActions.submit.mockResolvedValue({ proposal: { ...proposal, status: 'committed' } });
    (document.querySelector('[data-business-action="commit"]') as HTMLButtonElement).click();
    await flush();
    expect(businessActions.submit).toHaveBeenCalledWith(proposal.id, proposal.threadId, 'commit');
    expect(businessActions.refresh).toHaveBeenCalledOnce();
    expect(element('aiAnalysisThread').textContent).toContain('已提交');
  });

  it('批量图谱标签修改只显示一张确认表，三个记录都可一次确认', async () => {
    const id = '12345678-1234-1234-1234-123456789abc';
    let proposal: any;
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_end', name: 'list_spectrum_records', isError: false, spectrumGallery: {
        mode: 'one_per_type', scopeKey: '320', query: { keyword: '320' }, requestedTypes: ['DSC'],
        entries: [{ id: 'dsc', title: '320 DSC', date: '', registeredType: 'DSC', imageUrl: '/gjhoutai/api/blob/spectrum/dsc' }],
      } });
      const changes = ['DSC A', 'FTIR B', 'TGA C'].map((name, index) => {
        const before = { title: `320 ${name}`, tags: index === 1 ? ['PBT'] : [], note: '无关备注' };
        return { id: `record-${index}`, before, after: { ...before, tags: [...before.tags, '320'] } };
      });
      proposal = { id, threadId: api.start.mock.calls.at(-1)![1].threadId, dataset: 'spectrum_records', operation: 'update', expiresAt: new Date(Date.now()+600_000).toISOString(), status: 'pending', changes };
      emit({ type: 'tool_end', name: 'prepare_business_change', isError: false, proposal });
      emit({ type: 'text', delta: '已准备好。\n\n| 图谱 | 标签 |\n| --- | --- |\n| 320 DSC | 320 |\n\n![DSC](/gjhoutai/api/blob/spectrum/dsc)' });
      emit(done);
    });
    await app.aiAnalysis.run('把所有名称以320开头的图谱添加320标签');
    const turn = document.querySelector('.is-assistant')!;
    const card = turn.querySelector('.ai-business-change')!;
    expect(turn.querySelector('img')).toBeNull();
    expect(turn.querySelector<HTMLDetailsElement>('.ai-business-explanation')?.open).toBe(false);
    expect(card.querySelectorAll('table')).toHaveLength(1);
    expect([...card.querySelectorAll('th[scope="row"]')].map(cell => cell.textContent)).toEqual(['1. 320 DSC A', '2. 320 FTIR B', '3. 320 TGA C']);
    expect(card.textContent).toContain('PBT、320');
    expect(card.textContent).not.toContain('无关备注');
    expect(businessActions.submit).not.toHaveBeenCalled();
    const confirm = card.querySelector<HTMLButtonElement>('[data-business-action="commit"]')!;
    expect(confirm.textContent).toBe('确认全部修改');
    businessActions.submit.mockResolvedValueOnce({ proposal: { ...proposal, status: 'committed' } });
    confirm.click();
    await flush();
    expect(businessActions.submit).toHaveBeenCalledExactlyOnceWith(id, proposal.threadId, 'commit');
  });

  it('项目启停必须点击独立确认按钮，失败不伪装成功', async () => {
    let action: any;
    api.stream.mockImplementation(async (_id, emit) => {
      action = { id: '12345678-1234-1234-1234-123456789abc', threadId: api.start.mock.calls.at(-1)![1].threadId, project: 'guangjun', operation: 'stop', expiresAt: new Date(Date.now()+300_000).toISOString(), status: 'pending' };
      emit({ type: 'tool_end', name: 'prepare_project_lifecycle', isError: false, projectAction: action, seq: 1, at: 1 }); emit(done);
    });
    await app.aiAnalysis.run('关闭官网');
    expect(api.submitProjectAction).not.toHaveBeenCalled();
    expect(document.querySelector('.ai-business-change')?.textContent).toContain('待确认，尚未执行');
    api.submitProjectAction.mockRejectedValueOnce(new Error('expired'));
    (document.querySelector('[data-project-action="confirm"]') as HTMLButtonElement).click();
    await flush();
    expect(api.submitProjectAction).toHaveBeenCalledWith(action.id, action.threadId, 'confirm');
    expect(document.querySelector('.ai-business-change')?.textContent).toContain('提交失败');
    expect(document.querySelector('.ai-business-change')?.textContent).not.toContain('服务操作已完成');
    api.submitProjectAction.mockResolvedValue({ ...action, name: '广俊官网及管理后台', path: '/web/', status: 'cancelled' });
    (document.querySelector('[data-project-action="cancel"]') as HTMLButtonElement).click();
    await flush();
    expect(document.querySelector('.ai-business-change')?.textContent).toContain('已取消');
  });

  it('只发附件也能提问，并阻止重复选择与超限', async () => {
    app.aiAnalysis.attach([new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })]);
    expect(element('aiAnalysisSendBtn').disabled).toBe(false);
    (element('aiAnalysisForm') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await flush();
    expect(api.start).toHaveBeenCalledWith('请看附件内容。', expect.objectContaining({ attachments: [expect.objectContaining({ id: 'up-a.png' })] }));
    const many = Array.from({ length: 6 }, (_, index) => new File([new Uint8Array([index + 1])], `f${index}.png`, { type: 'image/png' }));
    app.aiAnalysis.attach(many);
    expect(document.querySelectorAll('.ai-analysis-attachment')).toHaveLength(4);
    expect(document.querySelector('.ai-analysis-attachment-error')?.textContent).toContain('最多 4 个');
  });

  it('上传失败时保留附件并报错，不发起分析', async () => {
    api.upload.mockRejectedValueOnce(new Error('单个附件不能超过 8 MB'));
    app.aiAnalysis.attach([new File([new Uint8Array([1, 2])], 'big.png', { type: 'image/png' })]);
    (element('aiAnalysisInput') as HTMLTextAreaElement).value = '带附件的问题';
    (element('aiAnalysisForm') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await flush();
    expect(api.start).not.toHaveBeenCalled();
    expect(document.querySelector('.ai-analysis-attachment-error')?.textContent).toContain('8 MB');
    expect(document.querySelectorAll('.ai-analysis-attachment')).toHaveLength(1);
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toBe('带附件的问题');
  });

  it('上传失败不会覆盖用户在等待期间输入的新草稿', async () => {
    let reject!: (error: Error) => void;
    api.upload.mockImplementationOnce(() => new Promise((_resolve, no) => { reject = no; }));
    const input = element('aiAnalysisInput') as HTMLTextAreaElement;
    app.aiAnalysis.attach([new File(['image'], 'a.png', { type: 'image/png' })]);
    input.value = '原问题';
    element('aiAnalysisForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    input.value = '新草稿';
    reject(new Error('连接失败'));
    await flush();
    expect(input.value).toBe('新草稿');
    expect(api.start).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.ai-analysis-attachment')).toHaveLength(1);
  });

  it('回答里的图片和文件卡片会渲染成可点开的预览与链接', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'text', delta: '![320G6-B1S FTIR](/gjhoutai/api/blob/spectrum/upload-1)\n\n[报告.pdf](/gjhoutai/api/inspection-reports/abc/file)', seq: 1, at: 1 });
      emit(done);
    });
    await app.aiAnalysis.run('展示谱图');
    expect(document.querySelector('.ai-analysis-text a.ai-image-link img')?.getAttribute('src')).toBe('/gjhoutai/api/blob/spectrum/upload-1');
    expect(document.querySelector('.ai-analysis-text [data-ai-file-download]')?.getAttribute('href')).toBe('/gjhoutai/api/inspection-reports/abc/file');
    (document.querySelector('.ai-analysis-text a.ai-image-link img') as HTMLElement).click();
    const preview = document.querySelector<HTMLDialogElement>('.ai-image-preview')!;
    expect(preview.open).toBe(true);
    expect(preview.querySelector('img')!.getAttribute('src')).toContain('/gjhoutai/api/blob/spectrum/upload-1');
    (preview.querySelector('[data-preview-in]') as HTMLButtonElement).click();
    expect(preview.querySelector('output')!.value).toBe('125%');
    (preview.querySelector('[data-preview-close]') as HTMLButtonElement).click();
    expect(document.querySelector('.ai-image-preview')).toBeNull();
  });

  it('runs through the pi client and renders text and search tools without old UI', async () => {
    await app.aiAnalysis.run('查询官方资料');
    expect(api.start).toHaveBeenCalledWith('查询官方资料', expect.objectContaining({ threadId: expect.any(String) }));
    expect(document.querySelector('.ai-analysis-text')?.textContent).toBe('查询官方资料');
    expect(element('aiAnalysisThread').textContent).toContain('服务端回答');
    expect(element('aiAnalysisThread').textContent).toContain('联网搜索');
    expect(document.querySelector('.assistant, #askAiToggle, #chatInput')).toBeNull();
    expect(document.querySelectorAll('[data-page="ai-analysis"]')).toHaveLength(1);
  });

  it('reserves busy state before the start request resolves and prevents duplicate runs or session changes', async () => {
    let resolve!: (value: unknown) => void;
    api.start.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const pending = app.aiAnalysis.run('第一个问题');
    const status = document.querySelector('.ai-analysis-state')!;
    expect(status.textContent).toContain('正在处理');
    expect(status.previousElementSibling).toBeNull();
    expect(status.parentElement?.querySelector('.ai-analysis-avatar')).toBeNull();
    expect(status.parentElement?.querySelector('.ai-analysis-label')).toBeNull();
    expect(document.querySelectorAll('.ai-analysis-state')).toHaveLength(1);
    await app.aiAnalysis.run('重复问题');
    expect(api.start).toHaveBeenCalledOnce();
    expect((element('aiAnalysisSendBtn') as HTMLButtonElement).disabled).toBe(true);
    expect((element('aiAnalysisNewBtn') as HTMLButtonElement).disabled).toBe(true);
    expect((document.querySelector('[data-session]') as HTMLButtonElement).disabled).toBe(true);
    expect((document.querySelector('[data-delete-session]') as HTMLButtonElement).disabled).toBe(true);
    (document.querySelector('[data-delete-session]') as HTMLButtonElement).click();
    expect(document.querySelector('[data-confirm-session-delete]')).toBeNull();
    resolve({ id: 'run1' });
    await pending;
    expect((element('aiAnalysisSendBtn') as HTMLButtonElement).disabled).toBe(true);
    expect(element('aiAnalysisForm').getAttribute('aria-busy')).toBe('false');
  });

  it('stops a run created after Stop is pressed while POST is pending', async () => {
    let resolve!: (value: unknown) => void;
    api.start.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const pending = app.aiAnalysis.run('问题');
    app.aiAnalysis.stop();
    resolve({ id: 'late-run' });
    await pending;
    expect(api.abort).toHaveBeenCalledWith('late-run');
    expect(api.stream).not.toHaveBeenCalled();
    expect(document.querySelector('[data-state="stopped"]')).not.toBeNull();
  });

  it('reports EOF without done as an interruption, not success', async () => {
    api.stream.mockResolvedValue(undefined);
    await app.aiAnalysis.run('问题');
    expect(document.querySelector('[data-state="error"]')).not.toBeNull();
    expect(element('aiAnalysisThread').textContent).toContain('连接已中断');
  });

  it('supports clean teardown and reinitialization without duplicate handlers', async () => {
    app.aiAnalysis.cleanup();
    app.aiAnalysis.init();
    app.aiAnalysis.init();
    (element('aiAnalysisInput') as HTMLTextAreaElement).value = '仅提交一次';
    element('aiAnalysisForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(api.start).toHaveBeenCalledOnce();
  });

  it('keeps Enter available to Chinese composition instead of sending early', async () => {
    app.aiAnalysis.draftPrompt('输入中的中文');
    element('aiAnalysisInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    await flush();
    expect(api.start).not.toHaveBeenCalled();
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toBe('输入中的中文');
  });

  it('offers real-page starter questions and a built-in report template without sending a paid request', () => {
    document.querySelector<HTMLButtonElement>('[data-guide-section="2"]')!.click();
    const samples = document.querySelectorAll<HTMLButtonElement>('.ai-analysis-sample');
    expect(samples).toHaveLength(5);
    expect(samples[0].textContent).toContain('查物性记录');
    expect(samples[1].textContent).toContain('查材料图谱');
    expect(samples[2].textContent).toContain('查检测报告');
    expect(samples[3].textContent).toContain('查灰份记录');
    expect(samples[4].textContent).toContain('生成产品报告');
    samples[4].click();
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toContain('内置产品分析参考模板');
    expect(api.start).not.toHaveBeenCalled();
    const questions = [...samples].map((sample) => sample.dataset.sample ?? '');
    expect(questions.join(' ')).not.toMatch(/色板|打版记录|同批次/);
    samples[0].click();
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toContain('物性记录');
    expect(api.start).not.toHaveBeenCalled();
    element('aiAnalysisNewBtn').click();
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toBe('');
  });

  it('keeps handwritten text when swapping starter templates', () => {
    document.querySelector<HTMLButtonElement>('[data-guide-section="2"]')!.click();
    const samples = document.querySelectorAll<HTMLButtonElement>('.ai-analysis-sample');
    app.aiAnalysis.draftPrompt('仅查看 6 月数据');
    samples[0].click();
    samples[1].click();
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toBe('仅查看 6 月数据\n' + samples[1].dataset.sample);
    expect(api.start).not.toHaveBeenCalled();
  });

  it('opens a focused history dialog and restores a saved conversation on every device', async () => {
    expect(element('aiAnalysisTitle').textContent).toBe('Gjun AI');
    await app.aiAnalysis.run('历史问题');
    expect(element('aiAnalysisTitle').textContent).toBe('历史问题');
    element('aiAnalysisNewBtn').click();
    expect(element('aiAnalysisTitle').textContent).toBe('Gjun AI');
    element('aiAnalysisHistoryBtn').click();
    await flush();
    const dialog = element('aiAnalysisHistory') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(element('aiAnalysisHistoryBtn').getAttribute('aria-expanded')).toBe('true');
    (dialog.querySelector('[data-session]') as HTMLButtonElement).click();
    expect(dialog.open).toBe(false);
    expect(element('aiAnalysisHistoryBtn').getAttribute('aria-expanded')).toBe('false');
    expect(element('aiAnalysisThread').textContent).toContain('历史问题');
    expect(element('aiAnalysisTitle').textContent).toBe('历史问题');
    expect(element('aiAnalysisThread').textContent).toContain('服务端回答');
  });

  it('folds finished tool calls into one summary instead of leaving a row for every tool', async () => {
    await app.aiAnalysis.run('问题');
    const group = document.querySelector('.ai-analysis-tools') as HTMLDetailsElement;
    expect(group.open).toBe(false);
    expect(group.querySelector('summary')?.textContent).toContain('已完成 1 项工具调用');
    expect(group.querySelectorAll('.ai-analysis-tool')).toHaveLength(1);
    const toggle = document.querySelector('.ai-analysis-head [data-tools-toggle]') as HTMLButtonElement;
    expect(toggle.closest('.ai-analysis-head')?.querySelector('.ai-analysis-label')).toBeNull();
    expect(toggle.closest('.ai-analysis-head')?.querySelector('.ai-analysis-avatar')).toBeNull();
    expect(toggle.closest('.ai-analysis-head')?.querySelector('.ti-sparkles')).toBeNull();
    expect(toggle.getAttribute('aria-controls')).toBe(group.id);
    expect(toggle.querySelector('.ti-history')).toBeNull();
    expect(toggle.querySelector('.ai-analysis-tools-chevron')).not.toBeNull();
    toggle.click();
    expect(group.open).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(group.querySelector('.ai-analysis-tool')?.textContent).toContain('联网搜索');
    toggle.click();
    expect(group.open).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens while tools execute, folds after completion, and preserves manual expansion during the answer', async () => {
    let release!: () => void;
    let emit!: (event: any) => void;
    api.stream.mockImplementation(async (_id, onEvent) => {
      emit = onEvent;
      await new Promise<void>((resolve) => { release = resolve; });
      onEvent(done);
    });
    const pending = app.aiAnalysis.run('问题');
    await flush();
    const group = () => document.querySelector('.ai-analysis-tools') as HTMLDetailsElement;
    emit({ type: 'tool_start', name: 'web_search' });
    expect(group().open).toBe(true);
    emit({ type: 'tool_end', name: 'web_search', isError: false, result: '原始证据' });
    expect(group().open).toBe(false);
    group().open = true;
    emit({ type: 'usage', usage: { totalTokens: 100 } });
    expect(group().open).toBe(true);
    emit({ type: 'tool_start', name: 'data_overview' });
    expect(group().open).toBe(true);
    emit({ type: 'tool_end', name: 'data_overview', isError: true, result: '工具失败' });
    expect(group().open).toBe(false);
    expect(group().querySelector('summary')?.textContent).toContain('1 项失败');
    release();
    await pending;
  });

  it('keeps expanded evidence open during streamed paints', async () => {
    let release!: () => void;
    let emit!: (event: any) => void;
    api.stream.mockImplementation(async (_id, onEvent) => {
      emit = onEvent;
      onEvent({ type: 'tool_end', name: 'web_search', isError: false, result: '原始证据' });
      await new Promise<void>((resolve) => { release = resolve; });
      onEvent(done);
    });
    const pending = app.aiAnalysis.run('问题');
    await flush();
    (document.querySelector('[data-disclosure="tool-0"]') as HTMLDetailsElement).open = true;
    emit({ type: 'usage', usage: { totalTokens: 100 } });
    expect((document.querySelector('[data-disclosure="tool-0"]') as HTMLDetailsElement).open).toBe(true);
    release();
    await pending;
  });

  it('requires confirmation and can cancel a history deletion without changing stored records', async () => {
    await app.aiAnalysis.run('保留这条记录');
    element('aiAnalysisHistoryBtn').click();
    await flush();
    (document.querySelector('[data-delete-session]') as HTMLButtonElement).click();
    expect(document.querySelector('[data-confirm-session-delete]')).not.toBeNull();
    expect(document.querySelectorAll('[data-session]')).toHaveLength(1);
    (document.querySelector('[data-cancel-session-delete]') as HTMLButtonElement).click();
    expect(document.querySelector('[data-confirm-session-delete]')).toBeNull();
    expect(document.querySelectorAll('[data-session]')).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('gjh-ai-analysis-sessions-v2:test-user')!)).toHaveLength(1);
  });

  it('deletes an inactive record without switching the current conversation', async () => {
    await app.aiAnalysis.run('旧记录');
    element('aiAnalysisNewBtn').click();
    await app.aiAnalysis.run('当前记录');
    element('aiAnalysisHistoryBtn').click();
    await flush();
    const old = [...document.querySelectorAll<HTMLButtonElement>('[data-session]')].find((button) => button.textContent?.includes('旧记录'))!;
    (old.closest('.ai-analysis-session-row')!.querySelector('[data-delete-session]') as HTMLButtonElement).click();
    (document.querySelector('[data-confirm-session-delete]') as HTMLButtonElement).click();
    expect(element('aiAnalysisThread').textContent).toContain('当前记录');
    expect(document.querySelectorAll('[data-session]')).toHaveLength(1);
    const saved = JSON.parse(localStorage.getItem('gjh-ai-analysis-sessions-v2:test-user')!);
    expect(saved.map((session: any) => session.title)).toEqual(['当前记录']);
    app.aiAnalysis.cleanup();
    app.aiAnalysis.init();
    expect(document.querySelectorAll('[data-session]')).toHaveLength(1);
    expect(element('aiAnalysisSessions').textContent).not.toContain('旧记录');
  });

  it('switches after deleting the active record and returns to an empty analysis after deleting the last', async () => {
    await app.aiAnalysis.run('第一条');
    element('aiAnalysisNewBtn').click();
    await app.aiAnalysis.run('第二条');
    element('aiAnalysisHistoryBtn').click();
    await flush();
    const removeActive = () => {
      (document.querySelector('.ai-analysis-session-row.is-active [data-delete-session]') as HTMLButtonElement).click();
      (document.querySelector('[data-confirm-session-delete]') as HTMLButtonElement).click();
    };
    removeActive();
    expect(element('aiAnalysisThread').textContent).toContain('第一条');
    expect(element('aiAnalysisThread').textContent).not.toContain('第二条');
    removeActive();
    expect(document.querySelectorAll('[data-session]')).toHaveLength(0);
    expect(element('aiAnalysisThread').childElementCount).toBe(0);
    expect(element('aiAnalysisEmpty').hidden).toBe(false);
    expect(JSON.parse(localStorage.getItem('gjh-ai-analysis-sessions-v2:test-user')!).every((session: any) => session.turns.length === 0)).toBe(true);
  });

  it('shows one execution phase, no duplicate loading prose, and patches streamed paragraphs in place', async () => {
    let release!: () => void;
    let emit!: (event: any) => void;
    api.stream.mockImplementation(async (_id, onEvent) => {
      emit = onEvent;
      await new Promise<void>((resolve) => { release = resolve; });
      onEvent(done);
    });
    const pending = app.aiAnalysis.run('查询');
    await flush();
    emit({ type: 'tool_start', name: 'web_search', toolCallId: 'search1' });
    const thread = element('aiAnalysisThread');
    expect(thread.textContent).not.toContain('正在读取平台数据');
    expect(thread.textContent).not.toContain('正在执行，请稍候');
    expect(thread.querySelector('.ai-analysis-text')?.childElementCount).toBe(0);
    expect(thread.querySelector('.ai-analysis-state')).toBeNull();
    expect(thread.querySelectorAll('.ai-analysis-tool-label')).toHaveLength(1);
    emit({ type: 'tool_end', name: 'web_search', toolCallId: 'search1', result: '官方证据', isError: false });
    expect(thread.querySelector('.ai-analysis-state')?.textContent).toBe('正在整理回答');
    emit({ type: 'text', delta: '第一段' });
    emit({ type: 'usage', usage: { totalTokens: 100 } });
    const paragraph = thread.querySelector('.ai-analysis-text p');
    emit({ type: 'text', delta: '继续输出' });
    emit({ type: 'usage', usage: { totalTokens: 200 } });
    expect(thread.querySelector('.ai-analysis-text p')).toBe(paragraph);
    expect(paragraph?.textContent).toBe('第一段继续输出');
    expect(thread.querySelector('.ai-analysis-response-actions')).toBeNull();
    release();
    await pending;
    expect(thread.querySelector('[data-copy-answer]')).not.toBeNull();
    expect(thread.querySelector('.ai-analysis-state')).toBeNull();
  });

  it('matches parallel tool results by call ID instead of swapping tools with the same name', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_start', name: 'query_property_rows', toolCallId: 'a', args: { model: 'PA-101' } });
      emit({ type: 'tool_start', name: 'query_property_rows', toolCallId: 'b', args: { model: 'PA-202' } });
      emit({ type: 'tool_end', name: 'query_property_rows', toolCallId: 'a', isError: false, result: 'A的证据' });
      expect(document.querySelector('[data-disclosure="tool-0"] pre')?.textContent).toBe('A的证据');
      expect(document.querySelectorAll('.ai-analysis-tool.is-running')).toHaveLength(1);
      emit({ type: 'tool_end', name: 'query_property_rows', toolCallId: 'b', isError: false, result: 'B的证据' });
      emit({ type: 'text', delta: '回答' });
      emit(done);
    });
    await app.aiAnalysis.run('问题');
    expect(document.querySelector('[data-disclosure="tool-1"] pre')?.textContent).toBe('B的证据');
  });

  it('collapses a batch of searches into one row while keeping the queries visible', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_start', name: 'web_search', toolCallId: 'a', args: { query: '王者荣耀 下象棋 模式 玩法' } });
      emit({ type: 'tool_start', name: 'web_search', toolCallId: 'b', args: { query: '王者荣耀 象棋 活动' } });
      expect(document.querySelector('.ai-analysis-tools-summary')?.textContent).toContain('正在执行 2 次联网搜索');
      expect(document.querySelectorAll('.ai-analysis-tool')).toHaveLength(1);
      emit({ type: 'tool_end', name: 'web_search', toolCallId: 'a', isError: false, result: 'A' });
      emit({ type: 'tool_end', name: 'web_search', toolCallId: 'b', isError: false, result: 'B' });
      emit({ type: 'text', delta: '回答' });
      emit(done);
    });
    await app.aiAnalysis.run('王者荣耀象棋');
    expect(document.querySelector('.ai-analysis-tools-summary')?.textContent).toContain('已完成 2 次联网搜索');
    const labels = [...document.querySelectorAll('.ai-analysis-tool-label')].map((element) => element.textContent);
    expect(labels).toEqual(['联网搜索']);
    const hint = document.querySelector('.ai-analysis-tool-hint')?.textContent || '';
    expect(hint).toContain('王者荣耀 下象棋 模式 玩法');
    expect(hint).toContain('王者荣耀 象棋 活动');
    expect(hint.length).toBeLessThanOrEqual(56);
    expect(document.querySelectorAll('.ai-analysis-tool.is-done')).toHaveLength(1);
  });

  it('keeps repeat calls of a business tool as separate rows with their own arguments', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_start', name: 'query_property_rows', toolCallId: 'a', args: { model: 'PA-101' } });
      emit({ type: 'tool_end', name: 'query_property_rows', toolCallId: 'a', isError: false, result: 'A' });
      emit({ type: 'tool_start', name: 'query_property_rows', toolCallId: 'b', args: { model: 'PA-202' } });
      emit({ type: 'tool_end', name: 'query_property_rows', toolCallId: 'b', isError: false, result: 'B' });
      emit(done);
    });
    await app.aiAnalysis.run('对比两种型号');
    expect(document.querySelectorAll('.ai-analysis-tool')).toHaveLength(2);
    const hints = [...document.querySelectorAll('.ai-analysis-tool-hint')].map((element) => element.textContent);
    expect(hints).toEqual(['PA-101', 'PA-202']);
  });

  it('shows a failed search batch as a single failed row', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_start', name: 'web_search', toolCallId: 'a', args: { query: 'A' } });
      emit({ type: 'tool_start', name: 'web_search', toolCallId: 'b', args: { query: 'B' } });
      emit({ type: 'tool_end', name: 'web_search', toolCallId: 'a', isError: true, result: 'boom' });
      emit({ type: 'tool_end', name: 'web_search', toolCallId: 'b', isError: true, result: 'boom' });
      emit(done);
    });
    await app.aiAnalysis.run('搜索');
    expect(document.querySelectorAll('.ai-analysis-tool')).toHaveLength(1);
    expect(document.querySelector('.ai-analysis-tool.is-error')).toBeTruthy();
    expect(document.querySelector('.ai-analysis-tools-summary')?.textContent).toContain('2 项失败');
  });

  it('truncates a long query hint instead of breaking the tool row layout', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_start', name: 'query_property_rows', toolCallId: 'a', args: { model: 'X'.repeat(120) } });
      emit(done);
    });
    await app.aiAnalysis.run('查询');
    const hint = document.querySelector('.ai-analysis-tool-hint')?.textContent || '';
    expect(hint.length).toBeLessThanOrEqual(56);
    expect(hint.endsWith('…')).toBe(true);
  });

  it('copies a completed answer without tool logs, token counts or interface labels', async () => {
    app.utils.copyText = vi.fn().mockResolvedValue(true);
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'text', delta: '**结论**：数据完整。' });
      emit(done);
    });
    await app.aiAnalysis.run('问题');
    (document.querySelector('[data-copy-answer]') as HTMLButtonElement).click();
    await flush();
    expect(app.utils.copyText).toHaveBeenCalledWith('**结论**：数据完整。');
    expect(document.querySelector('[data-copy-answer]')?.getAttribute('aria-label')).toBe('回答已复制');
  });

  it('uses one transient retry notice and never marks an unfinished tool as successful', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'tool_start', name: 'web_search', toolCallId: 'a' });
      emit({ type: 'status', status: 'retrying', attempt: 1 });
      expect(document.querySelector('.ai-analysis-state')?.textContent).toContain('正在重试');
      expect(document.querySelector('.ai-analysis-error')).toBeNull();
      emit({ ...done, status: 'aborted' });
    });
    await app.aiAnalysis.run('问题');
    expect(document.querySelector('.ai-analysis-tool.is-stopped')).not.toBeNull();
    expect(document.querySelector('.ai-analysis-tool.is-done')).toBeNull();
    expect(document.querySelector('.ai-tool-running')).toBeNull();
  });

  it('copies the raw code, not rendered markup or the language label', async () => {
    app.utils.copyText = vi.fn().mockResolvedValue(true);
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'text', delta: '```html\n<b>原文</b>\n```' });
      emit(done);
    });
    await app.aiAnalysis.run('输出代码');
    (document.querySelector('[data-copy-code]') as HTMLButtonElement).click();
    await flush();
    expect(app.utils.copyText).toHaveBeenCalledWith('<b>原文</b>\n');
    expect(document.querySelector('[data-copy-code]')?.textContent).toBe('已复制');
  });

  it('preserves a model error as an error state and restores the composer', async () => {
    api.start.mockRejectedValue(new Error('服务端模型不可用'));
    await app.aiAnalysis.run('问题');
    expect(element('aiAnalysisThread').textContent).toContain('服务端模型不可用');
    expect(document.querySelector('[data-state="error"]')).not.toBeNull();
    expect(document.querySelector('[data-retry]')).not.toBeNull();
    expect((element('aiAnalysisSendBtn') as HTMLButtonElement).disabled).toBe(true);
    (element('aiAnalysisInput') as HTMLTextAreaElement).value = '重新提问';
    element('aiAnalysisInput').dispatchEvent(new Event('input', { bubbles: true }));
    expect((element('aiAnalysisSendBtn') as HTMLButtonElement).disabled).toBe(false);
  });

  it('supports retrying failed turns and regenerating completed turns without duplicating user messages', async () => {
    api.start.mockRejectedValueOnce(new Error('临时网络失败'));
    await app.aiAnalysis.run('需要重试的问题');
    expect(document.querySelectorAll('.ai-analysis-turn.is-user')).toHaveLength(1);
    (document.querySelector('[data-retry]') as HTMLButtonElement).click();
    await flush();
    expect(api.start).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('.ai-analysis-turn.is-user')).toHaveLength(1);
    expect(element('aiAnalysisThread').textContent).toContain('服务端回答');
    expect(document.querySelector('[data-regenerate]')).not.toBeNull();
    (document.querySelector('[data-regenerate]') as HTMLButtonElement).click();
    await flush();
    expect(api.start).toHaveBeenCalledTimes(3);
    expect(document.querySelectorAll('.ai-analysis-turn.is-user')).toHaveLength(1);
  });

  it('persists selected model, shows vision badge, and toggles web search preference', async () => {
    app.aiAnalysis.cleanup();
    api.health.mockResolvedValue({ model: { ready: true, modelId: 'deepseek-flash', options: [
      { id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash', input: ['text', 'image'] },
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', input: ['text'] },
    ] } });
    await app.aiAnalysis.init();
    await flush();
    const model = element('aiAnalysisModel') as HTMLSelectElement;
    const badge = element('aiAnalysisVisionBadge');
    const webToggle = element('aiAnalysisWebSearchToggle') as HTMLButtonElement;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toContain('识图');
    model.value = 'deepseek-v4-pro';
    model.dispatchEvent(new Event('change'));
    expect(badge.textContent).toContain('纯文本');
    webToggle.click();
    expect(webToggle.getAttribute('aria-pressed')).toBe('false');
    await app.aiAnalysis.run('仅查内部数据');
    expect(api.start).toHaveBeenLastCalledWith('仅查内部数据', expect.objectContaining({ modelId: 'deepseek-v4-pro', webSearch: false }));

    app.aiAnalysis.cleanup();
    await app.aiAnalysis.init();
    await flush();
    expect((element('aiAnalysisModel') as HTMLSelectElement).value).toBe('deepseek-v4-pro');
    expect(element('aiAnalysisWebSearchToggle').getAttribute('aria-pressed')).toBe('false');
  });

  it('renders collapsible thinking content and contextual follow-up chips', async () => {
    api.stream.mockImplementation(async (_id, emit) => {
      emit({ type: 'thinking', delta: '先查物性表确认批次', seq: 1, at: 1 });
      emit({ type: 'tool_start', name: 'query_property_rows', toolCallId: 'p1', args: { model: '320G6' }, seq: 2, at: 1 });
      emit({ type: 'tool_end', name: 'query_property_rows', toolCallId: 'p1', isError: false, result: 'OK', seq: 3, at: 1 });
      emit({ type: 'text', delta: '已整理 320G6 的完整物性测试记录与批次对比结论。', seq: 4, at: 1 });
      emit(done);
    });
    await app.aiAnalysis.run('查 320G6 物性');
    const thinking = document.querySelector<HTMLDetailsElement>('.ai-analysis-thinking')!;
    expect(thinking).not.toBeNull();
    expect(thinking.open).toBe(false);
    expect(thinking.textContent).toContain('先查物性表确认批次');
    const chips = document.querySelectorAll<HTMLButtonElement>('[data-followup]');
    expect(chips.length).toBeGreaterThanOrEqual(2);
    chips[0].click();
    expect((element('aiAnalysisInput') as HTMLTextAreaElement).value).toContain('图谱');
  });

  it('reconnects SSE from lastSeq when a streaming connection drops mid-run', async () => {
    let calls = 0;
    api.stream.mockImplementation(async (_id, emit, opts) => {
      calls += 1;
      if (calls === 1) {
        emit({ type: 'text', delta: '前半段', seq: 4, at: 1 });
        throw new TypeError('network reset');
      }
      expect(opts?.from).toBe(4);
      emit({ type: 'text', delta: '后半段', seq: 5, at: 1 });
      emit({ type: 'done', status: 'completed', seq: 6, at: 1 });
    });
    await app.aiAnalysis.run('长任务测试');
    expect(calls).toBe(2);
    expect(element('aiAnalysisThread').textContent).toContain('前半段后半段');
    expect(document.querySelector('[data-state="done"]')).not.toBeNull();
  });

  it('supports searching and renaming history sessions', async () => {
    await app.aiAnalysis.run('320G6 灰份波动分析');
    element('aiAnalysisNewBtn').click();
    await app.aiAnalysis.run('420G6 红外谱图核验');
    element('aiAnalysisHistoryBtn').click();
    await flush();

    const search = element('aiAnalysisHistorySearch') as HTMLInputElement;
    search.value = '灰份';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll('[data-session]')).toHaveLength(1);
    expect(element('aiAnalysisSessions').textContent).toContain('320G6');

    search.value = '';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll('[data-session]')).toHaveLength(2);

    (document.querySelector('[data-rename-session]') as HTMLButtonElement).click();
    const renameInput = document.querySelector('[data-rename-input]') as HTMLInputElement;
    renameInput.value = '已归档红外报告';
    document.querySelector('[data-rename-form]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(element('aiAnalysisSessions').textContent).toContain('已归档红外报告');
  });
});

describe('塑料材料顾问与业务入口', () => {
  const property = { kind: 'property', items: [
    { sheet: 'PA', index: 0, model: 'PA6-30', batch: 'A1' },
    { sheet: 'PBT', index: 3, model: 'PBT-15', batch: 'B7' },
  ], fields: ['熔指'] };
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  const input = () => element('aiAnalysisInput') as HTMLTextAreaElement;
  const open = async () => {
    const { analyzeRecords } = await import('../../utils/aiEntry');
    await analyzeRecords(property as any);
  };

  it('模板提供工况输入，保留手写需求并等待确认发送', async () => {
    expect(element('aiAnalysisSamples').textContent).toContain('选材与替代');
    app.aiAnalysis.draftPrompt('先给出中文结论');
    button('[data-guide-index="1"]').click();
    const dialog = element('aiGuideDialog') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('注塑缺陷诊断');
    dialog.querySelectorAll('textarea')[0].value = 'PA6 增强，壁厚 2 mm';
    dialog.querySelectorAll('textarea')[1].value = '浇口附近银丝';
    button('#aiGuideDialog [type="submit"]').click();
    expect(dialog.open).toBe(false);
    expect(input().value).toMatch(/^先给出中文结论\n/);
    expect(input().value).toContain('浇口附近银丝');
    expect(input().value).not.toContain('当前条件　');
    expect(api.start).not.toHaveBeenCalled();
    button('[data-guide-section="1"]').click();
    expect(element('aiAnalysisSamples').textContent).toContain('DSC 结晶度');
    expect(button('[data-guide-section="1"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('打开新来源时不夹带输入中的草稿与附件，切换目标不删除补充要求，移除后恢复开关', async () => {
    app.aiAnalysis.draftPrompt('未发送的个人草稿');
    app.aiAnalysis.attach([new File(['x'], '先前的附件.txt')]);
    await open();
    expect(api.start).not.toHaveBeenCalled();
    expect(input().value).not.toContain('个人草稿');
    expect(element('aiAnalysisAttachments').hidden).toBe(true);
    expect(element('aiMaterialSource').textContent).toContain('PBT-15 / B7');
    expect(element('aiMaterialSource').textContent).toContain('熔指');
    expect(button('#aiAnalysisWebSearchToggle').disabled).toBe(true);
    expect(button('#aiAnalysisWebSearchToggle').getAttribute('aria-pressed')).toBe('false');
    input().value += '\n请重点关注 A1';
    button('[data-source-goal="1"]').click();
    expect(input().value).toContain('相同完整型号');
    expect(input().value).toContain('请重点关注 A1');
    await open();
    expect(input().value).toContain('请重点关注 A1');
    button('[data-source-remove]').click();
    expect(input().value).toBe('请重点关注 A1');
    expect(button('#aiAnalysisWebSearchToggle').disabled).toBe(false);
    expect(button('#aiAnalysisWebSearchToggle').getAttribute('aria-pressed')).toBe('true');
    element('aiAnalysisHistoryBtn').click();
    await flush();
    expect(element('aiAnalysisSessions').textContent).toContain('本页草稿');
    button('[data-session]').click();
    expect(input().value).toBe('未发送的个人草稿');
    expect(element('aiAnalysisAttachments').textContent).toContain('先前的附件.txt');
    expect(JSON.stringify(localStorage)).not.toContain('未发送的个人草稿');
  });

  it('关联发送、重试、追问、云端恢复都使用原始定位，未选择来源的新分析不受影响', async () => {
    await open();
    api.start.mockRejectedValueOnce(new Error('读取失败'));
    button('#aiAnalysisSendBtn').click();
    await flush();
    expect(api.start.mock.calls[0][1]).toMatchObject({ materialContext: property, webSearch: false, attachments: [] });
    api.stream.mockImplementationOnce(async (_id, emit) => {
      emit({ type: 'tool_start', toolCallId: 'e', name: 'analyze_material_properties', args: { selected: 2 }, seq: 1 });
      emit({ type: 'tool_end', toolCallId: 'e', name: 'analyze_material_properties', result: '已核对 2 条原始物性记录', seq: 2 });
      emit({ type: 'text', delta: '当前有两条记录，测试条件不完整时请先补充负荷并安排同条件复测。', seq: 3 });
      emit(done);
    });
    button('[data-retry]').click();
    await flush();
    expect(api.start.mock.calls[1][1].materialContext).toEqual(property);
    expect(document.querySelector('.material-evidence')?.textContent).toContain('已核对 2 条');
    expect(element('aiAnalysisThread').textContent).toContain('规格复核');
    expect(document.querySelectorAll('.ai-analysis-turn.is-user')).toHaveLength(1);
    app.aiAnalysis.cleanup();
    await app.aiAnalysis.init();
    await flush();
    expect(element('aiSourceStrip').hidden).toBe(false);
    expect(button('#aiAnalysisWebSearchToggle').disabled).toBe(true);
    app.aiAnalysis.draftPrompt('继续核对');
    button('#aiAnalysisSendBtn').click();
    await flush();
    expect(api.start.mock.calls[2][1].materialContext).toEqual(property);
    button('#aiAnalysisNewBtn').click();
    await app.aiAnalysis.run('普通提问');
    expect(api.start.mock.calls[3][1]).not.toHaveProperty('materialContext');
    expect(api.start.mock.calls[3][1]).not.toHaveProperty('webSearch');
  });

  it('正在生成回复时保留原会话，把新的资料存作可切换草稿', async () => {
    let finish!: () => void;
    api.stream.mockImplementationOnce(async (_id, emit) => {
      await new Promise<void>(resolve => { finish = resolve; });
      emit(done);
    });
    const task = app.aiAnalysis.run('原始任务');
    await flush();
    await open();
    expect(button('#aiPendingSource').hidden).toBe(false);
    expect(button('#aiPendingSource').disabled).toBe(true);
    expect(element('aiAnalysisThread').textContent).toContain('原始任务');
    finish();
    await task;
    button('#aiPendingSource').click();
    expect(button('#aiPendingSource').hidden).toBe(true);
    expect(element('aiSourceStrip').textContent).toContain('物性分析');
    expect(api.start).toHaveBeenCalledTimes(1);
  });

  it('服务版本未提供关联读取时不发送无依据的提问，更新服务后可原地重试', async () => {
    app.aiAnalysis.cleanup();
    api.health.mockResolvedValueOnce({ model: { ready: true } });
    await app.aiAnalysis.init();
    await open();
    const text = input().value;
    expect(element('aiAnalysisModelWarning').textContent).toContain('版本');
    expect(button('#aiAnalysisSendBtn').disabled).toBe(true);
    element('aiAnalysisForm').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(api.start).not.toHaveBeenCalled();
    button('[data-source-recheck]').click();
    await flush();
    expect(button('#aiAnalysisSendBtn').disabled).toBe(false);
    expect(input().value).toBe(text);
  });

  it('从图谱入口直接发起一次成分报告，保留原先的附件草稿，已选图顺序不变', async () => {
    app.aiAnalysis.cleanup();
    api.health.mockResolvedValue({ capabilities: { materialContext: 1 }, model: { ready: true, input: ['text','image'], modelId: 'vision' } });
    await app.aiAnalysis.init();
    document.querySelector('.ai-analysis-page')!.classList.add('active');
    app.aiAnalysis.draftPrompt('原有草稿');
    app.aiAnalysis.attach([new File(['原有附件'], '草稿.txt')]);
    const { analyzeRecords } = await import('../../utils/aiEntry');
    const items = ['b','c','a'].map(id => ({ id, title: id + ' DSC' }));
    await analyzeRecords({ kind: 'spectrum', items }, { startSpectrumReport: true });
    await flush();
    expect(api.start).toHaveBeenCalledTimes(1);
    expect(api.upload).not.toHaveBeenCalled();
    const [question, options] = api.start.mock.calls[0];
    expect(question).toContain('材料组成与含量分析报告');
    expect(question).toContain('PDF');
    expect(question).toContain('wt%');
    expect(options).toMatchObject({ webSearch: false, attachments: [], materialContext: { kind: 'spectrum', items } });
    expect(document.querySelector('.material-turn-source')?.textContent).toContain('选图 2　c DSC');
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.material-turn-figures a'));
    expect(links.map(link => link.getAttribute('href'))).toEqual(['b','c','a'].map(id => '/api/blob/spectrum/' + id + '?format=original'));
    links[1].click();
    expect(document.querySelector('.ai-image-preview-title')?.textContent).toContain('选图 2　c DSC');
    button('[data-preview-close]').click();
    expect(input().value).toBe('');
    expect(document.querySelector('[data-session]')?.parentElement?.parentElement?.textContent).toContain('原有草稿');
  });

  it('自定义图谱分析允许修改和撤销样品分组，保留额外条件且不自动发送', async () => {
    const { analyzeRecords } = await import('../../utils/aiEntry');
    await analyzeRecords({ kind: 'spectrum', items: [{ id: 'a' }, { id: 'b' }] });
    input().value += '\n二升温 10 K/min';
    const select = document.querySelector<HTMLSelectElement>('[data-sample-relation]')!;
    const choose = (value: string) => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
    choose('1');
    expect(input().value).toContain('同一份样品');
    button('[data-source-goal="1"]').click();
    expect(input().value).toContain('复核各组分');
    expect(select.value).toBe('1');
    choose('2');
    expect(input().value).not.toContain('同一份样品');
    expect(input().value).toContain('来自不同样品');
    choose('0');
    expect(input().value).not.toContain('来自不同样品');
    expect(input().value).toContain('二升温 10 K/min');
    expect(api.start).not.toHaveBeenCalled();
  });

  it.each(['发送', '已编辑', '已离开', '服务不可用'])('等待模型检查时保护选图和草稿，场景 %s', async state => {
    app.aiAnalysis.cleanup();
    let ready!: (value: unknown) => void;
    api.health.mockImplementationOnce(() => new Promise(resolve => { ready = resolve; }));
    await app.aiAnalysis.init();
    const page = document.querySelector('.ai-analysis-page')!;
    page.classList.add('active');
    const { analyzeRecords } = await import('../../utils/aiEntry');
    const start = analyzeRecords({ kind: 'spectrum', items: [{ id: 'a' }] }, { startSpectrumReport: true });
    expect(api.start).not.toHaveBeenCalled();
    if (state === '已编辑') input().value += '补充条件';
    if (state === '已离开') page.classList.remove('active');
    ready({ capabilities: { materialContext: 1 }, model: { ready: state !== '服务不可用', input: ['text','image'], modelId: 'vision' } });
    await start;
    await flush();
    expect(api.start).toHaveBeenCalledTimes(state === '发送' ? 1 : 0);
    if (state !== '发送') expect(input().value).toContain('材料组成与含量分析报告');
  });

  it('图谱需要识图模型，切换可用模型后才允许发送，超过上限不会跳页', async () => {
    app.aiAnalysis.cleanup();
    api.health.mockResolvedValue({ capabilities: { materialContext: 1 }, model: { ready: true, modelId: 'text', options: [
      { id: 'text', name: '文本', input: ['text'] }, { id: 'vision', name: '识图', input: ['text', 'image'] },
    ] } });
    await app.aiAnalysis.init();
    await flush();
    app.notify = { warn: vi.fn() };
    const { analyzeRecords } = await import('../../utils/aiEntry');
    await analyzeRecords({ kind: 'spectrum', items: ['a','b','c','d'].map(id => ({ id })) });
    expect(app.notify.warn).toHaveBeenCalledWith(expect.stringContaining('最多分析 3 张'));
    expect(element('aiSourceStrip').hidden).toBe(true);
    document.querySelector('.ai-analysis-page')!.classList.add('active');
    await analyzeRecords({ kind: 'spectrum', items: [{ id: 'sample-1', title: '<img src=x>' }] }, { startSpectrumReport: true });
    expect(api.start).not.toHaveBeenCalled();
    expect(element('aiMaterialSource').querySelector('img')).toBeNull();
    expect(button('#aiAnalysisSendBtn').disabled).toBe(true);
    expect(element('aiAnalysisModelWarning').hidden).toBe(false);
    const model = element('aiAnalysisModel') as HTMLSelectElement;
    model.value = 'vision';
    model.dispatchEvent(new Event('change'));
    expect(button('#aiAnalysisSendBtn').disabled).toBe(false);
    expect(element('aiAnalysisModelWarning').hidden).toBe(true);
  });
});
