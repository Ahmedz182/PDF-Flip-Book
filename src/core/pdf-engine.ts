import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import type {
  CustomPageSource,
  NormalizedRect,
  PdfSource,
  ProgressPayload,
  RenderingConfig,
  SearchMatch,
} from '../types';

export interface IndexedTextItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function configureWorker(workerSrc?: string): void {
  if (workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
    return;
  }
  if (pdfjsLib.GlobalWorkerOptions.workerSrc) {
    return;
  }

  // Try bundler/import-map resolution first; fallback to jsDelivr CDN matching installed pdfjs-dist version.
  try {
    const meta = import.meta as ImportMeta & { resolve?: (specifier: string) => string };
    if (typeof meta.resolve === 'function') {
      const resolved = meta.resolve('pdfjs-dist/build/pdf.worker.min.mjs');
      if (resolved && !resolved.startsWith('file://')) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = resolved;
        return;
      }
    }
  } catch {
    // Ignore resolution error and use CDN fallback
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
}

function isCustomSource(source: PdfSource): source is { customPages: CustomPageSource } {
  return (
    typeof source === 'object' &&
    source !== null &&
    'customPages' in source &&
    Boolean(source.customPages)
  );
}

function base64ToUint8Array(input: string): Uint8Array {
  const cleaned = input.includes(',') ? input.split(',')[1] : input;
  const bin = atob(cleaned);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export interface DocumentLoadResult {
  totalPages: number;
  title?: string;
  author?: string;
  metadata?: Record<string, unknown>;
  defaultAspectRatio: number;
}

function inferTitleFromSource(source: PdfSource): string | undefined {
  let rawPath: string | undefined;
  if (typeof source === 'string' && !source.startsWith('data:')) {
    rawPath = source;
  } else if (source instanceof URL) {
    rawPath = source.pathname;
  } else if (typeof File !== 'undefined' && source instanceof File) {
    rawPath = source.name;
  } else if (typeof source === 'object' && source !== null && 'url' in source) {
    rawPath = source.url;
  }
  if (!rawPath) return undefined;
  const clean = rawPath.split('?')[0].split('#')[0];
  const base = clean.split('/').pop() ?? '';
  const withoutExt = base.replace(/\.pdf$/i, '').trim();
  if (!withoutExt) return undefined;
  return withoutExt
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export class PdfDocumentEngine {
  private pdfDoc: PDFDocumentProxy | null = null;
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private customSource: CustomPageSource | null = null;
  private currentSource: PdfSource | null = null;

  private cache = new Map<string, HTMLCanvasElement>();
  private inFlight = new Map<string, Promise<HTMLCanvasElement>>();
  private activeRenderTasks = new Set<RenderTask>();
  private aspectCache = new Map<number, number>();
  private textItemCache = new Map<number, IndexedTextItem[]>();
  private renderingConfig: RenderingConfig;
  private destroyed = false;

  constructor(renderingConfig: RenderingConfig) {
    this.renderingConfig = renderingConfig;
  }

  public updateRenderingConfig(config: RenderingConfig): void {
    this.renderingConfig = config;
    this.evictIfNeeded();
  }

  public async load(
    source: PdfSource,
    workerSrc?: string,
    onProgress?: (progress: ProgressPayload) => void,
  ): Promise<DocumentLoadResult> {
    await this.reset();
    this.currentSource = source;

    if (isCustomSource(source)) {
      this.customSource = source.customPages;
      const totalPages = Math.max(0, source.customPages.pageCount);
      let defaultAspectRatio = 0.72;
      if (totalPages > 0 && source.customPages.getPageAspectRatio) {
        defaultAspectRatio = await source.customPages.getPageAspectRatio(1);
        this.aspectCache.set(1, defaultAspectRatio);
      }
      return {
        totalPages,
        defaultAspectRatio,
      };
    }

    configureWorker(workerSrc);

    const docParams: Record<string, unknown> = {
      cMapUrl: this.renderingConfig.cMapUrl,
      cMapPacked: Boolean(this.renderingConfig.cMapUrl),
      standardFontDataUrl: this.renderingConfig.standardFontDataUrl,
    };

    if (typeof source === 'string') {
      if (source.startsWith('data:')) {
        docParams.data = base64ToUint8Array(source);
      } else {
        docParams.url = source;
      }
    } else if (source instanceof URL) {
      docParams.url = source.toString();
    } else if (source instanceof Blob) {
      docParams.data = new Uint8Array(await source.arrayBuffer());
    } else if (source instanceof ArrayBuffer) {
      docParams.data = new Uint8Array(source);
    } else if (source instanceof Uint8Array) {
      docParams.data = source;
    } else if ('url' in source) {
      docParams.url = source.url;
      if (source.httpHeaders) docParams.httpHeaders = source.httpHeaders;
      if (source.withCredentials !== undefined) {
        docParams.withCredentials = source.withCredentials;
      }
    } else if ('data' in source) {
      docParams.data =
        typeof source.data === 'string'
          ? base64ToUint8Array(source.data)
          : source.data instanceof ArrayBuffer
            ? new Uint8Array(source.data)
            : source.data;
    }

    const loadingTask = pdfjsLib.getDocument(docParams);
    this.loadingTask = loadingTask;

    if (onProgress) {
      loadingTask.onProgress = (p: { loaded: number; total: number }) => {
        onProgress({ loaded: p.loaded, total: p.total });
      };
    }

    const doc = await loadingTask.promise;
    if (this.destroyed) {
      await doc.destroy();
      throw new Error('Viewer destroyed during document load');
    }

    this.pdfDoc = doc;
    this.loadingTask = null;

    let title: string | undefined;
    let author: string | undefined;
    let metadata: Record<string, unknown> | undefined;
    try {
      const meta = await doc.getMetadata();
      const info = meta?.info as Record<string, unknown> | undefined;
      if (info) {
        metadata = info;
        if (typeof info.Title === 'string' && info.Title.trim()) {
          title = info.Title.trim();
        }
        if (typeof info.Author === 'string' && info.Author.trim()) {
          author = info.Author.trim();
        }
      }
    } catch {
      // Metadata is optional; ignore failures
    }

    if (!title) {
      title = inferTitleFromSource(source);
    }

    const defaultAspectRatio =
      doc.numPages > 0 ? await this.getPageAspectRatio(1) : 0.72;

    return {
      totalPages: doc.numPages,
      title,
      author,
      metadata,
      defaultAspectRatio,
    };
  }

  public getTotalPages(): number {
    if (this.customSource) return this.customSource.pageCount;
    return this.pdfDoc?.numPages ?? 0;
  }

  public async getPageAspectRatio(pageNumber: number): Promise<number> {
    const cached = this.aspectCache.get(pageNumber);
    if (cached !== undefined) return cached;

    if (this.customSource) {
      const ratio = this.customSource.getPageAspectRatio
        ? await this.customSource.getPageAspectRatio(pageNumber)
        : 0.72;
      this.aspectCache.set(pageNumber, ratio);
      return ratio;
    }

    if (!this.pdfDoc) return 0.72;
    const page = await this.pdfDoc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const ratio = viewport.height > 0 ? viewport.width / viewport.height : 0.72;
    this.aspectCache.set(pageNumber, ratio);
    return ratio;
  }

  public getCachedPage(
    pageNumber: number,
    targetWidth: number,
    targetHeight: number,
  ): HTMLCanvasElement | null {
    const exactKey = this.makeKey(pageNumber, targetWidth, targetHeight);
    const exact = this.cache.get(exactKey);
    if (exact) {
      // Refresh LRU order
      this.cache.delete(exactKey);
      this.cache.set(exactKey, exact);
      return exact;
    }

    // Fallback: return any cached resolution for this page while high-res renders
    const prefix = `${pageNumber}@`;
    for (const [k, canvas] of this.cache.entries()) {
      if (k.startsWith(prefix)) {
        return canvas;
      }
    }
    return null;
  }

  public computePixelDimensions(
    targetWidth: number,
    targetHeight: number,
    dpr: number,
  ): { pixelW: number; pixelH: number; pixelScale: number } {
    const w = Math.max(1, Math.round(targetWidth));
    const h = Math.max(1, Math.round(targetHeight));
    let pixelScale = Math.min(this.renderingConfig.maxDpr, Math.max(1, dpr));
    let pixelW = Math.max(1, Math.round(w * pixelScale));
    let pixelH = Math.max(1, Math.round(h * pixelScale));

    // Keep individual offscreen page canvases within WebKit/Chromium GPU texture & memory limits
    const maxPageDim = 4096;
    const maxPagePixels = 12_000_000;
    const dimRatio = Math.min(1, maxPageDim / Math.max(pixelW, pixelH));
    const areaRatio = Math.min(1, Math.sqrt(maxPagePixels / Math.max(1, pixelW * pixelH)));
    const capRatio = Math.min(dimRatio, areaRatio);
    if (capRatio < 1) {
      pixelScale = Math.max(0.5, pixelScale * capRatio);
      pixelW = Math.max(1, Math.round(w * pixelScale));
      pixelH = Math.max(1, Math.round(h * pixelScale));
    }

    return { pixelW, pixelH, pixelScale };
  }

  public async renderPage(
    pageNumber: number,
    targetWidth: number,
    targetHeight: number,
    dpr: number,
  ): Promise<HTMLCanvasElement> {
    const { pixelW, pixelH, pixelScale } = this.computePixelDimensions(
      targetWidth,
      targetHeight,
      dpr,
    );

    const key = this.makeKey(pageNumber, pixelW, pixelH);
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const job = this.doRenderPage(pageNumber, pixelW, pixelH, pixelScale)
      .then((canvas) => {
        this.inFlight.delete(key);
        if (!this.destroyed) {
          this.cache.set(key, canvas);
          this.evictIfNeeded();
        }
        return canvas;
      })
      .catch((err) => {
        this.inFlight.delete(key);
        throw err;
      });

    this.inFlight.set(key, job);
    return job;
  }

  private async doRenderPage(
    pageNumber: number,
    pixelW: number,
    pixelH: number,
    pixelScale: number,
  ): Promise<HTMLCanvasElement> {
    const canvas = document.createElement('canvas');
    canvas.width = pixelW;
    canvas.height = pixelH;

    if (this.customSource) {
      await this.customSource.renderPage(pageNumber, canvas, pixelScale);
      return canvas;
    }

    if (!this.pdfDoc) {
      throw new Error('No PDF document loaded');
    }

    const page = await this.pdfDoc.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const scaleX = pixelW / Math.max(1, baseViewport.width);
    const scaleY = pixelH / Math.max(1, baseViewport.height);
    const scale = Math.min(scaleX, scaleY);
    const viewport = page.getViewport({ scale });

    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas context unavailable');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const renderTask = page.render({
      canvasContext: ctx,
      viewport,
    });
    this.activeRenderTasks.add(renderTask);

    try {
      await renderTask.promise;
    } finally {
      this.activeRenderTasks.delete(renderTask);
    }

    return canvas;
  }

  public async getTextItems(pageNumber: number): Promise<IndexedTextItem[]> {
    const cached = this.textItemCache.get(pageNumber);
    if (cached) return cached;
    if (!this.pdfDoc) return [];

    try {
      const page = await this.pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: IndexedTextItem[] = [];
      const vw = Math.max(1, viewport.width);
      const vh = Math.max(1, viewport.height);

      for (const item of content.items) {
        if (!('str' in item) || !item.str || !item.str.trim()) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 10;
        const itemWidth = Math.max(2, item.width);
        const x = tx[4] / vw;
        const y = (tx[5] - fontHeight * 0.85) / vh;
        const w = itemWidth / vw;
        const h = (fontHeight * 1.1) / vh;
        if (w > 0 && h > 0) {
          items.push({
            str: item.str,
            x: Math.max(0, Math.min(1, x)),
            y: Math.max(0, Math.min(1, y)),
            w: Math.max(0.002, Math.min(1, w)),
            h: Math.max(0.004, Math.min(1, h)),
          });
        }
      }

      this.textItemCache.set(pageNumber, items);
      return items;
    } catch {
      return [];
    }
  }

  public async getTextRects(pageNumber: number): Promise<NormalizedRect[]> {
    const items = await this.getTextItems(pageNumber);
    return items.map(({ x, y, w, h }) => ({ x, y, w, h }));
  }

  public async searchText(query: string): Promise<SearchMatch[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const total = this.getTotalPages();
    const results: SearchMatch[] = [];

    for (let p = 1; p <= total; p++) {
      const items = await this.getTextItems(p);
      if (items.length === 0) continue;

      let fullText = '';
      const spans: Array<{ start: number; end: number; item: IndexedTextItem }> = [];
      for (const item of items) {
        if (fullText.length > 0 && !fullText.endsWith(' ')) {
          fullText += ' ';
        }
        const start = fullText.length;
        fullText += item.str;
        const end = fullText.length;
        spans.push({ start, end, item });
      }

      const lower = fullText.toLowerCase();
      let from = 0;
      while (from < lower.length) {
        const hitIdx = lower.indexOf(q, from);
        if (hitIdx < 0) break;
        const hitEnd = hitIdx + q.length;

        const rects: NormalizedRect[] = [];
        for (const sp of spans) {
          if (sp.end <= hitIdx || sp.start >= hitEnd) continue;
          const len = Math.max(1, sp.end - sp.start);
          const fStart = Math.max(0, (hitIdx - sp.start) / len);
          const fEnd = Math.min(1, (hitEnd - sp.start) / len);
          const subX = sp.item.x + sp.item.w * fStart;
          const subW = Math.max(0.004, sp.item.w * (fEnd - fStart));
          rects.push({ x: subX, y: sp.item.y, w: subW, h: sp.item.h });
        }

        if (rects.length > 0) {
          const snipStart = Math.max(0, hitIdx - 28);
          const snipEnd = Math.min(fullText.length, hitEnd + 36);
          const snippet =
            (snipStart > 0 ? '…' : '') +
            fullText.slice(snipStart, snipEnd).trim() +
            (snipEnd < fullText.length ? '…' : '');
          results.push({
            page: p,
            rects,
            snippet,
            matchIndex: results.length,
          });
        }

        from = hitIdx + Math.max(1, q.length);
      }
    }

    return results;
  }

  public async renderThumbnail(
    pageNumber: number,
    canvas: HTMLCanvasElement,
    maxWidth = 140,
    darkFilter?: string,
  ): Promise<void> {
    const ratio = await this.getPageAspectRatio(pageNumber);
    const width = maxWidth;
    const height = Math.max(1, Math.round(width / Math.max(0.2, ratio)));
    const sourceCanvas = await this.renderPage(pageNumber, width, height, 1.5);
    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (darkFilter && typeof ctx.filter === 'string') {
        ctx.save();
        ctx.filter = darkFilter;
        ctx.drawImage(sourceCanvas, 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(sourceCanvas, 0, 0);
      }
    }
  }

  public async getPdfBytes(): Promise<Uint8Array | null> {
    if (this.pdfDoc) {
      return this.pdfDoc.getData();
    }
    if (this.currentSource instanceof Uint8Array) return this.currentSource;
    if (this.currentSource instanceof ArrayBuffer) return new Uint8Array(this.currentSource);
    if (this.currentSource instanceof Blob) {
      return new Uint8Array(await this.currentSource.arrayBuffer());
    }
    return null;
  }

  public getSourceUrl(): string | null {
    if (typeof this.currentSource === 'string' && !this.currentSource.startsWith('data:')) {
      return this.currentSource;
    }
    if (this.currentSource instanceof URL) {
      return this.currentSource.toString();
    }
    if (
      typeof this.currentSource === 'object' &&
      this.currentSource !== null &&
      'url' in this.currentSource
    ) {
      return this.currentSource.url;
    }
    return null;
  }

  private makeKey(pageNumber: number, width: number, height: number): string {
    return `${pageNumber}@${width}x${height}`;
  }

  private evictIfNeeded(): void {
    const limit = this.renderingConfig.cacheSize;
    while (this.cache.size > limit) {
      const oldestKey = this.cache.keys().next().value;
      if (!oldestKey) break;
      this.cache.delete(oldestKey);
    }
  }

  public async reset(): Promise<void> {
    for (const task of this.activeRenderTasks) {
      try {
        task.cancel();
      } catch {
        // Ignore cancel errors
      }
    }
    this.activeRenderTasks.clear();
    this.inFlight.clear();
    this.cache.clear();
    this.aspectCache.clear();
    this.textItemCache.clear();
    this.customSource = null;

    if (this.loadingTask) {
      try {
        await this.loadingTask.destroy();
      } catch {
        // Ignore cleanup errors
      }
      this.loadingTask = null;
    }

    if (this.pdfDoc) {
      try {
        await this.pdfDoc.destroy();
      } catch {
        // Ignore cleanup errors
      }
      this.pdfDoc = null;
    }
  }

  public async destroy(): Promise<void> {
    this.destroyed = true;
    await this.reset();
  }
}
