import { describe, expect, it } from 'vitest';
import { createStore } from '../src/core/storage.ts';

class ControlledStorage implements Storage {
  private readonly data = new Map<string, string>();
  failReads = false;
  failWrites = false;

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    if (this.failWrites) throw new DOMException('blocked', 'QuotaExceededError');
    this.data.clear();
  }

  getItem(key: string): string | null {
    if (this.failReads) throw new DOMException('blocked', 'SecurityError');
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    if (this.failWrites) throw new DOMException('blocked', 'QuotaExceededError');
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new DOMException('blocked', 'QuotaExceededError');
    this.data.set(key, value);
  }
}

describe('browser storage fallback', () => {
  it('prefers the in-memory value after a browser write fails', () => {
    const browser = new ControlledStorage();
    browser.setItem('alert', 'old');
    const store = createStore(browser);

    browser.failWrites = true;
    store.set('alert', 'new');

    expect(store.persistent).toBe(false);
    expect(store.get('alert')).toBe('new');
    store.remove('alert');
    expect(store.get('alert')).toBeNull();
  });

  it('switches to memory when browser reads become unavailable', () => {
    const browser = new ControlledStorage();
    const store = createStore(browser);
    store.set('before', 'saved');
    browser.failReads = true;

    expect(store.get('before')).toBe('saved');
    expect(store.persistent).toBe(false);
    store.set('after', 'memory');
    expect(store.get('after')).toBe('memory');
  });
});
