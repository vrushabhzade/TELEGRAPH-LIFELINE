import { CRC_PARAMS, CRC_TABLE } from './generated/protocol.ts';

const MASK = 2 ** CRC_PARAMS.width - 1;
const SHIFT = CRC_PARAMS.width - 8;

/** Table-driven, non-reflected CRC using the parameters generated from protocol.md. */
export function crc(bytes: ArrayLike<number>): number {
  let c: number = CRC_PARAMS.init;
  for (let i = 0; i < bytes.length; i++) {
    const idx = ((c >>> SHIFT) ^ (bytes[i] as number)) & 0xff;
    c = ((c << 8) ^ (CRC_TABLE[idx] as number)) & MASK;
  }
  return (c ^ CRC_PARAMS.xorOut) & MASK;
}

/** CRC as big-endian bytes. */
export function crcBytes(bytes: ArrayLike<number>): Uint8Array {
  const value = crc(bytes);
  const n = CRC_PARAMS.width / 8;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (value >>> (8 * (n - 1 - i))) & 0xff;
  return out;
}
