/**
 * Microphone capture. Browser voice processing (echo cancellation, noise
 * suppression, automatic gain) distorts tones, so all three are turned off,
 * and the actual settings are checked because some browsers ignore the request.
 */
import workletUrl from './capture.worklet.ts?worker&url';

export const MIC_CONSTRAINTS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 1,
} as const satisfies MediaTrackConstraints;

export type MicErrorKind = 'insecure' | 'unsupported' | 'denied' | 'notfound' | 'busy' | 'other';

export const MIC_ERROR_TEXT: Record<MicErrorKind, string> = {
  insecure: 'Microphone needs HTTPS or localhost. Open the app from a secure address.',
  unsupported: 'This browser cannot capture audio.',
  denied: "Microphone blocked. Allow it in your browser's site settings, then tap Start listening.",
  notfound: 'No microphone found.',
  busy: 'The microphone is in use by another app.',
  other: 'Could not start the microphone.',
};

export class MicError extends Error {
  constructor(public readonly kind: MicErrorKind, cause?: unknown) {
    super(MIC_ERROR_TEXT[kind]);
    this.name = 'MicError';
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

export interface MicSession {
  readonly sampleRate: number;
  /** Processing settings the browser reports as still enabled. Empty when all are off. */
  readonly processingLeftOn: string[];
  stop(): void;
}

const workletLoaded = new WeakMap<AudioContext, Promise<void>>();

function loadWorklet(ctx: AudioContext): Promise<void> {
  let p = workletLoaded.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule(workletUrl);
    workletLoaded.set(ctx, p);
    p.catch(() => workletLoaded.delete(ctx));
  }
  return p;
}

function classify(err: unknown): MicErrorKind {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'notfound';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'other';
}

export async function startMic(ctx: AudioContext, onSamples: (chunk: Float32Array) => void): Promise<MicSession> {
  if (!window.isSecureContext) throw new MicError('insecure');
  if (!navigator.mediaDevices?.getUserMedia || !ctx.audioWorklet) throw new MicError('unsupported');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...MIC_CONSTRAINTS }, video: false });
  } catch (err) {
    throw new MicError(classify(err), err);
  }

  const track = stream.getAudioTracks()[0];
  const settings = track?.getSettings() ?? {};
  const processingLeftOn = (['echoCancellation', 'noiseSuppression', 'autoGainControl'] as const).filter(
    (k) => settings[k] === true,
  );

  try {
    await loadWorklet(ctx);
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    throw new MicError('other', err);
  }

  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'tl-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
  // Connect through a muted gain so every browser keeps pulling audio through the worklet.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.port.onmessage = (e: MessageEvent<Float32Array>) => onSamples(e.data);
  source.connect(node);
  node.connect(mute);
  mute.connect(ctx.destination);

  let stopped = false;
  return {
    sampleRate: ctx.sampleRate,
    processingLeftOn,
    stop() {
      if (stopped) return;
      stopped = true;
      node.port.onmessage = null;
      try {
        source.disconnect();
        node.disconnect();
        mute.disconnect();
      } catch {
        // already disconnected
      }
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
