import type {
  NormalizedPoint,
  NormalizedRect,
  PdfAnnotation,
} from '../types';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function rectsIntersect(a: NormalizedRect, b: NormalizedRect): boolean {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
}

/**
 * Snaps a user's normalized drag rectangle onto nearby PDF text boxes,
 * merging items on the same visual line into clean contiguous highlight bars.
 * Falls back to the raw drag rectangle when no PDF text exists underneath.
 */
export function snapSelectionToTextRects(
  dragRect: NormalizedRect,
  textRects: NormalizedRect[],
): NormalizedRect[] {
  if (textRects.length === 0) return [dragRect];

  const hits = textRects.filter((r) => rectsIntersect(dragRect, r));
  if (hits.length === 0) return [dragRect];

  // Sort top-to-bottom, then left-to-right, and merge items on the same line
  const sorted = [...hits].sort((a, b) =>
    Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? a.x - b.x : a.y - b.y,
  );

  const merged: NormalizedRect[] = [];
  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - item.y) <= Math.max(prev.h, item.h) * 0.55 &&
      item.x <= prev.x + prev.w + 0.03
    ) {
      const minX = Math.min(prev.x, item.x);
      const minY = Math.min(prev.y, item.y);
      const maxX = Math.max(prev.x + prev.w, item.x + item.w);
      const maxY = Math.max(prev.y + prev.h, item.y + item.h);
      prev.x = minX;
      prev.y = minY;
      prev.w = maxX - minX;
      prev.h = maxY - minY;
    } else {
      merged.push({ ...item });
    }
  }

  return merged;
}

function distToSegment(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hitTestAnnotation(
  annotations: PdfAnnotation[],
  nx: number,
  ny: number,
): PdfAnnotation | null {
  for (let i = annotations.length - 1; i >= 0; i--) {
    const ann = annotations[i];
    if (ann.type === 'note' && ann.x !== undefined && ann.y !== undefined) {
      if (Math.hypot(nx - ann.x, ny - ann.y) <= 0.035) {
        return ann;
      }
    } else if (ann.type === 'text' && ann.x !== undefined && ann.y !== undefined) {
      const lines = (ann.text || 'Text').split('\n');
      const maxChars = Math.max(4, ...lines.map((l) => l.length));
      const estW = Math.min(0.65, maxChars * 0.013 + 0.03);
      const estH = Math.max(0.035, lines.length * 0.028 + 0.012);
      if (
        nx >= ann.x - 0.01 &&
        nx <= ann.x + estW &&
        ny >= ann.y - 0.01 &&
        ny <= ann.y + estH
      ) {
        return ann;
      }
    } else if (ann.rects && ann.rects.length > 0) {
      const pad = ann.type === 'underline' || ann.type === 'rectangle' ? 0.014 : 0.005;
      for (const r of ann.rects) {
        if (
          nx >= r.x - pad &&
          nx <= r.x + r.w + pad &&
          ny >= r.y - pad &&
          ny <= r.y + r.h + pad
        ) {
          return ann;
        }
      }
    } else if (ann.type === 'draw' && ann.points && ann.points.length > 0) {
      const pts = ann.points;
      if (pts.length === 1 && Math.hypot(nx - pts[0].x, ny - pts[0].y) <= 0.02) {
        return ann;
      }
      for (let j = 1; j < pts.length; j++) {
        if (distToSegment({ x: nx, y: ny }, pts[j - 1], pts[j]) <= 0.018) {
          return ann;
        }
      }
    }
  }
  return null;
}

export function moveAnnotation(
  ann: PdfAnnotation,
  dx: number,
  dy: number,
): PdfAnnotation {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const next: PdfAnnotation = {
    ...ann,
    updatedAt: Date.now(),
  };

  if (next.x !== undefined && next.y !== undefined) {
    next.x = clamp01(next.x + dx);
    next.y = clamp01(next.y + dy);
  }
  if (next.rects) {
    next.rects = next.rects.map((r) => ({
      ...r,
      x: clamp01(r.x + dx),
      y: clamp01(r.y + dy),
    }));
  }
  if (next.points) {
    next.points = next.points.map((pt) => ({
      x: clamp01(pt.x + dx),
      y: clamp01(pt.y + dy),
    }));
  }

  return next;
}

export function drawPageAnnotations(params: {
  ctx: CanvasRenderingContext2D;
  annotations: PdfAnnotation[];
  pageX: number;
  pageY: number;
  pageW: number;
  pageH: number;
  selectedId: string | null;
  isPageDark: boolean;
}): void {
  const { ctx, annotations, pageX, pageY, pageW, pageH, selectedId, isPageDark } = params;
  if (annotations.length === 0) return;

  for (const ann of annotations) {
    ctx.save();

    if (ann.type === 'highlight' && ann.rects) {
      ctx.globalCompositeOperation = isPageDark ? 'screen' : 'multiply';
      ctx.globalAlpha = isPageDark ? Math.min(0.42, ann.opacity ?? 0.36) : (ann.opacity ?? 0.42);
      ctx.fillStyle = ann.color;
      for (const r of ann.rects) {
        ctx.fillRect(
          pageX + r.x * pageW,
          pageY + r.y * pageH,
          Math.max(2, r.w * pageW),
          Math.max(4, r.h * pageH),
        );
      }
    } else if (ann.type === 'underline' && ann.rects) {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(1.5, (ann.strokeWidth ?? 2.5) * (pageW / 420));
      ctx.lineCap = 'round';
      for (const r of ann.rects) {
        const y = pageY + (r.y + r.h) * pageH;
        ctx.beginPath();
        ctx.moveTo(pageX + r.x * pageW, y);
        ctx.lineTo(pageX + (r.x + r.w) * pageW, y);
        ctx.stroke();
      }
    } else if (ann.type === 'rectangle' && ann.rects) {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(1.5, (ann.strokeWidth ?? 2.5) * (pageW / 420));
      ctx.fillStyle = ann.color;
      for (const r of ann.rects) {
        const rx = pageX + r.x * pageW;
        const ry = pageY + r.y * pageH;
        const rw = r.w * pageW;
        const rh = r.h * pageH;
        ctx.save();
        ctx.globalAlpha = 0.09;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.restore();
        ctx.strokeRect(rx, ry, rw, rh);
      }
    } else if (ann.type === 'draw' && ann.points && ann.points.length > 0) {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(1.5, (ann.strokeWidth ?? 3) * (pageW / 420));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const pts = ann.points;
      ctx.beginPath();
      ctx.moveTo(pageX + pts[0].x * pageW, pageY + pts[0].y * pageH);
      if (pts.length === 1) {
        ctx.lineTo(pageX + pts[0].x * pageW + 0.5, pageY + pts[0].y * pageH + 0.5);
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = pageX + ((pts[i].x + pts[i + 1].x) / 2) * pageW;
          const midY = pageY + ((pts[i].y + pts[i + 1].y) / 2) * pageH;
          ctx.quadraticCurveTo(
            pageX + pts[i].x * pageW,
            pageY + pts[i].y * pageH,
            midX,
            midY,
          );
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(pageX + last.x * pageW, pageY + last.y * pageH);
      }
      ctx.stroke();
    } else if (ann.type === 'text' && ann.x !== undefined && ann.y !== undefined) {
      const px = pageX + ann.x * pageW;
      const py = pageY + ann.y * pageH;
      const fontSize = Math.max(10, Math.round((ann.fontSize ?? 14) * (pageW / 460)));
      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.textBaseline = 'top';
      const lines = (ann.text ?? '').split('\n');
      const lineH = fontSize * 1.28;
      let maxW = 0;
      for (const line of lines) {
        maxW = Math.max(maxW, ctx.measureText(line).width);
      }
      if (maxW > 0) {
        ctx.fillStyle = isPageDark
          ? 'rgba(15, 23, 42, 0.78)'
          : 'rgba(255, 255, 255, 0.85)';
        ctx.fillRect(px - 4, py - 3, maxW + 8, lines.length * lineH + 6);
      }
      ctx.fillStyle = ann.color;
      lines.forEach((line, idx) => {
        ctx.fillText(line, px, py + idx * lineH);
      });
    } else if (ann.type === 'note' && ann.x !== undefined && ann.y !== undefined) {
      const px = pageX + ann.x * pageW;
      const py = pageY + ann.y * pageH;
      const size = Math.max(18, Math.min(28, pageW * 0.048));
      const half = size / 2;

      ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;

      // Sticky note badge
      ctx.fillStyle = ann.color;
      ctx.beginPath();
      ctx.roundRect(px - half, py - half, size, size, 5);
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Inner lines icon
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px - half * 0.48, py - half * 0.22);
      ctx.lineTo(px + half * 0.48, py - half * 0.22);
      ctx.moveTo(px - half * 0.48, py + half * 0.12);
      ctx.lineTo(px + half * 0.28, py + half * 0.12);
      ctx.stroke();
    }

    // Selection outline
    if (selectedId && ann.id === selectedId) {
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      if (ann.rects && ann.rects.length > 0) {
        const minX = Math.min(...ann.rects.map((r) => r.x));
        const minY = Math.min(...ann.rects.map((r) => r.y));
        const maxX = Math.max(...ann.rects.map((r) => r.x + r.w));
        const maxY = Math.max(...ann.rects.map((r) => r.y + r.h));
        ctx.strokeRect(
          pageX + minX * pageW - 3,
          pageY + minY * pageH - 3,
          (maxX - minX) * pageW + 6,
          (maxY - minY) * pageH + 6,
        );
      } else if (ann.x !== undefined && ann.y !== undefined) {
        const sx = pageX + ann.x * pageW;
        const sy = pageY + ann.y * pageH;
        ctx.strokeRect(sx - 14, sy - 14, 28, 28);
      } else if (ann.points && ann.points.length > 0) {
        const minX = Math.min(...ann.points.map((p) => p.x));
        const minY = Math.min(...ann.points.map((p) => p.y));
        const maxX = Math.max(...ann.points.map((p) => p.x));
        const maxY = Math.max(...ann.points.map((p) => p.y));
        ctx.strokeRect(
          pageX + minX * pageW - 4,
          pageY + minY * pageH - 4,
          (maxX - minX) * pageW + 8,
          (maxY - minY) * pageH + 8,
        );
      }
    }

    ctx.restore();
  }
}

export class AnnotationStore {
  private items: PdfAnnotation[] = [];
  private undoStack: PdfAnnotation[][] = [];
  private redoStack: PdfAnnotation[][] = [];
  private persistKey?: string;

  constructor(initial?: PdfAnnotation[], persistKey?: string) {
    this.persistKey = persistKey;
    if (initial && initial.length > 0) {
      this.items = initial.map((a) => ({ ...a }));
    } else if (persistKey) {
      this.loadFromStorage(persistKey);
    }
  }

  public setPersistKey(persistKey?: string): void {
    this.persistKey = persistKey;
    if (persistKey && this.items.length === 0) {
      this.loadFromStorage(persistKey);
    }
  }

  public getAll(): PdfAnnotation[] {
    return this.items.map((a) => ({ ...a }));
  }

  public getForPage(page: number | null): PdfAnnotation[] {
    if (page === null) return [];
    return this.items.filter((a) => a.page === page);
  }

  public getById(id: string): PdfAnnotation | undefined {
    return this.items.find((a) => a.id === id);
  }

  public setAll(next: PdfAnnotation[], recordUndo = true): void {
    if (recordUndo) this.pushUndo();
    this.items = next.map((a) => ({ ...a }));
    this.saveToStorage();
  }

  public add(
    partial: Omit<PdfAnnotation, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): PdfAnnotation {
    this.pushUndo();
    const now = Date.now();
    const created: PdfAnnotation = {
      ...partial,
      id: partial.id ?? makeId(),
      createdAt: now,
      updatedAt: now,
    };
    this.items.push(created);
    this.saveToStorage();
    return created;
  }

  public update(id: string, patch: Partial<PdfAnnotation>, recordUndo = true): PdfAnnotation | null {
    const idx = this.items.findIndex((a) => a.id === id);
    if (idx < 0) return null;
    if (recordUndo) this.pushUndo();
    const updated: PdfAnnotation = {
      ...this.items[idx],
      ...patch,
      id,
      updatedAt: Date.now(),
    };
    this.items[idx] = updated;
    this.saveToStorage();
    return updated;
  }

  public remove(id: string): boolean {
    const idx = this.items.findIndex((a) => a.id === id);
    if (idx < 0) return false;
    this.pushUndo();
    this.items.splice(idx, 1);
    this.saveToStorage();
    return true;
  }

  public clearPage(page: number): boolean {
    const has = this.items.some((a) => a.page === page);
    if (!has) return false;
    this.pushUndo();
    this.items = this.items.filter((a) => a.page !== page);
    this.saveToStorage();
    return true;
  }

  public clearAll(): boolean {
    if (this.items.length === 0) return false;
    this.pushUndo();
    this.items = [];
    this.saveToStorage();
    return true;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.getAll());
    this.items = prev;
    this.saveToStorage();
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.getAll());
    this.items = next;
    this.saveToStorage();
    return true;
  }

  public exportJson(): string {
    return JSON.stringify(this.items, null, 2);
  }

  private pushUndo(): void {
    this.undoStack.push(this.getAll());
    if (this.undoStack.length > 50) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  private saveToStorage(): void {
    if (!this.persistKey || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(this.persistKey, JSON.stringify(this.items));
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadFromStorage(key: string): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.items = parsed;
        }
      }
    } catch {
      // Ignore malformed storage data
    }
  }
}
