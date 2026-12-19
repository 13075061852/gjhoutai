const sections = [
  { key: 'models', label: '模型接入', selector: '.config-module-ai' },
  { key: 'media', label: '图像视频', selector: '.config-module-apimart' },
  { key: 'assistant', label: '助手设置', selector: '.config-module-assistant' },
];

/** Move existing form modules into a single stacked page without recreating inputs or their event handlers. */
export function mountConfigSections(form: HTMLFormElement): void {
  if (form.querySelector('.config-content-panel')) return;
  const entries = sections.flatMap((section) => {
    const panel = form.querySelector<HTMLElement>(section.selector);
    return panel ? [{ ...section, panel }] : [];
  });
  if (!entries.length) return;
  const content = document.createElement('div');
  content.className = 'config-content-panel';
  entries.forEach((entry) => {
    const panelId = entry.panel.id || `config-panel-${entry.key}`;
    entry.panel.id = panelId;
    entry.panel.hidden = false;
    entry.panel.removeAttribute('role');
    entry.panel.removeAttribute('aria-labelledby');
    content.append(entry.panel);
  });
  form.dataset.configLayout = 'single';
  form.prepend(content);
  form.querySelector('#configStatus')?.setAttribute('aria-live', 'polite');
}
