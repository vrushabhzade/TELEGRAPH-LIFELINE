// Browser APIs not yet in the TypeScript DOM library.

/** Injected by vite.config.ts from package.json. */
declare const __APP_VERSION__: string;

/** Audio Session API (Safari 16.4+). https://w3c.github.io/audio-session/ */
interface AudioSession {
  type: 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';
}

interface Navigator {
  readonly audioSession?: AudioSession;
}
