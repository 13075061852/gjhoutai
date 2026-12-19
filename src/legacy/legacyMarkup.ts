// legacyMarkup.ts — Named HTML section constants
// Each section corresponds to a major UI region of the legacy application.
// To make changes, edit the relevant named constant rather than the composed string.

/* eslint-disable */
import { workspaceSidebarMarkup, workspaceTopbarMarkup } from './shell/workspace-markup';

const APP_OPEN_MARKUP = "<div class=\"app\">\r\n    <div class=\"shell\" id=\"shell\">\r\n            ";

const AFTER_SIDEBAR = "\r\n\r\n      <main class=\"main\">\r\n        ";

const AFTER_TOPBAR = "\r\n\r\n        <div class=\"content\">\r\n          ";

const AI_CONFIG_MARKUP = `<section class="dashboard ai-config page-section active" data-page-section="ai-config">
            <div class="config-layout">
              <form class="config-form" id="aiConfigForm">
                <article class="panel config-module config-module-ai">
                  <div class="config-module-head">
                    <div class="config-module-title">
                      <span class="config-module-icon"><i class="ti ti-cpu-2" aria-hidden="true"></i></span>
                      <div>
                        <div class="config-module-kicker">AI 接入</div>
                        <h2>模型与接口</h2>
                        <p class="config-module-description">选择接入来源并设置默认模型。切换来源时，各自的密钥和基地址会分别保留。</p>
                      </div>
                    </div>
                    <a class="panel-help" id="aiProviderHelp" href="https://openrouter.ai/docs/api/api-reference/models/get-models" target="_blank" rel="noreferrer">如何获取 API 密钥?</a>
                  </div>
                  <div class="form-grid">
                      <div class="field full" id="aiProviderField">
                        <label>
                          <span class="field-label-main">
                            <i class="field-label-icon ti ti-plug-connected" aria-hidden="true"></i>
                            <span>接入来源</span>
                          </span>
                        </label>
                        <div class="provider-segment" role="radiogroup" aria-label="AI 接入来源">
                          <label class="provider-option">
                            <input id="aiProviderOpenRouter" name="aiProvider" type="radio" value="openrouter" checked />
                            <span>OpenRouter</span>
                          </label>
                          <label class="provider-option">
                            <input id="aiProviderLmStudio" name="aiProvider" type="radio" value="lmstudio" />
                            <span>LM Studio 本地</span>
                          </label>
                        </div>
                      </div>
                      <div class="field full" id="apiKeyField">
                        <label class="field-label-row" for="openrouterApiKey">
                          <span class="field-label-main">
                            <i class="field-label-icon ti ti-lock" aria-hidden="true"></i>
                            <span id="apiKeyLabelText">OpenRouter API 密钥</span>
                          </span>
                          <span class="field-label-note" id="apiKeyNoteText">保存后云端同步</span>
                        </label>
                        <div class="password-row">
                          <input id="openrouterApiKey" name="openrouterApiKey" type="password" placeholder="sk-or-..." autocomplete="off" />
                          <button class="password-toggle" id="apiKeyToggle" type="button" aria-label="显示或隐藏 API 密钥">
                            <i class="password-toggle-icon ti ti-eye" aria-hidden="true"></i>
                          </button>
                        </div>
                      </div>
                      <div class="form-grid form-grid-3">
                        <div class="field">
                          <label for="openrouterBaseUrl">
                            <span class="field-label-main">
                              <i class="field-label-icon ti ti-world" aria-hidden="true"></i>
                              <span>API 基地址</span>
                            </span>
                          </label>
                          <input id="openrouterBaseUrl" name="openrouterBaseUrl" type="url" value="https://openrouter.ai/api/v1" />
                        </div>
                        <div class="field">
                          <label for="modelSelectTrigger">
                            <span class="field-label-main">
                              <i class="field-label-icon ti ti-cpu-2" aria-hidden="true"></i>
                              <span>默认模型</span>
                            </span>
                          </label>
                          <div class="model-dropdown" id="modelDropdown">
                            <button class="model-dropdown-trigger" id="modelSelectTrigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="modelSelectPanel">
                              <span class="model-dropdown-value" id="modelSelectTriggerLabel">openai/gpt-4o-mini</span>
                              <span class="model-dropdown-arrow" aria-hidden="true"><i class="ti ti-chevron-down" aria-hidden="true"></i></span>
                            </button>
                            <div class="model-dropdown-panel" id="modelSelectPanel" role="listbox" aria-label="模型选择列表"></div>
                            <select id="modelSelect" name="modelSelect" hidden>
                            <option value="openai/gpt-4o-mini">openai/gpt-4o-mini</option>
                            <option value="anthropic/claude-3.5-sonnet">anthropic/claude-3.5-sonnet</option>
                            <option value="google/gemini-2.5-flash">google/gemini-2.5-flash</option>
                            <option value="deepseek/deepseek-chat">deepseek/deepseek-chat</option>
                            </select>
                          </div>
                          <span class="field-label-note" id="modelSyncStatus" role="status" hidden></span>
                        </div>
                      </div>
                      <div class="field full hidden-field">
                        <label for="httpReferer">HTTP-Referer <span>可选</span></label>
                        <input id="httpReferer" name="httpReferer" type="url" placeholder="https://example.com" />
                      </div>
                    </div>
                </article>

                <article class="panel config-module config-module-assistant">
                  <div class="config-module-head">
                    <div class="config-module-title">
                      <span class="config-module-icon"><i class="ti ti-message-2-cog" aria-hidden="true"></i></span>
                      <div>
                        <div class="config-module-kicker">助手行为</div>
                        <h2>提示词与生成参数</h2>
                        <p class="config-module-description">设置助手的回复风格、生成参数和图片上传偏好。</p>
                      </div>
                    </div>
                  </div>
                  <div class="form-grid">
                      <div class="field full">
                        <div class="field-header-row">
                          <label class="field-label-row" for="systemPrompt">
                            <span class="field-label-main">
                              <i class="field-label-icon ti ti-file-text" aria-hidden="true"></i>
                              <span>系统提示词（可选）</span>
                            </span>
                          </label>
                        </div>
                        <textarea id="systemPrompt" name="systemPrompt" placeholder="你是一个专业、简洁的企业 AI 助手。">你是一个专业、简洁的企业 AI 助手，输出要准确、结构清晰，并优先给出可执行建议。</textarea>
                      </div>
                      <div class="field full temperature-field">
                        <label class="field-label-row" for="temperature">
                          <span class="field-label-main">
                            <i class="field-label-icon ti ti-thermometer" aria-hidden="true"></i>
                            <span>温度（创造性）</span>
                          </span>
                        </label>
                        <div class="slider-row">
                          <input id="temperature" name="temperature" type="range" min="0" max="2" step="0.1" value="0.7" />
                          <span class="slider-value" id="temperatureValue">0.7</span>
                          <span class="slider-badge">推荐 0.7</span>
                        </div>
                      </div>
                      <div class="field hidden-field">
                        <label for="maxTokens">Max Tokens <span>输出长度</span></label>
                        <input id="maxTokens" name="maxTokens" type="number" min="64" step="64" value="4096" />
                      </div>
                      <div class="field full hidden-field">
                        <label>调用选项 <span>可同时开启</span></label>
                        <div class="switches">
                          <label class="switch"><input id="streamEnabled" name="streamEnabled" type="checkbox" checked />流式输出</label>
                          <label class="switch"><input id="jsonMode" name="jsonMode" type="checkbox" />启用 JSON 输出</label>
                          <label class="switch"><input id="logEnabled" name="logEnabled" type="checkbox" checked />保存本地调用日志</label>
                        </div>
                      </div>
                    </div>
                </article>

                <article class="panel config-module config-module-data oss-config-block">
                  <div class="config-module-head">
                    <div class="config-module-title">
                      <span class="config-module-icon"><i class="ti ti-cloud-data-connection" aria-hidden="true"></i></span>
                      <div>
                        <div class="config-module-kicker">数据源</div>
                        <h2>阿里云 OSS 数据同步</h2>
                      </div>
                    </div>
                  </div>
                  <div class="form-grid oss-config-grid">
                        <div class="field">
                          <label for="ossBucket">Bucket</label>
                          <input id="ossBucket" name="ossBucket" type="text" value="gjhoutai" placeholder="gjhoutai" autocomplete="off" />
                        </div>
                        <div class="field">
                          <label for="ossEndpoint">Endpoint</label>
                          <input id="ossEndpoint" name="ossEndpoint" type="text" value="oss-cn-shanghai.aliyuncs.com" placeholder="oss-cn-shanghai.aliyuncs.com" autocomplete="off" />
                        </div>
                        <div class="field">
                          <label for="ossObjectKey">JSON 路径</label>
                          <input id="ossObjectKey" name="ossObjectKey" type="text" value="测试数据.json" placeholder="测试数据.json" autocomplete="off" />
                        </div>
                          <div class="field">
                            <label for="ossAccessKeyId">AccessKey ID</label>
                            <input id="ossAccessKeyId" name="ossAccessKeyId" type="text" placeholder="LTAI..." autocomplete="off" />
                          </div>
                          <div class="field">
                            <label for="ossAccessKeySecret">AccessKey Secret</label>
                            <div class="password-row">
                              <input id="ossAccessKeySecret" name="ossAccessKeySecret" type="password" placeholder="AccessKey Secret" autocomplete="off" />
                              <button class="password-toggle" id="ossSecretToggle" type="button" aria-label="显示或隐藏 OSS 密钥">
                                <i class="oss-secret-toggle-icon ti ti-eye" aria-hidden="true"></i>
                              </button>
                            </div>
                          </div>
                          <div class="field">
                            <label for="ossExcelBackupPrefix">Excel 备份路径 <span>可选</span></label>
                            <input id="ossExcelBackupPrefix" name="ossExcelBackupPrefix" type="text" placeholder="property-analysis/uploads/" autocomplete="off" />
                          </div>
                        </div>
                </article>

                <div class="action-bar config-actions-panel">
                  <div class="action-buttons">
                    <button class="save-btn" type="submit">
                      <i class="ti ti-device-floppy" aria-hidden="true"></i>
                      <span>保存配置</span>
                    </button>
                    <button class="ghost-btn outline-btn" type="button" id="testConfigBtn">
                      <i class="ti ti-refresh" aria-hidden="true"></i>
                      <span>检测配置</span>
                    </button>
                  </div>
                  <div class="config-feedback">
                    <span class="config-dirty" id="configDirty" role="status" hidden>有未保存的更改</span>
                    <div class="action-note" id="configStatus" role="status">正在加载配置…</div>
                  </div>
                </div>
              </form>
            </div>

            <input id="configFileInput" type="file" accept="application/json,.json" hidden />
            <div class="bottom-space"></div>
          </section>

          `;

const PROPERTY_ANALYSIS_MARKUP = `<section class="dashboard analysis-page page-section" data-page-section="property-analysis">
            <article class="analysis-filter-card">
              <div class="analysis-filter-top">
                <div class="analysis-search analysis-search-lg" role="search">
                  <i class="ti ti-search" aria-hidden="true"></i>
                  <input id="analysisSearchInput" type="search" placeholder="型号或批次" aria-label="搜索型号或批次" />
                  <span class="analysis-search-mode" id="analysisSearchMode">
                    <button class="analysis-search-mode-btn is-active" type="button" data-search-mode-toggle aria-pressed="false" aria-label="当前模糊查询，点击切换为精准查询" title="点击切换查询模式">模糊查询</button>
                  </span>
                  <div class="analysis-search-suggest" id="analysisSearchSuggest" hidden></div>
                </div>

                <div class="analysis-action-group">
                  <button class="analysis-action-menu-toggle" id="analysisMobileActionToggle" type="button" aria-expanded="false" aria-controls="analysisMobileActionMenu">
                    <i class="ti ti-adjustments-horizontal" aria-hidden="true"></i><span>操作</span>
                  </button>
                  <div class="analysis-action-menu" id="analysisMobileActionMenu" role="group" aria-label="物性分析操作">
                    <button class="analysis-toolbar-btn" id="analysisSelectAllBtn" type="button" title="全选当前筛选结果（含其他页）" disabled>
                      <i class="ti ti-square-check" aria-hidden="true"></i><span>全选</span>
                    </button>
                    <button class="analysis-toolbar-btn" id="analysisCompareBtn" type="button" title="选择至少两条记录进行对比" disabled>
                      <i class="ti ti-layout-columns" aria-hidden="true"></i><span>对比</span>
                    </button>
                    <button class="analysis-toolbar-btn analysis-toolbar-btn-primary" id="analysisImportExcelBtn" type="button" title="导入数据" hidden>
                      <i class="ti ti-file-spreadsheet" aria-hidden="true"></i><span>导入数据</span>
                    </button>
                    <button class="analysis-toolbar-btn" id="analysisExportJsonBtn" type="button" title="导出所有工作表的 JSON 数据" disabled>
                      <i class="ti ti-braces" aria-hidden="true"></i><span>导出数据</span>
                    </button>
                    <button class="analysis-toolbar-btn" id="analysisManageRangesBtn" type="button" title="检测范围" hidden>
                      <i class="ti ti-adjustments" aria-hidden="true"></i><span>检测范围</span>
                    </button>
                    <button class="analysis-toolbar-btn" id="analysisExportReportBtn" type="button" title="选择记录后导出检测报告" disabled>
                      <i class="ti ti-package-export" aria-hidden="true"></i><span>导出报告</span>
                    </button>
                  </div>
                </div>
              </div>

              <div class="analysis-filter-bottom">
                <div class="analysis-sheet-tabs" id="analysisSheetTabs" role="group" aria-label="材料分类"></div>
              </div>
              <input id="analysisExcelInput" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" hidden />
              <input id="analysisRangeWordInput" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple hidden />
            </article>

            <article class="panel analysis-panel" id="analysisPanel">
              <div class="analysis-panel-head">
                <div class="analysis-panel-title-row">
                  <div class="analysis-panel-title"><i class="ti ti-table" aria-hidden="true"></i>物性数据</div>
                  <div class="analysis-panel-count" id="analysisPanelCount" role="status"></div>
                  <button type="button" class="analysis-selection-meta" id="analysisSelectionMeta" hidden></button>
                  <button type="button" class="material-entry" id="analysisAiBtn" hidden title="分析已选记录，最多 50 条">
                    <i class="ti ti-brain" aria-hidden="true"></i>AI 分析
                  </button>
                </div>

                <div class="analysis-panel-controls">
                  <div class="analysis-import-status is-loading" id="analysisImportStatus" role="status">读取中</div>
                  <button class="analysis-sort-toggle" id="analysisSortToggle" type="button" aria-pressed="true" aria-label="当前反序，点击切换为正序" title="点击切换为正序" hidden>反序</button>

                </div>
              </div>

              <div class="analysis-table-wrap" id="analysisTableWrap"></div>

              <div class="analysis-panel-footer">
                <div class="analysis-pagination" id="analysisPagination" hidden>
                  <button class="analysis-page-btn" id="analysisPrevPageBtn" type="button" aria-label="上一页">
                    <i class="ti ti-chevron-left" aria-hidden="true"></i>
                  </button>
                  <div class="analysis-page-numbers" id="analysisPageNumbers"></div>
                  <button class="analysis-page-btn" id="analysisNextPageBtn" type="button" aria-label="下一页">
                    <i class="ti ti-chevron-right" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            </article>

            <div class="bottom-space"></div>
          </section>

          `;

const SPECTRUM_ANALYSIS_MARKUP = `<section class="dashboard spectrum-page page-section" data-page-section="spectrum-analysis">
            <article class="spectrum-toolbar">
              <div class="spectrum-toolbar-row">
                <div class="spectrum-toolbar-main">
                  <div class="spectrum-search" role="search">
                    <i class="ti ti-search" aria-hidden="true"></i>
                    <input id="spectrumSearchInput" type="search" placeholder="搜索图谱名称、编号、分类或标签" aria-label="搜索图谱名称、编号、分类或标签" />
                    <button
                      class="spectrum-search-mode-btn"
                      id="spectrumSearchModeBtn"
                      type="button"
                      data-spectrum-search-mode-toggle
                      aria-pressed="false"
                      aria-label="当前模糊查询，点击切换为精准查询"
                      title="点击切换模糊查询 / 精准查询（精准模式按完整型号或批次匹配）"
                    >模糊查询</button>
                    <span class="spectrum-search-divider" aria-hidden="true"></span>
                    <span class="spectrum-mode-switch" role="group" aria-label="图谱类型模式">
                      <button class="spectrum-mode-btn is-active" type="button" data-spectrum-mode="ALL">全部</button>
                      <button class="spectrum-mode-btn" type="button" data-spectrum-mode="DSC">DSC</button>
                      <button class="spectrum-mode-btn" type="button" data-spectrum-mode="TGA">TGA</button>
                    </span>
                  </div>
                </div>

                <div class="spectrum-toolbar-actions">
                  <button class="analysis-toolbar-btn analysis-toolbar-btn-primary" id="spectrumUploadBtn" type="button">
                    <i class="ti ti-upload" aria-hidden="true"></i>
                    <span>上传图谱</span>
                  </button>
                  <button class="analysis-toolbar-btn" id="spectrumImportBtn" type="button">
                    <i class="ti ti-package-import" aria-hidden="true"></i>
                    <span>导入包</span>
                  </button>
                  <button class="analysis-toolbar-btn" id="spectrumExportBtn" type="button">
                    <i class="ti ti-package-export" aria-hidden="true"></i>
                    <span>导出包</span>
                  </button>
                  <button class="analysis-toolbar-btn" id="spectrumPrintBtn" type="button" disabled>
                    <i class="ti ti-printer" aria-hidden="true"></i>
                    <span>打印列表</span>
                  </button>
                </div>
              </div>

              <div class="spectrum-toolbar-tags" aria-label="标签筛选">
                <span class="spectrum-toolbar-label">标签</span>
                <div class="spectrum-tag-cloud" id="spectrumTagFilters"></div>
              </div>
              <input id="spectrumUploadInput" type="file" accept="image/*" multiple hidden />
              <input id="spectrumImportInput" type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden />
            </article>

            <div class="spectrum-workbench">
              <aside class="spectrum-filter-panel" aria-label="图谱筛选">
                <div class="spectrum-filter-head">
                  <label class="spectrum-category-search" aria-label="搜索分类">
                    <i class="ti ti-search" aria-hidden="true"></i>
                    <input id="spectrumCategorySearchInput" type="search" placeholder="搜索分类" />
                  </label>
                </div>
                <div class="spectrum-filter-block">
                  <div class="spectrum-filter-list" id="spectrumCategoryFilters"></div>
                </div>
                <div class="spectrum-selected-block">
                  <div class="spectrum-selected-head">
                    <div class="spectrum-filter-label" hidden></div>
                    <div class="spectrum-selected-actions">
                      <button class="spectrum-action-btn" id="spectrumPreviewSelectedBtn" type="button" aria-label="放大预览已选图谱" disabled>放大</button>
                      <button class="spectrum-action-btn" id="spectrumClearSelectedBtn" type="button">清空</button>
                      <button class="spectrum-action-btn spectrum-action-danger" id="spectrumDeleteSelectedBtn" type="button">删除</button>
                    </div>
                  </div>
                  <div class="spectrum-selected-list" id="spectrumSelectedList"></div>
                </div>
              </aside>

              <section class="spectrum-gallery-panel">
                <div class="spectrum-gallery-head">
                  <div class="spectrum-gallery-title-row">
                    <strong class="spectrum-gallery-name"><i class="ti ti-chart-line" aria-hidden="true"></i>图谱库</strong>
                    <div class="spectrum-muted" id="spectrumGalleryCount" role="status">共 0 张，已选 0 张</div>
                  </div>
                  <div class="spectrum-gallery-controls">
                    <div class="spectrum-report-actions" role="group" aria-label="AI 图谱分析">
                      <button class="material-entry" id="spectrumAiBtn" type="button" hidden title="将所选原图发送给当前识图模型，分析组分和含量并生成 PDF，最多 3 张">
                        <i class="ti ti-brain" aria-hidden="true"></i>AI 成分报告
                      </button>
                      <button class="material-entry" id="spectrumAiEditBtn" type="button" hidden title="先设置样品关系、补充测试条件或编辑分析要求" aria-label="编辑图谱分析要求">
                        <i class="ti ti-pencil" aria-hidden="true"></i>
                      </button>
                    </div>
                    <button class="spectrum-gallery-zoom-btn" id="spectrumGalleryZoomBtn" type="button" aria-label="放大预览已选图谱" disabled><span>放大</span></button>
                    <button class="spectrum-detail-toggle" id="spectrumToggleDetailBtn" type="button" aria-expanded="true">
                      <span>收起详情</span>
                    </button>
                  </div>
                </div>
                <div class="spectrum-gallery" id="spectrumGallery"></div>
              </section>

              <aside class="spectrum-detail-panel" id="spectrumDetailPanel" aria-label="图谱详情"></aside>
            </div>

            <div class="bottom-space"></div>
          </section>

          `;

const AI_ANALYSIS_MARKUP = `<section class="dashboard ai-analysis-page page-section" data-page-section="ai-analysis">
            <div class="ai-analysis-shell" id="aiAnalysisShell">
              <header class="ai-analysis-toolbar">
                <div class="ai-analysis-identity">
                  <span class="ai-analysis-brand"><i class="ti ti-brain" aria-hidden="true"></i></span>
                  <h2 id="aiAnalysisTitle">Gjun AI</h2>
                </div>
                <div class="ai-analysis-toolbar-actions">
                  <button id="aiAnalysisLatest" type="button" class="ai-analysis-latest" aria-controls="aiAnalysisThread" hidden>↓ 回到最新</button>
                  <button class="ai-analysis-action" id="aiAnalysisHistoryBtn" type="button" aria-label="查看历史分析" aria-haspopup="dialog" aria-controls="aiAnalysisHistory" aria-expanded="false">
                    <i class="ti ti-history" aria-hidden="true"></i><span>历史</span>
                  </button>
                  <button class="ai-analysis-action ai-analysis-new" id="aiAnalysisNewBtn" type="button" aria-label="新建分析">
                    <i class="ti ti-plus" aria-hidden="true"></i><span>新建</span>
                  </button>
                </div>
              </header>
              <section class="ai-analysis-main" aria-label="分析对话">
                <div class="ai-analysis-stage">
                  <div class="ai-analysis-empty" id="aiAnalysisEmpty">
                    <div class="ai-analysis-welcome">
                      <svg class="ai-analysis-wave" viewBox="0 0 320 62" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round">
                        <path d="M1 34h318" stroke-dasharray="1 6" opacity=".32"/>
                        <path d="M18 34c38 0 42-15 57-15s25 28 37 28 14-30 33-30 26 40 40 40 22-36 39-36 27 13 42 13h37" opacity=".32" stroke-width="1.5"/>
                        <path d="M33 34c36 0 40 10 55 10s24-17 38-17 30 22 44 22 27-37 41-37 22 22 47 22h29" opacity=".55" stroke-width="1.5"/>
                        <path d="M51 34c18 0 32 3 44-6s15-17 26-17 21 41 35 41 26-29 41-29 21 20 36 20 22-9 39-9" stroke-width="2"/>
                        <circle cx="121" cy="11" r="3" fill="var(--surface)" stroke-width="2"/>
                        <circle cx="233" cy="43" r="3" fill="var(--surface)" stroke-width="2"/>
                        <path d="M164 3c2 10 4 12 14 14-10 2-12 4-14 14-2-10-4-12-14-14 10-2 12-4 14-14Z" fill="currentColor"/>
                      </svg>
                      <h2>塑料材料技术顾问</h2>
                      <p class="ai-analysis-intro">选一个场景补充工况，或直接上传测试资料提问。</p>
                      <div class="material-guide-tabs" role="group" aria-label="选择提问场景">
                        <button type="button" data-guide-section="0" aria-pressed="true">材料与工艺</button>
                        <button type="button" data-guide-section="1" aria-pressed="false">测试与质量</button>
                        <button type="button" data-guide-section="2" aria-pressed="false">平台查询</button>
                      </div>
                      <div class="ai-analysis-samples" id="aiAnalysisSamples" aria-label="提问模板"></div>
                    </div>
                    <section class="material-source" id="aiMaterialSource" aria-label="所选分析资料" hidden></section>
                  </div>
                  <div class="ai-analysis-thread" id="aiAnalysisThread" role="log" aria-label="分析消息" aria-live="polite"></div>
                </div>
                <div class="ai-analysis-compose-area">
                  <button type="button" class="material-pending" id="aiPendingSource" hidden></button>
                  <form class="ai-analysis-composer" id="aiAnalysisForm">
                    <div class="material-source-strip" id="aiSourceStrip" hidden></div>
                    <div class="ai-analysis-attachment-strip" id="aiAnalysisAttachments" aria-live="polite" hidden></div>
                    <textarea class="ai-analysis-input" id="aiAnalysisInput" rows="1" placeholder="描述材料、用途或检测异常…" aria-label="输入分析问题" aria-describedby="aiAnalysisInputHint" enterkeyhint="send"></textarea>
                    <span class="ai-sr-only" id="aiAnalysisInputHint">支持添加图片或文件。Enter 发送，Shift+Enter 换行。</span>
                    <p class="ai-analysis-model-warning" id="aiAnalysisModelWarning" role="status" hidden>当前模型不支持图片，请切换模型或移除图片。</p>
                    <div class="ai-analysis-composer-actions">
                      <input type="file" id="aiAnalysisFileInput" multiple hidden accept="image/*,.csv,.tsv,.txt,.json,.md,.log,.xml,.xlsx,.xls,.pdf,.docx" />
                      <button class="ai-analysis-attach" id="aiAnalysisAttachBtn" type="button" aria-label="添加图片或文件" title="添加图片或文件">
                        <i class="ti ti-plus-plain" aria-hidden="true"></i>
                      </button>
                      <span class="ai-analysis-context" aria-label="按需查询平台数据和联网搜索">
                        <span class="ai-analysis-capability is-passive" title="根据问题自动查询平台物性、图谱、报告与办事记录"><i class="ti ti-database-edit" aria-hidden="true"></i>平台数据</span>
                        <button class="ai-analysis-capability is-toggle is-active" id="aiAnalysisWebSearchToggle" type="button" aria-pressed="true" title="已开启联网搜索，点击可切换"><i class="ti ti-world" aria-hidden="true"></i><span>联网搜索</span></button>
                      </span>
                      <span class="ai-analysis-keyboard-hint" aria-hidden="true">Enter 发送 · Shift+Enter 换行</span>
                      <span class="ai-analysis-vision-badge" id="aiAnalysisVisionBadge" hidden></span>
                      <span class="ai-analysis-model-picker">
                        <select class="ai-analysis-model js-no-custom-select" id="aiAnalysisModel" aria-label="选择 AI 模型" aria-describedby="aiAnalysisModelWarning" disabled>
                          <option value="">默认模型</option>
                        </select>
                      </span>
                      <button class="ai-analysis-stop" id="aiAnalysisStopBtn" type="button" aria-label="停止分析" hidden>
                        <i class="ti ti-player-stop-filled" aria-hidden="true"></i><span>停止</span>
                      </button>
                      <button class="ai-analysis-send" id="aiAnalysisSendBtn" type="submit" aria-label="发送问题" title="发送问题">
                        <i class="ti ti-arrow-up" aria-hidden="true"></i>
                      </button>
                    </div>
                  </form>
                </div>
              </section>
              <dialog class="material-guide-dialog" id="aiGuideDialog" aria-labelledby="aiGuideTitle"></dialog>
              <dialog class="ai-analysis-history" id="aiAnalysisHistory" aria-labelledby="aiAnalysisHistoryTitle">
                <header class="ai-analysis-history-head"><h2 id="aiAnalysisHistoryTitle">历史分析</h2><button class="ai-analysis-action" id="aiAnalysisHistoryClose" type="button" aria-label="关闭历史分析"><i class="ti ti-x" aria-hidden="true"></i></button></header>
                <div class="ai-analysis-history-search">
                  <i class="ti ti-search" aria-hidden="true"></i>
                  <input type="search" id="aiAnalysisHistorySearch" placeholder="搜索标题、对话或附件名…" aria-label="搜索历史分析" />
                </div>
                <div class="ai-analysis-sessions" id="aiAnalysisSessions" aria-label="历史分析会话"></div>
              </dialog>
            </div>
          </section>

          `;

const THEME_SETTINGS_MARKUP = `<section class="dashboard theme-settings-page page-section" data-page-section="theme-settings">
            <div class="theme-settings-shell">
              <header class="appearance-toolbar">
                <div class="appearance-filters" id="appearanceFilters" role="group" aria-label="筛选外观选项">
                  <button type="button" data-appearance="all" aria-pressed="true">全部</button>
                  <button type="button" data-appearance="light" aria-pressed="false"><i class="ti ti-sun" aria-hidden="true"></i>浅色</button>
                  <button type="button" data-appearance="dark" aria-pressed="false"><i class="ti ti-moon-stars" aria-hidden="true"></i>深色</button>
                  <button type="button" data-appearance="font" aria-pressed="false">字体</button>
                </div>
                <span class="appearance-current" id="appearanceCurrent" role="status"></span>
                <button class="theme-reset-btn" id="themeResetBtn" type="button" aria-label="恢复默认配色和字体" title="恢复默认配色和字体">
                  <i class="ti ti-refresh" aria-hidden="true"></i>
                  <span>恢复默认</span>
                </button>
              </header>
              <section class="theme-settings-panel" aria-labelledby="themeSettingsTitle">
                <div class="theme-settings-panel-head">
                  <h2 id="themeSettingsTitle">全局配色</h2>
                  <p class="theme-settings-caption">选择后立即应用到工作台</p>
                </div>
                <div class="theme-grid" id="themePresetGrid" aria-label="主题色列表"></div>
              </section>
              <section class="font-settings-panel" aria-labelledby="fontSettingsTitle">
                <div class="font-settings-head">
                  <h2 id="fontSettingsTitle">字体样式</h2>
                  <p>未安装的字体将使用系统备用字体</p>
                </div>
                <div class="font-preset-grid" id="fontPresetGrid" aria-label="全局字体列表"></div>
              </section>
            </div>
          </section>

          `;

const BUSINESS_PAGE_MARKUP = "<section class=\"dashboard business-page page-section\" data-page-section=\"placeholder\">\r\n            <div class=\"business-page-shell\" id=\"businessPageContent\"></div>\r\n          </section>\r\n    ";

const AFTER_CONTENT = "    </div>\r\n      </main>\r\n\r\n      ";

const APP_CLOSE_MARKUP = "    </div>\r\n  </div>";

export const legacyMarkup = [
  APP_OPEN_MARKUP,
  workspaceSidebarMarkup,
  AFTER_SIDEBAR,
  workspaceTopbarMarkup,
  AFTER_TOPBAR,
  AI_CONFIG_MARKUP,
  AI_ANALYSIS_MARKUP,
  PROPERTY_ANALYSIS_MARKUP,
  SPECTRUM_ANALYSIS_MARKUP,
  THEME_SETTINGS_MARKUP,
  BUSINESS_PAGE_MARKUP,
  AFTER_CONTENT,
  APP_CLOSE_MARKUP,
].join("");
