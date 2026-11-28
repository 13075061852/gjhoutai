import { ensureLegacyApp } from './app-context';

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
const qs = <T extends Element = Element>(selector: string): T | null => document.querySelector<T>(selector);
const qsa = <T extends Element = Element>(selector: string): NodeListOf<T> => document.querySelectorAll<T>(selector);

export function refreshLegacyDomRefs(): LegacyRefs {
  const App = ensureLegacyApp();
  const refs = (App.refs || {}) as LegacyRefs;
  const nextRefs: LegacyRefs = {
    shell: byId('shell'),
    mobileMenuBtn: byId('mobileMenuBtn'),
    sidebarToggle: byId('sidebarToggle'),
    topVisitedPages: byId('topVisitedPages'),
    sidebarSearch: qs('.sidebar-search'),
    sidebarSearchInput: qs('.sidebar-search input'),
    navPageButtons: qsa<HTMLElement>('[data-page]'),
    groupToggles: qsa<HTMLElement>('[data-toggle="group"]'),
    inspectionReportsPageSection: qs('[data-page-section="inspection-reports"]'),
    placeholderPageSection: qs('[data-page-section="placeholder"]'),
    businessPageContent: byId('businessPageContent'),
    analysisSearchInput: byId('analysisSearchInput'),
    analysisSheetTabs: byId('analysisSheetTabs'),
    analysisTableWrap: byId('analysisTableWrap'),
    analysisPagination: byId('analysisPagination'),
    analysisPrevPageBtn: byId('analysisPrevPageBtn'),
    analysisNextPageBtn: byId('analysisNextPageBtn'),
    analysisImportExcelBtn: byId('analysisImportExcelBtn'),
    analysisExportJsonBtn: byId('analysisExportJsonBtn'),
    analysisExcelInput: byId('analysisExcelInput'),
    analysisImportStatus: byId('analysisImportStatus'),
    aiConfigForm: byId('aiConfigForm'),
    configStatus: byId('configStatus'),
    configFileInput: byId('configFileInput'),
    aiProviderOpenRouter: byId('aiProviderOpenRouter'),
    aiProviderLmStudio: byId('aiProviderLmStudio'),
    apiKeyLabelText: byId('apiKeyLabelText'),
    apiKeyNoteText: byId('apiKeyNoteText'),
    aiProviderHelp: byId('aiProviderHelp'),
    apiKeyField: byId('apiKeyField'),
    apiKeyToggle: byId('apiKeyToggle'),
    openrouterApiKey: byId('openrouterApiKey'),
    openrouterBaseUrl: byId('openrouterBaseUrl'),
    appTitle: byId('appTitle'),
    httpReferer: byId('httpReferer'),
    modelDropdown: byId('modelDropdown'),
    modelSelectTrigger: byId('modelSelectTrigger'),
    modelSelectTriggerLabel: byId('modelSelectTriggerLabel'),
    modelSelectPanel: byId('modelSelectPanel'),
    modelSelect: byId('modelSelect'),
    systemPrompt: byId('systemPrompt'),
    temperature: byId('temperature'),
    temperatureValue: byId('temperatureValue'),
    maxTokens: byId('maxTokens'),
    streamEnabled: byId('streamEnabled'),
    jsonMode: byId('jsonMode'),
    logEnabled: byId('logEnabled'),
    ossBucket: byId('ossBucket'),
    ossEndpoint: byId('ossEndpoint'),
    ossObjectKey: byId('ossObjectKey'),
    ossAccessKeyId: byId('ossAccessKeyId'),
    ossAccessKeySecret: byId('ossAccessKeySecret'),
    ossSecretToggle: byId('ossSecretToggle'),
    ossExcelBackupPrefix: byId('ossExcelBackupPrefix'),
    previewModel: byId('previewModel'),
    previewBaseUrl: byId('previewBaseUrl'),
    previewAppTitle: byId('previewAppTitle'),
    previewKey: byId('previewKey'),
    previewFlags: byId('previewFlags'),
    previewPrompt: byId('previewPrompt'),
    previewStatusText: byId('previewStatusText'),
    loadModelsBtn: byId('loadModelsBtn'),
    importConfigBtn: byId('importConfigBtn'),
    exportConfigBtn: byId('exportConfigBtn'),
    testConfigBtn: byId('testConfigBtn'),
    clearConfigBtn: byId('clearConfigBtn'),
    copyConfigBtn: byId('copyConfigBtn'),
    syncPreviewBtn: byId('syncPreviewBtn'),
    resetPreviewBtn: byId('resetPreviewBtn'),
    refreshPreviewBtn: byId('refreshPreviewBtn'),
    copyEndpointBtn: byId('copyEndpointBtn'),
    aiConfigNav: byId('aiConfigNav'),
  };

  Object.assign(refs, nextRefs);
  App.refs = refs;
  return refs;
}

refreshLegacyDomRefs();
