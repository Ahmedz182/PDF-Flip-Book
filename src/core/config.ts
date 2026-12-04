import type {
  CopyrightConfig,
  PageDarkModeConfig,
  ResolvedViewerConfig,
  ViewerConfig,
} from '../types';

export const DEFAULT_CONFIG: ResolvedViewerConfig = {
  mode: 'auto',
  breakpoint: 720,
  initialPage: 1,
  rememberPage: true,
  showCover: true,
  rtl: false,
  book: {
    enabled: true,
    coverColor: '#141518',
    coverAccentColor: '#090a0c',
    coverPadding: 14,
    coverRadius: 6,
    spineShadow: 0.36,
    spineWidth: 32,
    pageStackEdges: true,
    pageStackDepth: 12,
    pageStackColor: '#ece9e1',
    dropShadow: true,
    paperColor: '#ffffff',
    darkPaperColor: '#1d2026',
    darkPageStackColor: '#2b303a',
    closeAtEnds: true,
    closedBackCover: 'auto',
    coverMode: 'generated',
    coverPreset: 'classic-cloth',
    coverFoilColor: '#e8c97a',
  },
  curl: {
    enabled: true,
    duration: 620,
    backsideMode: 'next-page',
    shadowIntensity: 0.45,
    highlightIntensity: 0.35,
    dragToFlip: true,
    clickToFlip: true,
    cornerHint: true,
    cornerHintSize: 34,
    snapThreshold: 0.28,
  },
  zoom: {
    enabled: true,
    initial: 1,
    min: 0.5,
    max: 5,
    step: 0.25,
    wheelZoom: true,
  },
  controls: {
    toolbar: 'bottom',
    showSideArrows: true,
    showEditToggle: true,
    showSearch: true,
    showPageInput: true,
    showZoom: true,
    showModeToggle: true,
    showThumbnails: true,
    showFullscreen: true,
    showDownload: true,
    showPrint: true,
    keyboardNavigation: true,
  },
  rendering: {
    maxDpr: 2,
    preloadPages: 4,
    cacheSize: 24,
  },
  theme: 'light',
  pageDarkMode: {
    enabled: 'auto',
    style: 'smart',
    invert: 0.88,
    brightness: 0.96,
    contrast: 0.95,
  },
  annotations: {
    enabled: true,
    editable: false,
    showToolbar: true,
    defaultTool: 'highlight',
    defaultColor: '#fde047',
    strokeWidth: 3,
    highlightOpacity: 0.42,
  },
  copyright: {
    enabled: true,
    text: '© 2026 Ahmed Fayyaz · iamahmedfayyaz@gmail.com',
    authorName: 'Ahmed Fayyaz',
    authorUrl: 'https://ahmedfayyaz.vercel.app',
    authorEmail: 'iamahmedfayyaz@gmail.com',
    showAtEnd: true,
    showOnPages: false,
    position: 'bottom-right',
    opacity: 0.5,
  },
  pdfOnly: false,
  transparent: false,
  className: '',
  labels: {
    previousPage: 'Previous page',
    nextPage: 'Next page',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    resetZoom: 'Reset zoom',
    bookMode: 'Book spread view',
    singleMode: 'Single page view',
    thumbnails: 'Page thumbnails',
    fullscreen: 'Enter fullscreen',
    exitFullscreen: 'Exit fullscreen',
    download: 'Download PDF',
    print: 'Print PDF',
    editMode: 'Edit & annotate',
    search: 'Search in PDF',
    searchPlaceholder: 'Search in PDF…',
    noMatches: 'No matches',
    loading: 'Loading document…',
    errorTitle: 'Unable to load PDF',
    pageLabel: 'Page',
    ofLabel: 'of',
  },
};

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function normalizePageDarkMode(
  input: ViewerConfig['pageDarkMode'],
  base: PageDarkModeConfig,
): PageDarkModeConfig {
  if (input === undefined) return { ...base };
  if (typeof input === 'boolean' || input === 'auto') {
    return { ...base, enabled: input };
  }
  return { ...base, ...input };
}

function normalizeCopyright(
  input: ViewerConfig['copyright'],
  base: CopyrightConfig,
): CopyrightConfig {
  if (input === undefined) return { ...base };
  if (typeof input === 'boolean') {
    return { ...base, enabled: input };
  }
  if (typeof input === 'string') {
    return { ...base, enabled: Boolean(input.trim()), text: input };
  }
  return { ...base, ...input };
}

export function mergeConfig(
  userConfig: ViewerConfig = {},
  base: ResolvedViewerConfig = DEFAULT_CONFIG,
): ResolvedViewerConfig {
  const merged: ResolvedViewerConfig = {
    ...base,
    ...userConfig,
    book: {
      ...base.book,
      ...(userConfig.book ?? {}),
    },
    curl: {
      ...base.curl,
      ...(userConfig.curl ?? {}),
    },
    zoom: {
      ...base.zoom,
      ...(userConfig.zoom ?? {}),
    },
    controls: {
      ...base.controls,
      ...(userConfig.controls ?? {}),
    },
    rendering: {
      ...base.rendering,
      ...(userConfig.rendering ?? {}),
    },
    pageDarkMode: normalizePageDarkMode(
      userConfig.pageDarkMode,
      base.pageDarkMode,
    ),
    annotations: {
      ...base.annotations,
      ...(userConfig.annotations ?? {}),
    },
    copyright: normalizeCopyright(userConfig.copyright, base.copyright),
    labels: {
      ...base.labels,
      ...(userConfig.labels ?? {}),
    },
  };

  // Validate and clamp numeric ranges so malformed user configs never break rendering
  merged.initialPage = Math.max(1, Math.floor(merged.initialPage || 1));
  merged.breakpoint = Math.max(240, merged.breakpoint || 720);
  merged.book.coverPadding = clamp(merged.book.coverPadding, 0, 48);
  merged.book.coverRadius = clamp(merged.book.coverRadius, 0, 32);
  merged.book.spineShadow = clamp(merged.book.spineShadow, 0, 1);
  merged.book.spineWidth = clamp(merged.book.spineWidth, 4, 96);
  merged.book.pageStackDepth = clamp(merged.book.pageStackDepth, 0, 32);

  merged.curl.duration = clamp(merged.curl.duration, 100, 3000);
  merged.curl.shadowIntensity = clamp(merged.curl.shadowIntensity, 0, 1);
  merged.curl.highlightIntensity = clamp(merged.curl.highlightIntensity, 0, 1);
  merged.curl.cornerHintSize = clamp(merged.curl.cornerHintSize, 12, 96);
  merged.curl.snapThreshold = clamp(merged.curl.snapThreshold, 0.05, 0.9);

  merged.zoom.min = clamp(merged.zoom.min, 0.25, 2);
  merged.zoom.max = Math.max(merged.zoom.min, clamp(merged.zoom.max, 0.5, 6));
  merged.zoom.initial = clamp(merged.zoom.initial, merged.zoom.min, merged.zoom.max);
  merged.zoom.step = clamp(merged.zoom.step, 0.05, 1);

  merged.rendering.maxDpr = clamp(merged.rendering.maxDpr, 1, 4);
  merged.rendering.preloadPages = clamp(merged.rendering.preloadPages, 0, 12);
  merged.rendering.cacheSize = clamp(merged.rendering.cacheSize, 4, 100);

  merged.pageDarkMode.invert = clamp(merged.pageDarkMode.invert, 0, 1);
  merged.pageDarkMode.brightness = clamp(merged.pageDarkMode.brightness, 0.4, 1.6);
  merged.pageDarkMode.contrast = clamp(merged.pageDarkMode.contrast, 0.4, 1.6);

  merged.annotations.strokeWidth = clamp(merged.annotations.strokeWidth, 1, 24);
  merged.annotations.highlightOpacity = clamp(
    merged.annotations.highlightOpacity,
    0.1,
    0.9,
  );
  merged.copyright.opacity = clamp(merged.copyright.opacity, 0.08, 1);

  if (merged.stagePadding !== undefined) {
    merged.stagePadding = clamp(merged.stagePadding, 0, 80);
  }

  return merged;
}
