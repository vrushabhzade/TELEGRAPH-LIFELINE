import { describe, expect, it } from 'vitest';
import { MIC_CONSTRAINTS, MIC_ERROR_TEXT } from '../src/audio/mic.ts';

describe('microphone safety settings', () => {
  it('explicitly disables all browser voice processing and requests mono', () => {
    expect(MIC_CONSTRAINTS).toEqual({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    });
  });

  it('gives actionable permission and secure-context errors', () => {
    expect(MIC_ERROR_TEXT.denied).toContain("browser's site settings");
    expect(MIC_ERROR_TEXT.insecure).toContain('HTTPS or localhost');
  });
});
