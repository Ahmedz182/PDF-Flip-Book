export { PdfFlipbookViewer, createPdfFlipbook } from './core/viewer';
export { DEFAULT_CONFIG, mergeConfig } from './core/config';
export {
  computeCurlGeometry,
  getAnimatedCurlPointer,
  type CornerAnchor,
  type CurlGeometry,
  type FlipSide,
  type Point,
} from './core/curl-math';
export {
  buildSpreads,
  findSpreadIndexForPage,
  getPrimaryPageOfSpread,
  type PageSlot,
  type SpreadInfo,
  type SpreadKind,
} from './core/spread';
export {
  AnnotationStore,
  hitTestAnnotation,
  moveAnnotation,
  snapSelectionToTextRects,
} from './core/annotations';
export {
  UniversalPdfViewerElement,
  registerUniversalPdfViewer,
} from './web-component';

export type {
  AnnotationTool,
  AnnotationsConfig,
  BacksideMode,
  BookConfig,
  BookCoverMode,
  BookCoverPreset,
  ControlsConfig,
  CopyrightConfig,
  CopyrightPosition,
  CurlConfig,
  CustomPageSource,
  CustomThemeTokens,
  FlipEndPayload,
  FlipStartPayload,
  NormalizedPoint,
  NormalizedRect,
  PageChangePayload,
  PageDarkModeConfig,
  PageDarkModeStyle,
  PdfAnnotation,
  PdfSource,
  ProgressPayload,
  RememberPageMode,
  RenderingConfig,
  ResolvedViewMode,
  ResolvedViewerConfig,
  SearchMatch,
  ThemeMode,
  ToolbarPosition,
  ViewMode,
  ViewerCallbacks,
  ViewerConfig,
  ViewerErrorPayload,
  ViewerEventMap,
  ViewerLabels,
  ViewerReadyPayload,
  ZoomConfig,
} from './types';
