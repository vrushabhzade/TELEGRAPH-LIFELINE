import { DEFAULT_SPEED, SPEED_IDS, type SpeedId } from '../core/generated/protocol.ts';
import type { KeyValueStore } from '../core/storage.ts';

export const SPEED_KEY = 'tl.speed.v1';

export class Settings {
  constructor(private readonly store: KeyValueStore) {}

  get speed(): SpeedId {
    const v = this.store.get(SPEED_KEY);
    return SPEED_IDS.includes(v as SpeedId) ? (v as SpeedId) : DEFAULT_SPEED;
  }

  set speed(v: SpeedId) {
    this.store.set(SPEED_KEY, v);
  }
}
