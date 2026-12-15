import './core/app-namespace';
import '../styles/pages/theme-overrides.css';
import { getLegacyApp } from './core/app-context';
import { resetLegacyPageFeatures } from './bootstrap/feature-loader';
import { refreshLegacyDomRefs } from './core/dom-refs';
import { installCurrentPagePermissions } from '../services/page-permissions';
import './core/app-constants';
import './core/utils';
import './bootstrap/app-state';
import './core/animation-manager';
import './components/custom-select';
import './components/search-box';
import './components/confirm-dialog';
import './components/system-notify';

let booted = false;
let bootPromise: Promise<(() => void) | undefined> | null = null;
let bootVersion = 0;

async function loadCoreLegacyFeatures(): Promise<void> {
  await import('./shell/navigation');
}

export async function bootLegacyApp(): Promise<(() => void) | undefined> {
  if (booted) return undefined;
  if (bootPromise) return bootPromise;
  const version = ++bootVersion;

  bootPromise = (async () => {
    refreshLegacyDomRefs();
    installCurrentPagePermissions();
    await loadCoreLegacyFeatures();
    if (version !== bootVersion) return undefined;
    const App = getLegacyApp();
    // Navigation owns the page and permission state. Surface boot failures
    // through App's retry screen instead of revealing an uninitialised shell.
    if (typeof App?.navigation?.init !== 'function') throw new Error('navigation_unavailable');
    await App.navigation.init();
    if (version === bootVersion) booted = true;
    return undefined;
  })();

  return bootPromise;
}

export function teardownLegacyApp(): void {
  bootVersion += 1;
  booted = false;
  bootPromise = null;
  resetLegacyPageFeatures();
  const App = getLegacyApp();
  const modules: Array<LegacyLifecycleModule | LegacyAnimationApi | undefined> = [
    App?.aiAnalysis,
    App?.config,
    App?.themeSettings,
    App?.inspectionReports,
    App?.spectrumAnalysis,
    App?.propertyAnalysis,
    App?.officeRecords,
    App?.navigation,
    App?.animations,
  ];
  modules.forEach((module) => {
    try {
      module?.cleanup?.();
    } catch (error) {
      console.warn('[legacy] Failed to cleanup module.', error);
    }
  });
}
