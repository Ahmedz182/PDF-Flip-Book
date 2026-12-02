import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { PdfFlipbookViewer } from '../core/viewer';
import type {
  AnnotationTool,
  PdfAnnotation,
  PdfSource,
  SearchMatch,
  ViewMode,
  ViewerConfig,
} from '../types';

export interface PdfFlipbookProps extends ViewerConfig {
  style?: React.CSSProperties;
}

export interface PdfFlipbookHandle {
  nextPage: () => Promise<void>;
  prevPage: () => Promise<void>;
  goToPage: (page: number) => Promise<void>;
  goToCover: (which?: 'front' | 'back') => Promise<void>;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setMode: (mode: ViewMode) => void;
  setPageDarkMode: (pageDarkMode: ViewerConfig['pageDarkMode']) => void;
  setPdfOnly: (pdfOnly: boolean) => void;
  setEditMode: (enabled: boolean) => void;
  setAnnotationTool: (tool: AnnotationTool) => void;
  setAnnotationColor: (color: string) => void;
  getAnnotations: () => PdfAnnotation[];
  setAnnotations: (annotations: PdfAnnotation[]) => void;
  addAnnotation: (
    annotation: Omit<PdfAnnotation, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ) => PdfAnnotation | undefined;
  deleteAnnotation: (id: string) => boolean;
  clearPageAnnotations: (page?: number) => boolean;
  undoAnnotation: () => boolean;
  redoAnnotation: () => boolean;
  exportAnnotations: () => string;
  search: (query: string) => Promise<SearchMatch[]>;
  nextSearchResult: () => void;
  prevSearchResult: () => void;
  clearSearch: () => void;
  toggleSearch: (force?: boolean) => void;
  toggleThumbnails: (force?: boolean) => void;
  toggleFullscreen: () => Promise<void>;
  download: (filename?: string) => Promise<void>;
  print: () => Promise<void>;
  load: (source: PdfSource) => Promise<void>;
  updateConfig: (partial: Partial<ViewerConfig>) => void;
  getViewer: () => PdfFlipbookViewer | null;
}

export const PdfFlipbook = forwardRef<PdfFlipbookHandle, PdfFlipbookProps>(
  function PdfFlipbook({ style, ...config }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewerRef = useRef<PdfFlipbookViewer | null>(null);
    const initialConfigRef = useRef<ViewerConfig>(config);

    useEffect(() => {
      if (!containerRef.current) return;
      const viewer = new PdfFlipbookViewer(
        containerRef.current,
        initialConfigRef.current,
      );
      viewerRef.current = viewer;

      return () => {
        viewerRef.current = null;
        void viewer.destroy();
      };
    }, []);

    useEffect(() => {
      if (viewerRef.current) {
        viewerRef.current.updateConfig(config);
      }
    });

    useImperativeHandle(ref, () => ({
      nextPage: () => viewerRef.current?.nextPage() ?? Promise.resolve(),
      prevPage: () => viewerRef.current?.prevPage() ?? Promise.resolve(),
      goToPage: (page: number) =>
        viewerRef.current?.goToPage(page) ?? Promise.resolve(),
      goToCover: (which?: 'front' | 'back') =>
        viewerRef.current?.goToCover(which) ?? Promise.resolve(),
      setZoom: (zoom: number) => viewerRef.current?.setZoom(zoom),
      zoomIn: () => viewerRef.current?.zoomIn(),
      zoomOut: () => viewerRef.current?.zoomOut(),
      setMode: (mode: ViewMode) => viewerRef.current?.setMode(mode),
      setPageDarkMode: (pageDarkMode: ViewerConfig['pageDarkMode']) =>
        viewerRef.current?.setPageDarkMode(pageDarkMode),
      setPdfOnly: (pdfOnly: boolean) => viewerRef.current?.setPdfOnly(pdfOnly),
      setEditMode: (enabled: boolean) => viewerRef.current?.setEditMode(enabled),
      setAnnotationTool: (tool: AnnotationTool) =>
        viewerRef.current?.setAnnotationTool(tool),
      setAnnotationColor: (color: string) =>
        viewerRef.current?.setAnnotationColor(color),
      getAnnotations: () => viewerRef.current?.getAnnotations() ?? [],
      setAnnotations: (annotations: PdfAnnotation[]) =>
        viewerRef.current?.setAnnotations(annotations),
      addAnnotation: (ann) => viewerRef.current?.addAnnotation(ann),
      deleteAnnotation: (id: string) =>
        viewerRef.current?.deleteAnnotation(id) ?? false,
      clearPageAnnotations: (page?: number) =>
        viewerRef.current?.clearPageAnnotations(page) ?? false,
      undoAnnotation: () => viewerRef.current?.undoAnnotation() ?? false,
      redoAnnotation: () => viewerRef.current?.redoAnnotation() ?? false,
      exportAnnotations: () => viewerRef.current?.exportAnnotations() ?? '[]',
      search: (query: string) =>
        viewerRef.current?.search(query) ?? Promise.resolve([]),
      nextSearchResult: () => viewerRef.current?.nextSearchResult(),
      prevSearchResult: () => viewerRef.current?.prevSearchResult(),
      clearSearch: () => viewerRef.current?.clearSearch(),
      toggleSearch: (force?: boolean) => viewerRef.current?.toggleSearch(force),
      toggleThumbnails: (force?: boolean) =>
        viewerRef.current?.toggleThumbnails(force),
      toggleFullscreen: () =>
        viewerRef.current?.toggleFullscreen() ?? Promise.resolve(),
      download: (filename?: string) =>
        viewerRef.current?.download(filename) ?? Promise.resolve(),
      print: () => viewerRef.current?.print() ?? Promise.resolve(),
      load: (source: PdfSource) =>
        viewerRef.current?.load(source) ?? Promise.resolve(),
      updateConfig: (partial: Partial<ViewerConfig>) =>
        viewerRef.current?.updateConfig(partial),
      getViewer: () => viewerRef.current,
    }));

    return (
      <div
        ref={containerRef}
        style={{
          width: config.width ?? '100%',
          height: config.height ?? '100%',
          ...style,
        }}
      />
    );
  },
);

export function usePdfFlipbook() {
  return useRef<PdfFlipbookHandle | null>(null);
}

export default PdfFlipbook;
