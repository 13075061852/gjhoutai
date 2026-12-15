import { getLegacyApp } from '../core/app-context';
import '../../styles/pages/inspection-reports.css';
import { cloudStorage } from '../../services/cloud-storage';
import { mountInspectionReportPreview } from '../../utils/inspectionReportPreview';
import { analyzeRecords } from '../../utils/aiEntry';

(function () {
  'use strict';

  const App = getLegacyApp();
  if (!App) return;

  const { utils } = App;
  const PAGE_ID = 'inspection-reports';
  const REPORT_LIMIT = 160;
  const canEdit = () => App.permissions?.canCurrentUserEditPage?.(PAGE_ID) === true;
  const MAX_PDF_SIZE = 50 * 1024 * 1024;

  const state: any = {
    reports: [],
    loading: false,
    loadFailed: false,
    uploading: false,
    search: '',
    activeReportId: '',
  };
  const refs: any = {};
  let eventController: AbortController | null = null;
  let initialized = false;
  let requestNumber = 0;
  let previewController: ReturnType<typeof mountInspectionReportPreview> | null = null;

  const getFreshRefs = () => {
    refs.page = document.querySelector(`[data-page-section="${PAGE_ID}"]`);
    refs.uploadBtn = document.getElementById('inspectionReportUploadBtn');
    refs.input = document.getElementById('inspectionReportInput');
    refs.searchInput = document.getElementById('inspectionReportSearchInput');
    refs.count = document.getElementById('inspectionReportCount');
    refs.list = document.getElementById('inspectionReportList');
    refs.listView = document.querySelector('.inspection-report-list-view');
    refs.uploadStatus = document.getElementById('inspectionReportUploadStatus');
    refs.uploadStatusText = document.getElementById('inspectionReportUploadStatusText');
    refs.uploadProgressBar = document.getElementById('inspectionReportUploadProgressBar');
    refs.uploadProgressLabel = document.getElementById('inspectionReportUploadProgressLabel');
    refs.previewView = document.querySelector('.inspection-report-preview-view');
    refs.backBtn = document.getElementById('inspectionReportBackBtn');
    refs.previewFrame = document.getElementById('inspectionReportPreviewFrame');
    refs.previewStatus = document.getElementById('inspectionReportPreviewStatus');
  };

  const installPageDefinition = () => {
    App.constants.PAGE_DEFS[PAGE_ID] = {
      title: '检测报告',
      eyebrow: '当前可用',
      desc: '按名称、文件名或日期搜索检测报告，在线预览和下载 PDF 文件。',
    };
  };

  const installMarkup = () => {
    if (document.querySelector(`[data-page-section="${PAGE_ID}"]`)) return;

    const section = document.createElement('section');
    section.className = 'dashboard inspection-reports-page page-section';
    section.dataset.pageSection = PAGE_ID;
    section.innerHTML = `
      <div class="inspection-report-shell">
        <div class="inspection-report-list-view">
          <div class="inspection-report-panel-head inspection-report-list-toolbar">
            <strong class="inspection-report-library-title"><i class="ti ti-file-search" aria-hidden="true"></i>报告库</strong>
            <div class="inspection-report-search-bar">
              <input class="inspection-report-search" id="inspectionReportSearchInput" type="search" placeholder="搜索报告、文件名或日期" aria-label="搜索检测报告" />
            </div>
            <div class="inspection-report-actions">
              <button class="analysis-toolbar-btn analysis-toolbar-btn-primary" id="inspectionReportUploadBtn" type="button">
                <i class="ti ti-upload" aria-hidden="true"></i>
                <span>上传</span>
              </button>
              <input id="inspectionReportInput" type="file" accept="application/pdf,.pdf" multiple hidden />
            </div>
          </div>
          <div class="inspection-report-count" id="inspectionReportCount" role="status"></div>
          <div class="inspection-report-list" id="inspectionReportList"></div>
          <div class="inspection-report-drop-hint" aria-hidden="true">
            <div class="inspection-report-drop-card">
              <i class="ti ti-upload" aria-hidden="true"></i>
              <strong>松开后上传检测报告</strong>
              <span>仅支持 50MB 以内的 PDF 文件</span>
            </div>
          </div>
          <div class="inspection-report-upload-status" id="inspectionReportUploadStatus" role="status" aria-live="polite" hidden>
            <div class="inspection-report-upload-status-head">
              <span id="inspectionReportUploadStatusText">正在上传检测报告...</span>
              <em id="inspectionReportUploadProgressLabel">0%</em>
            </div>
            <div class="inspection-report-upload-track" aria-hidden="true">
              <span id="inspectionReportUploadProgressBar"></span>
            </div>
          </div>
        </div>

        <div class="inspection-report-preview-view">
          <div class="inspection-report-preview-body">
            <button class="inspection-report-back-btn inspection-report-preview-back" id="inspectionReportBackBtn" type="button" aria-label="返回报告列表">
              <i class="ti ti-arrow-left" aria-hidden="true"></i>
              <span>返回</span>
            </button>
            <iframe id="inspectionReportPreviewFrame" title="检测报告预览" hidden></iframe>
            <div class="inspection-report-preview-status" id="inspectionReportPreviewStatus" role="status" aria-live="polite">
              <i class="ti ti-file-type-pdf" aria-hidden="true"></i>
              <strong>选择一份检测报告</strong>
              <p>从列表选择报告，即可在此查看内容</p>
              <button class="analysis-toolbar-btn" type="button" data-report-preview-retry hidden>重新加载</button>
            </div>
          </div>
        </div>
      </div>
      <div class="bottom-space"></div>
    `;
    document.querySelector('[data-page-section="placeholder"]')?.insertAdjacentElement('afterend', section);

    App.refs.navPageButtons = document.querySelectorAll('[data-page]');
    App.refs.inspectionReportsPageSection = section;
  };

  const formatDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  };

  const formatFileSize = (value) => {
    const size = Number(value || 0);
    if (!Number.isFinite(size) || size <= 0) return '-';
    if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
    return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  };

  const getReportTitle = (item) => String(item?.title || item?.file_name || '未命名检测报告').trim();

  const getReportFileName = (item) => {
    const rawName = String(item?.file_name || `${getReportTitle(item)}.pdf`).trim() || '检测报告.pdf';
    const safeName = rawName.replace(/[\\/:*?"<>|]+/g, '-');
    return /\.pdf$/i.test(safeName) ? safeName : `${safeName}.pdf`;
  };

  const getComparableReportName = (value) => String(value || '')
    .trim()
    .replace(/\.pdf$/i, '')
    .toLowerCase();

  const shouldShowReportFileName = (item) => {
    const titleName = getComparableReportName(getReportTitle(item));
    const fileName = getComparableReportName(item?.file_name);
    return Boolean(fileName && titleName !== fileName);
  };

  const getActiveReport = () => state.reports.find((item) => item.id === state.activeReportId) || null;

  const getFilteredReports = () => {
    const keyword = state.search.trim().toLowerCase();
    if (!keyword) return state.reports;
    return state.reports.filter((item) => [
      getReportTitle(item),
      item?.file_name,
      item?.category,
      item?.notes,
      item?.created_by_name,
      formatDate(item?.created_at),
    ].some((value) => String(value || '').toLowerCase().includes(keyword)));
  };

  const downloadBlob = (blob, fileName) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const downloadReportFile = async (id) => {
    const item = state.reports.find((report) => report.id === id) || getActiveReport();
    if (!item?.id) return;
    const blob = await cloudStorage.getInspectionReportFileBlob(item.id);
    if (!blob) {
      App.notify?.error?.('检测报告下载失败。', { key: 'inspection-report-download-failed' });
      return;
    }
    downloadBlob(blob, getReportFileName(item));
  };

  const renderPreview = () => {
    const item = getActiveReport();

    if (!item || (isSmallScreen() && !refs.page?.classList.contains('is-previewing'))) {
      previewController?.clear();
      return;
    }

    void previewController?.select(item.id);
  };

  const isSmallScreen = () => window.innerWidth <= 768;

  const showPreview = () => {
    if (isSmallScreen()) {
      refs.page?.classList.add('is-previewing');
      refs.backBtn?.focus();
    }
    renderPreview();
  };

  const showList = () => {
    refs.page?.classList.remove('is-previewing');
    refs.list?.querySelector('[data-report-preview][aria-pressed="true"]')?.focus({ preventScroll: true });
    renderPreview();
  };

  const reportIllustration = `
    <svg class="data-library-art" viewBox="0 0 180 128" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <ellipse cx="90" cy="113" rx="67" ry="6" fill="currentColor" stroke="none" opacity=".09"/>
      <path d="M22 37h10m-5-5v10m117 3h8m-4-4v8M131 19h6m-3-3v6" opacity=".45"/>
      <rect x="41" y="25" width="75" height="84" rx="8" transform="rotate(-10 79 67)" fill="var(--accent-soft)" stroke="var(--border-2)"/>
      <path d="M61 14h46l20 20v67q0 8-8 8H61q-8 0-8-8V22q0-8 8-8Z" fill="var(--surface)"/>
      <path d="M107 14v14q0 6 6 6h14" fill="var(--accent-soft)"/>
      <path d="M65 29h21" stroke-width="4"/>
      <path d="M65 41h33M65 54h49M65 65h49M65 76h25M65 87h21" opacity=".4"/>
      <path d="M111 88l-7 24 11-5 6 8 6-19 8 19 5-8 11 4-11-26Z" fill="var(--accent-soft)"/>
      <circle cx="126" cy="79" r="21" fill="currentColor"/>
      <circle cx="126" cy="79" r="16" stroke="var(--on-accent)" stroke-width="1.5" opacity=".6"/>
      <path d="m118 79 6 6 11-12" stroke="var(--on-accent)" stroke-width="3"/>
    </svg>`;

  const renderReports = () => {
    if (!refs.list) return;
    const items = getFilteredReports();
    const emptyLibrary = !state.reports.length;
    refs.page?.classList.toggle('is-empty-library', emptyLibrary);
    if (emptyLibrary) {
      refs.page?.classList.remove('is-previewing');
      state.search = '';
      if (refs.searchInput) refs.searchInput.value = '';
    }
    if (refs.uploadBtn) refs.uploadBtn.disabled = state.loading || state.uploading || state.loadFailed;
    if (refs.count) {
      const scope = state.reports.length >= REPORT_LIMIT
        ? `仅显示和搜索最近 ${REPORT_LIMIT} 份报告`
        : `已加载 ${state.reports.length} 份报告`;
      refs.count.textContent = emptyLibrary ? '' : state.search.trim() ? `匹配 ${items.length} 份 · ${scope}` : scope;
      if (state.loadFailed && !emptyLibrary) {
        refs.count.innerHTML = '刷新失败，保留上次结果<button type="button" data-report-reload>重试</button>';
      }
    }
    refs.list.setAttribute('aria-busy', String(state.loading));
    if (state.loading && !state.reports.length) {
      refs.list.innerHTML = `
        <div class="inspection-report-empty">
          <div class="inspection-report-empty-icon">
            <i class="ti ti-loader-2" aria-hidden="true"></i>
          </div>
          <strong>正在加载</strong>
          <span>正在获取检测报告…</span>
        </div>
      `;
      return;
    }
    if (!items.length) {
      previewController?.clear();
      const failed = state.loadFailed && emptyLibrary;
      const filtered = !emptyLibrary;
      const description = failed ? '请检查网络和登录状态后重试。'
        : filtered ? '试试其他关键词，或清除搜索条件。'
        : canEdit() ? '拖入 PDF 文件，或选择多份检测报告批量上传。' : '测试人员上传报告后，你可以在这里预览和下载。';
      refs.list.innerHTML = `
        <div class="inspection-report-empty" role="${failed ? 'alert' : 'status'}">
          ${failed || filtered ? `<div class="inspection-report-empty-icon"><i class="ti ti-${failed ? 'cloud-data-connection' : 'search'}" aria-hidden="true"></i></div>` : reportIllustration}
          <strong>${failed ? '暂时无法读取报告' : filtered ? '未找到匹配结果' : '暂无检测报告'}</strong>
          <span>${description}</span>
          ${failed || filtered || canEdit() ? `<div class="data-library-actions">
            <button class="analysis-toolbar-btn analysis-toolbar-btn-primary" type="button" data-report-action="${failed ? 'retry' : filtered ? 'reset' : 'upload'}">
              <i class="ti ti-${failed || filtered ? 'refresh' : 'upload'}" aria-hidden="true"></i>${failed ? '重新加载' : filtered ? '清除搜索' : '上传报告'}
            </button>
          </div>` : ''}
          ${!failed && !filtered && canEdit() ? '<small>单份 PDF 最大 50 MB</small>' : ''}
        </div>
      `;
      return;
    }
    if (!items.some((item) => item.id === state.activeReportId)) state.activeReportId = items[0].id;
    refs.list.innerHTML = items.map((item) => {
      const id = utils.escapeHtml(item.id || '');
      const title = utils.escapeHtml(getReportTitle(item));
      const fileName = utils.escapeHtml(getReportFileName(item));
      const fileNameHtml = shouldShowReportFileName(item) ? `<div class="inspection-report-file">${fileName}</div>` : '';
      const notes = String(item.notes || '').trim();
      return `
        <article class="inspection-report-card ${item.id === state.activeReportId ? 'is-active' : ''}" data-report-id="${id}">
          <div class="inspection-report-icon"><i class="ti ti-file-type-pdf" aria-hidden="true"></i></div>
          <button class="inspection-report-main" type="button" data-report-preview="${id}" title="${title}" aria-pressed="${item.id === state.activeReportId}">
            <div class="inspection-report-title-row">
              <h3>${title}</h3>
            </div>
            ${fileNameHtml}
            ${notes ? `<p>${utils.escapeHtml(notes)}</p>` : ''}
          </button>
          <div class="inspection-report-meta">
            <span>${utils.escapeHtml(formatFileSize(item.file_size))}</span>
            <span title="${utils.escapeHtml(formatDate(item.created_at))}">${utils.escapeHtml(formatDate(item.created_at).split(' ')[0])}</span>
          </div>
          <div class="inspection-report-card-actions">
            <button class="material-entry inspection-report-ai" type="button" data-report-ai="${id}" title="AI 解读报告正文" aria-label="AI 分析报告：${title}">
              <i class="ti ti-brain" aria-hidden="true"></i>AI 解读
            </button>
            <button class="analysis-toolbar-btn inspection-report-download" type="button" data-report-download="${id}" title="下载报告" aria-label="下载报告：${title}">
              <i class="ti ti-download" aria-hidden="true"></i>
            </button>
            <button class="analysis-toolbar-btn inspection-report-delete" type="button" data-report-delete="${id}" title="删除报告" aria-label="删除报告：${title}" ${canEdit() ? '' : 'hidden'}>
              <i class="ti ti-trash" aria-hidden="true"></i>
            </button>
          </div>
        </article>
      `;
    }).join('');
    renderPreview();
  };

  const refreshReports = async () => {
    const current = ++requestNumber;
    state.loading = true;
    state.loadFailed = false;
    renderReports();
    const items = await cloudStorage.listInspectionReports(REPORT_LIMIT).catch(() => null);
    if (current !== requestNumber) return;
    state.loadFailed = !Array.isArray(items);
    if (!state.loadFailed) state.reports = items;
    if (state.activeReportId && !state.reports.some((item) => item.id === state.activeReportId)) {
      state.activeReportId = '';
    }
    if (!state.activeReportId && state.reports.length) {
      state.activeReportId = state.reports[0].id || '';
    }
    state.loading = false;
    renderReports();
  };

  const normalizeTitle = (fileName) => String(fileName || '检测报告').replace(/\.pdf$/i, '').trim() || '检测报告';

  const findReportWithSameName = (fileName) => {
    const comparableName = getComparableReportName(fileName);
    return state.reports.find((item) => [getReportTitle(item), item?.file_name]
      .some((value) => getComparableReportName(value) === comparableName)) || null;
  };

  const confirmReportOverwrite = (fileNames, isBatchUpload = false) => {
    const names = Array.isArray(fileNames) ? fileNames : [fileNames];
    return App.confirmDialog?.open?.({
      title: '检测报告名称重复',
      message: isBatchUpload
        ? `本次上传中有 ${names.length} 份检测报告名称重复，是否一次性覆盖全部原文件？`
        : `已存在名为“${normalizeTitle(names[0])}”的检测报告，是否覆盖原文件？`,
      confirmText: isBatchUpload ? '全部覆盖' : '覆盖',
      cancelText: '取消',
      variant: 'danger',
      icon: 'ti-files',
    });
  };

  const setUploadProgress = ({ current = 0, total = 0, fileName = '' } = {} as any) => {
    const safeTotal = Math.max(0, Number(total) || 0);
    const safeCurrent = Math.min(Math.max(0, Number(current) || 0), safeTotal);
    const percent = safeTotal ? Math.round((safeCurrent / safeTotal) * 100) : 0;
    const displayCurrent = fileName ? Math.min(safeCurrent + 1, safeTotal) : safeCurrent;
    refs.listView?.classList.toggle('is-uploading', state.uploading);
    if (refs.uploadStatus) refs.uploadStatus.hidden = !state.uploading;
    if (refs.uploadStatusText) {
      refs.uploadStatusText.textContent = state.uploading
        ? `正在上传 ${displayCurrent}/${safeTotal}${fileName ? `：${fileName}` : ''}`
        : '';
    }
    if (refs.uploadProgressLabel) refs.uploadProgressLabel.textContent = `${percent}%`;
    if (refs.uploadProgressBar) refs.uploadProgressBar.style.width = `${percent}%`;
  };

  const uploadFiles = async (files) => {
    if (!canEdit() || state.loading || state.loadFailed) return;
    if (state.uploading) {
      App.notify?.warn?.('检测报告正在上传，请稍后再试。', { key: 'inspection-report-uploading' });
      return;
    }
    const pdfFiles = Array.from(files || []).filter((file) => {
      const isPdf = file?.type === 'application/pdf' || String(file?.name || '').toLowerCase().endsWith('.pdf');
      return isPdf && file.size > 0 && file.size <= MAX_PDF_SIZE;
    });
    if (!pdfFiles.length) {
      App.notify?.warn?.('请选择 50MB 以内的 PDF 文件。', { key: 'inspection-report-invalid-file' });
      return;
    }

    state.uploading = true;
    refs.uploadBtn?.setAttribute('disabled', '');
    refs.list?.querySelector('[data-report-action="upload"]')?.setAttribute('disabled', '');
    setUploadProgress({ current: 0, total: pdfFiles.length });
    const duplicateFiles = pdfFiles.filter((file) => findReportWithSameName(file.name));
    const shouldOverwriteDuplicates = duplicateFiles.length
      ? await confirmReportOverwrite(duplicateFiles.map((file) => file.name), pdfFiles.length > 1)
      : true;
    let successCount = 0;
    let skippedCount = 0;
    for (const [index, file] of pdfFiles.entries()) {
      setUploadProgress({ current: index, total: pdfFiles.length, fileName: file.name });
      const existingReport = findReportWithSameName(file.name);
      if (existingReport && !shouldOverwriteDuplicates) {
        skippedCount += 1;
        setUploadProgress({ current: index + 1, total: pdfFiles.length });
        continue;
      }
      const title = normalizeTitle(file.name);
      let savedReportId = existingReport?.id || '';
      const saved = savedReportId
        ? await cloudStorage.replaceInspectionReport(savedReportId, {
          file,
          title,
          category: '检测报告',
          notes: '',
        })
        : await (async () => {
          const created = await cloudStorage.createInspectionReport({
            file,
            title,
            category: '检测报告',
            notes: '',
          });
          savedReportId = created?.id || '';
          return Boolean(savedReportId);
        })();
      if (saved) {
        successCount += 1;
        if (existingReport && state.activeReportId === savedReportId) previewController?.clear();
        if (!existingReport) {
          state.reports.push({ id: savedReportId, title, file_name: file.name });
        }
      }
      setUploadProgress({ current: index + 1, total: pdfFiles.length });
    }
    state.uploading = false;
    refs.uploadBtn?.removeAttribute('disabled');
    setUploadProgress();
    if (successCount) {
      const skippedText = skippedCount ? `，已取消 ${skippedCount} 份` : '';
      const failedCount = pdfFiles.length - skippedCount - successCount;
      if (failedCount) App.notify?.warn?.(`已保存 ${successCount} 份，${failedCount} 份上传失败${skippedText}。`, { key: 'inspection-report-partial' });
      else App.notify?.success?.(`已保存 ${successCount} 份检测报告${skippedText}。`, { key: 'inspection-report-uploaded' });
      await refreshReports();
    } else if (skippedCount) {
      App.notify?.info?.(`已取消 ${skippedCount} 份检测报告。`, { key: 'inspection-report-upload-cancelled' });
      renderReports();
    } else {
      App.notify?.error?.('检测报告上传失败。', { key: 'inspection-report-upload-failed' });
      renderReports();
    }
  };

  const deleteReport = async (id) => {
    if (!id || !canEdit()) return;
    const confirmed = await App.confirmDialog?.confirmDelete?.({
      title: '删除检测报告',
      message: `确定删除「${getReportTitle(state.reports.find((item) => item.id === id))}」？`,
    });
    if (!confirmed) return;
    const ok = await cloudStorage.deleteInspectionReport(id);
    if (!ok) {
      App.notify?.error?.('检测报告删除失败。', { key: 'inspection-report-delete-failed' });
      return;
    }
    if (state.activeReportId === id) state.activeReportId = '';
    const refill = state.reports.length >= REPORT_LIMIT;
    state.reports = state.reports.filter((item) => item.id !== id);
    if (!state.activeReportId && state.reports.length) state.activeReportId = state.reports[0].id || '';
    App.notify?.success?.('检测报告已删除。', { key: 'inspection-report-deleted' });
    if (refill) await refreshReports();
    else renderReports();
  };

  const isFileDragEvent = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');

  const bindEvents = () => {
    eventController?.abort();
    eventController = new AbortController();
    const options = { signal: eventController.signal };
    if (refs.uploadBtn) refs.uploadBtn.hidden = !canEdit();
    refs.uploadBtn?.addEventListener('click', () => {
      if (canEdit()) refs.input?.click();
    }, options);
    refs.count?.addEventListener('click', (event) => {
      if (event.target.closest('[data-report-reload]')) void refreshReports();
    }, options);
    window.matchMedia('(max-width: 768px)').addEventListener('change', () => {
      if (!isSmallScreen()) refs.page?.classList.remove('is-previewing');
      if (getFilteredReports().length) renderPreview();
    }, options);
    refs.backBtn?.addEventListener('click', showList, options);
    refs.previewStatus?.querySelector('[data-report-preview-retry]')?.addEventListener('click', () => {
      const item = getActiveReport();
      if (item?.id) void previewController?.select(item.id, true);
    }, options);
    refs.searchInput?.addEventListener('input', () => {
      state.search = refs.searchInput.value || '';
      renderReports();
    }, options);
    refs.input?.addEventListener('change', () => {
      uploadFiles(refs.input.files);
      refs.input.value = '';
    }, options);
    refs.list?.addEventListener('click', (event) => {
      const action = event.target.closest('[data-report-action]')?.dataset.reportAction;
      if (action === 'retry') { void refreshReports(); return; }
      if (action === 'upload') { refs.uploadBtn?.click(); return; }
      if (action === 'reset') {
        refs.searchInput.value = '';
        state.search = '';
        renderReports();
        refs.searchInput.focus();
        return;
      }
      const aiButton = event.target.closest('[data-report-ai]');
      if (aiButton) {
        event.stopPropagation();
        const id = aiButton.dataset.reportAi || '';
        const item = state.reports.find((report) => report.id === id);
        if (item) void analyzeRecords({ kind: 'report', items: [{ id, title: getReportTitle(item) }] });
        return;
      }
      const deleteButton = event.target.closest('[data-report-delete]');
      if (deleteButton) {
        event.stopPropagation();
        deleteReport(deleteButton.dataset.reportDelete || '');
        return;
      }
      const downloadButton = event.target.closest('[data-report-download]');
      if (downloadButton) {
        event.stopPropagation();
        downloadReportFile(downloadButton.dataset.reportDownload || '');
        return;
      }
      const previewButton = event.target.closest('[data-report-preview]');
      if (previewButton) {
        state.activeReportId = previewButton.dataset.reportPreview || '';
        refs.list.querySelectorAll('[data-report-preview]').forEach((button) => {
          button.setAttribute('aria-pressed', String(button === previewButton));
          button.closest('.inspection-report-card')?.classList.toggle('is-active', button === previewButton);
        });
        showPreview();
      }
    }, options);
    refs.listView?.addEventListener('dragover', (event) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
      if (!canEdit() || state.loading || state.loadFailed) {
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
        return;
      }
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      refs.listView.classList.add('is-drag-over');
    }, options);
    refs.listView?.addEventListener('dragleave', (event) => {
      if (refs.listView.contains(event.relatedTarget)) return;
      refs.listView.classList.remove('is-drag-over');
    }, options);
    refs.listView?.addEventListener('drop', (event) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
      refs.listView.classList.remove('is-drag-over');
      uploadFiles(event.dataTransfer?.files);
    }, options);
  };

  const cleanup = () => {
    requestNumber += 1;
    eventController?.abort();
    eventController = null;
    initialized = false;
    previewController?.dispose();
    previewController = null;
    refs.listView?.classList.remove('is-drag-over', 'is-uploading');
  };

  const init = () => {
    getFreshRefs();
    if (!refs.page) return;
    if (initialized) return refreshReports();
    initialized = true;
    if (refs.previewFrame && refs.previewStatus) {
      previewController = mountInspectionReportPreview(refs.previewFrame, refs.previewStatus, (id, signal) => cloudStorage.getInspectionReportFileBlob(id, signal));
    }
    bindEvents();
    return refreshReports();
  };

  installPageDefinition();
  installMarkup();

  App.inspectionReports = { init, refresh: refreshReports, cleanup };
})();

