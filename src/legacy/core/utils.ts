import { ensureLegacyApp } from './app-context';
import { setCloudBackedLocalStorageItem } from '../../services/cloud-sync';
import { escapeHtml } from '../../utils/html';
import { parseJsonOr } from '../../utils/json';

(function () {
  'use strict';

  const App = ensureLegacyApp();
  const { constants } = App;
  if (!constants) {
    throw new Error('GJHApp constants must be initialized before utils.');
  }

  const utils = {
    normalizeBaseUrl(value) {
      return (value || constants.DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    },
    escapeHtml,
    maskKey(key) {
      const value = String(key || '').trim();
      if (!value) return '未填写';
      if (value.length <= 8) return `${value.slice(0, 2)}***`;
      return `${value.slice(0, 4)}…${value.slice(-4)}`;
    },
    readJson(key, fallback) {
      return parseJsonOr(localStorage.getItem(key), fallback);
    },
    writeJson(key, value) {
      try {
        setCloudBackedLocalStorageItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    downloadUtf8Json(filename, data) {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
    async copyText(text) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      return false;
    },
  };

  App.utils = utils;
})();
