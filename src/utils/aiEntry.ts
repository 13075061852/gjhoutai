import { getLegacyApp } from '../legacy/core/app-context';
import { MATERIAL_SOURCES, parseMaterialContext, type MaterialContext } from './materialContext';
import '../styles/components/material-entry.css';

export type AnalysisEntryOptions = { newSession?: boolean; materialContext?: MaterialContext; startSpectrumReport?: boolean };

export async function analyzeRecords(value: MaterialContext, options: Pick<AnalysisEntryOptions, 'startSpectrumReport'> = {}): Promise<void> {
  const app = getLegacyApp();
  const source = parseMaterialContext(value);
  const meta = MATERIAL_SOURCES[value.kind];
  if (!source) {
    const message = value.items.length > meta.max ? `一次最多分析 ${meta.max} ${meta.unit}，已选 ${value.items.length} ${meta.unit}。请减少选择后重试。`
      : '无法定位所选数据，请核对编号、型号与批次后重试。';
    app?.notify?.warn?.(message);
    return;
  }
  await openAiAnalysisWithPrompt(meta.goals[0][1], { materialContext: source, ...options });
}

export async function openAiAnalysisWithPrompt(
  prompt: string,
  options: AnalysisEntryOptions = {},
): Promise<void> {
  const App = getLegacyApp();
  if (!App) return;
  const text = String(prompt || '').trim();
  if (!text) return;
  if (typeof App.navigation?.showPage === 'function') {
    await App.navigation.showPage('ai-analysis');
    if (!document.querySelector('.ai-analysis-page.active')) return;
  }
  if (typeof App.aiAnalysis?.openWithPrompt === 'function') {
    await App.aiAnalysis.openWithPrompt(text, options);
  } else if (!options.materialContext) {
    App.aiAnalysis?.draftPrompt?.(text);
  }
}
