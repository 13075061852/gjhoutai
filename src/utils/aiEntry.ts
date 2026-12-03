import { getLegacyApp } from '../legacy/core/app-context';

export async function openAiAnalysisWithPrompt(
  prompt: string,
  options: { newSession?: boolean } = {},
): Promise<void> {
  const App = getLegacyApp();
  if (!App) return;
  const text = String(prompt || '').trim();
  if (!text) return;
  if (typeof App.navigation?.showPage === 'function') {
    await App.navigation.showPage('ai-analysis');
  }
  if (typeof App.aiAnalysis?.openWithPrompt === 'function') {
    App.aiAnalysis.openWithPrompt(text, options);
  } else {
    App.aiAnalysis?.draftPrompt?.(text);
  }
}
