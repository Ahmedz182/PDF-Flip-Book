import { PdfFlipbookViewer } from './core/viewer';
import type {
  AnnotationTool,
  BacksideMode,
  BookCoverMode,
  BookCoverPreset,
  PdfAnnotation,
  PdfSource,
  SearchMatch,
  ThemeMode,
  ToolbarPosition,
  ViewMode,
  ViewerConfig,
} from './types';

const OBSERVED_ATTRIBUTES = [
  'src',
  'worker-src',
  'mode',
  'breakpoint',
  'initial-page',
  'remember-page',
  'show-cover',
  'rtl',
  'cover-color',
  'cover-mode',
  'cover-preset',
  'cover-title',
  'cover-subtitle',
  'back-cover-title',
  'back-cover-subtitle',
  'cover-image',
  'back-cover-image',
  'book-enabled',
  'curl-enabled',
  'curl-duration',
  'backside-mode',
  'theme',
  'page-dark-mode',
  'pdf-only',
  'transparent',
  'stage-padding',
  'editable',
  'copyright',
  'copyright-text',
  'toolbar',
  'width',
  'height',
] as const;

function parseBoolAttr(value: string | null): boolean | undefined {
  if (value === null) return undefined;
  if (value === '' || value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export class UniversalPdfViewerElement extends HTMLElement {
  static get observedAttributes(): readonly string[] {
    return OBSERVED_ATTRIBUTES;
  }

  private shadowRootRef: ShadowRoot;
  private mountContainer: HTMLDivElement;
  private viewerInstance: PdfFlipbookViewer | null = null;
  private customConfig: ViewerConfig = {};

  constructor() {
    super();
    this.shadowRootRef = this.attachShadow({ mode: 'open' });
    this.mountContainer = document.createElement('div');
    this.mountContainer.style.width = '100%';
    this.mountContainer.style.height = '100%';
    this.shadowRootRef.appendChild(this.mountContainer);
  }

  public get viewer(): PdfFlipbookViewer | null {
    return this.viewerInstance;
  }

  public get config(): ViewerConfig {
    return this.customConfig;
  }

  public set config(value: ViewerConfig) {
    this.customConfig = value ?? {};
    if (this.viewerInstance) {
      this.viewerInstance.updateConfig(this.buildConfig());
    }
  }

  connectedCallback(): void {
    if (!this.style.display) {
      this.style.display = 'block';
    }
    if (!this.viewerInstance) {
      this.viewerInstance = new PdfFlipbookViewer(
        this.mountContainer,
        this.buildConfig(),
        this.shadowRootRef,
      );
      this.bindDomEvents(this.viewerInstance);
    }
  }

  disconnectedCallback(): void {
    if (this.viewerInstance) {
      void this.viewerInstance.destroy();
      this.viewerInstance = null;
    }
  }

  attributeChangedCallback(): void {
    if (this.viewerInstance) {
      this.viewerInstance.updateConfig(this.buildConfig());
    }
  }

  private bindDomEvents(viewer: PdfFlipbookViewer): void {
    const forward = (domName: string, detail: unknown) => {
      this.dispatchEvent(
        new CustomEvent(domName, {
          detail,
          bubbles: true,
          composed: true,
        }),
      );
    };

    viewer.on('ready', (d) => forward('ready', d));
    viewer.on('pageChange', (d) => forward('page-change', d));
    viewer.on('flipStart', (d) => forward('flip-start', d));
    viewer.on('flipEnd', (d) => forward('flip-end', d));
    viewer.on('zoomChange', (d) => forward('zoom-change', d));
    viewer.on('modeChange', (d) => forward('mode-change', d));
    viewer.on('progress', (d) => forward('progress', d));
    viewer.on('error', (d) => forward('error', d));
    viewer.on('annotationsChange', (d) => forward('annotations-change', d));
    viewer.on('editModeChange', (d) => forward('edit-mode-change', d));
    viewer.on('search', (d) => forward('search', d));
  }

  private buildConfig(): ViewerConfig {
    const attrConfig: ViewerConfig = {};
    const src = this.getAttribute('src');
    if (src) attrConfig.source = src;

    const workerSrc = this.getAttribute('worker-src');
    if (workerSrc) attrConfig.workerSrc = workerSrc;

    const mode = this.getAttribute('mode') as ViewMode | null;
    if (mode) attrConfig.mode = mode;

    const breakpoint = this.getAttribute('breakpoint');
    if (breakpoint) attrConfig.breakpoint = Number(breakpoint);

    const initialPage = this.getAttribute('initial-page');
    if (initialPage) attrConfig.initialPage = Number(initialPage);

    const rememberAttr = this.getAttribute('remember-page');
    if (rememberAttr !== null) {
      if (rememberAttr === 'hash' || rememberAttr === 'storage') {
        attrConfig.rememberPage = rememberAttr;
      } else {
        const parsed = parseBoolAttr(rememberAttr);
        if (parsed !== undefined) attrConfig.rememberPage = parsed;
      }
    }

    const showCover = parseBoolAttr(this.getAttribute('show-cover'));
    if (showCover !== undefined) attrConfig.showCover = showCover;

    const rtl = parseBoolAttr(this.getAttribute('rtl'));
    if (rtl !== undefined) attrConfig.rtl = rtl;

    const coverColor = this.getAttribute('cover-color');
    const coverMode = this.getAttribute('cover-mode') as BookCoverMode | null;
    const coverPreset = this.getAttribute('cover-preset') as BookCoverPreset | null;
    const coverTitle = this.getAttribute('cover-title');
    const coverSubtitle = this.getAttribute('cover-subtitle');
    const backCoverTitle = this.getAttribute('back-cover-title');
    const backCoverSubtitle = this.getAttribute('back-cover-subtitle');
    const coverImage = this.getAttribute('cover-image');
    const backCoverImage = this.getAttribute('back-cover-image');
    const bookEnabled = parseBoolAttr(this.getAttribute('book-enabled'));
    if (
      coverColor ||
      coverMode ||
      coverPreset ||
      coverTitle !== null ||
      coverSubtitle !== null ||
      backCoverTitle !== null ||
      backCoverSubtitle !== null ||
      coverImage !== null ||
      backCoverImage !== null ||
      bookEnabled !== undefined
    ) {
      attrConfig.book = {
        ...(this.customConfig.book ?? {}),
        ...(coverColor ? { coverColor } : {}),
        ...(coverMode ? { coverMode } : {}),
        ...(coverPreset ? { coverPreset } : {}),
        ...(coverTitle !== null ? { coverTitle } : {}),
        ...(coverSubtitle !== null ? { coverSubtitle } : {}),
        ...(backCoverTitle !== null ? { backCoverTitle } : {}),
        ...(backCoverSubtitle !== null ? { backCoverSubtitle } : {}),
        ...(coverImage !== null ? { coverImage } : {}),
        ...(backCoverImage !== null ? { backCoverImage } : {}),
        ...(bookEnabled !== undefined ? { enabled: bookEnabled } : {}),
      };
    }

    const curlEnabled = parseBoolAttr(this.getAttribute('curl-enabled'));
    const curlDuration = this.getAttribute('curl-duration');
    const backsideMode = this.getAttribute('backside-mode') as BacksideMode | null;
    if (curlEnabled !== undefined || curlDuration || backsideMode) {
      attrConfig.curl = {
        ...(this.customConfig.curl ?? {}),
        ...(curlEnabled !== undefined ? { enabled: curlEnabled } : {}),
        ...(curlDuration ? { duration: Number(curlDuration) } : {}),
        ...(backsideMode ? { backsideMode } : {}),
      };
    }

    const theme = this.getAttribute('theme') as ThemeMode | null;
    if (theme) attrConfig.theme = theme;

    const pageDarkAttr = this.getAttribute('page-dark-mode');
    if (pageDarkAttr !== null) {
      if (pageDarkAttr === 'auto') {
        attrConfig.pageDarkMode = 'auto';
      } else {
        const parsed = parseBoolAttr(pageDarkAttr);
        if (parsed !== undefined) attrConfig.pageDarkMode = parsed;
      }
    }

    const pdfOnly = parseBoolAttr(this.getAttribute('pdf-only'));
    if (pdfOnly !== undefined) attrConfig.pdfOnly = pdfOnly;

    const transparent = parseBoolAttr(this.getAttribute('transparent'));
    if (transparent !== undefined) attrConfig.transparent = transparent;

    const stagePadding = this.getAttribute('stage-padding');
    if (stagePadding !== null && stagePadding !== '') {
      attrConfig.stagePadding = Number(stagePadding);
    }

    const editable = parseBoolAttr(this.getAttribute('editable'));
    if (editable !== undefined) {
      attrConfig.annotations = {
        ...(this.customConfig.annotations ?? {}),
        editable,
      };
    }

    const copyrightAttr = parseBoolAttr(this.getAttribute('copyright'));
    const copyrightTextAttr = this.getAttribute('copyright-text');
    if (copyrightAttr !== undefined || copyrightTextAttr !== null) {
      const baseCopyright =
        typeof this.customConfig.copyright === 'object'
          ? this.customConfig.copyright
          : {};
      attrConfig.copyright = {
        ...baseCopyright,
        ...(copyrightAttr !== undefined ? { enabled: copyrightAttr } : {}),
        ...(copyrightTextAttr !== null ? { text: copyrightTextAttr } : {}),
      };
    }

    const toolbar = this.getAttribute('toolbar');
    if (toolbar !== null) {
      const parsedBool = parseBoolAttr(toolbar);
      attrConfig.controls = {
        ...(this.customConfig.controls ?? {}),
        toolbar:
          parsedBool !== undefined ? parsedBool : (toolbar as ToolbarPosition),
      };
    }

    const width = this.getAttribute('width');
    if (width) attrConfig.width = width;

    const height = this.getAttribute('height');
    if (height) attrConfig.height = height;

    return {
      ...this.customConfig,
      ...attrConfig,
      book: attrConfig.book ?? this.customConfig.book,
      curl: attrConfig.curl ?? this.customConfig.curl,
      controls: attrConfig.controls ?? this.customConfig.controls,
    };
  }

  public load(source: PdfSource): Promise<void> {
    if (!this.viewerInstance) return Promise.resolve();
    return this.viewerInstance.load(source);
  }

  public nextPage(): Promise<void> {
    return this.viewerInstance?.nextPage() ?? Promise.resolve();
  }

  public prevPage(): Promise<void> {
    return this.viewerInstance?.prevPage() ?? Promise.resolve();
  }

  public goToPage(page: number): Promise<void> {
    return this.viewerInstance?.goToPage(page) ?? Promise.resolve();
  }

  public goToCover(which: 'front' | 'back' = 'front'): Promise<void> {
    return this.viewerInstance?.goToCover(which) ?? Promise.resolve();
  }

  public setZoom(zoom: number): void {
    this.viewerInstance?.setZoom(zoom);
  }

  public setMode(mode: ViewMode): void {
    this.viewerInstance?.setMode(mode);
  }

  public updateConfig(partial: Partial<ViewerConfig>): void {
    this.customConfig = { ...this.customConfig, ...partial };
    this.viewerInstance?.updateConfig(partial);
  }

  public setEditMode(enabled: boolean): void {
    this.viewerInstance?.setEditMode(enabled);
  }

  public setAnnotationTool(tool: AnnotationTool): void {
    this.viewerInstance?.setAnnotationTool(tool);
  }

  public setAnnotationColor(color: string): void {
    this.viewerInstance?.setAnnotationColor(color);
  }

  public getAnnotations(): PdfAnnotation[] {
    return this.viewerInstance?.getAnnotations() ?? [];
  }

  public exportAnnotations(): string {
    return this.viewerInstance?.exportAnnotations() ?? '[]';
  }

  public setPageDarkMode(pageDarkMode: ViewerConfig['pageDarkMode']): void {
    this.viewerInstance?.setPageDarkMode(pageDarkMode);
  }

  public setPdfOnly(pdfOnly: boolean): void {
    this.viewerInstance?.setPdfOnly(pdfOnly);
  }

  public search(query: string): Promise<SearchMatch[]> {
    return this.viewerInstance?.search(query) ?? Promise.resolve([]);
  }

  public nextSearchResult(): void {
    this.viewerInstance?.nextSearchResult();
  }

  public prevSearchResult(): void {
    this.viewerInstance?.prevSearchResult();
  }

  public clearSearch(): void {
    this.viewerInstance?.clearSearch();
  }

  public toggleSearch(force?: boolean): void {
    this.viewerInstance?.toggleSearch(force);
  }
}

export function registerUniversalPdfViewer(
  tagName = 'universal-pdf-viewer',
): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, UniversalPdfViewerElement);
  }
}

registerUniversalPdfViewer();
