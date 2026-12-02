import { drawPageAnnotations } from './annotations';
import {
  drawCopyrightLine,
  type CopyrightHitRegion,
} from './copyright-links';
import {
  computeCurlGeometry,
  getAnimatedCurlPointer,
  type CornerAnchor,
  type CurlGeometry,
  type FlipSide,
  type Point,
} from './curl-math';
import type { PageSlot, SpreadKind } from './spread';
import type {
  NormalizedRect,
  PdfAnnotation,
  ResolvedViewMode,
  ResolvedViewerConfig,
} from '../types';

export interface PageSearchHighlight {
  rects: NormalizedRect[];
  isActive: boolean;
}

export type PageSearchLookup = (
  pageNumber: PageSlot,
) => PageSearchHighlight[];

export interface SpreadPagesSnapshot {
  leftPage: PageSlot;
  rightPage: PageSlot;
}

export interface FlipRenderState {
  side: FlipSide;
  corner: CornerAnchor;
  pointer: Point;
  /** Front of the turning page. */
  frontPage: PageSlot;
  /** Back of the turning page (shown on the curled flap). */
  backsidePage: PageSlot;
  /** Page revealed underneath the turning page. */
  underneathPage: PageSlot;
  /** True when turning in 2-page spread mode (spine bound). */
  spineBound: boolean;
}

export interface BookLayoutMetrics {
  canvasCssWidth: number;
  canvasCssHeight: number;
  bookX: number;
  bookY: number;
  bookWidth: number;
  bookHeight: number;
  pageWidth: number;
  pageHeight: number;
  leftPageX: number;
  rightPageX: number;
  pageY: number;
  spineX: number;
  coverPadding: number;
  leftStackWidth: number;
  rightStackWidth: number;
  mode: ResolvedViewMode;
  spreadKind: SpreadKind;
}

export type PageCanvasLookup = (
  pageNumber: PageSlot,
  width: number,
  height: number,
) => HTMLCanvasElement | null;

export type PageAnnotationsLookup = (
  pageNumber: PageSlot,
) => PdfAnnotation[];

export type CoverHitRegionsLookup = (
  side: 'front-cover' | 'back-cover',
  width: number,
  height: number,
) => CopyrightHitRegion[];

function tracePolygon(ctx: CanvasRenderingContext2D, points: Point[], ox: number, oy: number): void {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(ox + points[0].x, oy + points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(ox + points[i].x, oy + points[i].y);
  }
  ctx.closePath();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function computeBookLayout(
  availableWidth: number,
  availableHeight: number,
  pageAspectRatio: number,
  mode: ResolvedViewMode,
  zoom: number,
  config: ResolvedViewerConfig,
  spreadKind: SpreadKind = mode === 'single' ? 'single' : 'open',
  /**
   * Horizontal cover-centering ratio in 'book' mode:
   * -1 = centered closed-front, 0 = centered open 2-page spread, +1 = centered closed-back.
   */
  coverShiftRatio?: number,
): BookLayoutMetrics {
  const safeRatio = Math.max(0.35, Math.min(2.2, pageAspectRatio || 0.72));
  const bookEnabled = config.book.enabled;
  const coverPadding = bookEnabled ? config.book.coverPadding : 0;
  const stackDepth =
    bookEnabled && config.book.pageStackEdges ? config.book.pageStackDepth : 0;

  // Extra margin inside canvas for soft drop shadows and corner curl overhang
  const shadowMarginX = bookEnabled && config.book.dropShadow ? 26 : 10;
  const shadowMarginTop = bookEnabled && config.book.dropShadow ? 16 : 8;
  const shadowMarginBottom = bookEnabled && config.book.dropShadow ? 34 : 12;

  const fullStackLeft = mode === 'book' ? stackDepth : 0;
  const fullStackRight = stackDepth;
  const horizontalChrome =
    coverPadding * 2 + fullStackLeft + fullStackRight + shadowMarginX * 2;
  const verticalChrome = coverPadding * 2 + shadowMarginTop + shadowMarginBottom;

  const maxSpreadW = Math.max(160, availableWidth - horizontalChrome);
  const maxPageH = Math.max(180, availableHeight - verticalChrome);

  const refPagesX = mode === 'book' ? 2 : 1;
  let basePageW = maxSpreadW / refPagesX;
  let basePageH = basePageW / safeRatio;

  if (basePageH > maxPageH) {
    basePageH = maxPageH;
    basePageW = basePageH * safeRatio;
  }

  const pageWidth = Math.max(80, Math.round(basePageW * zoom));
  const pageHeight = Math.max(110, Math.round(basePageH * zoom));

  // Keep canvasCssWidth CONSTANT in 'book' mode across closed-front, open, and closed-back
  // so transitions never resize the canvas or jump pointer coordinates!
  const fullPagesW = pageWidth * refPagesX;
  const fullBookW = fullPagesW + fullStackLeft + fullStackRight + coverPadding * 2;
  const canvasCssWidth = Math.round(fullBookW + shadowMarginX * 2);
  const bookHeight = pageHeight + coverPadding * 2;
  const canvasCssHeight = Math.round(bookHeight + shadowMarginTop + shadowMarginBottom);

  const pageY = shadowMarginTop + coverPadding;
  const openLeftPageX = shadowMarginX + coverPadding + fullStackLeft;
  const openRightPageX = mode === 'book' ? openLeftPageX + pageWidth : openLeftPageX;

  if (mode === 'single') {
    return {
      canvasCssWidth,
      canvasCssHeight,
      bookX: shadowMarginX,
      bookY: shadowMarginTop,
      bookWidth: fullBookW,
      bookHeight,
      pageWidth,
      pageHeight,
      leftPageX: openLeftPageX,
      rightPageX: openLeftPageX,
      pageY,
      spineX: openLeftPageX + pageWidth,
      coverPadding,
      leftStackWidth: 0,
      rightStackWidth: fullStackRight,
      mode,
      spreadKind,
    };
  }

  const defaultRatio =
    spreadKind === 'closed-front' ? -1 : spreadKind === 'closed-back' ? 1 : 0;
  const shiftRatio = coverShiftRatio ?? defaultRatio;
  const shiftX = Math.round(shiftRatio * (pageWidth / 2));

  const leftPageX = openLeftPageX + shiftX;
  const rightPageX = openRightPageX + shiftX;
  const spineX = rightPageX;

  let leftStackWidth = stackDepth;
  let rightStackWidth = stackDepth;
  let bookX = leftPageX - leftStackWidth - coverPadding;
  let bookWidth = fullBookW;

  if (shiftRatio < 0) {
    // Interpolating between closed-front (-1) and open (0)
    const openAmount = Math.max(0, Math.min(1, 1 + shiftRatio));
    leftStackWidth = Math.round(stackDepth * openAmount);
    const leftEdge =
      (rightPageX - coverPadding) * (1 - openAmount) +
      (leftPageX - leftStackWidth - coverPadding) * openAmount;
    const rightEdge = rightPageX + pageWidth + rightStackWidth + coverPadding;
    bookX = leftEdge;
    bookWidth = Math.max(pageWidth + coverPadding * 2, rightEdge - leftEdge);
  } else if (shiftRatio > 0) {
    // Interpolating between open (0) and closed-back (+1)
    const openAmount = Math.max(0, Math.min(1, 1 - shiftRatio));
    rightStackWidth = Math.round(stackDepth * openAmount);
    const leftEdge = leftPageX - leftStackWidth - coverPadding;
    const rightEdge =
      (leftPageX + pageWidth + coverPadding) * (1 - openAmount) +
      (rightPageX + pageWidth + rightStackWidth + coverPadding) * openAmount;
    bookX = leftEdge;
    bookWidth = Math.max(pageWidth + coverPadding * 2, rightEdge - leftEdge);
  }

  return {
    canvasCssWidth,
    canvasCssHeight,
    bookX,
    bookY: shadowMarginTop,
    bookWidth,
    bookHeight,
    pageWidth,
    pageHeight,
    leftPageX,
    rightPageX,
    pageY,
    spineX,
    coverPadding,
    leftStackWidth,
    rightStackWidth,
    mode,
    spreadKind,
  };
}

export function buildPageDarkFilter(config: ResolvedViewerConfig): string {
  const { style, invert, brightness, contrast } = config.pageDarkMode;
  if (style === 'invert') {
    return `invert(${invert}) brightness(${brightness}) contrast(${contrast})`;
  }
  if (style === 'sepia-dark') {
    return `invert(${invert}) hue-rotate(180deg) sepia(0.24) brightness(${brightness}) contrast(${contrast})`;
  }
  // 'smart' default: preserves hues of illustrations/photos while darkening page & lightening text
  return `invert(${invert}) hue-rotate(180deg) brightness(${brightness}) contrast(${contrast})`;
}

export class FlipbookRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private darkCanvasCache = new WeakMap<
    HTMLCanvasElement,
    { key: string; canvas: HTMLCanvasElement }
  >();
  private copyrightHitRegions: CopyrightHitRegion[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D context for flipbook canvas');
    }
    this.ctx = ctx;
  }

  public getCopyrightLinkAt(pt: Point): string | null {
    for (let i = this.copyrightHitRegions.length - 1; i >= 0; i--) {
      const r = this.copyrightHitRegions[i];
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
        return r.url;
      }
    }
    return null;
  }

  public render(params: {
    layout: BookLayoutMetrics;
    dpr: number;
    config: ResolvedViewerConfig;
    isPageDark: boolean;
    totalPages: number;
    spread: SpreadPagesSnapshot;
    flipState: FlipRenderState | null;
    hintState: FlipRenderState | null;
    lookupCanvas: PageCanvasLookup;
    lookupAnnotations?: PageAnnotationsLookup;
    lookupSearchHighlights?: PageSearchLookup;
    lookupCoverHits?: CoverHitRegionsLookup;
    selectedAnnotationId?: string | null;
  }): void {
    const {
      layout,
      dpr,
      config,
      isPageDark,
      totalPages,
      spread,
      flipState,
      hintState,
      lookupCanvas,
      lookupAnnotations,
      lookupSearchHighlights,
      lookupCoverHits,
      selectedAnnotationId = null,
    } = params;
    this.copyrightHitRegions = [];
    const pixelW = Math.max(1, Math.round(layout.canvasCssWidth * dpr));
    const pixelH = Math.max(1, Math.round(layout.canvasCssHeight * dpr));

    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }
    this.canvas.style.width = `${layout.canvasCssWidth}px`;
    this.canvas.style.height = `${layout.canvasCssHeight}px`;

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, layout.canvasCssWidth, layout.canvasCssHeight);

    const isClosed =
      layout.mode === 'book' &&
      (layout.spreadKind === 'closed-front' || layout.spreadKind === 'closed-back');

    // 1. Soft under-book drop shadow
    if (config.book.enabled && config.book.dropShadow) {
      this.drawBookDropShadow(ctx, layout, config);
    }

    // 2. Hardcover frame
    if (config.book.enabled) {
      this.drawHardcover(ctx, layout, config);
    }

    // 3. Layered paper stack edges on left and right sides
    if (config.book.enabled && config.book.pageStackEdges) {
      this.drawPageStacks(ctx, layout, config, isPageDark);
    }

    // 4. Static spread pages (or closed cover page)
    const activeCurl = flipState ?? hintState;
    if (isClosed) {
      const isFront = layout.spreadKind === 'closed-front';
      const closedPage = isFront
        ? spread.rightPage ?? spread.leftPage ?? null
        : spread.leftPage ?? spread.rightPage ?? null;
      const closedX = isFront ? layout.rightPageX : layout.leftPageX;
      if (!activeCurl) {
        if (closedPage !== null) {
          this.drawPageSlot(
            ctx,
            closedX,
            layout.pageY,
            layout.pageWidth,
            layout.pageHeight,
            closedPage,
            config,
            isPageDark,
            totalPages,
            lookupCanvas,
            lookupAnnotations,
            selectedAnnotationId,
            lookupCoverHits,
            lookupSearchHighlights,
          );
          if (typeof closedPage === 'number') {
            this.drawClosedSpineEdge(ctx, layout, config);
          }
        } else {
          // Solid closed hardcover back board when book ends on an even spread
          this.drawClosedHardcoverBack(ctx, layout, config);
        }
      }
    } else if (layout.mode === 'book') {
      const curlOnLeft = activeCurl?.side === 'left';
      const curlOnRight = activeCurl?.side === 'right';

      if (!curlOnLeft && spread.leftPage !== null) {
        this.drawPageSlot(
          ctx,
          layout.leftPageX,
          layout.pageY,
          layout.pageWidth,
          layout.pageHeight,
          spread.leftPage,
          config,
          isPageDark,
          totalPages,
          lookupCanvas,
          lookupAnnotations,
          selectedAnnotationId,
          lookupCoverHits,
          lookupSearchHighlights,
        );
      }

      if (!curlOnRight && spread.rightPage !== null) {
        this.drawPageSlot(
          ctx,
          layout.rightPageX,
          layout.pageY,
          layout.pageWidth,
          layout.pageHeight,
          spread.rightPage,
          config,
          isPageDark,
          totalPages,
          lookupCanvas,
          lookupAnnotations,
          selectedAnnotationId,
          lookupCoverHits,
          lookupSearchHighlights,
        );
      }

      // 5. Center spine gutter shadow on static pages (only when both sides have pages)
      if (spread.leftPage !== null && spread.rightPage !== null) {
        this.drawSpineShadow(ctx, layout, config, activeCurl);
      }
    } else if (!activeCurl) {
      this.drawPageSlot(
        ctx,
        layout.leftPageX,
        layout.pageY,
        layout.pageWidth,
        layout.pageHeight,
        spread.leftPage,
        config,
        isPageDark,
        totalPages,
        lookupCanvas,
        lookupAnnotations,
        selectedAnnotationId,
        lookupCoverHits,
        lookupSearchHighlights,
      );
    }

    // 6. Active corner curl or hover corner hint
    if (activeCurl) {
      this.drawCornerCurl(
        ctx,
        layout,
        config,
        isPageDark,
        totalPages,
        activeCurl,
        lookupCanvas,
        lookupAnnotations,
        selectedAnnotationId,
      );
    }

    ctx.restore();
  }

  private drawBookDropShadow(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
  ): void {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.24)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    drawRoundedRect(
      ctx,
      layout.bookX + 6,
      layout.bookY + 4,
      layout.bookWidth - 12,
      layout.bookHeight - 4,
      config.book.coverRadius,
    );
    ctx.fill();
    ctx.restore();
  }

  private drawHardcover(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
  ): void {
    const { bookX, bookY, bookWidth, bookHeight } = layout;
    const r = config.book.coverRadius;

    ctx.save();
    drawRoundedRect(ctx, bookX, bookY, bookWidth, bookHeight, r);

    // Subtle vertical lighting gradient across cover
    const grad = ctx.createLinearGradient(bookX, bookY, bookX, bookY + bookHeight);
    grad.addColorStop(0, config.book.coverColor);
    grad.addColorStop(0.5, config.book.coverColor);
    grad.addColorStop(1, config.book.coverAccentColor);
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner bevel stroke
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    // Subtle spine crease notch in open book mode
    if (layout.mode === 'book' && layout.spreadKind === 'open') {
      const spineGrad = ctx.createLinearGradient(
        layout.spineX - 10,
        bookY,
        layout.spineX + 10,
        bookY,
      );
      spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
      spineGrad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spineGrad;
      ctx.fillRect(layout.spineX - 10, bookY, 20, bookHeight);
    }
    ctx.restore();
  }

  private drawClosedSpineEdge(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
  ): void {
    const intensity = config.book.spineShadow;
    if (intensity <= 0) return;
    const isFront = layout.spreadKind === 'closed-front';
    const x = isFront ? layout.rightPageX : layout.leftPageX;
    const y = layout.pageY;
    const w = layout.pageWidth;
    const h = layout.pageHeight;
    const edgeW = Math.min(24, config.book.spineWidth * 0.75);

    ctx.save();
    if (isFront) {
      const g = ctx.createLinearGradient(x, y, x + edgeW, y);
      g.addColorStop(0, `rgba(0, 0, 0, ${(intensity * 0.34).toFixed(3)})`);
      g.addColorStop(0.35, `rgba(255, 255, 255, ${(intensity * 0.14).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, edgeW, h);
    } else {
      const g = ctx.createLinearGradient(x + w - edgeW, y, x + w, y);
      g.addColorStop(0, 'rgba(0, 0, 0, 0)');
      g.addColorStop(0.65, `rgba(255, 255, 255, ${(intensity * 0.14).toFixed(3)})`);
      g.addColorStop(1, `rgba(0, 0, 0, ${(intensity * 0.34).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(x + w - edgeW, y, edgeW, h);
    }
    ctx.restore();
  }

  private drawClosedHardcoverBack(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
  ): void {
    const { leftPageX: x, pageY: y, pageWidth: w, pageHeight: h } = layout;
    ctx.save();
    ctx.fillStyle = config.book.coverColor;
    ctx.fillRect(x, y, w, h);

    const sheen = ctx.createLinearGradient(x, y, x + w, y + h);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    sheen.addColorStop(0.5, 'rgba(0, 0, 0, 0.04)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);

    // Subtle embossed cover border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 18, y + 18, Math.max(10, w - 36), Math.max(10, h - 36));
    ctx.restore();
  }

  private drawPageStacks(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
    isPageDark: boolean,
  ): void {
    const { leftPageX, rightPageX, pageWidth, pageHeight, pageY } = layout;
    const { leftStackWidth, rightStackWidth } = layout;
    const baseColor = isPageDark
      ? config.book.darkPageStackColor
      : config.book.pageStackColor;
    const lineColor = isPageDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.12)';

    // Left stack (only in 2-page book mode)
    if (leftStackWidth > 0) {
      const sx = leftPageX - leftStackWidth;
      ctx.save();
      ctx.fillStyle = baseColor;
      ctx.fillRect(sx, pageY + 2, leftStackWidth, pageHeight - 4);

      const shade = ctx.createLinearGradient(sx, pageY, leftPageX, pageY);
      shade.addColorStop(0, 'rgba(0,0,0,0.2)');
      shade.addColorStop(0.5, 'rgba(0,0,0,0.03)');
      shade.addColorStop(1, 'rgba(0,0,0,0.1)');
      ctx.fillStyle = shade;
      ctx.fillRect(sx, pageY + 2, leftStackWidth, pageHeight - 4);

      // Individual sheet lines
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      for (let x = sx + 2; x < leftPageX; x += 2.5) {
        ctx.beginPath();
        ctx.moveTo(x, pageY + 2);
        ctx.lineTo(x, pageY + pageHeight - 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Right stack
    if (rightStackWidth > 0) {
      const rx =
        layout.mode === 'book'
          ? rightPageX + pageWidth
          : leftPageX + pageWidth;
      ctx.save();
      ctx.fillStyle = baseColor;
      ctx.fillRect(rx, pageY + 2, rightStackWidth, pageHeight - 4);

      const shade = ctx.createLinearGradient(rx, pageY, rx + rightStackWidth, pageY);
      shade.addColorStop(0, 'rgba(0,0,0,0.1)');
      shade.addColorStop(0.5, 'rgba(0,0,0,0.03)');
      shade.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = shade;
      ctx.fillRect(rx, pageY + 2, rightStackWidth, pageHeight - 4);

      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      for (let x = rx + 2; x < rx + rightStackWidth; x += 2.5) {
        ctx.beginPath();
        ctx.moveTo(x, pageY + 2);
        ctx.lineTo(x, pageY + pageHeight - 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private getDrawablePageCanvas(
    pageCanvas: HTMLCanvasElement,
    config: ResolvedViewerConfig,
    isPageDark: boolean,
  ): { canvas: HTMLCanvasElement; filterUsedOnCtx: boolean } {
    if (!isPageDark) {
      return { canvas: pageCanvas, filterUsedOnCtx: false };
    }
    if (typeof this.ctx.filter === 'string') {
      return { canvas: pageCanvas, filterUsedOnCtx: true };
    }

    // Fallback for engines without CanvasRenderingContext2D.filter support
    const { invert, brightness, contrast } = config.pageDarkMode;
    const key = `${config.pageDarkMode.style}:${invert}:${brightness}:${contrast}`;
    const existing = this.darkCanvasCache.get(pageCanvas);
    if (existing && existing.key === key) {
      return { canvas: existing.canvas, filterUsedOnCtx: false };
    }

    const out = document.createElement('canvas');
    out.width = pageCanvas.width;
    out.height = pageCanvas.height;
    const octx = out.getContext('2d');
    if (!octx) return { canvas: pageCanvas, filterUsedOnCtx: false };

    octx.drawImage(pageCanvas, 0, 0);
    const img = octx.getImageData(0, 0, out.width, out.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      // Invert
      let ir = r * (1 - invert) + (255 - r) * invert;
      let ig = g * (1 - invert) + (255 - g) * invert;
      let ib = b * (1 - invert) + (255 - b) * invert;
      // Approximate 180-deg hue preservation in 'smart' / 'sepia-dark' mode
      if (config.pageDarkMode.style !== 'invert') {
        const avg = (ir + ig + ib) / 3;
        ir = 2 * avg - ir;
        ig = 2 * avg - ig;
        ib = 2 * avg - ib;
      }
      d[i] = Math.max(0, Math.min(255, ((ir - 128) * contrast + 128) * brightness));
      d[i + 1] = Math.max(0, Math.min(255, ((ig - 128) * contrast + 128) * brightness));
      d[i + 2] = Math.max(0, Math.min(255, ((ib - 128) * contrast + 128) * brightness));
    }
    octx.putImageData(img, 0, 0);
    this.darkCanvasCache.set(pageCanvas, { key, canvas: out });
    return { canvas: out, filterUsedOnCtx: false };
  }

  private drawFilteredPageImage(
    ctx: CanvasRenderingContext2D,
    pageCanvas: HTMLCanvasElement,
    x: number,
    y: number,
    w: number,
    h: number,
    config: ResolvedViewerConfig,
    isPageDark: boolean,
  ): void {
    const { canvas, filterUsedOnCtx } = this.getDrawablePageCanvas(
      pageCanvas,
      config,
      isPageDark,
    );
    if (filterUsedOnCtx) {
      const prevFilter = ctx.filter;
      ctx.filter = buildPageDarkFilter(config);
      ctx.drawImage(canvas, x, y, w, h);
      ctx.filter = prevFilter;
    } else {
      ctx.drawImage(canvas, x, y, w, h);
    }
  }

  private drawPageSlot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    pageNumber: PageSlot,
    config: ResolvedViewerConfig,
    isPageDark: boolean,
    totalPages: number,
    lookupCanvas: PageCanvasLookup,
    lookupAnnotations?: PageAnnotationsLookup,
    selectedAnnotationId: string | null = null,
    lookupCoverHits?: CoverHitRegionsLookup,
    lookupSearchHighlights?: PageSearchLookup,
  ): void {
    ctx.save();
    const isCoverSlot =
      pageNumber === 'front-cover' || pageNumber === 'back-cover';
    const applyDark = isPageDark && !isCoverSlot;

    const paperFill = isCoverSlot
      ? config.book.coverColor
      : applyDark
        ? config.book.darkPaperColor
        : config.book.paperColor;
    const stackFill = applyDark
      ? config.book.darkPageStackColor
      : config.book.pageStackColor;

    ctx.fillStyle = pageNumber === null ? stackFill : paperFill;
    ctx.fillRect(x, y, w, h);

    if (pageNumber !== null) {
      const pageCanvas = lookupCanvas(pageNumber, w, h);
      if (pageCanvas) {
        this.drawFilteredPageImage(ctx, pageCanvas, x, y, w, h, config, applyDark);
      } else {
        // Subtle skeleton shimmer placeholder while page renders asynchronously
        ctx.fillStyle = applyDark
          ? 'rgba(148, 163, 184, 0.16)'
          : 'rgba(148, 163, 184, 0.12)';
        const padX = w * 0.12;
        const barH = Math.max(8, h * 0.018);
        for (let row = 0; row < 6; row++) {
          const barW = w * (row === 5 ? 0.45 : 0.76);
          ctx.fillRect(x + padX, y + h * 0.14 + row * barH * 2.4, barW, barH);
        }
      }

      if (
        typeof pageNumber === 'number' &&
        lookupAnnotations &&
        config.annotations.enabled
      ) {
        const anns = lookupAnnotations(pageNumber);
        if (anns.length > 0) {
          drawPageAnnotations({
            ctx,
            annotations: anns,
            pageX: x,
            pageY: y,
            pageW: w,
            pageH: h,
            selectedId: selectedAnnotationId,
            isPageDark: applyDark,
          });
        }
      }

      if (typeof pageNumber === 'number' && lookupSearchHighlights) {
        const hits = lookupSearchHighlights(pageNumber);
        for (const hit of hits) {
          ctx.save();
          ctx.fillStyle = hit.isActive
            ? 'rgba(249, 115, 22, 0.46)'
            : 'rgba(250, 204, 21, 0.36)';
          ctx.strokeStyle = hit.isActive ? '#ea580c' : 'rgba(202, 138, 4, 0.45)';
          ctx.lineWidth = hit.isActive ? 1.5 : 0.75;
          for (const r of hit.rects) {
            const rx = x + r.x * w - 1;
            const ry = y + r.y * h - 1;
            const rw = Math.max(4, r.w * w + 2);
            const rh = Math.max(6, r.h * h + 2);
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeRect(rx, ry, rw, rh);
          }
          ctx.restore();
        }
      }

      const hasDedicatedBackCover =
        config.showCover &&
        (config.book.coverMode === 'generated' ||
          config.book.coverMode === 'image');
      const showEndFooterOnThisPage =
        typeof pageNumber === 'number' &&
        config.copyright.enabled &&
        config.copyright.text &&
        (config.copyright.showOnPages ||
          (config.copyright.showAtEnd &&
            !hasDedicatedBackCover &&
            pageNumber === totalPages));

      if (isCoverSlot && lookupCoverHits) {
        const coverHits = lookupCoverHits(pageNumber, w, h);
        for (const r of coverHits) {
          this.copyrightHitRegions.push({
            url: r.url,
            x: x + r.x,
            y: y + r.y,
            w: r.w,
            h: r.h,
          });
        }
      }

      if (showEndFooterOnThisPage) {
        const fontSize = Math.max(8, Math.min(10.5, w * 0.021));
        const padX = Math.max(10, w * 0.035);
        const textY = y + h - Math.max(5, h * 0.012);
        let textX = x + w - padX;
        let align: 'left' | 'center' | 'right' = 'right';
        if (config.copyright.position === 'bottom-left') {
          align = 'left';
          textX = x + padX;
        } else if (config.copyright.position === 'bottom-center') {
          align = 'center';
          textX = x + w / 2;
        }
        const hits = drawCopyrightLine({
          ctx,
          config: config.copyright,
          anchorX: textX,
          baselineY: textY,
          align,
          fontSize,
          maxWidth: w - padX * 2,
          color: applyDark ? '#e2e8f0' : '#0f172a',
          opacity: config.copyright.opacity,
          baseline: 'bottom',
        });
        this.copyrightHitRegions.push(...hits);
      }
    }
    ctx.restore();
  }

  private drawSpineShadow(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
    activeCurl: FlipRenderState | null,
  ): void {
    const intensity = config.book.spineShadow;
    if (intensity <= 0) return;

    const spineW = config.book.spineWidth;
    const { spineX, pageY, pageHeight } = layout;

    ctx.save();
    // Left gutter gradient
    const leftGrad = ctx.createLinearGradient(spineX - spineW, pageY, spineX, pageY);
    leftGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    leftGrad.addColorStop(0.65, `rgba(0, 0, 0, ${(intensity * 0.14).toFixed(3)})`);
    leftGrad.addColorStop(1, `rgba(0, 0, 0, ${(intensity * 0.48).toFixed(3)})`);
    ctx.fillStyle = leftGrad;
    ctx.fillRect(spineX - spineW, pageY, spineW, pageHeight);

    // Right gutter gradient (skip if curl covers it; curl renderer applies spine shading on kept part)
    if (activeCurl?.side !== 'right') {
      const rightGrad = ctx.createLinearGradient(spineX, pageY, spineX + spineW, pageY);
      rightGrad.addColorStop(0, `rgba(0, 0, 0, ${(intensity * 0.36).toFixed(3)})`);
      rightGrad.addColorStop(0.35, `rgba(0, 0, 0, ${(intensity * 0.1).toFixed(3)})`);
      rightGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rightGrad;
      ctx.fillRect(spineX, pageY, spineW, pageHeight);
    }

    // Crisp spine line
    ctx.strokeStyle = `rgba(0, 0, 0, ${(intensity * 0.35).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(spineX, pageY);
    ctx.lineTo(spineX, pageY + pageHeight);
    ctx.stroke();
    ctx.restore();
  }

  private drawCornerCurl(
    ctx: CanvasRenderingContext2D,
    layout: BookLayoutMetrics,
    config: ResolvedViewerConfig,
    isPageDark: boolean,
    totalPages: number,
    curlState: FlipRenderState,
    lookupCanvas: PageCanvasLookup,
    lookupAnnotations?: PageAnnotationsLookup,
    selectedAnnotationId: string | null = null,
  ): void {
    const { pageWidth: w, pageHeight: h, pageY } = layout;
    const ox =
      layout.mode === 'book' && curlState.side === 'right'
        ? layout.rightPageX
        : layout.leftPageX;
    const oy = pageY;

    const geom: CurlGeometry = computeCurlGeometry(
      w,
      h,
      curlState.corner,
      curlState.pointer,
      curlState.spineBound,
    );

    if (!geom.active) {
      this.drawPageSlot(
        ctx,
        ox,
        oy,
        w,
        h,
        curlState.frontPage,
        config,
        isPageDark,
        totalPages,
        lookupCanvas,
        lookupAnnotations,
        selectedAnnotationId,
      );
      return;
    }

    // 1. Draw the kept (flat) portion of the turning front page
    if (geom.keptPolygon.length >= 3) {
      ctx.save();
      tracePolygon(ctx, geom.keptPolygon, ox, oy);
      ctx.clip();
      this.drawPageSlot(
        ctx,
        ox,
        oy,
        w,
        h,
        curlState.frontPage,
        config,
        isPageDark,
        totalPages,
        lookupCanvas,
        lookupAnnotations,
        selectedAnnotationId,
      );

      // Preserve spine shadow on kept portion in open book mode
      if (
        layout.mode === 'book' &&
        layout.spreadKind === 'open' &&
        config.book.spineShadow > 0
      ) {
        const spineW = config.book.spineWidth;
        const intensity = config.book.spineShadow;
        if (curlState.side === 'right') {
          const g = ctx.createLinearGradient(ox, oy, ox + spineW, oy);
          g.addColorStop(0, `rgba(0, 0, 0, ${(intensity * 0.36).toFixed(3)})`);
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(ox, oy, spineW, h);
        } else {
          const g = ctx.createLinearGradient(ox + w - spineW, oy, ox + w, oy);
          g.addColorStop(0, 'rgba(0, 0, 0, 0)');
          g.addColorStop(1, `rgba(0, 0, 0, ${(intensity * 0.48).toFixed(3)})`);
          ctx.fillStyle = g;
          ctx.fillRect(ox + w - spineW, oy, spineW, h);
        }
      }
      ctx.restore();
    }

    // 2. Draw the underneath page revealed inside peeledPolygon + fold cast shadow
    if (geom.peeledPolygon.length >= 3 && curlState.underneathPage !== null) {
      ctx.save();
      tracePolygon(ctx, geom.peeledPolygon, ox, oy);
      ctx.clip();

      this.drawPageSlot(
        ctx,
        ox,
        oy,
        w,
        h,
        curlState.underneathPage,
        config,
        isPageDark,
        totalPages,
        lookupCanvas,
        lookupAnnotations,
        selectedAnnotationId,
      );

      // Cast shadow from lifted curl onto underneath page along the fold line
      if (config.curl.shadowIntensity > 0) {
        const shadowDepth = Math.min(90, Math.max(24, w * 0.22));
        const mx = ox + geom.foldMidpoint.x;
        const my = oy + geom.foldMidpoint.y;
        const nx = geom.foldNormal.x;
        const ny = geom.foldNormal.y;
        const sGrad = ctx.createLinearGradient(
          mx,
          my,
          mx + nx * shadowDepth,
          my + ny * shadowDepth,
        );
        const alpha = config.curl.shadowIntensity * (1 - geom.progress * 0.35);
        sGrad.addColorStop(0, `rgba(0, 0, 0, ${(alpha * 0.55).toFixed(3)})`);
        sGrad.addColorStop(0.45, `rgba(0, 0, 0, ${(alpha * 0.18).toFixed(3)})`);
        sGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = sGrad;
        ctx.fillRect(ox - w, oy - h * 0.5, w * 3, h * 2);
      }

      ctx.restore();
    }

    // 3. Soft drop shadow cast by the curled flap onto the book surface
    if (geom.flapPolygon.length >= 3 && config.curl.shadowIntensity > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        layout.leftPageX - 4,
        layout.pageY - 4,
        (layout.mode === 'book' ? w * 2 : w) + 8,
        h + 8,
      );
      ctx.clip();

      ctx.shadowColor = `rgba(0, 0, 0, ${(config.curl.shadowIntensity * 0.45).toFixed(3)})`;
      ctx.shadowBlur = 18;
      ctx.shadowOffsetX = -geom.foldNormal.x * 6;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.01)';
      tracePolygon(ctx, geom.flapPolygon, ox, oy);
      ctx.fill();
      ctx.restore();
    }

    // 4. Draw the curled flap (reflected backside page + 3D paper highlight/shading)
    if (geom.flapPolygon.length >= 3) {
      ctx.save();
      tracePolygon(ctx, geom.flapPolygon, ox, oy);
      ctx.clip();

      // Base paper color on curled flap
      ctx.fillStyle = isPageDark
        ? config.book.darkPaperColor
        : config.book.paperColor;
      ctx.fillRect(ox - w * 1.5, oy - h * 0.5, w * 3.5, h * 2);

      // Backside page content + annotations
      if (config.curl.backsideMode === 'next-page' && curlState.backsidePage !== null) {
        const backCanvas = lookupCanvas(curlState.backsidePage, w, h);
        const isBackCover =
          curlState.backsidePage === 'front-cover' ||
          curlState.backsidePage === 'back-cover';
        const backDark = isPageDark && !isBackCover;
        if (backCanvas) {
          ctx.save();
          const [a, b, c, d, e, f] = geom.backsideTransform;
          ctx.translate(ox, oy);
          ctx.transform(a, b, c, d, e, f);
          this.drawFilteredPageImage(ctx, backCanvas, 0, 0, w, h, config, backDark);
          if (
            typeof curlState.backsidePage === 'number' &&
            lookupAnnotations &&
            config.annotations.enabled
          ) {
            const backAnns = lookupAnnotations(curlState.backsidePage);
            if (backAnns.length > 0) {
              drawPageAnnotations({
                ctx,
                annotations: backAnns,
                pageX: 0,
                pageY: 0,
                pageW: w,
                pageH: h,
                selectedId: null,
                isPageDark: backDark,
              });
            }
          }
          ctx.restore();
        }
      } else if (
        config.curl.backsideMode === 'translucent' &&
        curlState.frontPage !== null
      ) {
        const frontCanvas = lookupCanvas(curlState.frontPage, w, h);
        const isFrontCover =
          curlState.frontPage === 'front-cover' ||
          curlState.frontPage === 'back-cover';
        if (frontCanvas) {
          ctx.save();
          const [a, b, c, d, e, f] = geom.backsideTransform;
          ctx.globalAlpha = 0.16;
          ctx.translate(ox, oy);
          ctx.transform(a, b, c, d, e, f);
          this.drawFilteredPageImage(
            ctx,
            frontCanvas,
            0,
            0,
            w,
            h,
            config,
            isPageDark && !isFrontCover,
          );
          ctx.restore();
        }
      }

      // 3D cylindrical curl lighting gradient perpendicular to the fold line
      const mx = ox + geom.foldMidpoint.x;
      const my = oy + geom.foldMidpoint.y;
      const tipX = ox + geom.pointer.x;
      const tipY = oy + geom.pointer.y;
      const flapDepth = Math.max(
        18,
        Math.abs((tipX - mx) * -geom.foldNormal.x + (tipY - my) * -geom.foldNormal.y),
      );
      const sheenGrad = ctx.createLinearGradient(
        mx,
        my,
        mx - geom.foldNormal.x * flapDepth,
        my - geom.foldNormal.y * flapDepth,
      );
      const hi = config.curl.highlightIntensity;
      const highlightAlpha = isPageDark ? 0.18 * hi : 0.45 * hi;
      sheenGrad.addColorStop(0, `rgba(0, 0, 0, ${(0.22 * hi).toFixed(3)})`);
      sheenGrad.addColorStop(0.18, `rgba(255, 255, 255, ${highlightAlpha.toFixed(3)})`);
      sheenGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
      sheenGrad.addColorStop(1, `rgba(0, 0, 0, ${(0.18 * hi).toFixed(3)})`);
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(ox - w * 1.5, oy - h * 0.5, w * 3.5, h * 2);

      // Subtle edge stroke so flap outline is crisp
      ctx.strokeStyle = isPageDark
        ? 'rgba(255, 255, 255, 0.14)'
        : 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = 1;
      tracePolygon(ctx, geom.flapPolygon, ox, oy);
      ctx.stroke();

      ctx.restore();
    }
  }
}

export { getAnimatedCurlPointer };
