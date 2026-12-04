/**
 * Service worker registration. Shows "Ready offline" once everything is
 * precached, and offers a reload when an update is waiting, but never while
 * the radio is busy (sending or listening).
 */
import { registerSW } from 'virtual:pwa-register';

export interface PwaHooks {
  onOfflineReady(): void;
  onUpdateAvailable(apply: () => void): void;
}

export function setupPwa(hooks: PwaHooks): void {
  if (!('serviceWorker' in navigator)) return;
  if (navigator.serviceWorker.controller) hooks.onOfflineReady();
  const update = registerSW({
    immediate: true,
    onOfflineReady: () => hooks.onOfflineReady(),
    onNeedRefresh: () => hooks.onUpdateAvailable(() => void update(true)),
    onRegisteredSW: (_url, reg) => {
      if (reg?.active && navigator.serviceWorker.controller) hooks.onOfflineReady();
    },
  });
}
