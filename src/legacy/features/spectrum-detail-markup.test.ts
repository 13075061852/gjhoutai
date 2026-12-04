// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { renderSpectrumDetailEditor, renderSpectrumDetailTag } from './spectrum-detail-markup';

const render = (html: string) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

describe('spectrum detail editor', () => {
  const item = { id: 'test-1', title: 'DSC <记录> "甲"', spectrumType: 'DSC', category: '分类甲', date: '2026-08-11', tags: ['PBT'], note: '原备注' };

  it.each([false, true])('keeps the fields and actions available in compact=%s', (compact) => {
    const root = render(renderSpectrumDetailEditor(item, compact));
    expect(root.querySelector('h2')?.id).toBe(compact ? 'spectrumCompactDetailTitle' : 'spectrumDesktopDetailTitle');
    expect(root.querySelector('.spectrum-type-badge')?.textContent).toBe('DSC');
    const form = root.querySelector('form')!;
    expect(Object.fromEntries(new FormData(form))).toEqual({ id: item.id, title: item.title, category: item.category, date: item.date, tags: 'PBT', note: item.note });
    expect(root.querySelector<HTMLLabelElement>('label[for]')?.htmlFor).toBe(root.querySelector('[data-spectrum-tag-input]')?.id);
    expect(root.querySelector('header')?.textContent).not.toContain(item.title);
    expect([...root.querySelectorAll('footer button')].map(button => button.textContent?.trim())).toEqual(['删除图片', '保存信息']);
    expect(root.querySelector('footer button[type="submit"]')?.textContent).toContain('保存信息');
    expect(root.querySelector('footer [data-spectrum-delete]')?.getAttribute('data-spectrum-delete')).toBe(item.id);
    expect(root.querySelector('[data-spectrum-detail-close]')?.getAttribute('aria-label')).toContain('图谱详情');
  });

  it('renders a closable empty state without edit actions', () => {
    const root = render(renderSpectrumDetailEditor(null));
    expect(root.textContent).toContain('等待选择图谱');
    expect(root.querySelector('[data-spectrum-detail-close]')).not.toBeNull();
    expect(root.querySelector('form')).toBeNull();
  });

  it('escapes tags and provides an accessible remove action', () => {
    const tag = 'PBT "<例>"';
    const button = render(renderSpectrumDetailTag(tag)).querySelector('button')!;
    expect(button.dataset.spectrumTagChip).toBe(tag);
    expect(button.getAttribute('aria-label')).toBe(`移除标签：${tag}`);
    expect(button.querySelector('span')?.textContent).toBe(tag);
  });
});
