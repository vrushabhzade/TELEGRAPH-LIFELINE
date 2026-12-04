// Browser APIs not yet in the TypeScript DOM library.

/** Audio Session API (Safari 16.4+). https://w3c.github.io/audio-session/ */
interface AudioSession {
  type: 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';
}

interface Navigator {
  readonly audioSession?: AudioSession;
}
