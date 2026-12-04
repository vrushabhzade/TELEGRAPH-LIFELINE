/**
 * One shared AudioContext for playback and capture.
 *
 * Browsers only allow audio to start from a user gesture, so getAudioContext()
 * and resumeAudio() must be called synchronously at the start of a click handler.
 */

export class AudioBlockedError extends Error {
  constructor() {
    super('Audio is blocked. Tap Send again.');
    this.name = 'AudioBlockedError';
  }
}

let ctx: AudioContext | null = null;

function isRunning(c: AudioContext): boolean {
  return c.state === 'running';
}

export function getAudioContext(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

/** Resume the context. Call inside a user gesture. Rejects with AudioBlockedError if it will not run. */
export async function resumeAudio(timeoutMs = 2000): Promise<AudioContext> {
  const c = getAudioContext();
  if (c.state === 'running') return c;
  const resumed = c.resume().then(() => true, () => false);
  const timeout = new Promise<boolean>((r) => setTimeout(() => r(false), timeoutMs));
  await Promise.race([resumed, timeout]);
  // State changes asynchronously; re-read it through a function so TypeScript's earlier narrowing does not apply.
  if (!isRunning(c)) throw new AudioBlockedError();
  return c;
}

/**
 * Set the Audio Session type where supported (Safari). "playback" lets audio
 * play when the iPhone silent switch is on.
 */
export function setAudioSessionType(type: AudioSession['type']): void {
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch {
    // Not supported or not allowed: keep the browser default.
  }
}
