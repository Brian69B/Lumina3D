const DEV_MODE_STORAGE_KEY = 'luminastreet-dev-mode';
const DEV_MODE_EVENT = 'luminastreet:devmode';

export interface LuminaGlobalApi {
  enableDev: () => boolean;
  disableDev: () => boolean;
  readonly devEnabled: boolean;
}

declare global {
  interface Window {
    Lumina?: LuminaGlobalApi;
  }
}

export function isLuminaDevEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DEV_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setLuminaDevEnabled(enabled: boolean): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (enabled) {
      window.localStorage.setItem(DEV_MODE_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(DEV_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  window.dispatchEvent(
    new CustomEvent<boolean>(DEV_MODE_EVENT, { detail: enabled }),
  );
  if (enabled) {
    console.info('[Lumina] Dev mode enabled — Light Sensor is now available in Builder.');
  } else {
    console.info('[Lumina] Dev mode disabled.');
  }
  return enabled;
}

export function installLuminaGlobal(): void {
  if (typeof window === 'undefined') return;
  if (window.Lumina) return;
  window.Lumina = {
    enableDev: () => setLuminaDevEnabled(true),
    disableDev: () => setLuminaDevEnabled(false),
    get devEnabled() {
      return isLuminaDevEnabled();
    },
  };
}

export function subscribeLuminaDevMode(
  callback: (enabled: boolean) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleCustom = (event: Event) => {
    const custom = event as CustomEvent<boolean>;
    callback(Boolean(custom.detail));
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === DEV_MODE_STORAGE_KEY) {
      callback(event.newValue === 'true');
    }
  };
  window.addEventListener(DEV_MODE_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(DEV_MODE_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
