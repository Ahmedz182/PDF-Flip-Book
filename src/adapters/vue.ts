import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type PropType,
} from 'vue';
import { PdfFlipbookViewer } from '../core/viewer';
import type {
  AnnotationTool,
  AnnotationsConfig,
  BookConfig,
  ControlsConfig,
  CopyrightConfig,
  CurlConfig,
  CustomThemeTokens,
  PageDarkModeConfig,
  PdfAnnotation,
  PdfSource,
  RememberPageMode,
  RenderingConfig,
  ThemeMode,
  ViewMode,
  ViewerConfig,
  ViewerLabels,
  ZoomConfig,
} from '../types';

export const PdfFlipbook = defineComponent({
  name: 'PdfFlipbook',
  props: {
    source: {
      type: [String, Object, Uint8Array] as PropType<PdfSource>,
      default: undefined,
    },
    workerSrc: { type: String, default: undefined },
    mode: { type: String as PropType<ViewMode>, default: 'auto' },
    breakpoint: { type: Number, default: 720 },
    initialPage: { type: Number, default: 1 },
    rememberPage: {
      type: [Boolean, String] as PropType<RememberPageMode>,
      default: true,
    },
    showCover: { type: Boolean, default: true },
    rtl: { type: Boolean, default: false },
    book: { type: Object as PropType<Partial<BookConfig>>, default: undefined },
    curl: { type: Object as PropType<Partial<CurlConfig>>, default: undefined },
    zoom: { type: Object as PropType<Partial<ZoomConfig>>, default: undefined },
    controls: {
      type: Object as PropType<Partial<ControlsConfig>>,
      default: undefined,
    },
    rendering: {
      type: Object as PropType<Partial<RenderingConfig>>,
      default: undefined,
    },
    theme: {
      type: [String, Object] as PropType<ThemeMode | CustomThemeTokens>,
      default: 'light',
    },
    pageDarkMode: {
      type: [Boolean, String, Object] as PropType<
        boolean | 'auto' | Partial<PageDarkModeConfig>
      >,
      default: 'auto',
    },
    annotations: {
      type: Object as PropType<Partial<AnnotationsConfig>>,
      default: undefined,
    },
    copyright: {
      type: [Boolean, String, Object] as PropType<
        boolean | string | Partial<CopyrightConfig>
      >,
      default: undefined,
    },
    pdfOnly: { type: Boolean, default: false },
    transparent: { type: Boolean, default: false },
    stagePadding: { type: Number, default: undefined },
    className: { type: String, default: '' },
    labels: {
      type: Object as PropType<Partial<ViewerLabels>>,
      default: undefined,
    },
    width: { type: [String, Number], default: '100%' },
    height: { type: [String, Number], default: '100%' },
  },
  emits: [
    'ready',
    'pageChange',
    'flipStart',
    'flipEnd',
    'zoomChange',
    'modeChange',
    'progress',
    'error',
    'annotationsChange',
    'editModeChange',
    'search',
  ],
  setup(props, { emit, expose }) {
    const containerRef = ref<HTMLElement | null>(null);
    let viewer: PdfFlipbookViewer | null = null;

    const buildConfig = (): ViewerConfig => ({
      source: props.source,
      workerSrc: props.workerSrc,
      mode: props.mode,
      breakpoint: props.breakpoint,
      initialPage: props.initialPage,
      rememberPage: props.rememberPage,
      showCover: props.showCover,
      rtl: props.rtl,
      book: props.book,
      curl: props.curl,
      zoom: props.zoom,
      controls: props.controls,
      rendering: props.rendering,
      theme: props.theme,
      pageDarkMode: props.pageDarkMode,
      annotations: props.annotations,
      copyright: props.copyright,
      pdfOnly: props.pdfOnly,
      transparent: props.transparent,
      stagePadding: props.stagePadding,
      className: props.className,
      labels: props.labels,
      width: props.width,
      height: props.height,
      onReady: (e) => emit('ready', e),
      onPageChange: (e) => emit('pageChange', e),
      onFlipStart: (e) => emit('flipStart', e),
      onFlipEnd: (e) => emit('flipEnd', e),
      onZoomChange: (e) => emit('zoomChange', e),
      onModeChange: (e) => emit('modeChange', e),
      onProgress: (e) => emit('progress', e),
      onError: (e) => emit('error', e),
      onAnnotationsChange: (e) => emit('annotationsChange', e),
      onEditModeChange: (e) => emit('editModeChange', e),
      onSearch: (e) => emit('search', e),
    });

    onMounted(() => {
      if (!containerRef.value) return;
      viewer = new PdfFlipbookViewer(containerRef.value, buildConfig());
    });

    watch(
      () => [
        props.source,
        props.workerSrc,
        props.mode,
        props.breakpoint,
        props.initialPage,
        props.rememberPage,
        props.showCover,
        props.rtl,
        props.book,
        props.curl,
        props.zoom,
        props.controls,
        props.rendering,
        props.theme,
        props.pageDarkMode,
        props.annotations,
        props.copyright,
        props.pdfOnly,
        props.transparent,
        props.stagePadding,
        props.className,
        props.labels,
        props.width,
        props.height,
      ],
      () => {
        viewer?.updateConfig(buildConfig());
      },
      { deep: true },
    );

    onBeforeUnmount(() => {
      if (viewer) {
        void viewer.destroy();
        viewer = null;
      }
    });

    expose({
      nextPage: () => viewer?.nextPage(),
      prevPage: () => viewer?.prevPage(),
      goToPage: (p: number) => viewer?.goToPage(p),
      goToCover: (w?: 'front' | 'back') => viewer?.goToCover(w),
      setZoom: (z: number) => viewer?.setZoom(z),
      zoomIn: () => viewer?.zoomIn(),
      zoomOut: () => viewer?.zoomOut(),
      setMode: (m: ViewMode) => viewer?.setMode(m),
      setPageDarkMode: (d: ViewerConfig['pageDarkMode']) =>
        viewer?.setPageDarkMode(d),
      setPdfOnly: (p: boolean) => viewer?.setPdfOnly(p),
      setEditMode: (e: boolean) => viewer?.setEditMode(e),
      setAnnotationTool: (t: AnnotationTool) => viewer?.setAnnotationTool(t),
      setAnnotationColor: (c: string) => viewer?.setAnnotationColor(c),
      getAnnotations: () => viewer?.getAnnotations() ?? [],
      setAnnotations: (a: PdfAnnotation[]) => viewer?.setAnnotations(a),
      undoAnnotation: () => viewer?.undoAnnotation() ?? false,
      redoAnnotation: () => viewer?.redoAnnotation() ?? false,
      exportAnnotations: () => viewer?.exportAnnotations() ?? '[]',
      search: (q: string) => viewer?.search(q) ?? Promise.resolve([]),
      nextSearchResult: () => viewer?.nextSearchResult(),
      prevSearchResult: () => viewer?.prevSearchResult(),
      clearSearch: () => viewer?.clearSearch(),
      toggleSearch: (f?: boolean) => viewer?.toggleSearch(f),
      toggleThumbnails: (f?: boolean) => viewer?.toggleThumbnails(f),
      toggleFullscreen: () => viewer?.toggleFullscreen(),
      download: (name?: string) => viewer?.download(name),
      print: () => viewer?.print(),
      load: (src: PdfSource) => viewer?.load(src),
      getViewer: () => viewer,
    });

    return () =>
      h('div', {
        ref: containerRef,
        style: {
          width:
            typeof props.width === 'number' ? `${props.width}px` : props.width,
          height:
            typeof props.height === 'number'
              ? `${props.height}px`
              : props.height,
        },
      });
  },
});

export default PdfFlipbook;
