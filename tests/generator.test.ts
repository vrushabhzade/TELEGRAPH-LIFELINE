import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_BEGIN,
  BLOCK_END,
  SpecError,
  extractBlock,
  generateModule,
  type ProtocolSpec,
  type RuleId,
} from '../scripts/protocol-gen-lib.ts';

const root = resolve(import.meta.dirname, '..');
const protocolMd = readFileSync(join(root, 'protocol.md'), 'utf8');
const baseSpec = JSON.parse(extractBlock(protocolMd)) as ProtocolSpec;

function withSpec(mutate: (s: ProtocolSpec) => void): string {
  const spec = structuredClone(baseSpec);
  mutate(spec);
  return `# test\n\n${BLOCK_BEGIN}\n\`\`\`json\n${JSON.stringify(spec, null, 2)}\n\`\`\`\n${BLOCK_END}\n`;
}

function expectRule(md: string, rule: RuleId): void {
  try {
    generateModule(md);
  } catch (err) {
    expect(err).toBeInstanceOf(SpecError);
    expect((err as SpecError).rule).toBe(rule);
    expect((err as SpecError).message).toContain(rule);
    return;
  }
  throw new Error(`expected generator to fail with ${rule}`);
}

describe('protocol generator', () => {
  it('committed generated module is up to date (gen:check)', () => {
    const committed = readFileSync(join(root, 'src/core/generated/protocol.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect(committed).toBe(generateModule(protocolMd));
  });

  it('is deterministic', () => {
    expect(generateModule(protocolMd)).toBe(generateModule(protocolMd));
  });

  it('accepts the unmodified spec in a minimal document', () => {
    expect(() => generateModule(withSpec(() => {}))).not.toThrow();
  });

  it('R-BLOCK-COUNT: zero or two blocks', () => {
    expectRule('# no block', 'R-BLOCK-COUNT');
    const one = withSpec(() => {});
    expectRule(one + one, 'R-BLOCK-COUNT');
  });

  it('R-JSON: invalid JSON', () => {
    expectRule(`${BLOCK_BEGIN}\n\`\`\`json\n{ nope\n\`\`\`\n${BLOCK_END}`, 'R-JSON');
  });

  it('R-BODY-SIZE: body above 16 bytes', () => {
    expectRule(
      withSpec((s) => {
        // 8 + 7 header bytes + 2 CRC bytes = 17 bytes
        s.header.push({ name: 'extraA', bits: 32 }, { name: 'extraB', bits: 24 });
      }),
      'R-BODY-SIZE',
    );
    expectRule(withSpec((s) => void (s.maxBodyBytes = 17)), 'R-BODY-SIZE');
  });

  it('R-BYTE-ALIGN: header not a whole number of bytes', () => {
    expectRule(withSpec((s) => s.header.push({ name: 'extra', bits: 3 })), 'R-BYTE-ALIGN');
  });

  it('R-TONE-RANGE: tone outside 1-3 kHz', () => {
    expectRule(withSpec((s) => void (s.modulation.markHz = 800)), 'R-TONE-RANGE');
    expectRule(withSpec((s) => void (s.modulation.spaceHz = 3200)), 'R-TONE-RANGE');
  });

  it('R-TONE-ORTHOGONAL: tone not a multiple of 1/T', () => {
    expectRule(withSpec((s) => void (s.modulation.markHz = 1210)), 'R-TONE-ORTHOGONAL');
  });

  it('R-ENUM-UNIQUE: duplicate enum code or id', () => {
    expectRule(withSpec((s) => void (s.enums.AlertType![1]!.code = 1)), 'R-ENUM-UNIQUE');
    expectRule(withSpec((s) => void (s.enums.AlertType![1]!.id = 'NEED_WATER')), 'R-ENUM-UNIQUE');
  });

  it('R-ENUM-FIT: enum code too large for its field', () => {
    expectRule(withSpec((s) => void (s.enums.AlertType![0]!.code = 8)), 'R-ENUM-FIT');
  });

  it('R-SYNC: invalid preamble or sync word', () => {
    expectRule(withSpec((s) => void (s.preamble = '10102')), 'R-SYNC');
    expectRule(withSpec((s) => void (s.sync.word = '0x12345')), 'R-SYNC');
  });

  it('R-LOCATION-LAYOUT: variants that do not fill 32 bits', () => {
    expectRule(withSpec((s) => void (s.location.grid.latBits = 14)), 'R-LOCATION-LAYOUT');
  });

  it('R-CRC-CHECK: wrong check value', () => {
    expectRule(withSpec((s) => void (s.crc.check = '0x1234')), 'R-CRC-CHECK');
  });

  it('R-CRC-SUPPORTED: reflected CRC', () => {
    expectRule(withSpec((s) => void (s.crc.refIn = true)), 'R-CRC-SUPPORTED');
  });

  it('R-DEFAULT-SPEED: unknown default speed', () => {
    expectRule(withSpec((s) => void (s.defaultSpeed = 'fast')), 'R-DEFAULT-SPEED');
  });

  it('R-EXAMPLE: example body that does not match', () => {
    expectRule(withSpec((s) => void (s.examples[0]!.bodyHex = '0143000100025A0056C7')), 'R-EXAMPLE');
  });

  it('R-FIELD-NAMES: missing required field', () => {
    expectRule(
      withSpec((s) => {
        s.header = s.header.filter((f) => f.name !== 'hopCount');
        s.header.push({ name: 'spare', bits: 8 });
      }),
      'R-FIELD-NAMES',
    );
  });
});

describe('no protocol literals outside the generated module', () => {
  const checked = ['src/core', 'src/audio', 'src/sim'];
  const forbidden: [RegExp, string][] = [
    [/\b1200\b/, 'mark tone 1200'],
    [/\b2200\b/, 'space tone 2200'],
    [/0x2dd4/i, 'sync word'],
    [/0x1021/i, 'CRC polynomial'],
    [/1010101010101010/, 'preamble'],
    [/0x29b1/i, 'CRC check value'],
  ];

  function walk(dir: string): string[] {
    let out: string[] = [];
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return out;
    }
    for (const name of entries) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) out = out.concat(walk(p));
      else if (p.endsWith('.ts')) out.push(p);
    }
    return out;
  }

  const files = checked.flatMap((d) => walk(join(root, d))).filter((f) => !f.includes(join('core', 'generated')));

  it('finds source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(relative(root, file).replace(/\\/g, '/'), () => {
      const src = readFileSync(file, 'utf8');
      for (const [re, what] of forbidden) expect(re.test(src), `${what} literal`).toBe(false);
    });
  }
});
