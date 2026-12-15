import { escapeHtml } from '../../../utils/html';

export const recordSections = {
  sampling: '送样记录',
  coloring: '配色记录',
  ash: '灰份记录',
};

export const syncBanner = `
  <div data-office-sync role="alert" hidden>
    <span></span>
    <button type="button" class="ui-button" data-office-retry>重试同步</button>
  </div>`;

const detail = {
  sampling: '记录客户、样品明细和每次送样的认可情况。',
  coloring: '记录配色目标和明细，便于按客户或配方查找。',
  ash: '录入杯重、料重和剩余重量，自动计算灰份含量。',
};

const artwork = `
  <svg class="biz-office-art" viewBox="0 0 168 116" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="85" cy="103" rx="52" ry="5" stroke="none" fill="var(--accent-soft)" />
    <path opacity=".4" d="M23 50h8m-4-4v8m113-18h8m-4-4v8M43 21h4m-2-2v4" />
    <rect x="60" y="20" width="60" height="76" rx="6" fill="var(--accent-soft)" transform="rotate(12 90 58)" opacity=".5" />
    <g transform="rotate(-6 79 58)">
      <rect x="48" y="16" width="62" height="82" rx="6" fill="var(--surface)" />
      <rect x="65" y="10" width="28" height="13" rx="5" fill="var(--accent-soft)" />
      <path d="M59 39l3 3 6-7m-9 22 3 3 6-7m-9 22 3 3 6-7" />
      <path d="M76 39h22M76 57h22M76 75h12" opacity=".5" />
    </g>
    <g transform="rotate(34 115 72)">
      <path d="M109 46v20L95 91q-4 8 5 8h30q9 0 5-8l-14-25V46Z" fill="var(--surface)" />
      <path d="M102 79q7-3 13 0t13 0l7 12q4 8-5 8h-30q-9 0-5-8Z" fill="var(--accent-soft)" />
      <path d="M106 46h18m-14 9h4m-4 6h2m7 31h1m-9-6h1" />
    </g>
  </svg>`;

export function renderRecordEmpty(type: string, searching: boolean, canEdit: boolean) {
  const label = recordSections[type];
  const message = searching ? '试试其他关键词，或清除搜索查看全部记录。'
    : canEdit ? detail[type] : '当前账号可以查看已录入的记录。';
  const action = searching
    ? '<button type="button" class="ui-button" data-office-clear>清除搜索</button>'
    : canEdit ? `<button type="button" class="ui-button" ${type === 'ash' ? 'data-ash-new' : 'data-office-new'}>
        <i class="ti ti-plus-plain" aria-hidden="true"></i>新建${label}
      </button>` : '';
  return `<div class="biz-office-empty-list">
    ${artwork}
    <strong>${searching ? '未找到匹配的记录' : `暂无${label}`}</strong>
    <span>${message}</span>
    ${action}
  </div>`;
}

export function renderRecordHeader(options: {
  active: string;
  compact: boolean;
  count: (type: string) => number;
  search: string;
  error: string;
  canEdit: boolean;
}) {
  const { active, compact, count, search, error, canEdit } = options;
  return `
    <div class="biz-formula-table-head biz-office-table-head">
      <div class="biz-formula-table-actions biz-office-table-actions">
        <div class="biz-office-tabs" role="tablist" aria-label="记录类别">
          ${Object.entries(recordSections).map(([type, label]) => `
            <button class="${type === active ? 'is-active' : ''}" type="button" role="tab" aria-selected="${type === active}" tabindex="${type === active ? 0 : -1}" data-office-type="${type}" id="office-tab-${type}" aria-controls="office-results">
              <span>${label}</span>
              <em class="biz-office-tab-count">${count(type)}</em>
            </button>`).join('')}
        </div>
        ${search}
        <div role="group" aria-label="显示方式" class="biz-office-view-switch">
          <button type="button" data-office-layout="cards" title="卡片视图" aria-label="卡片视图" aria-pressed="${!compact}"><i class="ti ti-layout-grid" aria-hidden="true"></i></button>
          <button type="button" data-office-layout="list" title="紧凑列表" aria-label="紧凑列表" aria-pressed="${compact}"><i class="ti ti-list" aria-hidden="true"></i></button>
        </div>
        <button class="biz-formula-new-btn" type="button" ${active === 'ash' ? 'data-ash-new' : 'data-office-new'} aria-label="${canEdit ? '新建' : '只读'}${recordSections[active]}">
          <i class="ti ${canEdit ? 'ti-plus-plain' : 'ti-eye'}" aria-hidden="true"></i>
          <span>${canEdit ? '新建' : '只读'}</span>
        </button>
      </div>
    </div>
    <div data-office-error role="alert" ${error ? '' : 'hidden'}>${escapeHtml(error)}</div>
    ${syncBanner}`;
}
