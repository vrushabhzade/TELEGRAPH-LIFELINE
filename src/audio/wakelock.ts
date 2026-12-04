/** Screen Wake Lock while listening, where supported. Re-acquired when the page becomes visible again. */

let sentinel: WakeLockSentinel | null = null;
let wanted = false;

async function acquire(): Promise<void> {
  if (!wanted || sentinel || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => {
      sentinel = null;
    });
  } catch {
    // Not allowed (battery saver, unsupported): listening still works while the screen is on.
  }
}

document.addEventListener('visibilitychange', () => {
  void acquire();
});

export function holdWakeLock(): void {
  wanted = true;
  void acquire();
}

export function releaseWakeLock(): void {
  wanted = false;
  const s = sentinel;
  sentinel = null;
  void s?.release().catch(() => {});
}
