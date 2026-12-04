import { escapeHtml } from '../../utils/html';

type SpectrumDetailItem = {
  id: string;
  title: string;
  spectrumType?: string;
  category?: string;
  date?: string;
  tags?: string[];
  note?: string;
};

export const renderSpectrumDetailTag = (tag: string) => `
  <button class="spectrum-detail-tag-chip" type="button" data-spectrum-tag-chip="${escapeHtml(tag)}" aria-label="移除标签：${escapeHtml(tag)}" title="${escapeHtml(tag)}">
    <span>${escapeHtml(tag)}</span><i class="ti ti-x" aria-hidden="true"></i>
  </button>`;

export function renderSpectrumDetailEditor(item: SpectrumDetailItem | null, compact = false) {
  const titleId = compact ? 'spectrumCompactDetailTitle' : 'spectrumDesktopDetailTitle';
  const tagInputId = `${titleId}Tag`;
  const tags = Array.isArray(item?.tags) ? item.tags : [];
  return `
    <div class="spectrum-detail-editor">
      <header class="spectrum-editor-head">
        <div class="spectrum-editor-heading">
          <div class="spectrum-editor-titleline">
            <h2 id="${titleId}">图谱详情</h2>
            ${item?.spectrumType ? `<span class="spectrum-type-badge" data-spectrum-type="${escapeHtml(item.spectrumType)}">${escapeHtml(item.spectrumType)}</span>` : ''}
          </div>
        </div>
        <button class="spectrum-editor-close" type="button" data-spectrum-detail-close aria-label="${compact ? '关闭图谱详情' : '收起图谱详情'}">
          <i class="ti ti-x" aria-hidden="true"></i>
        </button>
      </header>
      ${item ? `
        <form class="spectrum-editor-form" data-spectrum-detail-form>
          <input name="id" type="hidden" value="${escapeHtml(item.id)}" />
          <div class="spectrum-editor-fields">
            <label class="spectrum-editor-field spectrum-editor-full">
              <span>图谱名称</span><input name="title" type="text" value="${escapeHtml(item.title)}" required />
            </label>
            <label class="spectrum-editor-field">
              <span>分类</span><input name="category" type="text" value="${escapeHtml(item.category)}" placeholder="未分类" />
            </label>
            <label class="spectrum-editor-field">
              <span>日期</span><input name="date" type="date" value="${escapeHtml(item.date)}" />
            </label>
            <div class="spectrum-editor-field spectrum-editor-full">
              <label for="${tagInputId}">标签</label>
              <input name="tags" type="hidden" value="${escapeHtml(tags.join('，'))}" />
              <div class="spectrum-editor-tag-entry">
                <input id="${tagInputId}" type="text" data-spectrum-tag-input placeholder="输入标签" />
                <button class="spectrum-editor-button" type="button" data-spectrum-tag-add>添加</button>
              </div>
              <div class="spectrum-editor-tags" data-spectrum-tag-list>${tags.map(renderSpectrumDetailTag).join('')}</div>
            </div>
            <label class="spectrum-editor-field spectrum-editor-full">
              <span>备注</span><textarea name="note" rows="3" placeholder="添加测试条件或观察记录">${escapeHtml(item.note)}</textarea>
            </label>
          </div>
          <footer class="spectrum-editor-actions">
            <button class="spectrum-editor-button spectrum-editor-delete" type="button" data-spectrum-delete="${escapeHtml(item.id)}">
              <i class="ti ti-trash" aria-hidden="true"></i><span>删除图片</span>
            </button>
            <button class="spectrum-editor-button spectrum-editor-save" type="submit">
              <i class="ti ti-device-floppy" aria-hidden="true"></i><span>保存信息</span>
            </button>
          </footer>
        </form>` : `
        <div class="spectrum-empty-state spectrum-empty-state-compact">
          <div class="spectrum-empty-icon"><i class="ti ti-file-search" aria-hidden="true"></i></div>
          <div class="spectrum-empty-title">等待选择图谱</div>
          <div class="spectrum-empty-text">选择图谱后，可在这里编辑信息。</div>
        </div>`}
    </div>`;
}
