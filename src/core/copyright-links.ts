import type { CopyrightConfig } from '../types';

export interface CopyrightSegment {
  text: string;
  url?: string;
}

export interface CopyrightHitRegion {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function splitCopyrightSegments(
  config: CopyrightConfig,
): CopyrightSegment[] {
  const fullText = config.text;
  if (!fullText) return [];

  const targets: Array<{ match: string; url: string }> = [];
  if (config.authorName && config.authorUrl) {
    targets.push({
      match: config.authorName,
      url: normalizeUrl(config.authorUrl),
    });
  }
  if (config.authorEmail) {
    targets.push({
      match: config.authorEmail,
      url: `mailto:${config.authorEmail.trim()}`,
    });
  }

  if (targets.length === 0) {
    return [{ text: fullText }];
  }

  const matches: Array<{ start: number; end: number; url: string; text: string }> = [];
  for (const t of targets) {
    const idx = fullText.indexOf(t.match);
    if (idx >= 0) {
      matches.push({
        start: idx,
        end: idx + t.match.length,
        url: t.url,
        text: t.match,
      });
    }
  }

  matches.sort((a, b) => a.start - b.start);

  const segments: CopyrightSegment[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue;
    if (m.start > cursor) {
      segments.push({ text: fullText.slice(cursor, m.start) });
    }
    segments.push({ text: m.text, url: m.url });
    cursor = m.end;
  }
  if (cursor < fullText.length) {
    segments.push({ text: fullText.slice(cursor) });
  }

  return segments;
}

/**
 * Draws the copyright notice line and returns clickable link hitboxes in the
 * same coordinate space as (anchorX, baselineY).
 */
export function drawCopyrightLine(params: {
  ctx: CanvasRenderingContext2D;
  config: CopyrightConfig;
  anchorX: number;
  baselineY: number;
  align: 'left' | 'center' | 'right';
  fontSize: number;
  maxWidth: number;
  color: string;
  opacity: number;
  baseline?: 'middle' | 'bottom';
}): CopyrightHitRegion[] {
  const {
    ctx,
    config,
    anchorX,
    baselineY,
    align,
    fontSize,
    maxWidth,
    color,
    opacity,
    baseline = 'middle',
  } = params;

  const segments = splitCopyrightSegments(config);
  if (segments.length === 0) return [];

  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.globalAlpha = opacity;
  ctx.textAlign = 'left';
  ctx.textBaseline = baseline;
  ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

  const rawWidths = segments.map((s) => ctx.measureText(s.text).width);
  const rawTotal = rawWidths.reduce((sum, w) => sum + w, 0);
  const scale = rawTotal > maxWidth && rawTotal > 0 ? maxWidth / rawTotal : 1;

  const actualFontSize = fontSize * scale;
  if (scale < 1) {
    ctx.font = `500 ${actualFontSize.toFixed(2)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  }

  const widths = segments.map((s) => ctx.measureText(s.text).width);
  const totalW = widths.reduce((sum, w) => sum + w, 0);

  let startX = anchorX;
  if (align === 'center') {
    startX = anchorX - totalW / 2;
  } else if (align === 'right') {
    startX = anchorX - totalW;
  }

  const topY =
    baseline === 'bottom'
      ? baselineY - actualFontSize * 1.25
      : baselineY - actualFontSize * 0.65;
  const hitH = Math.max(16, actualFontSize * 1.5);
  const underlineY =
    baseline === 'bottom' ? baselineY - 1 : baselineY + actualFontSize * 0.52;

  const hitRegions: CopyrightHitRegion[] = [];
  let x = startX;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segW = widths[i];
    ctx.fillText(seg.text, x, baselineY);

    if (seg.url) {
      ctx.save();
      ctx.lineWidth = 0.75;
      ctx.globalAlpha = Math.min(1, opacity * 0.85);
      ctx.beginPath();
      ctx.moveTo(x, underlineY);
      ctx.lineTo(x + segW, underlineY);
      ctx.stroke();
      ctx.restore();

      hitRegions.push({
        url: seg.url,
        x: x - 2,
        y: topY - 2,
        w: segW + 4,
        h: hitH + 4,
      });
    }
    x += segW;
  }

  ctx.restore();
  return hitRegions;
}
