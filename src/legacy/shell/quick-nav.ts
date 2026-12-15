type PageInfo = { title: string; desc?: string };

// Reuse the live page list, including the permissions applied for this session.
export function bindQuickNav(
  definitions: Record<string, PageInfo>,
  canVisit: (page: string) => boolean,
  navigate: (page: string) => void,
  signal: AbortSignal,
) {
  const trigger = document.querySelector<HTMLButtonElement>('#quickNavTrigger');
  const dialog = document.querySelector<HTMLDialogElement>('#quickNav');
  const field = dialog?.querySelector('input');
  const list = dialog?.querySelector<HTMLElement>('[role="listbox"]');
  const empty = dialog?.querySelector<HTMLElement>('.quick-nav-empty');
  if (!dialog || !trigger || !field || !list || !empty) return;
  const hint = trigger.querySelector('kbd');
  if (hint && /Mac|iPad|iPhone/.test(navigator.platform)) hint.textContent = '⌘ K';

  let active = 0;
  let matches: HTMLElement[] = [];
  const select = (index: number) => {
    active = matches.length ? (index + matches.length) % matches.length : 0;
    matches.forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
    if (matches[active]) {
      field.setAttribute('aria-activedescendant', matches[active].id);
      matches[active].scrollIntoView({ block: 'nearest' });
    } else field.removeAttribute('aria-activedescendant');
  };

  const render = () => {
    const query = field.value.trim().toLowerCase();
    const results: { option: HTMLElement; titleMatch: boolean }[] = [];
    for (const button of document.querySelectorAll<HTMLButtonElement>('.sidebar [data-page]:not([hidden])')) {
      const id = button.dataset.page!;
      if (!canVisit(id)) continue;
      const { title, desc = '' } = definitions[id];
      const titleMatch = title.toLowerCase().includes(query);
      if (!titleMatch && !desc.toLowerCase().includes(query)) continue;
      const option = document.createElement('div');
      option.id = 'quick-' + id;
      option.dataset.destination = id;
      option.setAttribute('role', 'option');
      const icon = button.querySelector('.nav-icon')?.cloneNode(true);
      if (icon) option.append(icon);
      const label = document.createElement('span');
      label.textContent = title;
      option.append(label);
      if (button.getAttribute('aria-current') === 'page') {
        const current = document.createElement('small');
        current.textContent = '当前页';
        option.append(current);
      }
      results.push({ option, titleMatch });
    }
    matches = results.sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch)).map(r => r.option);
    list.replaceChildren(...matches);
    empty.hidden = matches.length > 0;
    select(0);
  };
  const choose = (option?: HTMLElement) => {
    const id = option?.dataset.destination;
    if (!id || !canVisit(id)) return;
    dialog.close();
    navigate(id);
  };
  const open = () => {
    if (dialog.open) { field.select(); return; }
    field.value = '';
    dialog.showModal();
    render();
    field.focus();
  };

  trigger.addEventListener('click', open, { signal });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey)
      || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]:not(#quickNav), [aria-modal="true"]:not([hidden])')) return;
    event.preventDefault();
    open();
  }, { signal });
  field.addEventListener('input', render, { signal });
  field.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      select(active + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(matches[active]);
    }
  }, { signal });
  dialog.addEventListener('click', event => {
    const target = event.target as Element;
    if (target === dialog || target.closest('button')) dialog.close();
    else choose(target.closest<HTMLElement>('[role="option"]') ?? undefined);
  }, { signal });
  signal.addEventListener('abort', () => { if (dialog.open) dialog.close(); }, { once: true });
}
