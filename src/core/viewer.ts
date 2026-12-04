import {
  AnnotationStore,
  hitTestAnnotation,
  moveAnnotation,
  snapSelectionToTextRects,
} from './annotations';
import { mergeConfig } from './config';
import { CoverCanvasCache } from './cover-renderer';
import {
  computeCurlGeometry,
  getAnimatedCurlPointer,
  type CornerAnchor,
  type FlipSide,
  type Point,
} from './curl-math';
import {
  buildPageDarkFilter,
  computeBookLayout,
  FlipbookRenderer,
  type BookLayoutMetrics,
  type FlipRenderState,
  type SpreadPagesSnapshot,
} from './flipbook-renderer';
import { ICONS } from './icons';
import {
  getSourcePersistenceKey,
  isSamePdfSource,
  loadSavedPagePosition,
  parseUrlPageTarget,
  savePagePosition,
  syncHashPagePosition,
} from './page-state';
import { PdfDocumentEngine } from './pdf-engine';
import {
  buildSpreads,
  findSpreadIndexForPage,
  getPrimaryPageOfSpread,
  type PageSlot,
  type SpreadInfo,
  type SpreadKind,
} from './spread';
import { injectViewerStyles } from './styles';
import type {
  AnnotationTool,
  NormalizedPoint,
  NormalizedRect,
  PdfAnnotation,
  PdfSource,
  ResolvedViewMode,
  ResolvedViewerConfig,
  SearchMatch,
  ViewerConfig,
  ViewerEventMap,
} from '../types';

type EventName = keyof ViewerEventMap;
type Listener<K extends EventName> = (payload: ViewerEventMap[K]) => void;

const ANNOTATION_COLORS = [
  '#fde047', // Highlighter yellow
  '#86efac', // Mint green
  '#93c5fd', // Sky blue
  '#f9a8d4', // Rose pink
  '#ef4444', // Red ink
  '#1e293b', // Slate dark
];

interface ActiveDrag {
  pointerId: number;
  side: FlipSide;
  corner: CornerAnchor;
  direction: 'next' | 'prev';
  targetSpreadIndex: number;
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  moved: boolean;
  pointerLocal: Point;
  frontPage: PageSlot;
  backsidePage: PageSlot;
  underneathPage: PageSlot;
}

interface ActiveAnimation {
  rafId: number;
  direction: 'next' | 'prev';
  targetSpreadIndex: number;
  side: FlipSide;
  corner: CornerAnchor;
  startPoint: Point;
  endPoint: Point;
  commitOnEnd: boolean;
  frontPage: PageSlot;
  backsidePage: PageSlot;
  underneathPage: PageSlot;
}

interface ActiveEditGesture {
  pointerId: number;
  tool: AnnotationTool;
  pageNumber: number;
  pageRect: { x: number; y: number; w: number; h: number };
  startNorm: NormalizedPoint;
  lastNorm: NormalizedPoint;
  points: NormalizedPoint[];
  movingAnnotationId?: string;
}

interface ActivePan {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startScrollLeft: number;
  startScrollTop: number;
  moved: boolean;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function resolveMountElement(target: string | HTMLElement): HTMLElement {
  if (typeof target === 'string') {
    const el = document.querySelector<HTMLElement>(target);
    if (!el) {
      throw new Error(`PdfFlipbookViewer mount target not found: "${target}"`);
    }
    return el;
  }
  return target;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export class PdfFlipbookViewer {
  private host: HTMLElement;
  private config: ResolvedViewerConfig;
  private engine: PdfDocumentEngine;
  private renderer: FlipbookRenderer;
  private annotationStore: AnnotationStore;
  private coverCache = new CoverCanvasCache();

  private rootEl!: HTMLDivElement;
  private bodyEl!: HTMLDivElement;
  private thumbsEl!: HTMLDivElement;
  private stageWrapEl!: HTMLDivElement;
  private stageEl!: HTMLDivElement;
  private canvasEl!: HTMLCanvasElement;
  private prevArrowBtn!: HTMLButtonElement;
  private nextArrowBtn!: HTMLButtonElement;
  private toolbarEl!: HTMLDivElement;
  private editBarEl!: HTMLDivElement;
  private searchBarEl!: HTMLDivElement;
  private searchInputEl: HTMLInputElement | null = null;
  private searchCountEl: HTMLSpanElement | null = null;
  private notePopoverEl!: HTMLDivElement;
  private overlayEl!: HTMLDivElement;

  private pageInputEl: HTMLInputElement | null = null;
  private totalLabelEl: HTMLSpanElement | null = null;
  private zoomTriggerEl: HTMLButtonElement | null = null;
  private zoomMenuEl: HTMLDivElement | null = null;
  private modeBtnEl: HTMLButtonElement | null = null;
  private thumbsBtnEl: HTMLButtonElement | null = null;
  private editBtnEl: HTMLButtonElement | null = null;
  private searchBtnEl: HTMLButtonElement | null = null;
  private fullscreenBtnEl: HTMLButtonElement | null = null;
  private prevBtnEl: HTMLButtonElement | null = null;
  private nextBtnEl: HTMLButtonElement | null = null;

  private listeners = new Map<EventName, Set<Listener<EventName>>>();
  private resizeObserver: ResizeObserver | null = null;
  private renderDebounceTimer: number | null = null;
  private thumbnailsRendered = false;

  private totalPages = 0;
  private currentSourceKey: string | null = null;
  private pdfTitle?: string;
  private pdfAuthor?: string;
  private defaultAspectRatio = 0.72;
  private resolvedMode: ResolvedViewMode = 'book';
  private resolvedTheme: 'light' | 'dark' | 'yellow' = 'light';
  private spreads: SpreadInfo[] = [];
  private currentSpreadIndex = 0;
  private currentPage = 1;
  private zoom = 1;
  private thumbnailsOpen = false;
  private currentLayout: BookLayoutMetrics | null = null;

  private editMode = false;
  private activeTool: AnnotationTool = 'highlight';
  private activeColor = '#fde047';
  private selectedAnnotationId: string | null = null;
  private draftAnnotation: PdfAnnotation | null = null;
  private activeEditGesture: ActiveEditGesture | null = null;
  private activeInlineEditor: HTMLTextAreaElement | null = null;

  private activeDrag: ActiveDrag | null = null;
  private activePan: ActivePan | null = null;
  private activeAnim: ActiveAnimation | null = null;
  private hoverHint: FlipRenderState | null = null;
  private pendingCopyrightUrl: string | null = null;
  private searchOpen = false;
  private searchQuery = '';
  private searchMatches: SearchMatch[] = [];
  private activeSearchIndex = -1;
  private searchDebounceTimer: number | null = null;
  private renderScheduled = false;
  private destroyed = false;

  constructor(
    container: string | HTMLElement,
    config: ViewerConfig = {},
    styleRoot?: Document | ShadowRoot,
  ) {
    this.host = resolveMountElement(container);
    this.config = mergeConfig(config);
    this.zoom = this.config.zoom.initial;
    this.currentPage = this.config.initialPage;
    this.editMode = Boolean(this.config.annotations.enabled && this.config.annotations.editable);
    this.activeTool = this.config.annotations.defaultTool;
    this.activeColor = this.config.annotations.defaultColor;

    this.engine = new PdfDocumentEngine(this.config.rendering);
    this.annotationStore = new AnnotationStore(
      this.config.annotations.initialAnnotations,
      this.config.annotations.persistKey,
    );

    const rootNode = this.host.getRootNode();
    const targetStyleRoot =
      styleRoot ?? (rootNode instanceof ShadowRoot ? rootNode : document);
    injectViewerStyles(targetStyleRoot);

    this.buildDom();
    this.renderer = new FlipbookRenderer(this.canvasEl);
    this.applyThemeAndSize();
    this.updateToolbarStructure();
    this.updateEditBarStructure();
    this.bindEvents();
    this.updateResolvedMode(true);

    if (this.config.source) {
      void this.load(this.config.source);
    }
  }

  private buildDom(): void {
    this.host.innerHTML = '';

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'upv-root';
    this.rootEl.tabIndex = 0;

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'upv-body';

    this.thumbsEl = document.createElement('div');
    this.thumbsEl.className = 'upv-thumbs';
    this.thumbsEl.dataset.open = 'false';

    this.stageWrapEl = document.createElement('div');
    this.stageWrapEl.className = 'upv-stage-wrap';

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'upv-stage';

    this.canvasEl = document.createElement('canvas');
    this.canvasEl.className = 'upv-canvas';

    this.stageEl.appendChild(this.canvasEl);
    this.stageWrapEl.appendChild(this.stageEl);

    this.prevArrowBtn = document.createElement('button');
    this.prevArrowBtn.type = 'button';
    this.prevArrowBtn.className = 'upv-nav-arrow upv-nav-arrow--prev';
    this.prevArrowBtn.innerHTML = ICONS.chevronLeft;

    this.nextArrowBtn = document.createElement('button');
    this.nextArrowBtn.type = 'button';
    this.nextArrowBtn.className = 'upv-nav-arrow upv-nav-arrow--next';
    this.nextArrowBtn.innerHTML = ICONS.chevronRight;

    this.editBarEl = document.createElement('div');
    this.editBarEl.className = 'upv-edit-bar';
    this.editBarEl.hidden = true;

    this.searchBarEl = document.createElement('div');
    this.searchBarEl.className = 'upv-search-bar';
    this.searchBarEl.hidden = true;
    this.buildSearchBar();

    this.notePopoverEl = document.createElement('div');
    this.notePopoverEl.className = 'upv-note-popover';
    this.notePopoverEl.hidden = true;

    this.bodyEl.append(
      this.thumbsEl,
      this.stageWrapEl,
      this.prevArrowBtn,
      this.nextArrowBtn,
      this.editBarEl,
      this.searchBarEl,
      this.notePopoverEl,
    );

    this.toolbarEl = document.createElement('div');
    this.toolbarEl.className = 'upv-toolbar';

    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'upv-overlay';
    this.overlayEl.hidden = true;

    this.rootEl.append(this.bodyEl, this.toolbarEl, this.overlayEl);
    this.host.appendChild(this.rootEl);
  }

  private isPageDarkMode(): boolean {
    const mode = this.config.pageDarkMode.enabled;
    if (mode === 'auto') return this.resolvedTheme === 'dark';
    return Boolean(mode);
  }

  private applyThemeAndSize(): void {
    const { theme, className, width, height, controls, pdfOnly, transparent, stagePadding } =
      this.config;

    this.rootEl.className = className ? `upv-root ${className}` : 'upv-root';
    this.rootEl.dataset.pdfOnly = String(pdfOnly);
    this.rootEl.dataset.transparent = String(transparent);

    if (stagePadding !== undefined) {
      this.stageWrapEl.style.padding = `${stagePadding}px`;
    } else {
      this.stageWrapEl.style.padding = '';
    }

    if (width !== undefined) {
      this.rootEl.style.width = typeof width === 'number' ? `${width}px` : width;
    } else {
      this.rootEl.style.width = '';
    }
    if (height !== undefined) {
      this.rootEl.style.height = typeof height === 'number' ? `${height}px` : height;
    } else {
      this.rootEl.style.height = '';
    }

    const toolbarPos = pdfOnly
      ? 'none'
      : controls.toolbar === false || controls.toolbar === 'none'
        ? 'none'
        : controls.toolbar === true
          ? 'bottom'
          : controls.toolbar;
    this.rootEl.dataset.toolbar = toolbarPos;
    this.toolbarEl.hidden = toolbarPos === 'none';

    let resolvedTheme: 'light' | 'dark' | 'yellow' = 'light';
    if (typeof theme === 'string') {
      if (theme === 'auto') {
        resolvedTheme =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
      } else {
        resolvedTheme = theme;
      }
      this.clearCustomThemeVars();
    } else {
      resolvedTheme =
        theme.mode === 'dark'
          ? 'dark'
          : theme.mode === 'yellow'
            ? 'yellow'
            : theme.mode === 'auto' &&
                typeof window !== 'undefined' &&
                window.matchMedia?.('(prefers-color-scheme: dark)').matches
              ? 'dark'
              : 'light';
      this.setCustomVar('--upv-bg', theme.background);
      this.setCustomVar('--upv-toolbar-bg', theme.toolbarBg);
      this.setCustomVar('--upv-toolbar-text', theme.toolbarText);
      this.setCustomVar('--upv-toolbar-hover', theme.toolbarHoverBg);
      this.setCustomVar('--upv-accent', theme.accent);
      this.setCustomVar('--upv-border', theme.border);
      this.setCustomVar('--upv-panel-bg', theme.panelBg);
    }

    this.resolvedTheme = resolvedTheme;
    this.rootEl.dataset.theme = resolvedTheme;
  }

  private setCustomVar(name: string, val?: string): void {
    if (val) {
      this.rootEl.style.setProperty(name, val);
    } else {
      this.rootEl.style.removeProperty(name);
    }
  }

  private clearCustomThemeVars(): void {
    for (const v of [
      '--upv-bg',
      '--upv-toolbar-bg',
      '--upv-toolbar-text',
      '--upv-toolbar-hover',
      '--upv-accent',
      '--upv-border',
      '--upv-panel-bg',
    ]) {
      this.rootEl.style.removeProperty(v);
    }
  }

  private updateToolbarStructure(): void {
    const { controls, labels, pdfOnly, annotations } = this.config;
    this.toolbarEl.innerHTML = '';

    const leftLabel = this.config.rtl ? labels.nextPage : labels.previousPage;
    const rightLabel = this.config.rtl ? labels.previousPage : labels.nextPage;
    this.prevArrowBtn.title = leftLabel;
    this.prevArrowBtn.setAttribute('aria-label', leftLabel);
    this.nextArrowBtn.title = rightLabel;
    this.nextArrowBtn.setAttribute('aria-label', rightLabel);

    const toolbarEnabled =
      !pdfOnly && controls.toolbar !== 'none' && controls.toolbar !== false;
    const showArrows = !pdfOnly && controls.showSideArrows && toolbarEnabled;
    this.prevArrowBtn.hidden = !showArrows;
    this.nextArrowBtn.hidden = !showArrows;

    if (!toolbarEnabled) {
      this.thumbsEl.dataset.open = 'false';
      this.thumbnailsOpen = false;
      return;
    }

    const leftGroup = document.createElement('div');
    leftGroup.className = 'upv-toolbar-group';

    if (controls.showThumbnails) {
      const btn = this.makeBtn(ICONS.thumbnails, labels.thumbnails, () =>
        this.toggleThumbnails(),
      );
      btn.setAttribute('aria-pressed', String(this.thumbnailsOpen));
      this.thumbsBtnEl = btn;
      leftGroup.appendChild(btn);
    } else {
      this.thumbsBtnEl = null;
    }

    if (controls.showModeToggle) {
      const btn = this.makeBtn(
        this.resolvedMode === 'book' ? ICONS.singlePage : ICONS.bookOpen,
        this.resolvedMode === 'book' ? labels.singleMode : labels.bookMode,
        () => {
          const nextMode = this.resolvedMode === 'book' ? 'single' : 'book';
          this.setMode(nextMode);
        },
      );
      this.modeBtnEl = btn;
      leftGroup.appendChild(btn);
    } else {
      this.modeBtnEl = null;
    }

    if (controls.showEditToggle && annotations.enabled) {
      const btn = this.makeBtn(ICONS.edit, labels.editMode, () =>
        this.setEditMode(!this.editMode),
      );
      btn.setAttribute('aria-pressed', String(this.editMode));
      this.editBtnEl = btn;
      leftGroup.appendChild(btn);
    } else {
      this.editBtnEl = null;
    }

    if (controls.showSearch) {
      const btn = this.makeBtn(ICONS.search, labels.search, () =>
        this.toggleSearch(),
      );
      btn.setAttribute('aria-pressed', String(this.searchOpen));
      this.searchBtnEl = btn;
      leftGroup.appendChild(btn);
    } else {
      this.searchBtnEl = null;
    }

    const centerGroup = document.createElement('div');
    centerGroup.className = 'upv-toolbar-group';

    this.prevBtnEl = this.makeBtn(ICONS.chevronLeft, labels.previousPage, () =>
      void this.prevPage(),
    );
    centerGroup.appendChild(this.prevBtnEl);

    if (controls.showPageInput) {
      const wrap = document.createElement('div');
      wrap.className = 'upv-page-indicator';

      const input = document.createElement('input');
      input.type = 'number';
      input.min = '1';
      input.className = 'upv-page-input';
      input.setAttribute('aria-label', labels.pageLabel);
      input.value = String(this.currentPage);
      input.addEventListener('change', () => {
        const val = parseInt(input.value, 10);
        if (!Number.isNaN(val)) {
          void this.goToPage(val);
        } else {
          input.value = String(this.currentPage);
        }
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
      });

      const totalSpan = document.createElement('span');
      totalSpan.textContent = `${labels.ofLabel} ${this.totalPages}`;

      wrap.append(input, totalSpan);
      centerGroup.appendChild(wrap);
      this.pageInputEl = input;
      this.totalLabelEl = totalSpan;
    } else {
      this.pageInputEl = null;
      this.totalLabelEl = null;
    }

    this.nextBtnEl = this.makeBtn(ICONS.chevronRight, labels.nextPage, () =>
      void this.nextPage(),
    );
    centerGroup.appendChild(this.nextBtnEl);

    const rightGroup = document.createElement('div');
    rightGroup.className = 'upv-toolbar-group';

    if (controls.showZoom && this.config.zoom.enabled) {
      const zoomOutBtn = this.makeBtn(ICONS.zoomOut, labels.zoomOut, () =>
        this.zoomOut(),
      );
      const zoomControl = document.createElement('div');
      zoomControl.className = 'upv-zoom-control';

      const zoomTrigger = document.createElement('button');
      zoomTrigger.type = 'button';
      zoomTrigger.className = 'upv-zoom-trigger';
      zoomTrigger.title = `${labels.resetZoom} (double-click to reset)`;
      zoomTrigger.setAttribute('aria-haspopup', 'menu');
      zoomTrigger.setAttribute('aria-expanded', 'false');

      const zoomMenu = document.createElement('div');
      zoomMenu.className = 'upv-zoom-menu';
      zoomMenu.hidden = true;
      zoomMenu.setAttribute('role', 'menu');

      const presets = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5].filter(
        (z) => z >= this.config.zoom.min - 0.001 && z <= this.config.zoom.max + 0.001,
      );
      if (!presets.some((z) => Math.abs(z - 1) < 0.01)) {
        presets.push(1);
        presets.sort((a, b) => a - b);
      }
      for (const z of presets) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'upv-zoom-item';
        item.dataset.zoom = String(z);
        item.setAttribute('role', 'menuitemradio');
        const label = document.createElement('span');
        label.textContent = z === 1 ? '100% · Fit' : `${Math.round(z * 100)}%`;
        item.appendChild(label);
        item.addEventListener('click', () => {
          this.setZoom(z);
          zoomMenu.hidden = true;
          zoomTrigger.setAttribute('aria-expanded', 'false');
        });
        zoomMenu.appendChild(item);
      }

      zoomTrigger.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const open = zoomMenu.hidden;
        zoomMenu.hidden = !open;
        zoomTrigger.setAttribute('aria-expanded', String(open));
      });
      zoomTrigger.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        zoomMenu.hidden = true;
        zoomTrigger.setAttribute('aria-expanded', 'false');
        this.setZoom(1);
      });

      const zoomInBtn = this.makeBtn(ICONS.zoomIn, labels.zoomIn, () =>
        this.zoomIn(),
      );
      zoomControl.append(zoomTrigger, zoomMenu);
      this.zoomTriggerEl = zoomTrigger;
      this.zoomMenuEl = zoomMenu;
      rightGroup.append(zoomOutBtn, zoomControl, zoomInBtn);
    } else {
      this.zoomTriggerEl = null;
      this.zoomMenuEl = null;
    }

    if (controls.showDownload || controls.showPrint || controls.showFullscreen) {
      const div = document.createElement('span');
      div.className = 'upv-divider';
      rightGroup.appendChild(div);
    }

    if (controls.showDownload) {
      rightGroup.appendChild(
        this.makeBtn(ICONS.download, labels.download, () => void this.download()),
      );
    }
    if (controls.showPrint) {
      rightGroup.appendChild(
        this.makeBtn(ICONS.print, labels.print, () => void this.print()),
      );
    }
    if (controls.showFullscreen) {
      const fsBtn = this.makeBtn(ICONS.fullscreen, labels.fullscreen, () =>
        void this.toggleFullscreen(),
      );
      this.fullscreenBtnEl = fsBtn;
      rightGroup.appendChild(fsBtn);
    } else {
      this.fullscreenBtnEl = null;
    }

    this.toolbarEl.append(leftGroup, centerGroup, rightGroup);
    this.syncToolbarState();
  }

  private updateEditBarStructure(): void {
    const show =
      this.editMode &&
      this.config.annotations.enabled &&
      this.config.annotations.showToolbar &&
      !this.config.pdfOnly;

    this.editBarEl.hidden = !show;
    this.rootEl.dataset.editOpen = String(show);
    this.editBarEl.innerHTML = '';
    if (!show) return;

    const tools: Array<{ id: AnnotationTool; icon: string; title: string }> = [
      { id: 'select', icon: ICONS.select, title: 'Select / Move' },
      { id: 'highlight', icon: ICONS.highlight, title: 'Highlight Text' },
      { id: 'underline', icon: ICONS.underline, title: 'Underline Text' },
      { id: 'text', icon: ICONS.text, title: 'Add Text' },
      { id: 'note', icon: ICONS.note, title: 'Sticky Note' },
      { id: 'draw', icon: ICONS.draw, title: 'Freehand Pen' },
      { id: 'rectangle', icon: ICONS.rectangle, title: 'Rectangle Box' },
      { id: 'eraser', icon: ICONS.eraser, title: 'Eraser' },
    ];

    for (const t of tools) {
      const btn = this.makeBtn(t.icon, t.title, () => this.setAnnotationTool(t.id));
      btn.setAttribute('aria-pressed', String(this.activeTool === t.id));
      this.editBarEl.appendChild(btn);
    }

    const div1 = document.createElement('span');
    div1.className = 'upv-divider';
    this.editBarEl.appendChild(div1);

    for (const color of ANNOTATION_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'upv-color-dot';
      dot.style.background = color;
      dot.title = color;
      dot.setAttribute(
        'aria-pressed',
        String(this.activeColor.toLowerCase() === color.toLowerCase()),
      );
      dot.addEventListener('click', () => this.setAnnotationColor(color));
      this.editBarEl.appendChild(dot);
    }

    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'upv-color-picker';
    picker.value = this.activeColor;
    picker.title = 'Custom color';
    picker.addEventListener('input', () => this.setAnnotationColor(picker.value));
    this.editBarEl.appendChild(picker);

    const div2 = document.createElement('span');
    div2.className = 'upv-divider';
    this.editBarEl.appendChild(div2);

    const undoBtn = this.makeBtn(ICONS.undo, 'Undo annotation', () =>
      this.undoAnnotation(),
    );
    undoBtn.disabled = !this.annotationStore.canUndo();
    const redoBtn = this.makeBtn(ICONS.redo, 'Redo annotation', () =>
      this.redoAnnotation(),
    );
    redoBtn.disabled = !this.annotationStore.canRedo();
    const clearBtn = this.makeBtn(ICONS.trash, 'Clear annotations on current page', () =>
      this.clearPageAnnotations(this.currentPage),
    );
    const exportBtn = this.makeBtn(ICONS.download, 'Export annotations JSON', () => {
      const blob = new Blob([this.exportAnnotations()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'annotations.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    this.editBarEl.append(undoBtn, redoBtn, clearBtn, exportBtn);
  }

  private buildSearchBar(): void {
    this.searchBarEl.innerHTML = '';
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'upv-search-input';
    input.placeholder = this.config.labels.searchPlaceholder;
    input.setAttribute('aria-label', this.config.labels.search);

    const countSpan = document.createElement('span');
    countSpan.className = 'upv-search-count';
    countSpan.textContent = '';

    const prevBtn = this.makeBtn(ICONS.chevronLeft, 'Previous match', () =>
      this.prevSearchResult(),
    );
    const nextBtn = this.makeBtn(ICONS.chevronRight, 'Next match', () =>
      this.nextSearchResult(),
    );
    const closeBtn = this.makeBtn(ICONS.close, 'Close search', () =>
      this.toggleSearch(false),
    );

    input.addEventListener('input', () => {
      if (this.searchDebounceTimer !== null) {
        window.clearTimeout(this.searchDebounceTimer);
      }
      this.searchDebounceTimer = window.setTimeout(() => {
        void this.search(input.value);
      }, 180);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (input.value !== this.searchQuery) {
          void this.search(input.value);
        } else if (e.shiftKey) {
          this.prevSearchResult();
        } else {
          this.nextSearchResult();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.toggleSearch(false);
      }
    });

    this.searchInputEl = input;
    this.searchCountEl = countSpan;
    this.searchBarEl.append(input, countSpan, prevBtn, nextBtn, closeBtn);
  }

  private syncSearchCountUi(): void {
    if (!this.searchCountEl) return;
    if (!this.searchQuery.trim()) {
      this.searchCountEl.textContent = '';
    } else if (this.searchMatches.length === 0) {
      this.searchCountEl.textContent = '0 / 0';
    } else {
      this.searchCountEl.textContent = `${this.activeSearchIndex + 1} / ${this.searchMatches.length}`;
    }
  }

  private makeBtn(
    iconSvg: string,
    title: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'upv-btn';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = iconSvg;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private bindEvents(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.destroyed) return;
        this.updateResolvedMode(false);
        this.scheduleRender();
        if (this.renderDebounceTimer !== null) {
          window.clearTimeout(this.renderDebounceTimer);
        }
        this.renderDebounceTimer = window.setTimeout(() => {
          void this.ensureVisiblePagesRendered();
        }, 120);
      });
      this.resizeObserver.observe(this.stageWrapEl);
    }

    this.canvasEl.addEventListener('pointerdown', this.handlePointerDown);
    this.canvasEl.addEventListener('pointermove', this.handlePointerMove);
    this.canvasEl.addEventListener('pointerup', this.handlePointerUp);
    this.canvasEl.addEventListener('pointercancel', this.handlePointerCancel);
    this.canvasEl.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvasEl.addEventListener('dblclick', this.handleDoubleClick);

    this.stageWrapEl.addEventListener('wheel', this.handleWheel, { passive: false });
    this.prevArrowBtn.addEventListener('click', this.handleLeftArrowClick);
    this.nextArrowBtn.addEventListener('click', this.handleRightArrowClick);
    this.rootEl.addEventListener('keydown', this.handleKeyDown);
    document.addEventListener('pointerdown', this.handleDocumentPointerDown);
    document.addEventListener('fullscreenchange', this.handleFullscreenChange);
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', this.handleHashChange);
    }
  }

  private unbindEvents(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.renderDebounceTimer !== null) {
      window.clearTimeout(this.renderDebounceTimer);
      this.renderDebounceTimer = null;
    }

    this.canvasEl.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvasEl.removeEventListener('pointermove', this.handlePointerMove);
    this.canvasEl.removeEventListener('pointerup', this.handlePointerUp);
    this.canvasEl.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvasEl.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvasEl.removeEventListener('dblclick', this.handleDoubleClick);
    this.stageWrapEl.removeEventListener('wheel', this.handleWheel);
    this.prevArrowBtn.removeEventListener('click', this.handleLeftArrowClick);
    this.nextArrowBtn.removeEventListener('click', this.handleRightArrowClick);
    this.rootEl.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown);
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', this.handleHashChange);
    }
  }

  private handleHashChange = (): void => {
    if (this.config.rememberPage === false || this.totalPages === 0 || typeof window === 'undefined') {
      return;
    }
    const target = parseUrlPageTarget(window.location.href);
    if (!target) return;
    if (target.spreadKind === 'closed-front') {
      void this.goToCover('front');
    } else if (target.spreadKind === 'closed-back') {
      void this.goToCover('back');
    } else if (target.page) {
      void this.goToPage(target.page);
    }
  };

  private handleDocumentPointerDown = (e: PointerEvent): void => {
    if (!this.zoomMenuEl || this.zoomMenuEl.hidden) return;
    const target = e.target as Node | null;
    if (
      target &&
      (this.zoomMenuEl.contains(target) || this.zoomTriggerEl?.contains(target))
    ) {
      return;
    }
    this.zoomMenuEl.hidden = true;
    this.zoomTriggerEl?.setAttribute('aria-expanded', 'false');
  };

  private handleLeftArrowClick = (): void => {
    void (this.config.rtl ? this.nextPage() : this.prevPage());
  };

  private handleRightArrowClick = (): void => {
    void (this.config.rtl ? this.prevPage() : this.nextPage());
  };

  private getCanvasPoint(e: PointerEvent | MouseEvent): Point {
    const rect = this.canvasEl.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private hitTestPageSlot(canvasPt: Point): {
    pageNumber: number;
    pageRect: { x: number; y: number; w: number; h: number };
    nx: number;
    ny: number;
  } | null {
    const layout = this.currentLayout;
    const spread = this.spreads[this.currentSpreadIndex];
    if (!layout || !spread) return null;

    const { pageWidth: w, pageHeight: h, pageY } = layout;
    if (canvasPt.y < pageY || canvasPt.y > pageY + h) return null;

    const isClosed =
      layout.mode === 'book' &&
      (layout.spreadKind === 'closed-front' || layout.spreadKind === 'closed-back');

    if (isClosed) {
      const isFront = layout.spreadKind === 'closed-front';
      const slotX = isFront ? layout.rightPageX : layout.leftPageX;
      const pageNum = isFront
        ? spread.visual[1] ?? spread.visual[0]
        : spread.visual[0] ?? spread.visual[1];
      if (
        typeof pageNum === 'number' &&
        canvasPt.x >= slotX &&
        canvasPt.x <= slotX + w
      ) {
        return {
          pageNumber: pageNum,
          pageRect: { x: slotX, y: pageY, w, h },
          nx: clamp01((canvasPt.x - slotX) / w),
          ny: clamp01((canvasPt.y - pageY) / h),
        };
      }
      return null;
    }

    if (layout.mode === 'single') {
      const pageNum = spread.visual[0];
      if (
        typeof pageNum === 'number' &&
        canvasPt.x >= layout.leftPageX &&
        canvasPt.x <= layout.leftPageX + w
      ) {
        return {
          pageNumber: pageNum,
          pageRect: { x: layout.leftPageX, y: pageY, w, h },
          nx: clamp01((canvasPt.x - layout.leftPageX) / w),
          ny: clamp01((canvasPt.y - pageY) / h),
        };
      }
      return null;
    }

    // Open 2-page spread
    if (
      typeof spread.visual[0] === 'number' &&
      canvasPt.x >= layout.leftPageX &&
      canvasPt.x < layout.spineX
    ) {
      return {
        pageNumber: spread.visual[0],
        pageRect: { x: layout.leftPageX, y: pageY, w, h },
        nx: clamp01((canvasPt.x - layout.leftPageX) / w),
        ny: clamp01((canvasPt.y - pageY) / h),
      };
    }

    if (
      typeof spread.visual[1] === 'number' &&
      canvasPt.x >= layout.rightPageX &&
      canvasPt.x <= layout.rightPageX + w
    ) {
      return {
        pageNumber: spread.visual[1],
        pageRect: { x: layout.rightPageX, y: pageY, w, h },
        nx: clamp01((canvasPt.x - layout.rightPageX) / w),
        ny: clamp01((canvasPt.y - pageY) / h),
      };
    }

    return null;
  }

  private detectInteractionTarget(
    canvasPt: Point,
  ): {
    side: FlipSide;
    corner: CornerAnchor;
    direction: 'next' | 'prev';
    inCornerZone: boolean;
    inEdgeZone: boolean;
  } | null {
    const layout = this.currentLayout;
    const spread = this.spreads[this.currentSpreadIndex];
    if (!layout || !spread || this.totalPages === 0) return null;

    const { pageWidth: w, pageHeight: h, leftPageX, rightPageX, pageY, mode } = layout;
    if (canvasPt.y < pageY - 12 || canvasPt.y > pageY + h + 12) return null;

    const isBottom = canvasPt.y >= pageY + h * 0.5;
    const cornerRadius = Math.min(84, Math.max(44, w * 0.24));
    const edgeMargin = Math.min(64, Math.max(30, w * 0.16));

    // Closed front/back single-cover book spread
    if (
      mode === 'book' &&
      (spread.kind === 'closed-front' || spread.kind === 'closed-back')
    ) {
      const isFront = spread.kind === 'closed-front';
      const coverX = isFront ? rightPageX : leftPageX;
      const inBook = canvasPt.x >= coverX - 12 && canvasPt.x <= coverX + w + 12;
      if (!inBook) return null;

      const direction: 'next' | 'prev' = isFront ? 'next' : 'prev';
      if (!this.canStep(direction)) return null;

      const isRightSide = isFront ? !this.config.rtl : this.config.rtl;
      const side: FlipSide = isRightSide ? 'right' : 'left';
      const corner: CornerAnchor = isRightSide
        ? isBottom
          ? 'bottom-right'
          : 'top-right'
        : isBottom
          ? 'bottom-left'
          : 'top-left';
      const cornerX = isRightSide ? coverX + w : coverX;
      const cornerY = isBottom ? pageY + h : pageY;
      const distToCorner = Math.hypot(canvasPt.x - cornerX, canvasPt.y - cornerY);
      const inEdgeZone = isRightSide
        ? canvasPt.x >= coverX + w - edgeMargin
        : canvasPt.x <= coverX + edgeMargin;

      return {
        side,
        corner,
        direction,
        inCornerZone: distToCorner <= cornerRadius,
        inEdgeZone,
      };
    }

    if (mode === 'book') {
      const inLeftPage = canvasPt.x >= leftPageX - 12 && canvasPt.x < layout.spineX;
      const inRightPage = canvasPt.x >= layout.spineX && canvasPt.x <= rightPageX + w + 12;

      if (inRightPage) {
        const direction: 'next' | 'prev' = this.config.rtl ? 'prev' : 'next';
        if (!this.canStep(direction)) return null;
        const corner: CornerAnchor = isBottom ? 'bottom-right' : 'top-right';
        const distToCorner = Math.hypot(
          canvasPt.x - (rightPageX + w),
          canvasPt.y - (isBottom ? pageY + h : pageY),
        );
        const inEdgeZone = canvasPt.x >= rightPageX + w - edgeMargin;
        return {
          side: 'right',
          corner,
          direction,
          inCornerZone: distToCorner <= cornerRadius,
          inEdgeZone,
        };
      }

      if (inLeftPage) {
        const direction: 'next' | 'prev' = this.config.rtl ? 'next' : 'prev';
        if (!this.canStep(direction)) return null;
        const corner: CornerAnchor = isBottom ? 'bottom-left' : 'top-left';
        const distToCorner = Math.hypot(
          canvasPt.x - leftPageX,
          canvasPt.y - (isBottom ? pageY + h : pageY),
        );
        const inEdgeZone = canvasPt.x <= leftPageX + edgeMargin;
        return {
          side: 'left',
          corner,
          direction,
          inCornerZone: distToCorner <= cornerRadius,
          inEdgeZone,
        };
      }

      return null;
    }

    // Single page mode
    const inPage = canvasPt.x >= leftPageX - 12 && canvasPt.x <= leftPageX + w + 12;
    if (!inPage) return null;

    const isRightHalf = canvasPt.x >= leftPageX + w * 0.5;
    const direction: 'next' | 'prev' = this.config.rtl
      ? isRightHalf
        ? 'prev'
        : 'next'
      : isRightHalf
        ? 'next'
        : 'prev';
    if (!this.canStep(direction)) return null;

    const side: FlipSide = isRightHalf ? 'right' : 'left';
    const corner: CornerAnchor = isRightHalf
      ? isBottom
        ? 'bottom-right'
        : 'top-right'
      : isBottom
        ? 'bottom-left'
        : 'top-left';
    const cornerX = isRightHalf ? leftPageX + w : leftPageX;
    const cornerY = isBottom ? pageY + h : pageY;
    const distToCorner = Math.hypot(canvasPt.x - cornerX, canvasPt.y - cornerY);
    const inEdgeZone = isRightHalf
      ? canvasPt.x >= leftPageX + w - edgeMargin
      : canvasPt.x <= leftPageX + edgeMargin;

    return {
      side,
      corner,
      direction,
      inCornerZone: distToCorner <= cornerRadius,
      inEdgeZone,
    };
  }

  private getFlipPages(
    direction: 'next' | 'prev',
    side: FlipSide,
  ): {
    targetSpreadIndex: number;
    frontPage: PageSlot;
    backsidePage: PageSlot;
    underneathPage: PageSlot;
  } {
    const currSpread = this.spreads[this.currentSpreadIndex];
    const targetSpreadIndex =
      direction === 'next' ? this.currentSpreadIndex + 1 : this.currentSpreadIndex - 1;
    const nextSpread = this.spreads[targetSpreadIndex];

    if (this.resolvedMode === 'single') {
      const frontPage = currSpread?.visual[0] ?? null;
      const underneathPage = nextSpread?.visual[0] ?? null;
      return {
        targetSpreadIndex,
        frontPage,
        backsidePage: underneathPage,
        underneathPage,
      };
    }

    if (currSpread?.kind === 'closed-front') {
      const coverPage = currSpread.visual[1] ?? currSpread.visual[0];
      return {
        targetSpreadIndex,
        frontPage: coverPage,
        backsidePage:
          side === 'right'
            ? nextSpread?.visual[0] ?? null
            : nextSpread?.visual[1] ?? null,
        underneathPage:
          side === 'right'
            ? nextSpread?.visual[1] ?? null
            : nextSpread?.visual[0] ?? null,
      };
    }

    if (currSpread?.kind === 'closed-back') {
      const backPage = currSpread.visual[0] ?? currSpread.visual[1];
      return {
        targetSpreadIndex,
        frontPage: backPage,
        backsidePage:
          side === 'left'
            ? nextSpread?.visual[1] ?? null
            : nextSpread?.visual[0] ?? null,
        underneathPage:
          side === 'left'
            ? nextSpread?.visual[0] ?? null
            : nextSpread?.visual[1] ?? null,
      };
    }

    if (side === 'right') {
      const nextRight =
        nextSpread?.kind === 'closed-back' ? null : nextSpread?.visual[1] ?? null;
      const nextLeft =
        nextSpread?.kind === 'closed-back'
          ? nextSpread.visual[0] ?? nextSpread.visual[1]
          : nextSpread?.visual[0] ?? null;
      return {
        targetSpreadIndex,
        frontPage: currSpread?.visual[1] ?? null,
        backsidePage: nextLeft,
        underneathPage: nextRight,
      };
    }

    const prevLeft =
      nextSpread?.kind === 'closed-front' ? null : nextSpread?.visual[0] ?? null;
    const prevRight =
      nextSpread?.kind === 'closed-front'
        ? nextSpread.visual[1] ?? nextSpread.visual[0]
        : nextSpread?.visual[1] ?? null;
    return {
      targetSpreadIndex,
      frontPage: currSpread?.visual[0] ?? null,
      backsidePage: prevRight,
      underneathPage: prevLeft,
    };
  }

  private toLocalPagePoint(canvasPt: Point, side: FlipSide): Point {
    const layout = this.currentLayout!;
    const ox =
      layout.mode === 'book' && side === 'right'
        ? layout.rightPageX
        : layout.leftPageX;
    return {
      x: canvasPt.x - ox,
      y: canvasPt.y - layout.pageY,
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.activeAnim || !this.currentLayout) return;

    const pt = this.getCanvasPoint(e);
    this.closeNotePopoverIfOutside(e.target);

    // Edit Mode pointer handling
    if (this.editMode && this.config.annotations.enabled) {
      const pageHit = this.hitTestPageSlot(pt);
      if (pageHit) {
        this.handleEditPointerDown(e, pageHit);
        return;
      }
    }

    // Clickable author / email copyright links
    if (!this.editMode) {
      const copyrightUrl = this.renderer.getCopyrightLinkAt(pt);
      if (copyrightUrl) {
        this.pendingCopyrightUrl = copyrightUrl;
        return;
      }
    }

    // In reading mode, clicking a sticky note pin opens the note popover
    if (this.config.annotations.enabled) {
      const pageHit = this.hitTestPageSlot(pt);
      if (pageHit) {
        const hitAnn = hitTestAnnotation(
          this.annotationStore.getForPage(pageHit.pageNumber),
          pageHit.nx,
          pageHit.ny,
        );
        if (hitAnn && hitAnn.type === 'note') {
          this.openNotePopover(hitAnn, pageHit.pageRect);
          return;
        }
      }
    }

    const hit = this.detectInteractionTarget(pt);

    if (
      this.zoom > 1.05 &&
      this.isStageOverflowing() &&
      (!hit || (!hit.inCornerZone && !hit.inEdgeZone))
    ) {
      this.hoverHint = null;
      this.activePan = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScrollLeft: this.stageWrapEl.scrollLeft,
        startScrollTop: this.stageWrapEl.scrollTop,
        moved: false,
      };
      this.canvasEl.style.cursor = 'grabbing';
      try {
        this.canvasEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors in synthetic environments
      }
      return;
    }

    if (!hit) return;

    const allowDrag =
      this.config.curl.enabled &&
      this.config.curl.dragToFlip &&
      (this.zoom <= 1.05 || hit.inCornerZone || hit.inEdgeZone);

    if (!allowDrag && !this.config.curl.clickToFlip) return;

    const flipPages = this.getFlipPages(hit.direction, hit.side);
    const localPt = this.toLocalPagePoint(pt, hit.side);

    this.hoverHint = null;
    this.activeDrag = {
      pointerId: e.pointerId,
      side: hit.side,
      corner: hit.corner,
      direction: hit.direction,
      targetSpreadIndex: flipPages.targetSpreadIndex,
      startX: pt.x,
      startY: pt.y,
      lastX: pt.x,
      lastTime: performance.now(),
      velocityX: 0,
      moved: false,
      pointerLocal: localPt,
      frontPage: flipPages.frontPage,
      backsidePage: flipPages.backsidePage,
      underneathPage: flipPages.underneathPage,
    };

    try {
      this.canvasEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors in synthetic environments
    }

    this.emitFlipStart(hit.direction, flipPages.targetSpreadIndex);
    this.scheduleRender();
  };

  private handleEditPointerDown(
    e: PointerEvent,
    hit: {
      pageNumber: number;
      pageRect: { x: number; y: number; w: number; h: number };
      nx: number;
      ny: number;
    },
  ): void {
    const pageAnns = this.annotationStore.getForPage(hit.pageNumber);

    if (this.activeTool === 'eraser') {
      const target = hitTestAnnotation(pageAnns, hit.nx, hit.ny);
      if (target) {
        this.annotationStore.remove(target.id);
        if (this.selectedAnnotationId === target.id) {
          this.selectedAnnotationId = null;
        }
        this.emitAnnotationsChange();
        this.updateEditBarStructure();
        this.scheduleRender();
      }
      return;
    }

    if (this.activeTool === 'select') {
      const target = hitTestAnnotation(pageAnns, hit.nx, hit.ny);
      this.selectedAnnotationId = target?.id ?? null;
      if (target && target.type === 'note') {
        this.openNotePopover(target, hit.pageRect);
      }
      if (target) {
        this.activeEditGesture = {
          pointerId: e.pointerId,
          tool: 'select',
          pageNumber: hit.pageNumber,
          pageRect: hit.pageRect,
          startNorm: { x: hit.nx, y: hit.ny },
          lastNorm: { x: hit.nx, y: hit.ny },
          points: [],
          movingAnnotationId: target.id,
        };
      }
      this.scheduleRender();
      return;
    }

    if (this.activeTool === 'note') {
      const existing = hitTestAnnotation(pageAnns, hit.nx, hit.ny);
      if (existing && existing.type === 'note') {
        this.selectedAnnotationId = existing.id;
        this.openNotePopover(existing, hit.pageRect);
        this.scheduleRender();
        return;
      }
      const created = this.annotationStore.add({
        page: hit.pageNumber,
        type: 'note',
        color: this.activeColor,
        x: hit.nx,
        y: hit.ny,
        text: '',
      });
      this.selectedAnnotationId = created.id;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
      this.openNotePopover(created, hit.pageRect);
      return;
    }

    if (this.activeTool === 'text') {
      const existing = hitTestAnnotation(pageAnns, hit.nx, hit.ny);
      if (existing && existing.type === 'text') {
        this.selectedAnnotationId = existing.id;
        this.openInlineTextEditor(existing, hit.pageRect);
        return;
      }
      this.openInlineTextEditor(null, hit.pageRect, hit.pageNumber, hit.nx, hit.ny);
      return;
    }

    // Drag tools: highlight, underline, draw, rectangle
    this.activeEditGesture = {
      pointerId: e.pointerId,
      tool: this.activeTool,
      pageNumber: hit.pageNumber,
      pageRect: hit.pageRect,
      startNorm: { x: hit.nx, y: hit.ny },
      lastNorm: { x: hit.nx, y: hit.ny },
      points: [{ x: hit.nx, y: hit.ny }],
    };

    try {
      this.canvasEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    this.updateDraftAnnotation();
    this.scheduleRender();
  }

  private handleDoubleClick = (e: MouseEvent): void => {
    if (!this.editMode || !this.config.annotations.enabled) return;
    const pt = this.getCanvasPoint(e);
    const hit = this.hitTestPageSlot(pt);
    if (!hit) return;
    const target = hitTestAnnotation(
      this.annotationStore.getForPage(hit.pageNumber),
      hit.nx,
      hit.ny,
    );
    if (!target) return;
    if (target.type === 'text') {
      this.openInlineTextEditor(target, hit.pageRect);
    } else if (target.type === 'note') {
      this.openNotePopover(target, hit.pageRect);
    }
  };

  private updateDraftAnnotation(): void {
    const g = this.activeEditGesture;
    if (!g) {
      this.draftAnnotation = null;
      return;
    }
    const minX = Math.min(g.startNorm.x, g.lastNorm.x);
    const minY = Math.min(g.startNorm.y, g.lastNorm.y);
    const w = Math.max(0.005, Math.abs(g.lastNorm.x - g.startNorm.x));
    const h = Math.max(0.012, Math.abs(g.lastNorm.y - g.startNorm.y));

    if (g.tool === 'draw') {
      this.draftAnnotation = {
        id: '__draft__',
        page: g.pageNumber,
        type: 'draw',
        color: this.activeColor,
        strokeWidth: this.config.annotations.strokeWidth,
        points: [...g.points],
        createdAt: 0,
        updatedAt: 0,
      };
    } else if (
      g.tool === 'highlight' ||
      g.tool === 'underline' ||
      g.tool === 'rectangle'
    ) {
      this.draftAnnotation = {
        id: '__draft__',
        page: g.pageNumber,
        type: g.tool,
        color: this.activeColor,
        opacity: this.config.annotations.highlightOpacity,
        strokeWidth: this.config.annotations.strokeWidth,
        rects: [{ x: minX, y: minY, w, h }],
        createdAt: 0,
        updatedAt: 0,
      };
    }
  }

  private openInlineTextEditor(
    existing: PdfAnnotation | null,
    pageRect: { x: number; y: number; w: number; h: number },
    pageNumber?: number,
    nx?: number,
    ny?: number,
  ): void {
    this.closeInlineTextEditor();

    const targetX = existing?.x ?? nx ?? 0.1;
    const targetY = existing?.y ?? ny ?? 0.1;
    const targetPage = existing?.page ?? pageNumber ?? this.currentPage;

    const canvasRect = this.canvasEl.getBoundingClientRect();
    const bodyRect = this.bodyEl.getBoundingClientRect();
    const left = canvasRect.left - bodyRect.left + pageRect.x + targetX * pageRect.w;
    const top = canvasRect.top - bodyRect.top + pageRect.y + targetY * pageRect.h;

    const textarea = document.createElement('textarea');
    textarea.className = 'upv-inline-editor';
    textarea.placeholder = 'Type text…';
    textarea.value = existing?.text ?? '';
    textarea.style.left = `${Math.max(8, left)}px`;
    textarea.style.top = `${Math.max(8, top)}px`;
    textarea.style.color = existing?.color ?? this.activeColor;

    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const val = textarea.value.trim();
      this.closeInlineTextEditor();
      if (existing) {
        if (val) {
          this.annotationStore.update(existing.id, { text: val });
        } else {
          this.annotationStore.remove(existing.id);
        }
      } else if (val) {
        const created = this.annotationStore.add({
          page: targetPage,
          type: 'text',
          color: this.activeColor,
          x: targetX,
          y: targetY,
          text: val,
          fontSize: 15,
        });
        this.selectedAnnotationId = created.id;
      }
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    };

    textarea.addEventListener('blur', commit);
    textarea.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        committed = true;
        this.closeInlineTextEditor();
      }
    });

    this.activeInlineEditor = textarea;
    this.bodyEl.appendChild(textarea);
    setTimeout(() => textarea.focus(), 0);
  }

  private closeInlineTextEditor(): void {
    if (this.activeInlineEditor) {
      this.activeInlineEditor.remove();
      this.activeInlineEditor = null;
    }
  }

  private openNotePopover(
    ann: PdfAnnotation,
    pageRect: { x: number; y: number; w: number; h: number },
  ): void {
    this.notePopoverEl.hidden = false;
    this.notePopoverEl.innerHTML = '';

    const canvasRect = this.canvasEl.getBoundingClientRect();
    const bodyRect = this.bodyEl.getBoundingClientRect();
    const rawLeft =
      canvasRect.left - bodyRect.left + pageRect.x + (ann.x ?? 0.5) * pageRect.w + 14;
    const rawTop =
      canvasRect.top - bodyRect.top + pageRect.y + (ann.y ?? 0.5) * pageRect.h - 10;

    this.notePopoverEl.style.left = `${Math.max(10, Math.min(bodyRect.width - 256, rawLeft))}px`;
    this.notePopoverEl.style.top = `${Math.max(10, Math.min(bodyRect.height - 150, rawTop))}px`;

    const textarea = document.createElement('textarea');
    textarea.className = 'upv-note-textarea';
    textarea.placeholder = 'Write a note…';
    textarea.value = ann.text ?? '';
    textarea.readOnly = !this.editMode && !this.config.annotations.enabled;

    const actions = document.createElement('div');
    actions.className = 'upv-note-actions';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'upv-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => {
      this.annotationStore.remove(ann.id);
      this.notePopoverEl.hidden = true;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'upv-btn';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => {
      this.annotationStore.update(ann.id, { text: textarea.value });
      this.notePopoverEl.hidden = true;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    });

    actions.append(delBtn, saveBtn);
    this.notePopoverEl.append(textarea, actions);
    setTimeout(() => textarea.focus(), 0);
  }

  private closeNotePopoverIfOutside(target: EventTarget | null): void {
    if (this.notePopoverEl.hidden) return;
    if (target instanceof Node && this.notePopoverEl.contains(target)) return;
    this.notePopoverEl.hidden = true;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.currentLayout) return;
    const pt = this.getCanvasPoint(e);

    if (
      this.activeEditGesture &&
      e.pointerId === this.activeEditGesture.pointerId
    ) {
      const g = this.activeEditGesture;
      const nx = clamp01((pt.x - g.pageRect.x) / g.pageRect.w);
      const ny = clamp01((pt.y - g.pageRect.y) / g.pageRect.h);

      if (g.tool === 'select' && g.movingAnnotationId) {
        const ann = this.annotationStore.getById(g.movingAnnotationId);
        if (ann) {
          const moved = moveAnnotation(ann, nx - g.lastNorm.x, ny - g.lastNorm.y);
          this.annotationStore.update(ann.id, moved, false);
        }
        g.lastNorm = { x: nx, y: ny };
        this.scheduleRender();
        return;
      }

      if (g.tool === 'draw') {
        if (Math.hypot(nx - g.lastNorm.x, ny - g.lastNorm.y) > 0.004) {
          g.points.push({ x: nx, y: ny });
          g.lastNorm = { x: nx, y: ny };
          this.updateDraftAnnotation();
          this.scheduleRender();
        }
        return;
      }

      g.lastNorm = { x: nx, y: ny };
      this.updateDraftAnnotation();
      this.scheduleRender();
      return;
    }

    if (this.activePan && e.pointerId === this.activePan.pointerId) {
      const dx = e.clientX - this.activePan.startClientX;
      const dy = e.clientY - this.activePan.startClientY;
      if (Math.hypot(dx, dy) > 3) {
        this.activePan.moved = true;
      }
      this.stageWrapEl.scrollLeft = Math.max(0, this.activePan.startScrollLeft - dx);
      this.stageWrapEl.scrollTop = Math.max(0, this.activePan.startScrollTop - dy);
      this.canvasEl.style.cursor = 'grabbing';
      return;
    }

    if (this.activeDrag && e.pointerId === this.activeDrag.pointerId) {
      const now = performance.now();
      const dt = Math.max(1, now - this.activeDrag.lastTime);
      this.activeDrag.velocityX = (pt.x - this.activeDrag.lastX) / dt;
      this.activeDrag.lastX = pt.x;
      this.activeDrag.lastTime = now;

      if (Math.hypot(pt.x - this.activeDrag.startX, pt.y - this.activeDrag.startY) > 5) {
        this.activeDrag.moved = true;
      }

      if (this.config.curl.enabled && this.config.curl.dragToFlip) {
        this.activeDrag.pointerLocal = this.toLocalPagePoint(pt, this.activeDrag.side);
        this.canvasEl.style.cursor = 'grabbing';
        this.scheduleRender();
      }
      return;
    }

    if (this.activeAnim) return;

    if (this.editMode && this.config.annotations.enabled) {
      const pageHit = this.hitTestPageSlot(pt);
      this.canvasEl.style.cursor = pageHit
        ? this.activeTool === 'select'
          ? 'default'
          : 'crosshair'
        : 'default';
      return;
    }

    if (this.renderer.getCopyrightLinkAt(pt)) {
      if (this.hoverHint) {
        this.hoverHint = null;
        this.scheduleRender();
      }
      this.canvasEl.style.cursor = 'pointer';
      return;
    }

    const hit = this.detectInteractionTarget(pt);
    if (!hit) {
      if (this.hoverHint) {
        this.hoverHint = null;
        this.scheduleRender();
      }
      this.canvasEl.style.cursor = 'default';
      return;
    }

    if (this.zoom > 1.05 && this.isStageOverflowing() && !hit.inCornerZone && !hit.inEdgeZone) {
      this.canvasEl.style.cursor = 'grab';
    } else {
      this.canvasEl.style.cursor =
        hit.inCornerZone || hit.inEdgeZone || this.config.curl.clickToFlip
          ? 'pointer'
          : 'default';
    }

    if (
      this.config.curl.enabled &&
      this.config.curl.cornerHint &&
      hit.inCornerZone
    ) {
      const layout = this.currentLayout;
      const hintOffset = this.config.curl.cornerHintSize;
      const isRight = hit.side === 'right';
      const isBottom = hit.corner === 'bottom-right' || hit.corner === 'bottom-left';
      const hintPt: Point = {
        x: isRight ? layout.pageWidth - hintOffset : hintOffset,
        y: isBottom ? layout.pageHeight - hintOffset * 0.45 : hintOffset * 0.45,
      };
      const flipPages = this.getFlipPages(hit.direction, hit.side);
      this.hoverHint = {
        side: hit.side,
        corner: hit.corner,
        pointer: hintPt,
        frontPage: flipPages.frontPage,
        backsidePage: flipPages.backsidePage,
        underneathPage: flipPages.underneathPage,
        spineBound: this.resolvedMode === 'book',
      };
      this.scheduleRender();
    } else if (this.hoverHint) {
      this.hoverHint = null;
      this.scheduleRender();
    }
  };

  private handlePointerUp = async (e: PointerEvent): Promise<void> => {
    if (this.pendingCopyrightUrl) {
      const targetUrl = this.pendingCopyrightUrl;
      this.pendingCopyrightUrl = null;
      const pt = this.getCanvasPoint(e);
      if (this.renderer.getCopyrightLinkAt(pt) === targetUrl) {
        if (targetUrl.startsWith('mailto:')) {
          const a = document.createElement('a');
          a.href = targetUrl;
          a.click();
        } else {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        }
      }
      return;
    }

    if (
      this.activeEditGesture &&
      e.pointerId === this.activeEditGesture.pointerId
    ) {
      const g = this.activeEditGesture;
      this.activeEditGesture = null;
      this.draftAnnotation = null;
      try {
        this.canvasEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }

      if (g.tool === 'select' && g.movingAnnotationId) {
        this.emitAnnotationsChange();
        this.scheduleRender();
        return;
      }

      if (g.tool === 'draw' && g.points.length >= 2) {
        const created = this.annotationStore.add({
          page: g.pageNumber,
          type: 'draw',
          color: this.activeColor,
          strokeWidth: this.config.annotations.strokeWidth,
          points: g.points,
        });
        this.selectedAnnotationId = created.id;
        this.emitAnnotationsChange();
        this.updateEditBarStructure();
        this.scheduleRender();
        return;
      }

      if (
        g.tool === 'highlight' ||
        g.tool === 'underline' ||
        g.tool === 'rectangle'
      ) {
        const dragRect: NormalizedRect = {
          x: Math.min(g.startNorm.x, g.lastNorm.x),
          y: Math.min(g.startNorm.y, g.lastNorm.y),
          w: Math.max(0.01, Math.abs(g.lastNorm.x - g.startNorm.x)),
          h: Math.max(0.014, Math.abs(g.lastNorm.y - g.startNorm.y)),
        };

        let rects: NormalizedRect[] = [dragRect];
        if (g.tool === 'highlight' || g.tool === 'underline') {
          const textRects = await this.engine.getTextRects(g.pageNumber);
          rects = snapSelectionToTextRects(dragRect, textRects);
        }

        const created = this.annotationStore.add({
          page: g.pageNumber,
          type: g.tool,
          color: this.activeColor,
          opacity: this.config.annotations.highlightOpacity,
          strokeWidth: this.config.annotations.strokeWidth,
          rects,
        });
        this.selectedAnnotationId = created.id;
        this.emitAnnotationsChange();
        this.updateEditBarStructure();
        this.scheduleRender();
      }
      return;
    }

    if (this.activePan && e.pointerId === this.activePan.pointerId) {
      this.activePan = null;
      this.canvasEl.style.cursor =
        this.zoom > 1.05 && this.isStageOverflowing() ? 'grab' : 'default';
      try {
        this.canvasEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      return;
    }

    if (!this.activeDrag || e.pointerId !== this.activeDrag.pointerId) return;
    const drag = this.activeDrag;
    this.activeDrag = null;
    this.canvasEl.style.cursor = 'default';

    try {
      this.canvasEl.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const layout = this.currentLayout;
    if (!layout) return;

    if (!drag.moved) {
      if (this.config.curl.clickToFlip) {
        this.animateFlip(drag.direction, drag.targetSpreadIndex, drag.corner);
      } else {
        this.scheduleRender();
      }
      return;
    }

    const w = layout.pageWidth;
    const h = layout.pageHeight;
    const draggedRatio =
      drag.side === 'right'
        ? (w - drag.pointerLocal.x) / (2 * w)
        : drag.pointerLocal.x / (2 * w);

    const fastFlick =
      drag.side === 'right' ? drag.velocityX < -0.45 : drag.velocityX > 0.45;
    const shouldCommit = draggedRatio >= this.config.curl.snapThreshold || fastFlick;

    const isRight = drag.side === 'right';
    const isBottom = drag.corner === 'bottom-right' || drag.corner === 'bottom-left';
    const endPoint: Point = shouldCommit
      ? { x: isRight ? -w : 2 * w, y: isBottom ? h : 0 }
      : { x: isRight ? w : 0, y: isBottom ? h : 0 };

    this.startPointAnimation({
      direction: drag.direction,
      targetSpreadIndex: drag.targetSpreadIndex,
      side: drag.side,
      corner: drag.corner,
      startPoint: drag.pointerLocal,
      endPoint,
      commitOnEnd: shouldCommit,
      frontPage: drag.frontPage,
      backsidePage: drag.backsidePage,
      underneathPage: drag.underneathPage,
      duration: Math.max(180, this.config.curl.duration * (shouldCommit ? 0.65 : 0.45)),
    });
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (
      this.activeEditGesture &&
      e.pointerId === this.activeEditGesture.pointerId
    ) {
      this.activeEditGesture = null;
      this.draftAnnotation = null;
      this.scheduleRender();
      return;
    }
    if (this.activePan && e.pointerId === this.activePan.pointerId) {
      this.activePan = null;
      this.canvasEl.style.cursor =
        this.zoom > 1.05 && this.isStageOverflowing() ? 'grab' : 'default';
      try {
        this.canvasEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      return;
    }

    if (!this.activeDrag || e.pointerId !== this.activeDrag.pointerId) return;
    this.activeDrag = null;
    this.canvasEl.style.cursor = 'default';
    this.scheduleRender();
  };

  private handlePointerLeave = (): void => {
    if (this.hoverHint && !this.activeDrag) {
      this.hoverHint = null;
      this.scheduleRender();
    }
  };

  private isStageOverflowing(): boolean {
    if (!this.stageWrapEl) return false;
    return (
      this.stageWrapEl.scrollWidth > this.stageWrapEl.clientWidth + 2 ||
      this.stageWrapEl.scrollHeight > this.stageWrapEl.clientHeight + 2
    );
  }

  private handleWheel = (e: WheelEvent): void => {
    if (!this.config.zoom.enabled || !this.config.zoom.wheelZoom) return;
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (Math.abs(e.deltaY) < 35) {
      const next = this.zoom * Math.exp(-e.deltaY * 0.01);
      this.setZoom(next);
    } else if (e.deltaY < 0) {
      this.zoomIn();
    } else if (e.deltaY > 0) {
      this.zoomOut();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (
      this.config.controls.keyboardNavigation &&
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === 'f' &&
      !this.config.pdfOnly
    ) {
      e.preventDefault();
      this.toggleSearch(true);
      return;
    }

    if (!this.config.controls.keyboardNavigation) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    if (this.editMode && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        this.redoAnnotation();
      } else {
        this.undoAnnotation();
      }
      return;
    }

    if (
      this.editMode &&
      this.selectedAnnotationId &&
      (e.key === 'Delete' || e.key === 'Backspace')
    ) {
      e.preventDefault();
      this.deleteAnnotation(this.selectedAnnotationId);
      return;
    }

    switch (e.key) {
      case 'ArrowRight':
      case 'PageDown':
        e.preventDefault();
        void (this.config.rtl ? this.prevPage() : this.nextPage());
        break;
      case 'ArrowLeft':
      case 'PageUp':
        e.preventDefault();
        void (this.config.rtl ? this.nextPage() : this.prevPage());
        break;
      case 'Home':
        e.preventDefault();
        void this.goToCover('front');
        break;
      case 'End':
        e.preventDefault();
        void this.goToCover('back');
        break;
      case '+':
      case '=':
        if (this.config.zoom.enabled) {
          e.preventDefault();
          this.zoomIn();
        }
        break;
      case '-':
        if (this.config.zoom.enabled) {
          e.preventDefault();
          this.zoomOut();
        }
        break;
      case '0':
        if (this.config.zoom.enabled) {
          e.preventDefault();
          this.setZoom(1);
        }
        break;
      case 'f':
      case 'F':
        if (this.config.controls.showFullscreen && !this.config.pdfOnly) {
          e.preventDefault();
          void this.toggleFullscreen();
        }
        break;
    }
  };

  private handleFullscreenChange = (): void => {
    if (!this.fullscreenBtnEl) return;
    const isFs = document.fullscreenElement === this.rootEl;
    this.fullscreenBtnEl.innerHTML = isFs ? ICONS.exitFullscreen : ICONS.fullscreen;
    const label = isFs
      ? this.config.labels.exitFullscreen
      : this.config.labels.fullscreen;
    this.fullscreenBtnEl.title = label;
    this.fullscreenBtnEl.setAttribute('aria-label', label);
  };

  private canStep(direction: 'next' | 'prev'): boolean {
    if (this.spreads.length === 0) return false;
    return direction === 'next'
      ? this.currentSpreadIndex < this.spreads.length - 1
      : this.currentSpreadIndex > 0;
  }

  private emitFlipStart(direction: 'next' | 'prev', targetSpreadIndex: number): void {
    const targetSpread = this.spreads[targetSpreadIndex];
    if (!targetSpread) return;
    const payload = {
      fromPage: this.currentPage,
      toPage: getPrimaryPageOfSpread(targetSpread, this.totalPages),
      direction,
    };
    this.emit('flipStart', payload);
    this.config.onFlipStart?.(payload);
  }

  private toNumericSpread(spread: SpreadInfo): [number | null, number | null] {
    return [
      typeof spread.logical[0] === 'number' ? spread.logical[0] : null,
      typeof spread.logical[1] === 'number' ? spread.logical[1] : null,
    ];
  }

  private emitFlipEnd(): void {
    const spread = this.spreads[this.currentSpreadIndex];
    if (!spread) return;
    const payload = {
      page: this.currentPage,
      spread: this.toNumericSpread(spread),
    };
    this.emit('flipEnd', payload);
    this.config.onFlipEnd?.(payload);
  }

  private emitAnnotationsChange(): void {
    const payload = { annotations: this.annotationStore.getAll() };
    this.emit('annotationsChange', payload);
    this.config.onAnnotationsChange?.(payload);
  }

  private startPointAnimation(opts: {
    direction: 'next' | 'prev';
    targetSpreadIndex: number;
    side: FlipSide;
    corner: CornerAnchor;
    startPoint: Point;
    endPoint: Point;
    commitOnEnd: boolean;
    frontPage: PageSlot;
    backsidePage: PageSlot;
    underneathPage: PageSlot;
    duration: number;
  }): void {
    if (this.searchDebounceTimer !== null) {
      window.clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    if (this.activeAnim) {
      cancelAnimationFrame(this.activeAnim.rafId);
      this.activeAnim = null;
    }

    const startTime = performance.now();
    const anim: ActiveAnimation = {
      rafId: 0,
      direction: opts.direction,
      targetSpreadIndex: opts.targetSpreadIndex,
      side: opts.side,
      corner: opts.corner,
      startPoint: opts.startPoint,
      endPoint: opts.endPoint,
      commitOnEnd: opts.commitOnEnd,
      frontPage: opts.frontPage,
      backsidePage: opts.backsidePage,
      underneathPage: opts.underneathPage,
    };
    this.activeAnim = anim;

    const tick = (now: number) => {
      if (this.destroyed || this.activeAnim !== anim) return;
      const rawT = Math.min(1, (now - startTime) / Math.max(1, opts.duration));
      const eased = easeOutCubic(rawT);

      const currentPt: Point = {
        x: opts.startPoint.x + (opts.endPoint.x - opts.startPoint.x) * eased,
        y: opts.startPoint.y + (opts.endPoint.y - opts.startPoint.y) * eased,
      };

      this.renderFrame({
        side: anim.side,
        corner: anim.corner,
        pointer: currentPt,
        frontPage: anim.frontPage,
        backsidePage: anim.backsidePage,
        underneathPage: anim.underneathPage,
        spineBound: this.resolvedMode === 'book',
      });

      if (rawT < 1) {
        anim.rafId = requestAnimationFrame(tick);
      } else {
        this.activeAnim = null;
        if (anim.commitOnEnd) {
          this.commitSpreadChange(anim.targetSpreadIndex);
        }
        this.emitFlipEnd();
        this.scheduleRender();
      }
    };

    anim.rafId = requestAnimationFrame(tick);
  }

  private animateFlip(
    direction: 'next' | 'prev',
    targetSpreadIndex: number,
    corner?: CornerAnchor,
  ): void {
    if (!this.canStep(direction)) return;

    const currSpread = this.spreads[this.currentSpreadIndex];
    let side: FlipSide;
    if (this.resolvedMode === 'single') {
      side = direction === 'next' ? 'right' : 'left';
    } else if (currSpread?.kind === 'closed-front') {
      side = this.config.rtl ? 'left' : 'right';
    } else if (currSpread?.kind === 'closed-back') {
      side = this.config.rtl ? 'right' : 'left';
    } else {
      side = this.config.rtl
        ? direction === 'next'
          ? 'left'
          : 'right'
        : direction === 'next'
          ? 'right'
          : 'left';
    }

    const resolvedCorner: CornerAnchor =
      corner ?? (side === 'right' ? 'bottom-right' : 'bottom-left');

    const flipPages = this.getFlipPages(direction, side);
    this.emitFlipStart(direction, targetSpreadIndex);

    if (!this.config.curl.enabled || !this.currentLayout) {
      this.commitSpreadChange(targetSpreadIndex);
      this.emitFlipEnd();
      this.scheduleRender();
      return;
    }

    if (this.searchDebounceTimer !== null) {
      window.clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    if (this.activeAnim) {
      cancelAnimationFrame(this.activeAnim.rafId);
      this.activeAnim = null;
    }

    const { pageWidth: w, pageHeight: h } = this.currentLayout;
    const startTime = performance.now();
    const duration = this.config.curl.duration;

    const anim: ActiveAnimation = {
      rafId: 0,
      direction,
      targetSpreadIndex,
      side,
      corner: resolvedCorner,
      startPoint: getAnimatedCurlPointer(w, h, resolvedCorner, 0),
      endPoint: getAnimatedCurlPointer(w, h, resolvedCorner, 1),
      commitOnEnd: true,
      frontPage: flipPages.frontPage,
      backsidePage: flipPages.backsidePage,
      underneathPage: flipPages.underneathPage,
    };
    this.activeAnim = anim;

    const tick = (now: number) => {
      if (this.destroyed || this.activeAnim !== anim) return;
      const rawT = Math.min(1, (now - startTime) / duration);
      const eased = easeInOutCubic(rawT);
      const pt = getAnimatedCurlPointer(w, h, resolvedCorner, eased);

      this.renderFrame({
        side: anim.side,
        corner: anim.corner,
        pointer: pt,
        frontPage: anim.frontPage,
        backsidePage: anim.backsidePage,
        underneathPage: anim.underneathPage,
        spineBound: this.resolvedMode === 'book',
      });

      if (rawT < 1) {
        anim.rafId = requestAnimationFrame(tick);
      } else {
        this.activeAnim = null;
        this.commitSpreadChange(targetSpreadIndex);
        this.emitFlipEnd();
        this.scheduleRender();
      }
    };

    anim.rafId = requestAnimationFrame(tick);
  }

  private commitSpreadChange(nextIndex: number): void {
    const clamped = Math.max(0, Math.min(this.spreads.length - 1, nextIndex));
    this.currentSpreadIndex = clamped;
    this.closeInlineTextEditor();
    this.notePopoverEl.hidden = true;

    const spread = this.spreads[clamped];
    if (spread) {
      this.currentPage = getPrimaryPageOfSpread(spread, this.totalPages);
      this.persistReadingPosition(spread);
      const payload = {
        page: this.currentPage,
        totalPages: this.totalPages,
        spread: this.toNumericSpread(spread),
        mode: this.resolvedMode,
      };
      this.emit('pageChange', payload);
      this.config.onPageChange?.(payload);
    }
    this.syncToolbarState();
    void this.ensureVisiblePagesRendered();
  }

  private persistReadingPosition(spread: SpreadInfo, syncHash = true): void {
    if (this.config.rememberPage === false) return;
    const pos = {
      page: this.currentPage,
      spreadKind: spread.kind,
    };
    savePagePosition(this.currentSourceKey, pos);
    if (syncHash && this.config.rememberPage === 'hash') {
      syncHashPagePosition(pos);
    }
  }

  private syncToolbarState(): void {
    if (this.pageInputEl) {
      this.pageInputEl.value = String(this.currentPage);
      this.pageInputEl.max = String(Math.max(1, this.totalPages));
    }
    if (this.totalLabelEl) {
      this.totalLabelEl.textContent = `${this.config.labels.ofLabel} ${this.totalPages}`;
    }
    if (this.zoomTriggerEl) {
      const pct = Math.round(this.zoom * 100);
      this.zoomTriggerEl.innerHTML = `<span>${pct}%</span><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
    }
    if (this.zoomMenuEl) {
      this.zoomMenuEl.querySelectorAll<HTMLButtonElement>('.upv-zoom-item').forEach((item) => {
        const val = parseFloat(item.dataset.zoom || '');
        const active = !Number.isNaN(val) && Math.abs(val - this.zoom) < 0.015;
        item.dataset.active = String(active);
        item.setAttribute('aria-checked', String(active));
      });
    }
    if (this.modeBtnEl) {
      this.modeBtnEl.innerHTML =
        this.resolvedMode === 'book' ? ICONS.singlePage : ICONS.bookOpen;
      const title =
        this.resolvedMode === 'book'
          ? this.config.labels.singleMode
          : this.config.labels.bookMode;
      this.modeBtnEl.title = title;
      this.modeBtnEl.setAttribute('aria-label', title);
    }
    if (this.thumbsBtnEl) {
      this.thumbsBtnEl.setAttribute('aria-pressed', String(this.thumbnailsOpen));
    }
    if (this.editBtnEl) {
      this.editBtnEl.setAttribute('aria-pressed', String(this.editMode));
    }
    if (this.searchBtnEl) {
      this.searchBtnEl.setAttribute('aria-pressed', String(this.searchOpen));
    }

    const canPrev = this.canStep('prev');
    const canNext = this.canStep('next');

    const visualLeftEnabled = this.config.rtl ? canNext : canPrev;
    const visualRightEnabled = this.config.rtl ? canPrev : canNext;

    this.prevArrowBtn.disabled = !visualLeftEnabled;
    this.nextArrowBtn.disabled = !visualRightEnabled;
    if (this.prevBtnEl) this.prevBtnEl.disabled = !canPrev;
    if (this.nextBtnEl) this.nextBtnEl.disabled = !canNext;

    const activeSpread = this.spreads[this.currentSpreadIndex];
    const activeSet = new Set<number>(
      activeSpread
        ? activeSpread.logical.filter((n): n is number => typeof n === 'number')
        : [this.currentPage],
    );
    const items = this.thumbsEl.querySelectorAll<HTMLButtonElement>('.upv-thumb-item');
    items.forEach((item) => {
      const p = Number(item.dataset.page);
      item.dataset.active = String(activeSet.has(p));
    });
  }

  private updateResolvedMode(silent: boolean): void {
    const width = this.stageWrapEl.clientWidth || this.host.clientWidth || 1024;
    const nextMode: ResolvedViewMode =
      this.config.mode === 'auto'
        ? width < this.config.breakpoint
          ? 'single'
          : 'book'
        : this.config.mode;

    if (nextMode !== this.resolvedMode || this.spreads.length === 0) {
      const changed = nextMode !== this.resolvedMode;
      this.resolvedMode = nextMode;
      this.rebuildSpreads();
      this.syncToolbarState();
      if (changed && !silent) {
        const payload = { mode: this.resolvedMode };
        this.emit('modeChange', payload);
        this.config.onModeChange?.(payload);
      }
    }
  }

  private rebuildSpreads(
    preserveInitialCover = false,
    preferredKind?: SpreadKind,
  ): void {
    const prevSlot = this.spreads[this.currentSpreadIndex]?.logical[1];
    this.spreads = buildSpreads(
      this.totalPages,
      this.resolvedMode,
      this.config.showCover,
      this.config.rtl,
      this.config.book.closeAtEnds,
      this.config.book.closedBackCover,
      this.config.book.coverMode,
    );
    if (preferredKind === 'closed-back' && this.spreads.length > 0) {
      this.currentSpreadIndex = this.spreads.length - 1;
    } else if (preferredKind === 'closed-front') {
      this.currentSpreadIndex = 0;
    } else if (preferredKind === 'open') {
      const openIdx = this.spreads.findIndex(
        (s) =>
          s.kind !== 'closed-front' &&
          s.kind !== 'closed-back' &&
          (s.logical[0] === this.currentPage || s.logical[1] === this.currentPage),
      );
      this.currentSpreadIndex =
        openIdx >= 0 ? openIdx : findSpreadIndexForPage(this.spreads, this.currentPage);
    } else if (
      preserveInitialCover &&
      this.currentPage === 1 &&
      this.config.showCover &&
      (this.config.book.coverMode === 'generated' ||
        this.config.book.coverMode === 'image')
    ) {
      this.currentSpreadIndex = 0;
    } else if (prevSlot === 'front-cover' && this.currentPage === 1) {
      this.currentSpreadIndex = 0;
    } else if (
      this.spreads[this.spreads.length - 1]?.logical[0] === 'back-cover' &&
      this.currentSpreadIndex >= this.spreads.length - 1
    ) {
      this.currentSpreadIndex = this.spreads.length - 1;
    } else {
      this.currentSpreadIndex = findSpreadIndexForPage(this.spreads, this.currentPage);
    }
    const spread = this.spreads[this.currentSpreadIndex];
    if (spread) {
      this.currentPage = getPrimaryPageOfSpread(spread, this.totalPages);
    }
  }

  private scheduleRender(): void {
    if (this.renderScheduled || this.destroyed) return;
    this.renderScheduled = true;
    requestAnimationFrame(() => {
      this.renderScheduled = false;
      if (!this.destroyed && !this.activeAnim) {
        const flipState: FlipRenderState | null = this.activeDrag
          ? {
              side: this.activeDrag.side,
              corner: this.activeDrag.corner,
              pointer: this.activeDrag.pointerLocal,
              frontPage: this.activeDrag.frontPage,
              backsidePage: this.activeDrag.backsidePage,
              underneathPage: this.activeDrag.underneathPage,
              spineBound:
                this.resolvedMode === 'book' &&
                this.spreads[this.currentSpreadIndex]?.kind === 'open',
            }
          : null;
        this.renderFrame(flipState);
      }
    });
  }

  private renderFrame(flipState: FlipRenderState | null): void {
    const pad = this.config.pdfOnly ? 0 : (this.config.stagePadding ?? 10) * 2;
    const availW = Math.max(240, (this.stageWrapEl.clientWidth || 800) - pad);
    const availH = Math.max(220, (this.stageWrapEl.clientHeight || 560) - pad);

    const spreadObj = this.spreads[this.currentSpreadIndex];
    const targetIdx =
      this.activeDrag?.targetSpreadIndex ?? this.activeAnim?.targetSpreadIndex;
    const targetSpread = targetIdx !== undefined ? this.spreads[targetIdx] : undefined;
    const currKind =
      spreadObj?.kind ?? (this.resolvedMode === 'single' ? 'single' : 'open');
    let spreadKind = currKind;
    let coverShiftRatio: number | undefined;

    if (this.resolvedMode === 'book') {
      const startRatio =
        currKind === 'closed-front' ? -1 : currKind === 'closed-back' ? 1 : 0;

      if (flipState && targetSpread) {
        const endRatio =
          targetSpread.kind === 'closed-front'
            ? -1
            : targetSpread.kind === 'closed-back'
              ? 1
              : 0;
        const refW =
          this.currentLayout?.pageWidth ??
          Math.max(160, Math.min(availW / 2, availH * this.defaultAspectRatio) * this.zoom);
        const refH =
          this.currentLayout?.pageHeight ??
          refW / Math.max(0.35, this.defaultAspectRatio);
        const geom = computeCurlGeometry(
          refW,
          refH,
          flipState.corner,
          flipState.pointer,
          flipState.spineBound,
        );
        const p = geom.active ? geom.progress : 0;
        coverShiftRatio = startRatio + (endRatio - startRatio) * p;
        if (currKind === 'open' || targetSpread.kind === 'open') {
          spreadKind = 'open';
        }
      } else {
        coverShiftRatio = startRatio;
      }
    }

    const layout = computeBookLayout(
      availW,
      availH,
      this.defaultAspectRatio,
      this.resolvedMode,
      this.zoom,
      this.config,
      spreadKind,
      coverShiftRatio,
    );
    this.currentLayout = layout;

    const spread: SpreadPagesSnapshot = spreadObj
      ? { leftPage: spreadObj.visual[0], rightPage: spreadObj.visual[1] }
      : { leftPage: null, rightPage: null };

    const rawDpr = Math.min(
      this.config.rendering.maxDpr,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    );
    const maxCanvasDim = 8192;
    const maxCanvasPixels = 16_000_000;
    const dimDpr =
      maxCanvasDim / Math.max(1, layout.canvasCssWidth, layout.canvasCssHeight);
    const areaDpr = Math.sqrt(
      maxCanvasPixels / Math.max(1, layout.canvasCssWidth * layout.canvasCssHeight),
    );
    const dpr = Math.max(0.75, Math.min(rawDpr, dimDpr, areaDpr));

    const isPageDark = this.isPageDarkMode();

    this.renderer.render({
      layout,
      dpr,
      config: this.config,
      isPageDark,
      totalPages: this.totalPages,
      spread,
      flipState,
      hintState: flipState ? null : this.hoverHint,
      lookupCanvas: (pageSlot, w, h) => {
        if (pageSlot === null) return null;
        if (pageSlot === 'front-cover' || pageSlot === 'back-cover') {
          return this.coverCache.getCoverCanvas({
            side: pageSlot,
            width: w,
            height: h,
            dpr,
            config: this.config,
            meta: {
              pdfTitle: this.pdfTitle,
              pdfAuthor: this.pdfAuthor,
              totalPages: this.totalPages,
            },
            onImageLoaded: () => this.scheduleRender(),
          });
        }
        const { pixelW, pixelH } = this.engine.computePixelDimensions(w, h, rawDpr);
        return this.engine.getCachedPage(pageSlot, pixelW, pixelH);
      },
      lookupAnnotations: (pageSlot) => {
        if (typeof pageSlot !== 'number') return [];
        const list = this.annotationStore.getForPage(pageSlot);
        if (this.draftAnnotation && this.draftAnnotation.page === pageSlot) {
          return [...list, this.draftAnnotation];
        }
        return list;
      },
      lookupSearchHighlights: (pageSlot) => {
        if (typeof pageSlot !== 'number' || this.searchMatches.length === 0) {
          return [];
        }
        return this.searchMatches
          .filter((m) => m.page === pageSlot)
          .map((m) => ({
            rects: m.rects,
            isActive: m.matchIndex === this.activeSearchIndex,
          }));
      },
      lookupCoverHits: (side, w, h) => {
        return this.coverCache.getCoverEntry({
          side,
          width: w,
          height: h,
          dpr,
          config: this.config,
          meta: {
            pdfTitle: this.pdfTitle,
            pdfAuthor: this.pdfAuthor,
            totalPages: this.totalPages,
          },
          onImageLoaded: () => this.scheduleRender(),
        }).hitRegions;
      },
      selectedAnnotationId: this.editMode ? this.selectedAnnotationId : null,
    });
  }

  private async ensureVisiblePagesRendered(): Promise<void> {
    if (this.totalPages === 0 || this.destroyed) return;
    if (!this.currentLayout) {
      this.renderFrame(null);
    }
    const layout = this.currentLayout;
    if (!layout) return;

    const dpr = Math.min(
      this.config.rendering.maxDpr,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    );

    const priorityPages = new Set<number>();
    const curr = this.spreads[this.currentSpreadIndex];
    if (curr) {
      if (typeof curr.logical[0] === 'number') priorityPages.add(curr.logical[0]);
      if (typeof curr.logical[1] === 'number') priorityPages.add(curr.logical[1]);
    }

    const prev = this.spreads[this.currentSpreadIndex - 1];
    const next = this.spreads[this.currentSpreadIndex + 1];
    for (const sp of [next, prev]) {
      if (typeof sp?.logical[0] === 'number') priorityPages.add(sp.logical[0]);
      if (typeof sp?.logical[1] === 'number') priorityPages.add(sp.logical[1]);
    }

    await Promise.all(
      Array.from(priorityPages).map((p) =>
        this.engine
          .renderPage(p, layout.pageWidth, layout.pageHeight, dpr)
          .catch(() => null),
      ),
    );
    if (!this.destroyed) {
      this.scheduleRender();
    }

    const preloadRange = this.config.rendering.preloadPages;
    if (preloadRange > 0 && !this.destroyed) {
      const extraPages: number[] = [];
      for (let offset = 1; offset <= preloadRange; offset++) {
        const after = this.currentPage + offset;
        const before = this.currentPage - offset;
        if (after <= this.totalPages && !priorityPages.has(after)) {
          extraPages.push(after);
        }
        if (before >= 1 && !priorityPages.has(before)) {
          extraPages.push(before);
        }
      }
      for (const p of extraPages) {
        if (this.destroyed) break;
        await this.engine
          .renderPage(p, layout.pageWidth, layout.pageHeight, dpr)
          .catch(() => null);
      }
    }
  }

  private showLoading(): void {
    this.overlayEl.hidden = false;
    this.overlayEl.innerHTML = `
      <div class="upv-spinner" role="status" aria-label="${this.escapeHtml(this.config.labels.loading)}"></div>
      <div>${this.escapeHtml(this.config.labels.loading)}</div>
    `;
  }

  private showError(err: Error): void {
    this.overlayEl.hidden = false;
    this.overlayEl.innerHTML = `
      <div class="upv-error-box">
        <h3 class="upv-error-title">${this.escapeHtml(this.config.labels.errorTitle)}</h3>
        <p class="upv-error-msg">${this.escapeHtml(err.message)}</p>
      </div>
    `;
  }

  private hideOverlay(): void {
    this.overlayEl.hidden = true;
    this.overlayEl.innerHTML = '';
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private async populateThumbnails(): Promise<void> {
    if (this.thumbnailsRendered || this.totalPages === 0 || this.destroyed) return;
    this.thumbnailsRendered = true;
    this.thumbsEl.innerHTML = '';
    const darkFilter = this.isPageDarkMode()
      ? buildPageDarkFilter(this.config)
      : undefined;

    for (let p = 1; p <= this.totalPages; p++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'upv-thumb-item';
      btn.dataset.page = String(p);

      const canvas = document.createElement('canvas');
      canvas.className = 'upv-thumb-canvas';

      const label = document.createElement('span');
      label.className = 'upv-thumb-label';
      label.textContent = String(p);

      btn.append(canvas, label);
      btn.addEventListener('click', () => void this.goToPage(p));
      this.thumbsEl.appendChild(btn);

      void this.engine.renderThumbnail(p, canvas, 136, darkFilter).catch(() => null);
    }

    this.syncToolbarState();
  }

  // ==================== Public Imperative API ====================

  public async load(source: PdfSource): Promise<void> {
    if (this.destroyed) return;
    this.config.source = source;
    this.thumbnailsRendered = false;
    this.thumbsEl.innerHTML = '';
    this.searchMatches = [];
    this.activeSearchIndex = -1;
    this.syncSearchCountUi();
    this.showLoading();

    try {
      const result = await this.engine.load(
        source,
        this.config.workerSrc,
        (progress) => {
          this.emit('progress', progress);
          this.config.onProgress?.(progress);
        },
      );
      if (this.destroyed) return;

      this.totalPages = result.totalPages;
      this.pdfTitle = result.title;
      this.pdfAuthor = result.author;
      this.defaultAspectRatio = result.defaultAspectRatio;
      this.currentSourceKey = getSourcePersistenceKey(
        source,
        typeof window !== 'undefined' ? window.location.href : undefined,
      );

      let targetPage = this.config.initialPage;
      let preferredKind: SpreadKind | undefined;
      if (this.config.rememberPage !== false) {
        const urlTarget =
          typeof window !== 'undefined' ? parseUrlPageTarget(window.location.href) : null;
        const savedTarget = urlTarget ?? loadSavedPagePosition(this.currentSourceKey);
        if (savedTarget) {
          targetPage = savedTarget.page;
          preferredKind = savedTarget.spreadKind;
        }
      }

      this.currentPage = Math.max(
        1,
        Math.min(Math.max(1, this.totalPages), targetPage),
      );
      this.rebuildSpreads(true, preferredKind);
      this.hideOverlay();
      this.syncToolbarState();
      this.renderFrame(null);
      await this.ensureVisiblePagesRendered();

      if (this.thumbnailsOpen) {
        void this.populateThumbnails();
      }

      const readyPayload = {
        totalPages: this.totalPages,
        title: result.title,
        metadata: result.metadata,
      };
      this.emit('ready', readyPayload);
      this.config.onReady?.(readyPayload);

      const spread = this.spreads[this.currentSpreadIndex];
      if (spread) {
        const pagePayload = {
          page: this.currentPage,
          totalPages: this.totalPages,
          spread: this.toNumericSpread(spread),
          mode: this.resolvedMode,
        };
        this.emit('pageChange', pagePayload);
        this.config.onPageChange?.(pagePayload);
      }
    } catch (rawErr) {
      if (this.destroyed) return;
      const err = rawErr instanceof Error ? rawErr : new Error(String(rawErr));
      this.showError(err);
      const errPayload = { error: err, phase: 'load' as const };
      this.emit('error', errPayload);
      this.config.onError?.(errPayload);
    }
  }

  public async nextPage(): Promise<void> {
    if (!this.canStep('next') || this.activeAnim) return;
    this.animateFlip('next', this.currentSpreadIndex + 1);
  }

  public async prevPage(): Promise<void> {
    if (!this.canStep('prev') || this.activeAnim) return;
    this.animateFlip('prev', this.currentSpreadIndex - 1);
  }

  public async goToPage(pageNumber: number): Promise<void> {
    if (this.totalPages === 0) return;
    const clamped = Math.max(1, Math.min(this.totalPages, Math.floor(pageNumber)));
    const targetSpread = findSpreadIndexForPage(this.spreads, clamped);

    if (targetSpread === this.currentSpreadIndex + 1) {
      this.animateFlip('next', targetSpread);
      return;
    }
    if (targetSpread === this.currentSpreadIndex - 1) {
      this.animateFlip('prev', targetSpread);
      return;
    }

    this.commitSpreadChange(targetSpread);
    this.scheduleRender();
  }

  public async goToCover(which: 'front' | 'back' = 'front'): Promise<void> {
    if (this.spreads.length === 0) return;
    const target = which === 'front' ? 0 : this.spreads.length - 1;
    if (target === this.currentSpreadIndex + 1) {
      this.animateFlip('next', target);
      return;
    }
    if (target === this.currentSpreadIndex - 1) {
      this.animateFlip('prev', target);
      return;
    }
    this.commitSpreadChange(target);
    this.scheduleRender();
  }

  public setZoom(zoomValue: number): void {
    if (!this.config.zoom.enabled) return;
    const next = Math.max(
      this.config.zoom.min,
      Math.min(this.config.zoom.max, Number(zoomValue.toFixed(2))),
    );
    if (next === this.zoom) return;

    const wrap = this.stageWrapEl;
    const prevW = Math.max(1, wrap.scrollWidth);
    const prevH = Math.max(1, wrap.scrollHeight);
    const centerRatioX = (wrap.scrollLeft + wrap.clientWidth / 2) / prevW;
    const centerRatioY = (wrap.scrollTop + wrap.clientHeight / 2) / prevH;

    this.zoom = next;
    this.syncToolbarState();
    this.renderFrame(null);

    if (next > 1) {
      wrap.scrollLeft = Math.max(0, centerRatioX * wrap.scrollWidth - wrap.clientWidth / 2);
      wrap.scrollTop = Math.max(0, centerRatioY * wrap.scrollHeight - wrap.clientHeight / 2);
    }

    void this.ensureVisiblePagesRendered();
    const payload = { zoom: this.zoom };
    this.emit('zoomChange', payload);
    this.config.onZoomChange?.(payload);
  }

  public zoomIn(): void {
    this.setZoom(this.zoom + this.config.zoom.step);
  }

  public zoomOut(): void {
    this.setZoom(this.zoom - this.config.zoom.step);
  }

  public setMode(mode: ViewerConfig['mode']): void {
    if (!mode) return;
    this.config.mode = mode;
    this.updateResolvedMode(false);
    this.renderFrame(null);
    void this.ensureVisiblePagesRendered();
  }

  public setPageDarkMode(
    pageDarkMode: ViewerConfig['pageDarkMode'],
  ): void {
    this.updateConfig({ pageDarkMode });
  }

  public setPdfOnly(pdfOnly: boolean): void {
    this.updateConfig({ pdfOnly });
  }

  public setEditMode(enabled: boolean): void {
    if (!this.config.annotations.enabled) return;
    this.editMode = enabled;
    if (!enabled) {
      this.selectedAnnotationId = null;
      this.closeInlineTextEditor();
    }
    this.updateEditBarStructure();
    this.syncToolbarState();
    this.scheduleRender();
    const payload = { editable: this.editMode };
    this.emit('editModeChange', payload);
    this.config.onEditModeChange?.(payload);
  }

  public setAnnotationTool(tool: AnnotationTool): void {
    this.activeTool = tool;
    this.updateEditBarStructure();
  }

  public setAnnotationColor(color: string): void {
    this.activeColor = color;
    if (this.selectedAnnotationId) {
      this.annotationStore.update(this.selectedAnnotationId, { color });
      this.emitAnnotationsChange();
      this.scheduleRender();
    }
    this.updateEditBarStructure();
  }

  public getAnnotations(): PdfAnnotation[] {
    return this.annotationStore.getAll();
  }

  public setAnnotations(annotations: PdfAnnotation[]): void {
    this.annotationStore.setAll(annotations);
    this.emitAnnotationsChange();
    this.updateEditBarStructure();
    this.scheduleRender();
  }

  public addAnnotation(
    annotation: Omit<PdfAnnotation, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): PdfAnnotation {
    const created = this.annotationStore.add(annotation);
    this.emitAnnotationsChange();
    this.updateEditBarStructure();
    this.scheduleRender();
    return created;
  }

  public deleteAnnotation(id: string): boolean {
    const ok = this.annotationStore.remove(id);
    if (ok) {
      if (this.selectedAnnotationId === id) this.selectedAnnotationId = null;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    }
    return ok;
  }

  public clearPageAnnotations(page = this.currentPage): boolean {
    const ok = this.annotationStore.clearPage(page);
    if (ok) {
      this.selectedAnnotationId = null;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    }
    return ok;
  }

  public undoAnnotation(): boolean {
    const ok = this.annotationStore.undo();
    if (ok) {
      this.selectedAnnotationId = null;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    }
    return ok;
  }

  public redoAnnotation(): boolean {
    const ok = this.annotationStore.redo();
    if (ok) {
      this.selectedAnnotationId = null;
      this.emitAnnotationsChange();
      this.updateEditBarStructure();
      this.scheduleRender();
    }
    return ok;
  }

  public exportAnnotations(): string {
    return this.annotationStore.exportJson();
  }

  public toggleSearch(force?: boolean): void {
    if (this.config.pdfOnly) return;
    this.searchOpen = force ?? !this.searchOpen;
    this.searchBarEl.hidden = !this.searchOpen;
    this.syncToolbarState();
    if (this.searchOpen) {
      setTimeout(() => {
        this.searchInputEl?.focus();
        this.searchInputEl?.select();
      }, 0);
    }
  }

  public async search(query: string): Promise<SearchMatch[]> {
    this.searchQuery = query;
    if (this.searchInputEl && this.searchInputEl.value !== query) {
      this.searchInputEl.value = query;
    }
    if (!query.trim()) {
      this.searchMatches = [];
      this.activeSearchIndex = -1;
      this.syncSearchCountUi();
      this.scheduleRender();
      this.emitSearchEvent();
      return [];
    }

    const matches = await this.engine.searchText(query);
    if (this.destroyed || this.searchQuery !== query) return matches;

    this.searchMatches = matches;
    this.activeSearchIndex = matches.length > 0 ? 0 : -1;
    this.syncSearchCountUi();
    if (matches.length > 0) {
      void this.goToPage(matches[0].page);
    }
    this.scheduleRender();
    this.emitSearchEvent();
    return matches;
  }

  public nextSearchResult(): void {
    if (this.searchMatches.length === 0) return;
    this.activeSearchIndex = (this.activeSearchIndex + 1) % this.searchMatches.length;
    this.syncSearchCountUi();
    const match = this.searchMatches[this.activeSearchIndex];
    void this.goToPage(match.page);
    this.scheduleRender();
    this.emitSearchEvent();
  }

  public prevSearchResult(): void {
    if (this.searchMatches.length === 0) return;
    this.activeSearchIndex =
      (this.activeSearchIndex - 1 + this.searchMatches.length) %
      this.searchMatches.length;
    this.syncSearchCountUi();
    const match = this.searchMatches[this.activeSearchIndex];
    void this.goToPage(match.page);
    this.scheduleRender();
    this.emitSearchEvent();
  }

  public clearSearch(): void {
    this.searchQuery = '';
    this.searchMatches = [];
    this.activeSearchIndex = -1;
    if (this.searchInputEl) this.searchInputEl.value = '';
    this.syncSearchCountUi();
    this.scheduleRender();
    this.emitSearchEvent();
  }

  private emitSearchEvent(): void {
    const payload = {
      query: this.searchQuery,
      totalMatches: this.searchMatches.length,
      currentMatchIndex: this.activeSearchIndex,
    };
    this.emit('search', payload);
    this.config.onSearch?.(payload);
  }

  public toggleThumbnails(force?: boolean): void {
    if (this.config.pdfOnly) return;
    this.thumbnailsOpen = force ?? !this.thumbnailsOpen;
    this.thumbsEl.dataset.open = String(this.thumbnailsOpen);
    this.syncToolbarState();
    if (this.thumbnailsOpen) {
      void this.populateThumbnails();
    }
    this.updateResolvedMode(false);
    this.scheduleRender();
  }

  public async toggleFullscreen(): Promise<void> {
    if (!document.fullscreenEnabled) return;
    if (document.fullscreenElement === this.rootEl) {
      await document.exitFullscreen();
    } else {
      await this.rootEl.requestFullscreen();
    }
  }

  public async download(filename = 'document.pdf'): Promise<void> {
    const bytes = await this.engine.getPdfBytes();
    if (bytes) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    const srcUrl = this.engine.getSourceUrl();
    if (srcUrl) {
      const a = document.createElement('a');
      a.href = srcUrl;
      a.download = filename;
      a.target = '_blank';
      a.click();
    }
  }

  public async print(): Promise<void> {
    const bytes = await this.engine.getPdfBytes();
    let printUrl: string | null = null;
    let shouldRevoke = false;

    if (bytes) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: 'application/pdf' });
      printUrl = URL.createObjectURL(blob);
      shouldRevoke = true;
    } else {
      printUrl = this.engine.getSourceUrl();
    }

    if (!printUrl) {
      window.print();
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = printUrl;
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.open(printUrl!, '_blank');
      }
      setTimeout(() => {
        iframe.remove();
        if (shouldRevoke && printUrl) URL.revokeObjectURL(printUrl);
      }, 60_000);
    };
    document.body.appendChild(iframe);
  }

  public updateConfig(partialConfig: Partial<ViewerConfig>): void {
    const prevSource = this.config.source;
    const prevShowCover = this.config.showCover;
    const prevRtl = this.config.rtl;
    const prevMode = this.config.mode;
    const prevCloseAtEnds = this.config.book.closeAtEnds;
    const prevClosedBack = this.config.book.closedBackCover;
    const prevCoverMode = this.config.book.coverMode;
    const prevPageDark = this.isPageDarkMode();
    const prevControlsJson = JSON.stringify(this.config.controls);
    const prevPdfOnly = this.config.pdfOnly;

    this.config = mergeConfig(partialConfig, this.config);
    this.engine.updateRenderingConfig(this.config.rendering);

    if (partialConfig.annotations?.persistKey !== undefined) {
      this.annotationStore.setPersistKey(partialConfig.annotations.persistKey);
    }
    if (partialConfig.annotations?.editable !== undefined) {
      this.editMode = Boolean(
        this.config.annotations.enabled && partialConfig.annotations.editable,
      );
    }
    if (partialConfig.annotations?.defaultTool !== undefined) {
      this.activeTool = partialConfig.annotations.defaultTool;
    }
    if (partialConfig.annotations?.defaultColor !== undefined) {
      this.activeColor = partialConfig.annotations.defaultColor;
    }

    this.applyThemeAndSize();

    if (
      prevControlsJson !== JSON.stringify(this.config.controls) ||
      prevPdfOnly !== this.config.pdfOnly ||
      partialConfig.labels ||
      partialConfig.annotations?.enabled !== undefined
    ) {
      this.updateToolbarStructure();
    }

    this.updateEditBarStructure();

    if (
      prevMode !== this.config.mode ||
      prevShowCover !== this.config.showCover ||
      prevRtl !== this.config.rtl ||
      prevCloseAtEnds !== this.config.book.closeAtEnds ||
      prevClosedBack !== this.config.book.closedBackCover ||
      prevCoverMode !== this.config.book.coverMode ||
      partialConfig.breakpoint !== undefined
    ) {
      this.updateResolvedMode(false);
      this.rebuildSpreads();
    }

    if (prevPageDark !== this.isPageDarkMode() && this.thumbnailsOpen) {
      this.thumbnailsRendered = false;
      void this.populateThumbnails();
    }

    this.syncToolbarState();
    this.renderFrame(null);
    void this.ensureVisiblePagesRendered();

    if (partialConfig.source && !isSamePdfSource(partialConfig.source, prevSource)) {
      void this.load(partialConfig.source);
    }
  }

  public getState(): {
    currentPage: number;
    totalPages: number;
    currentSpread: [number | null, number | null];
    mode: ResolvedViewMode;
    zoom: number;
    editMode: boolean;
    pageDarkMode: boolean;
    config: ResolvedViewerConfig;
  } {
    const spread = this.spreads[this.currentSpreadIndex];
    return {
      currentPage: this.currentPage,
      totalPages: this.totalPages,
      currentSpread: spread ? this.toNumericSpread(spread) : [null, null],
      mode: this.resolvedMode,
      zoom: this.zoom,
      editMode: this.editMode,
      pageDarkMode: this.isPageDarkMode(),
      config: this.config,
    };
  }

  public on<K extends EventName>(event: K, listener: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<EventName>);
    return () => this.off(event, listener);
  }

  public off<K extends EventName>(event: K, listener: Listener<K>): void {
    this.listeners.get(event)?.delete(listener as Listener<EventName>);
  }

  private emit<K extends EventName>(event: K, payload: ViewerEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<K>)(payload);
    }
  }

  public async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.searchDebounceTimer !== null) {
      window.clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    if (this.activeAnim) {
      cancelAnimationFrame(this.activeAnim.rafId);
      this.activeAnim = null;
    }
    this.closeInlineTextEditor();
    this.unbindEvents();
    this.listeners.clear();
    await this.engine.destroy();
    this.host.innerHTML = '';
  }
}

export function createPdfFlipbook(
  container: string | HTMLElement,
  config: ViewerConfig = {},
): PdfFlipbookViewer {
  return new PdfFlipbookViewer(container, config);
}
