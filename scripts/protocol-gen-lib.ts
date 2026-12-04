/**
 * Protocol code generator: protocol.md (machine-readable block) -> TypeScript module.
 *
 * Every constraint check has a rule ID that appears in the error message, so a
 * failing build tells the author exactly which rule protocol.md broke.
 */
import { createHash } from 'node:crypto';

export const BLOCK_BEGIN = '<!-- protocol-spec:begin -->';
export const BLOCK_END = '<!-- protocol-spec:end -->';

/** Tone limits from the requirements (1-3 kHz audible band), not from the spec itself. */
export const MIN_TONE_HZ = 1000;
export const MAX_TONE_HZ = 3000;
/** Hard cap from the requirements. A spec may set a lower maxBodyBytes, never higher. */
export const ABSOLUTE_MAX_BODY_BYTES = 16;

const REQUIRED_FIELDS = ['version', 'alertType', 'headcount', 'location', 'messageId', 'hopCount'] as const;

export type RuleId =
  | 'R-BLOCK-COUNT'
  | 'R-JSON'
  | 'R-SCHEMA'
  | 'R-FIELD-NAMES'
  | 'R-BYTE-ALIGN'
  | 'R-BODY-SIZE'
  | 'R-TONE-RANGE'
  | 'R-TONE-ORTHOGONAL'
  | 'R-ENUM-UNIQUE'
  | 'R-ENUM-FIT'
  | 'R-SYNC'
  | 'R-LOCATION-LAYOUT'
  | 'R-CRC-SUPPORTED'
  | 'R-CRC-CHECK'
  | 'R-DEFAULT-SPEED'
  | 'R-EXAMPLE';

export class SpecError extends Error {
  constructor(
    public readonly rule: RuleId,
    message: string,
  ) {
    super(`[${rule}] ${message}`);
    this.name = 'SpecError';
  }
}

export interface FieldSpec {
  name: string;
  bits: number;
  const?: number;
  enum?: string;
  min?: number;
  max?: number;
  codec?: string;
}

export interface EnumEntry {
  code: number;
  id: string;
  label: string;
}

export interface ProtocolSpec {
  version: number;
  bitOrder: 'msb-first';
  byteOrder: 'big-endian';
  modulation: {
    type: 'bfsk';
    markHz: number;
    spaceHz: number;
    markBit: 0 | 1;
    rampMs: number;
    phaseContinuous: boolean;
  };
  speeds: Record<string, { symbolMs: number; label: string }>;
  defaultSpeed: string;
  preamble: string;
  sync: { word: string; bits: number; preambleTailBits: number; maxBitErrors: number };
  header: FieldSpec[];
  crc: {
    name: string;
    width: number;
    poly: string;
    init: string;
    refIn: boolean;
    refOut: boolean;
    xorOut: string;
    check: string;
  };
  maxBodyBytes: number;
  enums: Record<string, EnumEntry[]>;
  location: {
    codec: string;
    kindBit: number;
    place: { reservedBits: number; listIdBits: number; indexBits: number };
    grid: {
      stepDeg: number;
      latBits: number;
      lonBits: number;
      latOffsetDeg: number;
      lonOffsetDeg: number;
      latMaxIndex: number;
      lonModulo: number;
    };
    placeLists: Record<string, string[]>;
  };
  retransmit: { copies: number; gapSymbols: number };
  dedup: { windowSec: number };
  relay: { maxHops: number };
  examples: { name: string; fields: Record<string, number | string>; bodyHex: string }[];
}

/** Extract the single JSON block between the markers. */
export function extractBlock(markdown: string): string {
  const md = markdown.replace(/\r\n/g, '\n');
  const begins = md.split(BLOCK_BEGIN).length - 1;
  const ends = md.split(BLOCK_END).length - 1;
  if (begins !== 1 || ends !== 1) {
    throw new SpecError(
      'R-BLOCK-COUNT',
      `protocol.md must contain exactly one ${BLOCK_BEGIN} ... ${BLOCK_END} block (found ${begins} begin, ${ends} end markers)`,
    );
  }
  const inner = md.slice(md.indexOf(BLOCK_BEGIN) + BLOCK_BEGIN.length, md.indexOf(BLOCK_END));
  const fence = /```json\n([\s\S]*?)\n```/.exec(inner);
  if (!fence || fence[1] === undefined) {
    throw new SpecError('R-BLOCK-COUNT', 'the protocol-spec block must contain one ```json fenced code block');
  }
  return fence[1];
}

export function parseBlock(json: string): ProtocolSpec {
  try {
    return JSON.parse(json) as ProtocolSpec;
  } catch (err) {
    throw new SpecError('R-JSON', `machine-readable block is not valid JSON: ${(err as Error).message}`);
  }
}

export function parseHex(value: string, rule: RuleId, what: string): number {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) {
    throw new SpecError(rule, `${what} must be a hex string like "0x1021" (got ${JSON.stringify(value)})`);
  }
  return parseInt(value.slice(2), 16);
}

function isInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n);
}

function requireSchema(cond: boolean, message: string): void {
  if (!cond) throw new SpecError('R-SCHEMA', message);
}

/** Bit offset of each header field, counted from the MSB of byte 0. */
export function fieldOffsets(header: FieldSpec[]): Map<string, { offset: number; bits: number }> {
  const out = new Map<string, { offset: number; bits: number }>();
  let offset = 0;
  for (const f of header) {
    out.set(f.name, { offset, bits: f.bits });
    offset += f.bits;
  }
  return out;
}

export function crcTable(width: number, poly: number): number[] {
  const top = 1 << (width - 1);
  const mask = width === 32 ? 0xffffffff : (1 << width) - 1;
  const table: number[] = [];
  for (let i = 0; i < 256; i++) {
    let c = i << (width - 8);
    for (let b = 0; b < 8; b++) c = c & top ? ((c << 1) ^ poly) & mask : (c << 1) & mask;
    table.push(c);
  }
  return table;
}

export function crcCompute(bytes: ArrayLike<number>, width: number, table: number[], init: number, xorOut: number): number {
  const mask = (1 << width) - 1;
  let c = init;
  for (let i = 0; i < bytes.length; i++) {
    const idx = ((c >>> (width - 8)) ^ (bytes[i] as number)) & 0xff;
    c = ((c << 8) ^ (table[idx] as number)) & mask;
  }
  return (c ^ xorOut) & mask;
}

/** Reference bit-by-bit packer, independent of the generated code. Used to verify the examples. */
export function referencePack(header: FieldSpec[], values: Record<string, number>): number[] {
  const bits: number[] = [];
  for (const f of header) {
    const v = values[f.name];
    if (!isInt(v) || v < 0 || v >= 2 ** f.bits) {
      throw new SpecError('R-EXAMPLE', `example value for ${f.name} (${String(v)}) does not fit in ${f.bits} bits`);
    }
    for (let i = f.bits - 1; i >= 0; i--) bits.push(Math.floor(v / 2 ** i) % 2);
  }
  const bytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] as number);
    bytes.push(byte);
  }
  return bytes;
}

function exampleValue(v: number | string, rule: RuleId, what: string): number {
  if (typeof v === 'string') return parseHex(v, rule, what);
  return v;
}

/** Validate a parsed spec. Throws SpecError on the first violated rule. */
export function validateSpec(spec: ProtocolSpec): void {
  // --- structure ---
  requireSchema(isInt(spec.version) && spec.version >= 0 && spec.version <= 255, 'version must be an integer 0-255');
  requireSchema(spec.bitOrder === 'msb-first', 'bitOrder must be "msb-first"');
  requireSchema(spec.byteOrder === 'big-endian', 'byteOrder must be "big-endian"');
  requireSchema(!!spec.modulation && spec.modulation.type === 'bfsk', 'modulation.type must be "bfsk"');
  requireSchema(spec.modulation.markBit === 0 || spec.modulation.markBit === 1, 'modulation.markBit must be 0 or 1');
  requireSchema(isInt(spec.modulation.rampMs) && spec.modulation.rampMs >= 0, 'modulation.rampMs must be a non-negative integer');
  requireSchema(Array.isArray(spec.header) && spec.header.length > 0, 'header must be a non-empty array');
  requireSchema(!!spec.speeds && Object.keys(spec.speeds).length > 0, 'speeds must define at least one profile');
  for (const [id, s] of Object.entries(spec.speeds)) {
    requireSchema(/^[a-z][a-z0-9]*$/.test(id), `speed id "${id}" must be lowercase alphanumeric`);
    requireSchema(typeof s.symbolMs === 'number' && s.symbolMs > 0, `speeds.${id}.symbolMs must be > 0`);
    requireSchema(typeof s.label === 'string' && s.label.length > 0, `speeds.${id}.label must be a non-empty string`);
    requireSchema(s.symbolMs > spec.modulation.rampMs, `speeds.${id}.symbolMs must exceed rampMs so the ramp fits in one symbol`);
  }
  for (const f of spec.header) {
    requireSchema(typeof f.name === 'string' && /^[a-z][A-Za-z0-9]*$/.test(f.name), `header field name ${JSON.stringify(f.name)} must be camelCase`);
    requireSchema(isInt(f.bits) && f.bits >= 1 && f.bits <= 32, `header field ${f.name} must have 1-32 bits`);
  }
  for (const key of ['retransmit', 'dedup', 'relay', 'location', 'crc', 'sync', 'enums'] as const) {
    requireSchema(spec[key] !== undefined && spec[key] !== null, `${key} section is required`);
  }
  requireSchema(isInt(spec.retransmit.copies) && spec.retransmit.copies >= 1, 'retransmit.copies must be >= 1');
  requireSchema(isInt(spec.retransmit.gapSymbols) && spec.retransmit.gapSymbols >= 0, 'retransmit.gapSymbols must be >= 0');
  requireSchema(isInt(spec.dedup.windowSec) && spec.dedup.windowSec > 0, 'dedup.windowSec must be > 0');
  requireSchema(isInt(spec.relay.maxHops) && spec.relay.maxHops >= 0, 'relay.maxHops must be >= 0');

  // --- field names ---
  const names = spec.header.map((f) => f.name);
  if (new Set(names).size !== names.length) throw new SpecError('R-FIELD-NAMES', 'header field names must be unique');
  for (const req of REQUIRED_FIELDS) {
    if (!names.includes(req)) throw new SpecError('R-FIELD-NAMES', `header must contain field "${req}"`);
  }

  // --- sizes ---
  const headerBits = spec.header.reduce((sum, f) => sum + f.bits, 0);
  if (headerBits % 8 !== 0) {
    throw new SpecError('R-BYTE-ALIGN', `header fields total ${headerBits} bits, which is not a whole number of bytes`);
  }
  if (!isInt(spec.crc.width) || spec.crc.width % 8 !== 0) {
    throw new SpecError('R-BYTE-ALIGN', `crc.width (${spec.crc.width}) must be a multiple of 8`);
  }
  const bodyBytes = headerBits / 8 + spec.crc.width / 8;
  if (!isInt(spec.maxBodyBytes) || spec.maxBodyBytes > ABSOLUTE_MAX_BODY_BYTES) {
    throw new SpecError('R-BODY-SIZE', `maxBodyBytes (${spec.maxBodyBytes}) must not exceed ${ABSOLUTE_MAX_BODY_BYTES}`);
  }
  if (bodyBytes > spec.maxBodyBytes) {
    throw new SpecError('R-BODY-SIZE', `body is ${bodyBytes} bytes (header + CRC), above the ${spec.maxBodyBytes}-byte limit`);
  }

  // --- tones ---
  const tones = { markHz: spec.modulation.markHz, spaceHz: spec.modulation.spaceHz };
  for (const [name, hz] of Object.entries(tones)) {
    if (typeof hz !== 'number' || hz < MIN_TONE_HZ || hz > MAX_TONE_HZ) {
      throw new SpecError('R-TONE-RANGE', `modulation.${name} (${hz}) must be within ${MIN_TONE_HZ}-${MAX_TONE_HZ} Hz`);
    }
  }
  if (tones.markHz === tones.spaceHz) throw new SpecError('R-TONE-RANGE', 'mark and space tones must differ');
  for (const [id, s] of Object.entries(spec.speeds)) {
    for (const [name, hz] of Object.entries(tones)) {
      const cycles = (hz * s.symbolMs) / 1000;
      if (Math.abs(cycles - Math.round(cycles)) > 1e-9) {
        throw new SpecError(
          'R-TONE-ORTHOGONAL',
          `modulation.${name} (${hz} Hz) is not an integer multiple of 1/T for speed "${id}" (T = ${s.symbolMs} ms gives ${cycles} cycles per symbol)`,
        );
      }
    }
  }

  // --- enums ---
  for (const f of spec.header) {
    if (f.enum === undefined) continue;
    const entries = spec.enums[f.enum];
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new SpecError('R-SCHEMA', `header field ${f.name} references missing enum "${f.enum}"`);
    }
    const codes = new Set<number>();
    const ids = new Set<string>();
    for (const e of entries) {
      requireSchema(isInt(e.code), `enum ${f.enum} entry codes must be integers`);
      requireSchema(typeof e.id === 'string' && /^[A-Z][A-Z0-9_]*$/.test(e.id), `enum ${f.enum} id ${JSON.stringify(e.id)} must be UPPER_SNAKE_CASE`);
      requireSchema(typeof e.label === 'string' && e.label.length > 0, `enum ${f.enum} entry ${e.id} needs a label`);
      if (codes.has(e.code)) throw new SpecError('R-ENUM-UNIQUE', `enum ${f.enum} has duplicate code ${e.code}`);
      if (ids.has(e.id)) throw new SpecError('R-ENUM-UNIQUE', `enum ${f.enum} has duplicate id ${e.id}`);
      codes.add(e.code);
      ids.add(e.id);
      if (e.code < 0 || e.code >= 2 ** f.bits) {
        throw new SpecError('R-ENUM-FIT', `enum ${f.enum} code ${e.code} does not fit in the ${f.bits}-bit field ${f.name}`);
      }
    }
  }
  for (const f of spec.header) {
    if (f.min !== undefined || f.max !== undefined) {
      const lo = f.min ?? 0;
      const hi = f.max ?? 2 ** f.bits - 1;
      if (!isInt(lo) || !isInt(hi) || lo < 0 || hi >= 2 ** f.bits || lo > hi) {
        throw new SpecError('R-ENUM-FIT', `field ${f.name} range ${lo}-${hi} does not fit in ${f.bits} bits`);
      }
    }
    if (f.const !== undefined && (!isInt(f.const) || f.const < 0 || f.const >= 2 ** f.bits)) {
      throw new SpecError('R-ENUM-FIT', `field ${f.name} const ${f.const} does not fit in ${f.bits} bits`);
    }
  }
  const versionField = spec.header.find((f) => f.name === 'version');
  if (versionField?.const !== spec.version) {
    throw new SpecError('R-SCHEMA', `header field "version" must have const equal to the spec version (${spec.version})`);
  }

  // --- preamble and sync ---
  if (typeof spec.preamble !== 'string' || !/^[01]+$/.test(spec.preamble)) {
    throw new SpecError('R-SYNC', 'preamble must be a non-empty string of 0 and 1');
  }
  if (!isInt(spec.sync.bits) || spec.sync.bits < 8 || spec.sync.bits > 32) {
    throw new SpecError('R-SYNC', 'sync.bits must be 8-32');
  }
  const syncWord = parseHex(spec.sync.word, 'R-SYNC', 'sync.word');
  if (syncWord >= 2 ** spec.sync.bits) throw new SpecError('R-SYNC', `sync.word does not fit in ${spec.sync.bits} bits`);
  if (!isInt(spec.sync.preambleTailBits) || spec.sync.preambleTailBits < 0 || spec.sync.preambleTailBits > spec.preamble.length) {
    throw new SpecError('R-SYNC', 'sync.preambleTailBits must be between 0 and the preamble length');
  }
  if (!isInt(spec.sync.maxBitErrors) || spec.sync.maxBitErrors < 0 || spec.sync.maxBitErrors > 3) {
    throw new SpecError('R-SYNC', 'sync.maxBitErrors must be 0-3');
  }

  // --- location ---
  const locField = spec.header.find((f) => f.name === 'location');
  const loc = spec.location;
  if (locField?.codec !== loc.codec || loc.codec !== 'location-v1') {
    throw new SpecError('R-LOCATION-LAYOUT', 'location field must use codec "location-v1", matching location.codec');
  }
  const placeBits = 1 + loc.place.reservedBits + loc.place.listIdBits + loc.place.indexBits;
  const gridBits = 1 + loc.grid.latBits + loc.grid.lonBits;
  if (placeBits !== locField.bits || gridBits !== locField.bits || loc.kindBit !== locField.bits - 1) {
    throw new SpecError(
      'R-LOCATION-LAYOUT',
      `location variants must fill the ${locField.bits}-bit field with the kind bit at ${locField.bits - 1} (place uses ${placeBits}, grid uses ${gridBits})`,
    );
  }
  if (loc.grid.latMaxIndex >= 2 ** loc.grid.latBits || loc.grid.lonModulo > 2 ** loc.grid.lonBits) {
    throw new SpecError('R-LOCATION-LAYOUT', 'grid index ranges do not fit their bit widths');
  }
  const expectedLat = Math.round((2 * loc.grid.latOffsetDeg) / loc.grid.stepDeg);
  const expectedLon = Math.round((2 * loc.grid.lonOffsetDeg) / loc.grid.stepDeg);
  if (expectedLat !== loc.grid.latMaxIndex || expectedLon !== loc.grid.lonModulo) {
    throw new SpecError('R-LOCATION-LAYOUT', 'latMaxIndex and lonModulo must match the offsets divided by stepDeg');
  }
  for (const [listId, names] of Object.entries(loc.placeLists)) {
    const id = Number(listId);
    if (!isInt(id) || id < 1 || id >= 2 ** loc.place.listIdBits) {
      throw new SpecError('R-LOCATION-LAYOUT', `place list ID ${listId} must be 1-${2 ** loc.place.listIdBits - 1}`);
    }
    if (!Array.isArray(names) || names.length === 0 || names.length >= 2 ** loc.place.indexBits) {
      throw new SpecError('R-LOCATION-LAYOUT', `place list ${listId} must have 1-${2 ** loc.place.indexBits - 1} names`);
    }
    if (names.some((n) => typeof n !== 'string' || n.trim() === '')) {
      throw new SpecError('R-LOCATION-LAYOUT', `place list ${listId} contains an empty name`);
    }
  }

  // --- crc ---
  if (spec.crc.refIn || spec.crc.refOut || (spec.crc.width !== 8 && spec.crc.width !== 16)) {
    throw new SpecError('R-CRC-SUPPORTED', 'only non-reflected CRC-8 and CRC-16 are supported by the generator');
  }
  const poly = parseHex(spec.crc.poly, 'R-CRC-SUPPORTED', 'crc.poly');
  const init = parseHex(spec.crc.init, 'R-CRC-SUPPORTED', 'crc.init');
  const xorOut = parseHex(spec.crc.xorOut, 'R-CRC-SUPPORTED', 'crc.xorOut');
  const check = parseHex(spec.crc.check, 'R-CRC-CHECK', 'crc.check');
  const table = crcTable(spec.crc.width, poly);
  const actualCheck = crcCompute(new TextEncoder().encode('123456789'), spec.crc.width, table, init, xorOut);
  if (actualCheck !== check) {
    throw new SpecError(
      'R-CRC-CHECK',
      `CRC of "123456789" with these parameters is 0x${actualCheck.toString(16).toUpperCase()}, but crc.check says ${spec.crc.check}`,
    );
  }

  // --- speeds ---
  if (!(spec.defaultSpeed in spec.speeds)) {
    throw new SpecError('R-DEFAULT-SPEED', `defaultSpeed "${spec.defaultSpeed}" is not one of the speeds`);
  }

  // --- examples ---
  if (!Array.isArray(spec.examples) || spec.examples.length < 2) {
    throw new SpecError('R-EXAMPLE', 'at least two worked examples are required');
  }
  for (const ex of spec.examples) {
    const values: Record<string, number> = {};
    for (const f of spec.header) {
      const raw = ex.fields[f.name];
      if (raw === undefined) throw new SpecError('R-EXAMPLE', `example "${ex.name}" is missing field ${f.name}`);
      values[f.name] = exampleValue(raw, 'R-EXAMPLE', `example "${ex.name}" field ${f.name}`);
    }
    const header = referencePack(spec.header, values);
    const crc = crcCompute(header, spec.crc.width, table, init, xorOut);
    const crcBytes: number[] = [];
    for (let i = spec.crc.width / 8 - 1; i >= 0; i--) crcBytes.push((crc >>> (8 * i)) & 0xff);
    const hex = [...header, ...crcBytes].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
    if (hex !== ex.bodyHex.toUpperCase()) {
      throw new SpecError('R-EXAMPLE', `example "${ex.name}" encodes to ${hex}, but bodyHex says ${ex.bodyHex}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Code emission
// ---------------------------------------------------------------------------

function hex(n: number, digits: number): string {
  return `0x${n.toString(16).toUpperCase().padStart(digits, '0')}`;
}

function q(s: string): string {
  return JSON.stringify(s);
}

function upperSnake(camel: string): string {
  return camel.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

/** Emit `out[b] = ...` lines that pack each field into the header bytes. */
function emitPackLines(header: FieldSpec[]): string[] {
  const offsets = fieldOffsets(header);
  const headerBytes = header.reduce((s, f) => s + f.bits, 0) / 8;
  const lines: string[] = [];
  for (let b = 0; b < headerBytes; b++) {
    const parts: string[] = [];
    for (const f of header) {
      const { offset: o, bits: w } = offsets.get(f.name)!;
      const s = Math.max(o, 8 * b);
      const e = Math.min(o + w, 8 * b + 8);
      if (s >= e) continue;
      const n = e - s;
      const valueShift = o + w - e;
      const byteShift = 8 * b + 8 - e;
      const mask = hex(2 ** n - 1, 2);
      let expr = `f.${f.name}`;
      if (valueShift > 0) expr = `(${expr} >>> ${valueShift})`;
      expr = `(${expr} & ${mask})`;
      if (byteShift > 0) expr = `(${expr} << ${byteShift})`;
      parts.push(expr);
    }
    lines.push(`  out[${b}] = ${parts.join(' | ')};`);
  }
  return lines;
}

/** Emit unpack expressions per field, using multiplication so 32-bit fields stay unsigned. */
function emitUnpackLines(header: FieldSpec[]): string[] {
  const offsets = fieldOffsets(header);
  const lines: string[] = [];
  for (const f of header) {
    const { offset: o, bits: w } = offsets.get(f.name)!;
    const parts: string[] = [];
    for (let b = Math.floor(o / 8); b * 8 < o + w; b++) {
      const s = Math.max(o, 8 * b);
      const e = Math.min(o + w, 8 * b + 8);
      const n = e - s;
      const byteShift = 8 * b + 8 - e;
      const valueShift = o + w - e;
      let expr = `bytes[${b}]!`;
      if (byteShift > 0) expr = `(${expr} >>> ${byteShift})`;
      if (n < 8) expr = `(${expr} & ${hex(2 ** n - 1, 2)})`;
      if (valueShift > 0) expr = `${expr} * ${hex(2 ** valueShift, 2)}`;
      parts.push(expr);
    }
    lines.push(`    ${f.name}: ${parts.join(' + ')},`);
  }
  return lines;
}

function formatNumberArray(values: number[], perLine: number, indent: string, fmt: (n: number) => string): string {
  const rows: string[] = [];
  for (let i = 0; i < values.length; i += perLine) {
    rows.push(indent + values.slice(i, i + perLine).map(fmt).join(', ') + ',');
  }
  return rows.join('\n');
}

export function generateModule(markdown: string): string {
  const block = extractBlock(markdown);
  const spec = parseBlock(block);
  validateSpec(spec);

  const hash = createHash('sha256').update(block).digest('hex');
  const headerBits = spec.header.reduce((s, f) => s + f.bits, 0);
  const headerBytes = headerBits / 8;
  const crcBytes = spec.crc.width / 8;
  const bodyBytes = headerBytes + crcBytes;
  const preamble = spec.preamble.split('').map(Number);
  const syncWord = parseHex(spec.sync.word, 'R-SYNC', 'sync.word');
  const syncBits: number[] = [];
  for (let i = spec.sync.bits - 1; i >= 0; i--) syncBits.push((syncWord >>> i) & 1);
  const syncPattern = [...preamble.slice(preamble.length - spec.sync.preambleTailBits), ...syncBits];
  const frameSymbols = preamble.length + spec.sync.bits + bodyBytes * 8;
  const poly = parseHex(spec.crc.poly, 'R-CRC-SUPPORTED', 'crc.poly');
  const init = parseHex(spec.crc.init, 'R-CRC-SUPPORTED', 'crc.init');
  const xorOut = parseHex(spec.crc.xorOut, 'R-CRC-SUPPORTED', 'crc.xorOut');
  const check = parseHex(spec.crc.check, 'R-CRC-CHECK', 'crc.check');
  const table = crcTable(spec.crc.width, poly);
  const crcDigits = spec.crc.width / 4;
  const speedIds = Object.keys(spec.speeds);
  const alertEnum = spec.header.find((f) => f.name === 'alertType')?.enum;
  const offsets = fieldOffsets(spec.header);

  const L: string[] = [];
  const push = (...lines: string[]) => L.push(...lines);

  push(
    '// GENERATED FROM protocol.md. DO NOT EDIT.',
    '// Regenerate with `npm run gen:protocol`. `npm run gen:check` fails if this file is stale.',
    `// Source block SHA-256: ${hash}`,
    '',
    `export const PROTOCOL_VERSION = ${spec.version};`,
    `export const SPEC_SHA256 = ${q(hash)};`,
    '',
    '// ---- Modulation ----',
    `export const MARK_HZ = ${spec.modulation.markHz};`,
    `export const SPACE_HZ = ${spec.modulation.spaceHz};`,
    `/** Bit value carried by the mark tone. */`,
    `export const MARK_BIT = ${spec.modulation.markBit};`,
    `export const RAMP_MS = ${spec.modulation.rampMs};`,
    `export const PHASE_CONTINUOUS = ${spec.modulation.phaseContinuous};`,
    '',
    '// ---- Speed profiles ----',
    `export type SpeedId = ${speedIds.map(q).join(' | ')};`,
    'export interface SpeedProfile {',
    '  readonly id: SpeedId;',
    '  readonly symbolMs: number;',
    '  readonly label: string;',
    '}',
    'export const SPEEDS: Readonly<Record<SpeedId, SpeedProfile>> = {',
    ...speedIds.map((id) => `  ${id}: { id: ${q(id)}, symbolMs: ${spec.speeds[id]!.symbolMs}, label: ${q(spec.speeds[id]!.label)} },`),
    '};',
    `export const SPEED_IDS: readonly SpeedId[] = [${speedIds.map(q).join(', ')}];`,
    `export const DEFAULT_SPEED: SpeedId = ${q(spec.defaultSpeed)};`,
    '',
    '// ---- Frame ----',
    `export const PREAMBLE_BITS: readonly number[] = [${preamble.join(', ')}];`,
    `export const SYNC_WORD = ${hex(syncWord, spec.sync.bits / 4)};`,
    `export const SYNC_BITS: readonly number[] = [${syncBits.join(', ')}];`,
    `/** Detection pattern: last ${spec.sync.preambleTailBits} preamble bits followed by the sync word. */`,
    `export const SYNC_PATTERN_BITS: readonly number[] = [${syncPattern.join(', ')}];`,
    `export const SYNC_MAX_BIT_ERRORS = ${spec.sync.maxBitErrors};`,
    `export const HEADER_BYTES = ${headerBytes};`,
    `export const CRC_BYTES = ${crcBytes};`,
    `export const BODY_BYTES = ${bodyBytes};`,
    `export const MAX_BODY_BYTES = ${spec.maxBodyBytes};`,
    `/** Symbols per copy: preamble + sync + body. */`,
    `export const FRAME_SYMBOLS = ${frameSymbols};`,
    '',
    '// ---- Header fields ----',
    'export interface HeaderFields {',
    ...spec.header.map((f) => `  ${f.name}: number;`),
    '}',
    'export interface FieldLayout {',
    '  readonly name: keyof HeaderFields;',
    '  readonly bits: number;',
    '  /** Bit offset from the MSB of header byte 0. */',
    '  readonly offset: number;',
    '  readonly min: number;',
    '  readonly max: number;',
    '}',
    'export const HEADER_LAYOUT: readonly FieldLayout[] = [',
    ...spec.header.map((f) => {
      const o = offsets.get(f.name)!.offset;
      const min = f.const ?? f.min ?? 0;
      const max = f.const ?? f.max ?? 2 ** f.bits - 1;
      return `  { name: ${q(f.name)}, bits: ${f.bits}, offset: ${o}, min: ${min}, max: ${max} },`;
    }),
    '];',
    ...spec.header.map((f) => `export const ${upperSnake(f.name)}_BITS = ${f.bits};`),
    '',
    'function checkFits(name: string, value: number, bits: number): void {',
    '  if (!Number.isInteger(value) || value < 0 || value >= 2 ** bits) {',
    '    throw new RangeError(`${name} must be an integer 0-${2 ** bits - 1} (got ${value})`);',
    '  }',
    '}',
    '',
    '/** Pack header fields into bytes. Checks only that each value fits its bit width. */',
    'export function packHeader(f: HeaderFields): Uint8Array {',
    ...spec.header.map((fl) => `  checkFits(${q(fl.name)}, f.${fl.name}, ${fl.bits});`),
    `  const out = new Uint8Array(${headerBytes});`,
    ...emitPackLines(spec.header),
    '  return out;',
    '}',
    '',
    '/** Unpack header bytes into fields. Does not validate field meanings. */',
    'export function unpackHeader(bytes: ArrayLike<number>): HeaderFields {',
    `  if (bytes.length < ${headerBytes}) throw new RangeError('header needs ${headerBytes} bytes');`,
    '  return {',
    ...emitUnpackLines(spec.header),
    '  };',
    '}',
    '',
    '// ---- CRC ----',
    'export const CRC_PARAMS = {',
    `  name: ${q(spec.crc.name)},`,
    `  width: ${spec.crc.width},`,
    `  poly: ${hex(poly, crcDigits)},`,
    `  init: ${hex(init, crcDigits)},`,
    `  refIn: ${spec.crc.refIn},`,
    `  refOut: ${spec.crc.refOut},`,
    `  xorOut: ${hex(xorOut, crcDigits)},`,
    `  check: ${hex(check, crcDigits)},`,
    '} as const;',
    'export const CRC_TABLE: readonly number[] = [',
    formatNumberArray(table, 8, '  ', (n) => hex(n, crcDigits)),
    '];',
    '',
  );

  // ---- enums ----
  for (const [name, entries] of Object.entries(spec.enums)) {
    const sorted = [...entries].sort((a, b) => a.code - b.code);
    push(
      `// ---- Enum ${name} ----`,
      `export const ${name} = {`,
      ...sorted.map((e) => `  ${e.id}: ${e.code},`),
      '} as const;',
      `export type ${name} = (typeof ${name})[keyof typeof ${name}];`,
      `export type ${name}Id = keyof typeof ${name};`,
      `export interface ${name}Info {`,
      `  readonly code: ${name};`,
      `  readonly id: ${name}Id;`,
      '  readonly label: string;',
      '}',
      `export const ${upperSnake(name)}_LIST: readonly ${name}Info[] = [`,
      ...sorted.map((e) => `  { code: ${e.code}, id: ${q(e.id)}, label: ${q(e.label)} },`),
      '];',
      `export function is${name}(code: number): code is ${name} {`,
      `  return ${sorted.map((e) => `code === ${e.code}`).join(' || ')};`,
      '}',
      '',
    );
  }
  if (alertEnum !== 'AlertType') {
    throw new SpecError('R-SCHEMA', 'field alertType must use the enum "AlertType"');
  }

  // ---- location ----
  const loc = spec.location;
  const listIds = Object.keys(loc.placeLists).map(Number).sort((a, b) => a - b);
  push(
    '// ---- Location (codec location-v1) ----',
    'export const LOCATION = {',
    `  codec: ${q(loc.codec)},`,
    `  kindBit: ${loc.kindBit},`,
    `  place: { reservedBits: ${loc.place.reservedBits}, listIdBits: ${loc.place.listIdBits}, indexBits: ${loc.place.indexBits} },`,
    '  grid: {',
    `    stepDeg: ${loc.grid.stepDeg},`,
    `    stepsPerDeg: ${Math.round(1 / loc.grid.stepDeg)},`,
    `    latBits: ${loc.grid.latBits},`,
    `    lonBits: ${loc.grid.lonBits},`,
    `    latOffsetDeg: ${loc.grid.latOffsetDeg},`,
    `    lonOffsetDeg: ${loc.grid.lonOffsetDeg},`,
    `    latMaxIndex: ${loc.grid.latMaxIndex},`,
    `    lonModulo: ${loc.grid.lonModulo},`,
    '  },',
    '} as const;',
    '/** Built-in place lists. Array position 0 is index 1. */',
    'export const PLACE_LISTS: Readonly<Record<number, readonly string[]>> = {',
    ...listIds.flatMap((id) => [
      `  ${id}: [`,
      ...loc.placeLists[String(id)]!.map((n) => `    ${q(n)},`),
      '  ],',
    ]),
    '};',
    `export const DEFAULT_PLACE_LIST_ID = ${listIds[0]};`,
    '',
    '// ---- Retransmission, dedup, relay ----',
    `export const RETRANSMIT_COPIES = ${spec.retransmit.copies};`,
    `export const RETRANSMIT_GAP_SYMBOLS = ${spec.retransmit.gapSymbols};`,
    `export const DEDUP_WINDOW_SEC = ${spec.dedup.windowSec};`,
    `export const RELAY_MAX_HOPS = ${spec.relay.maxHops};`,
    '',
    '// ---- Worked examples (test fixtures) ----',
    'export interface ProtocolExample {',
    '  readonly name: string;',
    '  readonly fields: HeaderFields;',
    '  readonly bodyHex: string;',
    '}',
    'export const EXAMPLES: readonly ProtocolExample[] = [',
    ...spec.examples.flatMap((ex) => {
      const fields = spec.header
        .map((f) => {
          const v = exampleValue(ex.fields[f.name]!, 'R-EXAMPLE', f.name);
          return `${f.name}: ${f.name === 'location' ? hex(v, 8) : v}`;
        })
        .join(', ');
      return [`  {`, `    name: ${q(ex.name)},`, `    fields: { ${fields} },`, `    bodyHex: ${q(ex.bodyHex.toUpperCase())},`, '  },'];
    }),
    '];',
    '',
  );

  return L.join('\n');
}
