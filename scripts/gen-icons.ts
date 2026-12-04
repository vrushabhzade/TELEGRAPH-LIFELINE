/**
 * Generates the PWA icons (public/icons/*.png) with no external tools:
 * a dark square with a white "dot-dash" telegraph mark and three signal arcs.
 * Run with `npx tsx scripts/gen-icons.ts` and commit the PNGs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public/icons');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size: number, pixel: (x: number, y: number) => [number, number, number]): Buffer {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG: [number, number, number] = [17, 17, 17];
const FG: [number, number, number] = [255, 255, 255];
const ACCENT: [number, number, number] = [255, 176, 32];

/** Coverage of the mark at normalized coords (u, v) in [-1, 1], scaled by `scale` (1 = full, 0.7 = maskable safe zone). */
function shade(u: number, v: number, scale: number): [number, number, number] {
  const x = u / scale;
  const y = v / scale;
  // Dot and dash along y = 0.35
  const dot = Math.hypot(x + 0.5, y - 0.35) < 0.13;
  const dash = Math.abs(y - 0.35) < 0.11 && x > -0.1 && x < 0.55;
  const dashCap = Math.hypot(x - 0.55, y - 0.35) < 0.11 || Math.hypot(x + 0.1, y - 0.35) < 0.11;
  if (dot || dash || dashCap) return FG;
  // Signal arcs above, centered at (0, 0.05)
  const r = Math.hypot(x, y - 0.05);
  const ang = Math.atan2(-(y - 0.05), x); // up is positive
  if (ang > Math.PI * 0.25 && ang < Math.PI * 0.75) {
    for (const ring of [0.28, 0.5, 0.72]) if (Math.abs(r - ring) < 0.06) return ACCENT;
  }
  return BG;
}

function render(size: number, scale: number): Buffer {
  const ss = 3; // supersampling
  return png(size, (px, py) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < ss; i++) {
      for (let j = 0; j < ss; j++) {
        const u = ((px + (i + 0.5) / ss) / size) * 2 - 1;
        const v = ((py + (j + 0.5) / ss) / size) * 2 - 1;
        const c = shade(u, v, scale);
        r += c[0];
        g += c[1];
        b += c[2];
      }
    }
    const n = ss * ss;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}

mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'icon-192.png'), render(192, 0.9));
writeFileSync(resolve(outDir, 'icon-512.png'), render(512, 0.9));
writeFileSync(resolve(outDir, 'maskable-512.png'), render(512, 0.7));
writeFileSync(resolve(outDir, 'apple-touch-icon-180.png'), render(180, 0.8));
console.log('Wrote public/icons/*.png');
