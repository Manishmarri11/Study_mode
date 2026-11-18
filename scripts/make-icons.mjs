// Generates public/icon/{16,32,48,128}.png with no dependencies (node:zlib PNG encoder).
// Design: rounded indigo square, white window outline with a title bar, and a focus dot.
// Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import console from 'node:console';

const BG = [91, 91, 214]; // #5b5bd6, the calm theme accent
const FG = [255, 255, 255];
const SS = 4; // supersampling per axis

/** Signed distance to a rounded box centered at (cx, cy). Units: 0..1 of icon size. */
function roundedBox(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Returns [coverageBg, coverageFg] for a sample point. */
function shade(x, y) {
  const bg = roundedBox(x, y, 0.5, 0.5, 0.5, 0.5, 0.22) <= 0;
  if (!bg) return [0, 0];
  const outer = roundedBox(x, y, 0.5, 0.52, 0.3, 0.26, 0.06);
  const stroke = 0.065;
  const frame = outer <= 0 && outer >= -stroke;
  const titleBar = outer <= 0 && y >= 0.26 && y <= 0.36;
  const dot = Math.hypot(x - 0.5, y - 0.57) <= 0.085;
  return [1, frame || titleBar || dot ? 1 : 0];
}

function render(size) {
  const px = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let a = 0;
      let f = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const [cb, cf] = shade((i + (sx + 0.5) / SS) / size, (j + (sy + 0.5) / SS) / size);
          a += cb;
          f += cf;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const t = a ? f / a : 0;
      const o = (j * size + i) * 4;
      for (let c = 0; c < 3; c++) px[o + c] = Math.round(BG[c] * (1 - t) + FG[c] * t);
      px[o + 3] = Math.round(alpha * 255);
    }
  }
  return px;
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icon', { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(`public/icon/${size}.png`, png(size, render(size)));
  console.log(`public/icon/${size}.png`);
}
