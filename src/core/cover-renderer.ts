import {
  drawCopyrightLine,
  type CopyrightHitRegion,
} from './copyright-links';
import type { ResolvedViewerConfig } from '../types';

export interface CoverMetadata {
  pdfTitle?: string;
  pdfAuthor?: string;
  totalPages: number;
}

function parseHexColor(color: string): [number, number, number] | null {
  const hex = color.trim().replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  return null;
}

function isLightColor(color: string): boolean {
  const rgb = parseHexColor(color);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let curr = '';

  for (const word of words) {
    const candidate = curr ? `${curr} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !curr) {
      curr = candidate;
    } else {
      lines.push(curr);
      curr = word;
      if (lines.length >= maxLines) break;
    }
  }

  if (curr && lines.length < maxLines) {
    lines.push(curr);
  }
  return lines;
}

export interface CachedCoverEntry {
  canvas: HTMLCanvasElement;
  hitRegions: CopyrightHitRegion[];
}

export class CoverCanvasCache {
  private canvasCache = new Map<string, CachedCoverEntry>();
  private imageCache = new Map<string, HTMLImageElement>();
  private loadingImages = new Set<string>();

  public getCoverEntry(params: {
    side: 'front-cover' | 'back-cover';
    width: number;
    height: number;
    dpr: number;
    config: ResolvedViewerConfig;
    meta: CoverMetadata;
    onImageLoaded?: () => void;
  }): CachedCoverEntry {
    const { side, width, height, dpr, config, meta, onImageLoaded } = params;
    const w = Math.max(80, Math.round(width));
    const h = Math.max(110, Math.round(height));
    const pixelW = Math.max(1, Math.round(w * dpr));
    const pixelH = Math.max(1, Math.round(h * dpr));

    const imgUrl =
      side === 'front-cover' ? config.book.coverImage : config.book.backCoverImage;
    const loadedImg = imgUrl ? this.getOrLoadImage(imgUrl, onImageLoaded) : null;

    const title =
      side === 'front-cover'
        ? config.book.coverTitle ?? meta.pdfTitle ?? 'Untitled Document'
        : config.book.backCoverTitle ??
          config.book.coverTitle ??
          meta.pdfTitle ??
          'The End';

    const subtitle =
      side === 'front-cover'
        ? config.book.coverSubtitle ??
          meta.pdfAuthor ??
          (meta.totalPages > 0 ? `${meta.totalPages} Pages` : '')
        : config.book.backCoverSubtitle ??
          (meta.totalPages > 0 ? `${meta.totalPages} Pages` : 'End of Document');

    const key = JSON.stringify([
      side,
      pixelW,
      pixelH,
      config.book.coverMode,
      config.book.coverPreset,
      config.book.coverColor,
      config.book.coverAccentColor,
      config.book.coverTextColor ?? '',
      config.book.coverFoilColor,
      title,
      subtitle,
      imgUrl ?? '',
      Boolean(loadedImg),
      config.copyright.enabled,
      config.copyright.showAtEnd,
      config.copyright.text,
      config.copyright.authorName ?? '',
      config.copyright.authorUrl ?? '',
      config.copyright.authorEmail ?? '',
    ]);

    const existing = this.canvasCache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = pixelW;
    canvas.height = pixelH;
    let hitRegions: CopyrightHitRegion[] = [];
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hitRegions = this.paintCover(
        ctx,
        w,
        h,
        side,
        title,
        subtitle,
        meta,
        config,
        loadedImg,
      );
      ctx.restore();
    }

    if (this.canvasCache.size > 16) {
      const oldest = this.canvasCache.keys().next().value;
      if (oldest) this.canvasCache.delete(oldest);
    }
    const entry: CachedCoverEntry = { canvas, hitRegions };
    this.canvasCache.set(key, entry);
    return entry;
  }

  public getCoverCanvas(params: {
    side: 'front-cover' | 'back-cover';
    width: number;
    height: number;
    dpr: number;
    config: ResolvedViewerConfig;
    meta: CoverMetadata;
    onImageLoaded?: () => void;
  }): HTMLCanvasElement {
    return this.getCoverEntry(params).canvas;
  }

  private getOrLoadImage(
    url: string,
    onLoaded?: () => void,
  ): HTMLImageElement | null {
    const cached = this.imageCache.get(url);
    if (cached) return cached;
    if (this.loadingImages.has(url) || typeof Image === 'undefined') return null;

    this.loadingImages.add(url);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.loadingImages.delete(url);
      this.imageCache.set(url, img);
      onLoaded?.();
    };
    img.onerror = () => {
      this.loadingImages.delete(url);
    };
    img.src = url;
    return null;
  }

  private paintCover(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    side: 'front-cover' | 'back-cover',
    title: string,
    subtitle: string,
    meta: CoverMetadata,
    config: ResolvedViewerConfig,
    loadedImg: HTMLImageElement | null,
  ): CopyrightHitRegion[] {
    const baseColor = config.book.coverColor;
    const accentColor = config.book.coverAccentColor;
    const lightBg = isLightColor(baseColor);
    const inkColor =
      config.book.coverTextColor ?? (lightBg ? '#0f172a' : '#f8fafc');
    const foilColor = config.book.coverFoilColor;
    const isFront = side === 'front-cover';

    // Base cover background
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, baseColor);
    bgGrad.addColorStop(1, accentColor);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Custom image mode
    if (config.book.coverMode === 'image' && loadedImg) {
      const scale = Math.max(w / loadedImg.width, h / loadedImg.height);
      const dw = loadedImg.width * scale;
      const dh = loadedImg.height * scale;
      ctx.drawImage(loadedImg, (w - dw) / 2, (h - dh) / 2, dw, dh);

      if (config.book.coverTitle || isFront) {
        const scrim = ctx.createLinearGradient(0, h * 0.55, 0, h);
        scrim.addColorStop(0, 'rgba(0,0,0,0)');
        scrim.addColorStop(1, 'rgba(0,0,0,0.62)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, h * 0.55, w, h * 0.45);
        this.drawCenteredTypography(ctx, w, h, title, subtitle, '#ffffff', h * 0.76);
      }
      const imgHits =
        !isFront && config.copyright.enabled && config.copyright.showAtEnd
          ? drawCopyrightLine({
              ctx,
              config: config.copyright,
              anchorX: w / 2,
              baselineY: h * 0.905,
              align: 'center',
              fontSize: Math.max(8.5, Math.min(11, w * 0.023)),
              maxWidth: w * 0.78,
              color: '#ffffff',
              opacity: 0.78,
              baseline: 'middle',
            })
          : [];
      this.drawBindingCrease(ctx, w, h, isFront);
      return imgHits;
    }

    // Preset designs
    switch (config.book.coverPreset) {
      case 'minimal-modern':
        this.paintMinimalModern(ctx, w, h, isFront, title, subtitle, meta, inkColor, foilColor);
        break;
      case 'leather-folio':
        this.paintLeatherFolio(ctx, w, h, isFront, title, subtitle, meta, inkColor, foilColor);
        break;
      case 'gradient-glass':
        this.paintGradientGlass(ctx, w, h, isFront, title, subtitle, meta, inkColor, foilColor);
        break;
      case 'bold-typography':
        this.paintBoldTypography(ctx, w, h, isFront, title, subtitle, meta, inkColor, foilColor);
        break;
      case 'classic-cloth':
      default:
        this.paintClassicCloth(ctx, w, h, isFront, title, subtitle, meta, inkColor, foilColor);
        break;
    }

    let hitRegions: CopyrightHitRegion[] = [];
    if (!isFront && config.copyright.enabled && config.copyright.showAtEnd && config.copyright.text) {
      hitRegions = drawCopyrightLine({
        ctx,
        config: config.copyright,
        anchorX: w / 2,
        baselineY: h * 0.905,
        align: 'center',
        fontSize: Math.max(8.5, Math.min(11, w * 0.023)),
        maxWidth: w * 0.78,
        color: inkColor,
        opacity: 0.72,
        baseline: 'middle',
      });
    }

    this.drawBindingCrease(ctx, w, h, isFront);
    return hitRegions;
  }

  private drawBindingCrease(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    isFront: boolean,
  ): void {
    const creaseX = isFront ? w * 0.055 : w * 0.945;
    const g = ctx.createLinearGradient(
      isFront ? 0 : w - 24,
      0,
      isFront ? 24 : w,
      0,
    );
    g.addColorStop(0, isFront ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, isFront ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.28)');
    ctx.fillStyle = g;
    ctx.fillRect(isFront ? 0 : w - 24, 0, 24, h);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(creaseX, 0);
    ctx.lineTo(creaseX, h);
    ctx.stroke();
  }

  private drawCenteredTypography(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    title: string,
    subtitle: string,
    color: string,
    centerY: number,
    serif = true,
  ): void {
    const titleSize = Math.max(15, Math.min(30, w * 0.068));
    const subSize = Math.max(10, Math.min(14, w * 0.031));
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = serif
      ? `700 ${titleSize}px Georgia, "Times New Roman", serif`
      : `700 ${titleSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

    const lines = wrapTextLines(ctx, title, w * 0.7, 3);
    const lineH = titleSize * 1.24;
    const startY = centerY - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, startY + i * lineH);
    });

    if (subtitle) {
      ctx.globalAlpha = 0.82;
      ctx.font = serif
        ? `italic ${subSize}px Georgia, "Times New Roman", serif`
        : `500 ${subSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.fillText(
        subtitle,
        w / 2,
        startY + lines.length * lineH + subSize * 0.9,
      );
      ctx.globalAlpha = 1;
    }
  }

  private paintClassicCloth(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    isFront: boolean,
    title: string,
    subtitle: string,
    meta: CoverMetadata,
    inkColor: string,
    foilColor: string,
  ): void {
    // Subtle cloth weave
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let y = 4; y < h; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const pad = Math.max(18, w * 0.065);
    ctx.strokeStyle = foilColor;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(pad + 5, pad + 5, w - (pad + 5) * 2, h - (pad + 5) * 2);
    ctx.globalAlpha = 1;

    if (isFront) {
      // Ornamental diamond & rule
      const ruleY = h * 0.34;
      ctx.strokeStyle = foilColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.34, ruleY);
      ctx.lineTo(w * 0.66, ruleY);
      ctx.stroke();

      this.drawCenteredTypography(ctx, w, h, title, subtitle, foilColor, h * 0.48, true);

      // Footer emblem
      ctx.fillStyle = inkColor;
      ctx.globalAlpha = 0.72;
      ctx.textAlign = 'center';
      ctx.font = `600 ${Math.max(9, w * 0.024)}px Georgia, serif`;
      if (meta.totalPages > 0) {
        ctx.fillText(`EDITION · ${meta.totalPages} PAGES`, w / 2, h * 0.84);
      }
    } else {
      // Matching back cover colophon
      this.drawCenteredTypography(
        ctx,
        w,
        h,
        'FINIS',
        subtitle,
        foilColor,
        h * 0.46,
        true,
      );
      ctx.fillStyle = inkColor;
      ctx.globalAlpha = 0.65;
      ctx.textAlign = 'center';
      ctx.font = `italic ${Math.max(10, w * 0.026)}px Georgia, serif`;
      ctx.fillText(title, w / 2, h * 0.83);
    }
    ctx.restore();
  }

  private paintMinimalModern(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    isFront: boolean,
    title: string,
    subtitle: string,
    meta: CoverMetadata,
    inkColor: string,
    foilColor: string,
  ): void {
    ctx.save();
    // Clean accent band along binding edge
    ctx.fillStyle = foilColor;
    ctx.globalAlpha = 0.88;
    ctx.fillRect(isFront ? 0 : w - w * 0.045, 0, w * 0.045, h);
    ctx.globalAlpha = 1;

    const padX = w * 0.14;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = inkColor;

    if (isFront) {
      ctx.globalAlpha = 0.65;
      ctx.font = `700 ${Math.max(9, w * 0.023)}px -apple-system, sans-serif`;
      ctx.fillText('DIGITAL EDITION', padX, h * 0.14);
      ctx.globalAlpha = 1;

      const titleSize = Math.max(18, Math.min(32, w * 0.072));
      ctx.font = `700 ${titleSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const lines = wrapTextLines(ctx, title, w * 0.72, 4);
      lines.forEach((line, i) => {
        ctx.fillText(line, padX, h * 0.28 + i * titleSize * 1.2);
      });

      if (subtitle) {
        ctx.globalAlpha = 0.78;
        ctx.font = `500 ${Math.max(11, w * 0.03)}px -apple-system, sans-serif`;
        ctx.fillText(subtitle, padX, h * 0.76);
      }
      if (meta.totalPages > 0) {
        ctx.globalAlpha = 0.55;
        ctx.font = `500 ${Math.max(10, w * 0.024)}px -apple-system, sans-serif`;
        ctx.fillText(`${meta.totalPages} Pages`, padX, h * 0.83);
      }
    } else {
      ctx.globalAlpha = 0.75;
      ctx.font = `600 ${Math.max(12, w * 0.036)}px -apple-system, sans-serif`;
      ctx.fillText(title, padX, h * 0.42);
      ctx.globalAlpha = 0.55;
      ctx.font = `500 ${Math.max(10, w * 0.026)}px -apple-system, sans-serif`;
      ctx.fillText(subtitle || 'End of Book', padX, h * 0.5);
    }
    ctx.restore();
  }

  private paintLeatherFolio(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    isFront: boolean,
    title: string,
    subtitle: string,
    meta: CoverMetadata,
    _inkColor: string,
    foilColor: string,
  ): void {
    ctx.save();
    // Spine raised ribs
    const ribX = isFront ? 0 : w - w * 0.08;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let i = 1; i <= 4; i++) {
      ctx.fillRect(ribX, h * (i * 0.19), w * 0.08, 6);
    }

    // Stitched dashed inset border
    const pad = Math.max(16, w * 0.06);
    ctx.strokeStyle = foilColor;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    if (isFront) {
      // Framed title plaque
      const boxW = w * 0.72;
      const boxH = h * 0.28;
      const bx = (w - boxW) / 2;
      const by = h * 0.3;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = foilColor;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(bx, by, boxW, boxH);

      this.drawCenteredTypography(
        ctx,
        w,
        h,
        title,
        subtitle,
        foilColor,
        by + boxH / 2,
        true,
      );

      if (meta.totalPages > 0) {
        ctx.fillStyle = foilColor;
        ctx.globalAlpha = 0.75;
        ctx.textAlign = 'center';
        ctx.font = `600 ${Math.max(9, w * 0.023)}px Georgia, serif`;
        ctx.fillText(`FOLIO · ${meta.totalPages} PP.`, w / 2, h * 0.85);
      }
    } else {
      this.drawCenteredTypography(
        ctx,
        w,
        h,
        'END OF VOLUME',
        title,
        foilColor,
        h * 0.48,
        true,
      );
    }
    ctx.restore();
  }

  private paintGradientGlass(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    isFront: boolean,
    title: string,
    subtitle: string,
    meta: CoverMetadata,
    inkColor: string,
    foilColor: string,
  ): void {
    ctx.save();
    // Soft geometric radial glow
    const glow = ctx.createRadialGradient(w * 0.75, h * 0.2, 10, w * 0.6, h * 0.3, w * 0.9);
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Frosted card
    const cardW = w * 0.78;
    const cardH = isFront ? h * 0.36 : h * 0.24;
    const cx = (w - cardW) / 2;
    const cy = (h - cardH) / 2;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(cx, cy, cardW, cardH, 12);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (isFront) {
      this.drawCenteredTypography(ctx, w, h, title, subtitle, inkColor, h * 0.5, false);
      if (meta.totalPages > 0) {
        ctx.fillStyle = foilColor;
        ctx.textAlign = 'center';
        ctx.font = `600 ${Math.max(9, w * 0.024)}px -apple-system, sans-serif`;
        ctx.fillText(`${meta.totalPages} PAGES`, w / 2, cy + cardH - 18);
      }
    } else {
      this.drawCenteredTypography(
        ctx,
        w,
        h,
        'Completed',
        title,
        inkColor,
        h * 0.5,
        false,
      );
    }
    ctx.restore();
  }

  private paintBoldTypography(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    isFront: boolean,
    title: string,
    subtitle: string,
    meta: CoverMetadata,
    inkColor: string,
    foilColor: string,
  ): void {
    ctx.save();
    const padX = w * 0.12;

    ctx.strokeStyle = foilColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX, h * 0.14);
    ctx.lineTo(w - padX, h * 0.14);
    ctx.moveTo(padX, h * 0.86);
    ctx.lineTo(w - padX, h * 0.86);
    ctx.stroke();

    ctx.fillStyle = inkColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    if (isFront) {
      const titleSize = Math.max(22, Math.min(40, w * 0.09));
      ctx.font = `900 ${titleSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const lines = wrapTextLines(ctx, title.toUpperCase(), w * 0.76, 4);
      lines.forEach((line, i) => {
        ctx.fillText(line, padX, h * 0.22 + i * titleSize * 1.12);
      });

      ctx.fillStyle = foilColor;
      ctx.font = `700 ${Math.max(11, w * 0.032)}px -apple-system, sans-serif`;
      if (subtitle) {
        ctx.fillText(subtitle.toUpperCase(), padX, h * 0.78);
      }
      if (meta.totalPages > 0) {
        ctx.textAlign = 'right';
        ctx.fillText(`${meta.totalPages}P`, w - padX, h * 0.78);
      }
    } else {
      const size = Math.max(20, Math.min(34, w * 0.08));
      ctx.font = `900 ${size}px -apple-system, sans-serif`;
      ctx.fillText('FIN.', padX, h * 0.36);
      ctx.fillStyle = foilColor;
      ctx.font = `600 ${Math.max(10, w * 0.028)}px -apple-system, sans-serif`;
      ctx.fillText(title.toUpperCase(), padX, h * 0.48);
    }
    ctx.restore();
  }
}
