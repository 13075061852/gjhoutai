import { getLegacyApp } from '../core/app-context';
import '../../styles/pages/inspection-reports.css';
import { cloudStorage } from '../../services/cloud-storage';
import { mountInspectionReportPreview } from '../../utils/inspectionReportPreview';
import { openAiAnalysisWithPrompt } from '../../utils/aiEntry';

(function () {
  'use strict';

  const App = getLegacyApp();
  if (!App) return;

  const { utils } = App;
  const PAGE_ID = 'inspection-reports';
  const MAX_PDF_SIZE = 50 * 1024 * 1024;

  const state: any = {
    reports: [],
    loading: false,
    uploading: false,
    search: '',
    activeReportId: '',
  };
  const refs: any = {};
  let eventController: AbortController | null = null;
  let initialized = false;
  let previewController: ReturnType<typeof mountInspectionReportPreview> | null = null;

  const getFreshRefs = () => {
    refs.page = document.querySelector(`[data-page-section="${PAGE_ID}"]`);
    refs.uploadBtn = document.getElementById('inspectionReportUploadBtn');
    refs.input = document.getElementById('inspectionReportInput');
    refs.searchInput = document.getElementById('inspectionReportSearchInput');
    refs.refreshBtn = document.getElementById('inspectionReportRefreshBtn');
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
      desc: '集中存放数据检测报告 PDF 文件，文件保存在 Cloudflare 云端，支持上传、检索、打开和删除。',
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
            <div class="inspection-report-search-bar">
              <input class="inspection-report-search" id="inspectionReportSearchInput" type="search" placeholder="搜索报告名称、文件名..." aria-label="搜索检测报告" />
            </div>
            <div class="inspection-report-actions">
              <button class="analysis-toolbar-btn analysis-toolbar-btn-primary" id="inspectionReportUploadBtn" type="button">
                <i class="ti ti-upload" aria-hidden="true"></i>
                <span>上传</span>
              </button>
              <input id="inspectionReportInput" type="file" accept="application/pdf,.pdf" multiple hidden />
            </div>
          </div>
          <div class="inspection-report-list" id="inspectionReportList">
            <div class="inspection-report-empty">
              <div class="inspection-report-empty-icon">
                <i class="ti ti-file-type-pdf" aria-hidden="true"></i>
              </div>
              <strong>暂无检测报告</strong>
              <span>点击「上传」按钮添加 PDF 文件</span>
            </div>
          </div>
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

    if (!item) {
      previewController?.clear();
      return;
    }

    void previewController?.select(item.id);
  };

  const isSmallScreen = () => window.innerWidth <= 768;

  const showPreview = () => {
    if (isSmallScreen()) {
      refs.page?.classList.add('is-previewing');
    }
    renderPreview();
  };

  const showList = () => {
    refs.page?.classList.remove('is-previewing');
  };

  const renderReports = () => {
    if (!refs.list) return;
    const items = getFilteredReports();
    if (state.loading && !state.reports.length) {
      refs.list.innerHTML = `
        <div class="inspection-report-empty">
          <div class="inspection-report-empty-icon">
            <i class="ti ti-loader-2" aria-hidden="true"></i>
          </div>
          <strong>正在加载</strong>
          <span>正在从云端获取检测报告...</span>
        </div>
      `;
      return;
    }
    if (!items.length) {
      if (!state.reports.length) renderPreview();
      refs.list.innerHTML = `
        <div class="inspection-report-empty">
          <div class="inspection-report-empty-icon">
            <i class="ti ti-${state.search ? 'search' : 'folder'}" aria-hidden="true"></i>
          </div>
          <strong>${state.search ? '未找到匹配结果' : '暂无检测报告'}</strong>
          <span>${state.search ? '尝试使用其他关键词搜索' : '点击右上角上传按钮添加 PDF 文件'}</span>
        </div>
      `;
      return;
    }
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
            <div class="inspection-report-meta">
              <span>${utils.escapeHtml(formatFileSize(item.file_size))}</span>
              <span title="${utils.escapeHtml(formatDate(item.created_at))}">${utils.escapeHtml(formatDate(item.created_at).split(' ')[0])}</span>
            </div>
          </button>
          <div class="inspection-report-card-actions">
            <button class="analysis-toolbar-btn inspection-report-ai" type="button" data-report-ai="${id}" title="发送到 AI 分析" aria-label="AI 分析报告：${title}">
              <i class="ti ti-brain" aria-hidden="true"></i>
            </button>
            <button class="analysis-toolbar-btn inspection-report-download" type="button" data-report-download="${id}" title="下载报告" aria-label="下载报告：${title}">
              <i class="ti ti-download" aria-hidden="true"></i>
            </button>
            <button class="analysis-toolbar-btn inspection-report-delete" type="button" data-report-delete="${id}" title="删除报告" aria-label="删除报告：${title}">
              <i class="ti ti-trash" aria-hidden="true"></i>
            </button>
          </div>
        </article>
      `;
    }).join('');
    renderPreview();
  };

  const refreshReports = async () => {
    state.loading = true;
    renderReports();
    const items = await cloudStorage.listInspectionReports(160);
    state.reports = Array.isArray(items) ? items : [];
    if (state.activeReportId && !state.reports.some((item) => item.id === state.activeReportId)) {
      state.activeReportId = '';
    }
    if (!state.activeReportId && state.reports.length) {
      state.activeReportId = state.reports[0].id || '';
    }
    state.loading = false;
    renderReports();
    if (!Array.isArray(items)) {
      App.notify?.warn?.('检测报告列表读取失败。', { key: 'inspection-report-list-failed' });
    }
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
      App.notify?.success?.(`已保存 ${successCount} 份检测报告${skippedText}。`, { key: 'inspection-report-uploaded' });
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
    if (!id) return;
    const confirmed = await App.confirmDialog?.confirmDelete?.({
      title: '删除检测报告',
      message: '确定删除这份检测报告？',
    });
    if (!confirmed) return;
    const ok = await cloudStorage.deleteInspectionReport(id);
    if (!ok) {
      App.notify?.error?.('检测报告删除失败。', { key: 'inspection-report-delete-failed' });
      return;
    }
    if (state.activeReportId === id) state.activeReportId = '';
    state.reports = state.reports.filter((item) => item.id !== id);
    if (!state.activeReportId && state.reports.length) state.activeReportId = state.reports[0].id || '';
    App.notify?.success?.('检测报告已删除。', { key: 'inspection-report-deleted' });
    renderReports();
  };

  const isFileDragEvent = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');

  const bindEvents = () => {
    eventController?.abort();
    eventController = new AbortController();
    const options = { signal: eventController.signal };
    refs.uploadBtn?.addEventListener('click', () => refs.input?.click(), options);
    refs.refreshBtn?.addEventListener('click', refreshReports, options);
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
      const aiButton = event.target.closest('[data-report-ai]');
      if (aiButton) {
        event.stopPropagation();
        const id = aiButton.dataset.reportAi || '';
        const item = state.reports.find((report) => report.id === id) || getActiveReport();
        if (item) {
          const title = getReportTitle(item);
          const date = formatDate(item.created_at).split(' ')[0];
          const meta = [item.category || '', date].filter(Boolean).join(' · ');
          const prompt = `请查询检测报告「${title}」（${meta || '平台检测报告'}）的元信息与关联型号数据，检索同型号在平台中的物性打版记录与图谱资料并汇总分析。`;
          void openAiAnalysisWithPrompt(prompt);
        }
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
        renderReports();
        showPreview();
      }
    }, options);
    refs.listView?.addEventListener('dragover', (event) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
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

