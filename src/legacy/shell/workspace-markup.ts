/** Presentation only: page IDs and action IDs remain the legacy event contracts. */
const groups = [
  { label: '材料检测', pages: [
    ['property-analysis', '物性分析', 'flask'],
    ['spectrum-analysis', '图谱分析', 'chart-line'],
    ['inspection-reports', '检测报告', 'file-search'],
    ['ai-analysis', 'AI 分析', 'brain'],
  ] },
  { label: '业务协作', pages: [['office-records', '办事记录', 'clipboard-list']] },
  { label: '系统设置', pages: [
    ['ai-config', '配置中心', 'settings'],
    ['theme-settings', '主题设置', 'palette'],
  ] },
];

export const workspaceSidebarMarkup = `
<aside class="sidebar" aria-label="主导航" id="workspaceSidebar">
  <div class="sidebar-top">
    <div class="brand">
      <div class="brand-badge"><img src="${String(import.meta.env.BASE_URL || '/')}logo.webp" alt="广俊塑料科技"></div>
      <div class="brand-title">广俊塑料科技<small>GJUN POLYMER</small></div>
    </div>
  </div>
  <nav class="sidebar-scroll" aria-label="工作区模块">
    ${groups.map((group) => `<div class="sidebar-section sidebar-section-flat" role="group" aria-label="${group.label}">
      <span class="workspace-nav-caption" aria-hidden="true">${group.label}</span>
      ${group.pages.map(([page, label, icon]) => `<button class="nav-item" type="button" ${page === 'ai-config' ? 'id="aiConfigNav"' : ''} data-page="${page}" data-label="${label}" aria-label="${label}">
        <span class="nav-main"><span class="nav-icon"><i class="ti ti-${icon}" aria-hidden="true"></i></span><span class="nav-text">${label}</span></span>
      </button>`).join('')}
    </div>`).join('')}
  </nav>
  <div class="sidebar-footer">
    <button class="sidebar-toggle" id="sidebarToggle" type="button" aria-expanded="true" aria-label="收起侧边栏"><span class="toggle-icon"><i class="ti ti-chevron-left" aria-hidden="true"></i></span><span class="sidebar-toggle-label" aria-hidden="true">收起侧边栏</span></button>
  </div>
</aside>`;

export const workspaceTopbarMarkup = `
<header class="topbar">
  <button class="mobile-menu-btn" id="mobileMenuBtn" type="button" aria-label="打开导航菜单" aria-controls="workspaceSidebar" aria-expanded="false"><i class="ti ti-menu-2" aria-hidden="true"></i></button>
  <h1 class="workspace-location" id="workspaceBreadcrumb">物性分析</h1>
  <button class="workspace-jump" id="quickNavTrigger" aria-label="搜索页面" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" type="button">
    <i class="ti ti-search" aria-hidden="true"></i><span>搜索页面</span><kbd>Ctrl K</kbd>
  </button>
  <details class="workspace-history">
    <summary aria-label="最近访问" title="最近访问"><i class="ti ti-history" aria-hidden="true"></i></summary>
    <div class="workspace-recent"><strong>最近访问</strong><div class="top-visited" id="topVisitedPages" aria-label="最近访问"></div></div>
  </details>
  <div class="top-actions">
    <button class="icon-btn" type="button" aria-label="账户"><i class="ti ti-user" aria-hidden="true"></i></button>
  </div>
  <dialog class="quick-nav" aria-label="搜索页面" id="quickNav">
    <div class="quick-nav-search">
      <i class="ti ti-search" aria-hidden="true"></i>
      <input type="search" role="combobox" aria-label="搜索页面或功能" placeholder="搜索页面或功能" aria-expanded="true" aria-controls="quickNavResults" aria-autocomplete="list" autocomplete="off" />
      <button type="button" aria-label="关闭搜索"><i class="ti ti-x" aria-hidden="true"></i></button>
    </div>
    <div id="quickNavResults" role="listbox" aria-label="可访问的页面"></div>
    <p class="quick-nav-empty" role="status" hidden>未找到匹配的页面，请换个关键词</p>
    <footer><span>↑ ↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></footer>
  </dialog>
</header>`;
