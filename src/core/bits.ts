import { PREAMBLE_BITS, SYNC_BITS } from './generated/protocol.ts';

/** Bytes to bits, most significant bit first. */
export function bytesToBits(bytes: ArrayLike<number>): Uint8Array {
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] as number;
    for (let j = 0; j < 8; j++) bits[i * 8 + j] = (b >>> (7 - j)) & 1;
  }
  return bits;
}

/** Bits (MSB first) to bytes. Length must be a multiple of 8. */
export function bitsToBytes(bits: ArrayLike<number>): Uint8Array {
  if (bits.length % 8 !== 0) throw new RangeError('bit count must be a multiple of 8');
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | ((bits[i * 8 + j] as number) & 1);
    out[i] = b;
  }
  return out;
}

/** Full on-air symbol sequence for one copy: preamble, sync word, body. */
export function frameBits(body: ArrayLike<number>): Uint8Array {
  const bodyBits = bytesToBits(body);
  const out = new Uint8Array(PREAMBLE_BITS.length + SYNC_BITS.length + bodyBits.length);
  out.set(PREAMBLE_BITS, 0);
  out.set(SYNC_BITS, PREAMBLE_BITS.length);
  out.set(bodyBits, PREAMBLE_BITS.length + SYNC_BITS.length);
  return out;
}

export function toHex(bytes: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += (bytes[i] as number).toString(16).padStart(2, '0').toUpperCase();
  return s;
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  if (!/^([0-9a-fA-F]{2})*$/.test(clean)) throw new RangeError(`invalid hex string: ${hex}`);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}
