import fs from 'node:fs';
import path from 'node:path';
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

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sdRoundedRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const dx = Math.abs(px - cx) - hw;
  const dy = Math.abs(py - cy) - hh;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function blendRgba(buf, idx, r, g, b, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  if (a <= 0) return;
  const dstA = buf[idx + 3] / 255;
  const outA = a + dstA * (1 - a);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * a + buf[idx] * dstA * (1 - a)) / outA);
  buf[idx + 1] = Math.round((g * a + buf[idx + 1] * dstA * (1 - a)) / outA);
  buf[idx + 2] = Math.round((b * a + buf[idx + 2] * dstA * (1 - a)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

/**
 * Generates an anti-aliased 1024x1024 RGBA PNG macOS app icon featuring a
 * green linen hardcover book with spine shading, gold foil frame & crest,
 * layered paper block, and a smooth bottom-right page curl.
 */
export function generateMacIconPng(outPath, size = 1024) {
  const pixels = Buffer.alloc(size * size * 4);
  const s = size / 1024;

  // Geometry in 1024-unit design space
  const bgX = 72 * s;
  const bgY = 72 * s;
  const bgW = 880 * s;
  const bgH = 880 * s;
  const bgR = 196 * s;

  const bookX = 216 * s;
  const bookY = 148 * s;
  const bookW = 592 * s;
  const bookH = 728 * s;
  const bookR = 40 * s;

  const pagesX = 252 * s;
  const pagesY = 176 * s;
  const pagesW = 542 * s;
  const pagesH = 674 * s;
  const pagesR = 24 * s;

  // Front cover sits slightly inset on top of page stack
  const frontW = 556 * s;
  const frontH = 708 * s;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;

      // 1. Soft Apple-style squircle background
      const dBg = sdRoundedRect(x, y, bgX, bgY, bgW, bgH, bgR);
      const bgAlpha = 1 - smoothstep(-1.2, 1.2, dBg);
      if (bgAlpha > 0) {
        const ny = (y - bgY) / bgH;
        const nx = (x - bgX) / bgW;
        const radial = Math.hypot(nx - 0.5, ny - 0.35);
        const r = Math.round(248 - ny * 18 - radial * 10);
        const g = Math.round(251 - ny * 14 - radial * 8);
        const b = Math.round(248 - ny * 16 - radial * 8);
        blendRgba(pixels, idx, r, g, b, bgAlpha);

        // Subtle inner rim highlight
        if (dBg > -4 * s && dBg < 0) {
          blendRgba(pixels, idx, 255, 255, 255, 0.55 * bgAlpha);
        }
      }

      // 2. Ambient drop shadow beneath book
      const dShadow = sdRoundedRect(x - 4 * s, y - 24 * s, bookX, bookY, bookW, bookH, bookR);
      if (dShadow < 56 * s) {
        const shadowA = (1 - smoothstep(-6 * s, 56 * s, dShadow)) * 0.24 * bgAlpha;
        blendRgba(pixels, idx, 10, 22, 14, shadowA);
      }

      // 3. Back cover board + layered paper edge peeking on right/bottom
      const dBack = sdRoundedRect(x, y, bookX, bookY, bookW, bookH, bookR);
      const backA = 1 - smoothstep(-1.0, 1.0, dBack);
      if (backA > 0) {
        blendRgba(pixels, idx, 18, 20, 24, backA);
      }

      const dPages = sdRoundedRect(x, y, pagesX, pagesY, pagesW, pagesH, pagesR);
      const pagesA = 1 - smoothstep(-1.0, 1.0, dPages);
      if (pagesA > 0) {
        const stripe = Math.sin(x * 0.85) * 4;
        blendRgba(pixels, idx, 241 + stripe, 238 + stripe, 230 + stripe, pagesA);
      }

      // 4. Front obsidian black hardcover
      const dFront = sdRoundedRect(x, y, bookX, bookY, frontW, frontH, bookR);
      const frontA = 1 - smoothstep(-1.0, 1.0, dFront);
      if (frontA > 0) {
        const u = (x - bookX) / frontW;
        const v = (y - bookY) / frontH;

        // Cloth weave texture + sleek obsidian-black gradient
        const weave = ((Math.sin(x * 0.65) + Math.sin(y * 0.65)) * 0.5) * 2.8;
        let r = 34 - u * 12 - v * 10 + weave;
        let g = 36 - u * 12 - v * 10 + weave;
        let b = 42 - u * 12 - v * 10 + weave;

        // Raised curved spine & hinge groove on left side
        if (u < 0.14) {
          const spineT = u / 0.14;
          const highlight = Math.sin(spineT * Math.PI) * 14;
          const groove = Math.exp(-Math.pow((u - 0.115) / 0.014, 2)) * 26;
          r = r + highlight - groove;
          g = g + highlight - groove;
          b = b + highlight - groove;
        }

        blendRgba(pixels, idx, Math.max(0, r), Math.max(0, g), Math.max(0, b), frontA);

        // Gold foil rounded frame
        const fX = bookX + 94 * s;
        const fY = bookY + 54 * s;
        const fW = frontW - 140 * s;
        const fH = frontH - 108 * s;
        const dFrame = Math.abs(sdRoundedRect(x, y, fX, fY, fW, fH, 16 * s));
        const frameA = (1 - smoothstep(1.5 * s, 4.2 * s, dFrame)) * frontA;
        if (frameA > 0) {
          blendRgba(pixels, idx, 236, 204, 118, frameA * 0.92);
        }

        // Gold ornamental center crest (book diamond + title lines)
        const crestCx = fX + fW / 2;
        const crestCy = bookY + frontH * 0.34;
        const dDiamond = Math.abs(x - crestCx) + Math.abs(y - crestCy) - 38 * s;
        const diamondA = (1 - smoothstep(-1.5 * s, 1.5 * s, dDiamond)) * frontA;
        if (diamondA > 0) {
          blendRgba(pixels, idx, 236, 204, 118, diamondA * 0.9);
        }

        // Title foil bars
        const dBar1 = sdRoundedRect(x, y, crestCx - 110 * s, bookY + frontH * 0.48, 220 * s, 20 * s, 10 * s);
        const dBar2 = sdRoundedRect(x, y, crestCx - 72 * s, bookY + frontH * 0.54, 144 * s, 13 * s, 6.5 * s);
        const barA = (1 - smoothstep(-1.0, 1.0, Math.min(dBar1, dBar2))) * frontA;
        if (barA > 0) {
          blendRgba(pixels, idx, 238, 208, 126, barA * 0.95);
        }
      }

      // 5. Realistic bottom-right curled page corner overlay
      const cornerX = bookX + frontW;
      const cornerY = bookY + frontH;
      const curlSize = 154 * s;
      const flapTipX = cornerX - curlSize;
      const flapTipY = cornerY - curlSize;
      // Fold line runs diagonally from (cornerX - curlSize, cornerY) to (cornerX, cornerY - curlSize)
      const foldLine = (x - flapTipX) + (y - cornerY);
      if (dFront < 0 && x >= flapTipX - 44 * s && y >= flapTipY - 44 * s) {
        // Revealed inner page triangle underneath (foldLine >= 0) — warm shaded cream
        if (foldLine >= 0 && x >= flapTipX && y >= flapTipY) {
          const depthShade = smoothstep(0, 95 * s, foldLine);
          const ur = Math.round(212 + depthShade * 28);
          const ug = Math.round(209 + depthShade * 28);
          const ub = Math.round(200 + depthShade * 28);
          const underA = (1 - smoothstep(-1.0, 1.0, dFront)) * smoothstep(-1, 2, foldLine);
          blendRgba(pixels, idx, ur, ug, ub, underA);
        }

        // Drop shadow cast by the curled flap onto the green cover behind it
        if (foldLine < 0 && x >= flapTipX - 36 * s && y >= flapTipY - 36 * s) {
          const sDist = Math.max(flapTipX - x, flapTipY - y, -foldLine * 0.25);
          if (sDist < 28 * s) {
            const sAlpha = (1 - smoothstep(0, 28 * s, Math.max(0, sDist))) * 0.36 * frontA;
            blendRgba(pixels, idx, 8, 22, 12, sAlpha);
          }
        }

        // Lifted bright white dog-ear flap curving inward (foldLine <= 0)
        const dFlap = Math.max(flapTipX - x, flapTipY - y, foldLine);
        const edgeAA = (1 - smoothstep(-1.5, 1.5, dFlap)) * frontA;
        if (edgeAA > 0) {
          // 3D cylindrical curl highlight along the fold
          const distFromFold = Math.max(0, -foldLine);
          const sheen = smoothstep(0, 75 * s, distFromFold);
          const pr = Math.round(255 - (1 - sheen) * 16);
          const pg = Math.round(254 - (1 - sheen) * 17);
          const pb = Math.round(251 - (1 - sheen) * 20);
          blendRgba(pixels, idx, pr, pg, pb, edgeAA);
        }
      }
    }
  }

  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    pixels.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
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

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
}

if (process.argv[1] && process.argv[1].endsWith('generate-mac-icon.mjs')) {
  const target = process.argv[2] || 'dist-mac/icon-1024.png';
  generateMacIconPng(target);
  console.log('Generated', target);
}
