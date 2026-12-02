import fs from 'node:fs';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function blend(dst, idx, r, g, b, a) {
  const alpha = Math.max(0, Math.min(1, a));
  const inv = 1 - alpha;
  dst[idx] = Math.round(dst[idx] * inv + r * alpha);
  dst[idx + 1] = Math.round(dst[idx + 1] * inv + g * alpha);
  dst[idx + 2] = Math.round(dst[idx + 2] * inv + b * alpha);
  dst[idx + 3] = Math.round(Math.min(255, dst[idx + 3] + 255 * alpha * (1 - dst[idx + 3] / 255)));
}

function insideRoundedRect(x, y, rx, ry, rw, rh, rad) {
  if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
  const cx = Math.max(rx + rad, Math.min(rx + rw - rad, x));
  const cy = Math.max(ry + rad, Math.min(ry + rh - rad, y));
  return Math.hypot(x - cx, y - cy) <= rad;
}

/**
 * Generates a crisp 1024x1024 RGBA PNG app icon depicting a green hardcover book
 * with gold foil trim and a curled white page corner.
 */
export function generateMacIconPng(outPath, size = 1024) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const pixels = Buffer.alloc(size * size * 4);

  const bgPad = size * 0.08;
  const bgRad = size * 0.2;
  const bx = size * 0.18;
  const by = size * 0.14;
  const bw = size * 0.64;
  const bh = size * 0.72;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;

      // Rounded macOS icon squircle backdrop
      if (insideRoundedRect(x, y, bgPad, bgPad, size - bgPad * 2, size - bgPad * 2, bgRad)) {
        const t = y / size;
        const r = Math.round(244 - t * 18);
        const g = Math.round(247 - t * 18);
        const b = Math.round(245 - t * 14);
        pixels[idx] = r;
        pixels[idx + 1] = g;
        pixels[idx + 2] = b;
        pixels[idx + 3] = 255;
      }

      // Soft book shadow
      if (insideRoundedRect(x - 6, y - 14, bx, by, bw, bh, 34)) {
        blend(pixels, idx, 15, 23, 42, 0.18);
      }

      // Hardcover green book body
      if (insideRoundedRect(x, y, bx, by, bw, bh, 34)) {
        const shade = (x - bx) / bw;
        const cr = Math.round(46 - shade * 14);
        const cg = Math.round(125 - shade * 24);
        const cb = Math.round(50 - shade * 14);
        pixels[idx] = cr;
        pixels[idx + 1] = cg;
        pixels[idx + 2] = cb;
        pixels[idx + 3] = 255;

        // Spine shadow rib on left
        if (x < bx + bw * 0.1) {
          blend(pixels, idx, 0, 0, 0, 0.22 * (1 - (x - bx) / (bw * 0.1)));
        }

        // White paper stack on right edge
        if (x >= bx + bw * 0.88 && x <= bx + bw * 0.94 && y >= by + 26 && y <= by + bh - 26) {
          pixels[idx] = 242;
          pixels[idx + 1] = 240;
          pixels[idx + 2] = 234;
        }

        // Gold foil inner frame
        const fx = bx + bw * 0.14;
        const fy = by + bh * 0.08;
        const fw = bw * 0.68;
        const fh = bh * 0.84;
        const border = 7;
        const inOuter = x >= fx && x <= fx + fw && y >= fy && y <= fy + fh;
        const inInner =
          x >= fx + border &&
          x <= fx + fw - border &&
          y >= fy + border &&
          y <= fy + fh - border;
        if (inOuter && !inInner) {
          pixels[idx] = 232;
          pixels[idx + 1] = 201;
          pixels[idx + 2] = 122;
        }

        // Minimalist gold title bars
        const tx = bx + bw * 0.25;
        const tw = bw * 0.46;
        if (
          (x >= tx && x <= tx + tw && y >= by + bh * 0.36 && y <= by + bh * 0.4) ||
          (x >= tx + tw * 0.15 && x <= tx + tw * 0.85 && y >= by + bh * 0.45 && y <= by + bh * 0.48)
        ) {
          pixels[idx] = 232;
          pixels[idx + 1] = 201;
          pixels[idx + 2] = 122;
        }
      }

      // Curled white corner accent at bottom-right of book
      const cx0 = bx + bw * 0.72;
      const cy0 = by + bh * 0.76;
      const cx1 = bx + bw * 0.94;
      const cy1 = by + bh * 0.95;
      if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) {
        const relX = (x - cx0) / (cx1 - cx0);
        const relY = (y - cy0) / (cy1 - cy0);
        if (relX + relY >= 0.92 && relX + relY <= 1.28) {
          pixels[idx] = 252;
          pixels[idx + 1] = 252;
          pixels[idx + 2] = 250;
        }
      }
    }
  }

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type None
    pixels.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);

  fs.writeFileSync(outPath, png);
}

if (process.argv[1] && process.argv[1].endsWith('generate-mac-icon.mjs')) {
  const target = process.argv[2] || 'dist-mac/icon-1024.png';
  fs.mkdirSync(new URL('.', `file://${target.startsWith('/') ? target : process.cwd() + '/' + target}`).pathname, { recursive: true });
  generateMacIconPng(target);
  console.log('Generated', target);
}
