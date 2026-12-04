export type ViewMode = 'book' | 'single' | 'auto';
export type ResolvedViewMode = 'book' | 'single';
export type ToolbarPosition = 'top' | 'bottom' | 'floating' | 'none';
export type BacksideMode = 'next-page' | 'translucent' | 'paper';
export type ThemeMode = 'light' | 'dark' | 'yellow' | 'auto';
export type PageDarkModeStyle = 'smart' | 'invert' | 'sepia-dark';
export type RememberPageMode = boolean | 'storage' | 'hash';
export type BookCoverMode = 'generated' | 'first-page' | 'image' | 'none';
export type BookCoverPreset =
  | 'classic-cloth'
  | 'minimal-modern'
  | 'leather-folio'
  | 'gradient-glass'
  | 'bold-typography';
export type CopyrightPosition = 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface CopyrightConfig {
  /** Enable rendering copyright notice inside the PDF / book end. */
  enabled: boolean;
  /** Copyright notice text. */
  text: string;
  /** Author display name inside `text` to make clickable (opens `authorUrl`). */
  authorName?: string;
  /** URL opened when clicking `authorName` (e.g. 'https://ahmedfayyaz.vercel.app'). */
  authorUrl?: string;
  /** Email inside `text` to make clickable (opens `mailto:...`). */
  authorEmail?: string;
  /** Render copyright colophon at the end of the book (back cover or last page). */
  showAtEnd: boolean;
  /** Render copyright footer on every PDF page (false by default; shown at end only). */
  showOnPages: boolean;
  /** Horizontal alignment of the page footer. */
  position: CopyrightPosition;
  /** Opacity of the page footer text (0..1). */
  opacity: number;
}
export type AnnotationTool =
  | 'select'
  | 'highlight'
  | 'underline'
  | 'text'
  | 'note'
  | 'draw'
  | 'rectangle'
  | 'eraser';

export interface NormalizedRect {
  /** All values normalized 0..1 relative to page width and height. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface SearchMatch {
  page: number;
  rects: NormalizedRect[];
  snippet: string;
  matchIndex: number;
}

export interface PdfAnnotation {
  id: string;
  page: number;
  type: Exclude<AnnotationTool, 'select' | 'eraser'>;
  color: string;
  opacity?: number;
  strokeWidth?: number;
  /** Used by highlight, underline, rectangle (supports multi-line text rects). */
  rects?: NormalizedRect[];
  /** Used by freehand draw strokes. */
  points?: NormalizedPoint[];
  /** Anchor position for text / sticky note. */
  x?: number;
  y?: number;
  /** Text content for text box or sticky note. */
  text?: string;
  /** Font size (px relative to page height * 1000, or CSS px at zoom=1). */
  fontSize?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AnnotationsConfig {
  /** Enable annotation rendering and edit mode capabilities. */
  enabled: boolean;
  /** Open viewer directly in annotation edit mode. */
  editable: boolean;
  /** Show the floating edit toolbar when edit mode is active. */
  showToolbar: boolean;
  /** Active default annotation tool when entering edit mode. */
  defaultTool: AnnotationTool;
  /** Default color for highlights, ink, notes, and text. */
  defaultColor: string;
  /** Default stroke thickness in px (at zoom=1) for pen/underline/rectangle. */
  strokeWidth: number;
  /** Opacity for highlight overlays (0..1). */
  highlightOpacity: number;
  /** Optional initial annotations to display. */
  initialAnnotations?: PdfAnnotation[];
  /** Optional localStorage key to persist annotations automatically. */
  persistKey?: string;
}

export interface PageDarkModeConfig {
  /** 'auto' darkens PDF pages whenever the viewer theme resolves to 'dark'. */
  enabled: boolean | 'auto';
  /** Darkening strategy: 'smart' preserves image hues, 'invert' inverts directly, 'sepia-dark' adds warm tone. */
  style: PageDarkModeStyle;
  /** Color inversion strength (0 to 1). */
  invert: number;
  /** Brightness multiplier (0.5 to 1.5). */
  brightness: number;
  /** Contrast multiplier (0.5 to 1.5). */
  contrast: number;
}

export interface CustomThemeTokens {
  mode?: ThemeMode;
  background?: string;
  toolbarBg?: string;
  toolbarText?: string;
  toolbarHoverBg?: string;
  accent?: string;
  border?: string;
  panelBg?: string;
}

export interface CustomPageSource {
  pageCount: number;
  getPageAspectRatio?: (pageNumber: number) => Promise<number> | number;
  renderPage: (
    pageNumber: number,
    canvas: HTMLCanvasElement,
    scale: number,
  ) => Promise<void> | void;
}

export type PdfSource =
  | string
  | URL
  | ArrayBuffer
  | Uint8Array
  | Blob
  | {
      url: string;
      httpHeaders?: Record<string, string>;
      withCredentials?: boolean;
    }
  | {
      data: ArrayBuffer | Uint8Array | string;
    }
  | {
      customPages: CustomPageSource;
    };

export interface BookConfig {
  /** Render the outer hardcover book frame around the pages. */
  enabled: boolean;
  /** Primary hardcover color (CSS color). */
  coverColor: string;
  /** Subtle inner bevel/spine accent color. */
  coverAccentColor: string;
  /** Padding around the pages inside the hardcover frame (px at zoom=1). */
  coverPadding: number;
  /** Outer corner radius of the hardcover (px). */
  coverRadius: number;
  /** Center spine gutter shadow opacity (0 to 1). */
  spineShadow: number;
  /** Width of the center spine shadow gradient (px). */
  spineWidth: number;
  /** Draw layered paper stack edges on the outer sides of the book. */
  pageStackEdges: boolean;
  /** Thickness of the outer page stack edges (px). */
  pageStackDepth: number;
  /** Base color of the page stack edges. */
  pageStackColor: string;
  /** Soft elevation shadow beneath the book. */
  dropShadow: boolean;
  /** Page paper background color in light page mode. */
  paperColor: string;
  /** Page paper background color when PDF page dark mode is active. */
  darkPaperColor: string;
  /** Page stack edge color when PDF page dark mode is active. */
  darkPageStackColor: string;
  /** Render start/end single-page spreads as a closed book instead of half-empty open spreads. */
  closeAtEnds: boolean;
  /** Add a closing hardcover back spread when the last inner spread is a full pair ('auto' enables when showCover is true). */
  closedBackCover: boolean | 'auto';
  /** How front & back covers are constructed: 'generated' (titled hardcover before page 1), 'first-page' (PDF page 1 as cover), 'image' (custom image URL), or 'none'. */
  coverMode: BookCoverMode;
  /** Visual hardcover design preset when coverMode is 'generated' (or fallback for back cover). */
  coverPreset: BookCoverPreset;
  /** Custom title displayed on the front cover. Defaults to PDF metadata title or filename. */
  coverTitle?: string;
  /** Custom subtitle displayed on the front cover. Defaults to PDF author or page count. */
  coverSubtitle?: string;
  /** Custom title/label on the back cover. Defaults to 'Finis' / PDF title. */
  backCoverTitle?: string;
  /** Custom subtitle on the back cover. Defaults to page count / author. */
  backCoverSubtitle?: string;
  /** Override text color on generated covers (auto-contrasts against coverColor when omitted). */
  coverTextColor?: string;
  /** Gold/accent foil color used by ornamental borders on generated covers. */
  coverFoilColor: string;
  /** Custom front cover image URL (used when coverMode is 'image'). */
  coverImage?: string;
  /** Custom back cover image URL (used when coverMode is 'image'). */
  backCoverImage?: string;
}

export interface CurlConfig {
  /** Enable interactive corner-curl page flips. If false, pages crossfade/slide cleanly. */
  enabled: boolean;
  /** Duration in ms for programmatic or release page-flip animations. */
  duration: number;
  /** What appears on the curled backside of the turning sheet. */
  backsideMode: BacksideMode;
  /** Opacity of the cast shadow under the curled page flap (0 to 1). */
  shadowIntensity: number;
  /** Intensity of the specular cylindrical sheen along the fold (0 to 1). */
  highlightIntensity: number;
  /** Allow dragging corners or edges to peel and flip pages. */
  dragToFlip: boolean;
  /** Allow clicking page sides/corners to flip forward/backward. */
  clickToFlip: boolean;
  /** Show a subtle corner peel hint when hovering near a flippable corner. */
  cornerHint: boolean;
  /** Corner hint curl depth in px. */
  cornerHintSize: number;
  /** Minimum horizontal fraction (0..1) of page width to commit flip on release. */
  snapThreshold: number;
}

export interface ZoomConfig {
  enabled: boolean;
  initial: number;
  min: number;
  max: number;
  step: number;
  /** Enable Ctrl/Cmd + mouse wheel zooming. */
  wheelZoom: boolean;
}

export interface ControlsConfig {
  /** Toolbar placement, or false/'none' to hide built-in UI completely. */
  toolbar: boolean | ToolbarPosition;
  /** Show floating left/right page turn arrows on the stage edges. */
  showSideArrows: boolean;
  /** Show edit/annotation mode toggle button in the toolbar. */
  showEditToggle: boolean;
  /** Show PDF text search toggle button in the toolbar. */
  showSearch: boolean;
  showPageInput: boolean;
  showZoom: boolean;
  showModeToggle: boolean;
  showThumbnails: boolean;
  showFullscreen: boolean;
  showDownload: boolean;
  showPrint: boolean;
  keyboardNavigation: boolean;
}

export interface RenderingConfig {
  /** Maximum devicePixelRatio multiplier for crisp PDF rendering. */
  maxDpr: number;
  /** Number of neighboring pages to pre-render around the current spread. */
  preloadPages: number;
  /** Max rendered pages kept in the LRU cache. */
  cacheSize: number;
  cMapUrl?: string;
  standardFontDataUrl?: string;
}

export interface ViewerLabels {
  previousPage: string;
  nextPage: string;
  zoomIn: string;
  zoomOut: string;
  resetZoom: string;
  bookMode: string;
  singleMode: string;
  thumbnails: string;
  fullscreen: string;
  exitFullscreen: string;
  download: string;
  print: string;
  editMode: string;
  search: string;
  searchPlaceholder: string;
  noMatches: string;
  loading: string;
  errorTitle: string;
  pageLabel: string;
  ofLabel: string;
}

export interface ViewerReadyPayload {
  totalPages: number;
  title?: string;
  metadata?: Record<string, unknown>;
}

export interface PageChangePayload {
  page: number;
  totalPages: number;
  spread: [number | null, number | null];
  mode: ResolvedViewMode;
}

export interface FlipStartPayload {
  fromPage: number;
  toPage: number;
  direction: 'next' | 'prev';
}

export interface FlipEndPayload {
  page: number;
  spread: [number | null, number | null];
}

export interface ViewerErrorPayload {
  error: Error;
  phase: 'load' | 'render' | 'unknown';
}

export interface ProgressPayload {
  loaded: number;
  total: number;
}

export interface ViewerCallbacks {
  onReady?: (payload: ViewerReadyPayload) => void;
  onPageChange?: (payload: PageChangePayload) => void;
  onFlipStart?: (payload: FlipStartPayload) => void;
  onFlipEnd?: (payload: FlipEndPayload) => void;
  onZoomChange?: (payload: { zoom: number }) => void;
  onModeChange?: (payload: { mode: ResolvedViewMode }) => void;
  onProgress?: (payload: ProgressPayload) => void;
  onError?: (payload: ViewerErrorPayload) => void;
  onAnnotationsChange?: (payload: { annotations: PdfAnnotation[] }) => void;
  onEditModeChange?: (payload: { editable: boolean }) => void;
  onSearch?: (payload: { query: string; totalMatches: number; currentMatchIndex: number }) => void;
}

export interface ViewerConfig extends ViewerCallbacks {
  /** PDF source URL, binary data, File/Blob, or custom page renderer. */
  source?: PdfSource;
  /** Custom URL for pdf.js worker script. Auto-configured when omitted. */
  workerSrc?: string;
  /** Layout mode: 2-page open book, 1-page flip, or responsive 'auto'. */
  mode?: ViewMode;
  /** Container width (px) below which 'auto' mode switches to 'single'. */
  breakpoint?: number;
  /** Initial 1-based page number to display. */
  initialPage?: number;
  /** Preserve and restore reading page across reloads & link refreshes (default: true). */
  rememberPage?: RememberPageMode;
  /** Show page 1 alone as a front cover before opening into 2-page spreads. */
  showCover?: boolean;
  /** Right-to-left reading direction (flips from left to right). */
  rtl?: boolean;
  /** Hardcover book styling & page stack options. */
  book?: Partial<BookConfig>;
  /** Corner-curl physics & animation options. */
  curl?: Partial<CurlConfig>;
  /** Zoom behavior & bounds. */
  zoom?: Partial<ZoomConfig>;
  /** Built-in toolbar & keyboard controls. */
  controls?: Partial<ControlsConfig>;
  /** PDF rendering & caching options. */
  rendering?: Partial<RenderingConfig>;
  /** Visual theme ('light' | 'dark' | 'yellow' | 'auto' | custom token overrides). */
  theme?: ThemeMode | CustomThemeTokens;
  /** Dark-mode rendering for the PDF page content itself (true | false | 'auto' | detailed config). */
  pageDarkMode?: boolean | 'auto' | Partial<PageDarkModeConfig>;
  /** Annotation & edit mode configuration. */
  annotations?: Partial<AnnotationsConfig>;
  /** Configurable copyright notice displayed on book covers and/or PDF pages. */
  copyright?: boolean | string | Partial<CopyrightConfig>;
  /** Chromeless embed mode: hides toolbar, side arrows, thumbnails, and minimizes stage padding so only the PDF is shown. */
  pdfOnly?: boolean;
  /** Make viewer background transparent so the host application's background shows through. */
  transparent?: boolean;
  /** Stage outer padding around the book/PDF in px. */
  stagePadding?: number;
  /** Custom CSS class added to the viewer root element. */
  className?: string;
  /** Customizable UI labels for localization. */
  labels?: Partial<ViewerLabels>;
  /** Explicit width of viewer container (e.g. '100%', '900px'). */
  width?: string | number;
  /** Explicit height of viewer container (e.g. '640px', '100%'). */
  height?: string | number;
}

export interface ResolvedViewerConfig extends ViewerCallbacks {
  source?: PdfSource;
  workerSrc?: string;
  mode: ViewMode;
  breakpoint: number;
  initialPage: number;
  rememberPage: RememberPageMode;
  showCover: boolean;
  rtl: boolean;
  book: BookConfig;
  curl: CurlConfig;
  zoom: ZoomConfig;
  controls: ControlsConfig;
  rendering: RenderingConfig;
  theme: ThemeMode | CustomThemeTokens;
  pageDarkMode: PageDarkModeConfig;
  annotations: AnnotationsConfig;
  copyright: CopyrightConfig;
  pdfOnly: boolean;
  transparent: boolean;
  stagePadding?: number;
  className: string;
  labels: ViewerLabels;
  width?: string | number;
  height?: string | number;
}

export interface ViewerEventMap {
  ready: ViewerReadyPayload;
  pageChange: PageChangePayload;
  flipStart: FlipStartPayload;
  flipEnd: FlipEndPayload;
  zoomChange: { zoom: number };
  modeChange: { mode: ResolvedViewMode };
  progress: ProgressPayload;
  error: ViewerErrorPayload;
  annotationsChange: { annotations: PdfAnnotation[] };
  editModeChange: { editable: boolean };
  search: { query: string; totalMatches: number; currentMatchIndex: number };
}
