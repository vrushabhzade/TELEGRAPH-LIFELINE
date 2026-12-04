import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../mcp/server.ts';

let client: Client;

beforeAll(async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(a);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
});

afterAll(async () => {
  await client.close();
});

type ToolText = { content: { type: string; text: string }[]; isError?: boolean };

async function call(args: Record<string, unknown>): Promise<ToolText> {
  return (await client.callTool({ name: 'simulate_channel', arguments: args })) as ToolText;
}

function json(r: ToolText) {
  return JSON.parse(r.content[0]!.text);
}

describe('MCP simulate_channel', () => {
  it('is listed with the required inputs', async () => {
    const { tools } = await client.listTools();
    const t = tools.find((x) => x.name === 'simulate_channel');
    expect(t).toBeDefined();
    expect(t!.inputSchema.required).toEqual(expect.arrayContaining(['payload', 'noise_level', 'distortion']));
  });

  it('decodes structured fields at noise_level 0.1', async () => {
    const r = await call({
      payload: { alert_type: 'NEED_MEDICAL', headcount: 3, location: { place: 2 }, message_id: 90 },
      noise_level: 0.1,
      distortion: 0,
    });
    expect(r.isError).toBeFalsy();
    const out = json(r);
    expect(out.success).toBe(true);
    expect(out.crc_valid).toBe(true);
    expect(out.bit_error_rate).toBe(0);
    expect(out.bits_compared).toBe(96);
    expect(out.snr_db).toBe(20);
    expect(out.decoded).toEqual({
      alert_type: 'NEED_MEDICAL',
      headcount: 3,
      location: { place: 2, list: 1, name: 'Shelter A' },
      message_id: 90,
      hop_count: 0,
    });
  });

  it('accepts a hex header and coordinates, with drift and distortion', async () => {
    const out = json(await call({ payload: '0180A7FB3478C301', noise_level: 0.3, distortion: 0.5, speed: 'slower', drift_ppm: 2000 }));
    expect(out.success).toBe(true);
    expect(out.decoded.location).toEqual({ lat: 12.35, lon: -45.68 });
    const coords = json(await call({ payload: { alert_type: 'SAFE', headcount: 0, location: { lat: 12.3456, lon: -45.6789 } }, noise_level: 0, distortion: 0 }));
    expect(coords.success).toBe(true);
    expect(coords.snr_db).toBeNull();
  });

  it('returns identical results for the same seed', async () => {
    const args = { payload: { alert_type: 'TRAPPED', headcount: 5, location: 'none' }, noise_level: 10, distortion: 0.2, seed: 9 };
    expect(json(await call(args))).toEqual(json(await call(args)));
  });

  it('reports failure (not an error) when the signal is buried', async () => {
    const out = json(await call({ payload: { alert_type: 'SAFE', headcount: 1, location: 'none' }, noise_level: 40, distortion: 0 }));
    expect(out.success).toBe(false);
    expect(out.bit_error_rate).toBeGreaterThan(0.1);
  });

  it('returns errors naming the input and allowed range', async () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ payload: '0143', noise_level: 0, distortion: 0 }, /16 hex characters/],
      [{ payload: { alert_type: 'SAFE', headcount: 40, location: 'none' }, noise_level: 0, distortion: 0 }, /headcount must be 0-31/],
      [{ payload: { alert_type: 'SAFE', headcount: 0, location: 'none' }, noise_level: -1, distortion: 0 }, /noise_level must be between 0 and 100/],
      [{ payload: { alert_type: 'SAFE', headcount: 0, location: 'none' }, noise_level: 0, distortion: 2 }, /distortion must be between 0 and 1/],
      [{ payload: { alert_type: 'SAFE', headcount: 0, location: 'none' }, noise_level: 0, distortion: 0, sample_rate: 22050 }, /sample_rate must be 44100 or 48000/],
    ];
    for (const [args, re] of cases) {
      const r = await call(args);
      expect(r.isError, JSON.stringify(args)).toBe(true);
      expect(r.content[0]!.text).toMatch(re);
    }
  });
});
