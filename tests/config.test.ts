import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, mergeConfig } from '../src/core/config';
import { splitCopyrightSegments } from '../src/core/copyright-links';

describe('mergeConfig', () => {
  it('deep merges nested config objects while preserving defaults', () => {
    const cfg = mergeConfig({
      book: { coverColor: '#1e3a5f' },
      curl: { duration: 450 },
      pageDarkMode: true,
      pdfOnly: true,
    });

    expect(cfg.book.coverColor).toBe('#1e3a5f');
    expect(DEFAULT_CONFIG.book.coverColor).toBe('#141518');
    expect(cfg.book.enabled).toBe(DEFAULT_CONFIG.book.enabled);
    expect(cfg.book.closeAtEnds).toBe(true);
    expect(cfg.curl.duration).toBe(450);
    expect(cfg.curl.backsideMode).toBe('next-page');
    expect(cfg.pageDarkMode.enabled).toBe(true);
    expect(cfg.pageDarkMode.style).toBe('smart');
    expect(cfg.pdfOnly).toBe(true);
    expect(cfg.copyright.enabled).toBe(true);
    expect(cfg.copyright.showAtEnd).toBe(true);
    expect(cfg.copyright.showOnPages).toBe(false);
    expect(cfg.controls.showSearch).toBe(true);
    expect(cfg.labels.searchPlaceholder).toBe('Search in PDF…');
    expect(cfg.zoom.min).toBe(0.5);
    expect(cfg.zoom.max).toBe(5);
    expect(cfg.zoom.step).toBe(0.25);
    expect(mergeConfig({ theme: 'yellow' }).theme).toBe('yellow');
  });

  it('supports string and boolean shorthands for copyright', () => {
    const custom = mergeConfig({ copyright: '© Custom Corp' });
    expect(custom.copyright.enabled).toBe(true);
    expect(custom.copyright.text).toBe('© Custom Corp');

    const disabled = mergeConfig({ copyright: false });
    expect(disabled.copyright.enabled).toBe(false);
  });

  it('clamps out-of-range numeric configuration safely', () => {
    const cfg = mergeConfig({
      initialPage: -5,
      book: { spineShadow: 5, coverPadding: -10 },
      curl: { duration: 10, snapThreshold: 2 },
      zoom: { min: 0.1, max: 20, initial: 100 },
      pageDarkMode: { invert: 5, brightness: 0.1, contrast: 9 },
      annotations: { strokeWidth: 99, highlightOpacity: 2 },
    });

    expect(cfg.initialPage).toBe(1);
    expect(cfg.book.spineShadow).toBe(1);
    expect(cfg.book.coverPadding).toBe(0);
    expect(cfg.curl.duration).toBe(100);
    expect(cfg.curl.snapThreshold).toBe(0.9);
    expect(cfg.zoom.min).toBe(0.25);
    expect(cfg.zoom.max).toBe(6);
    expect(cfg.zoom.initial).toBe(6);
    expect(cfg.pageDarkMode.invert).toBe(1);
    expect(cfg.pageDarkMode.brightness).toBe(0.4);
    expect(cfg.pageDarkMode.contrast).toBe(1.6);
    expect(cfg.annotations.strokeWidth).toBe(24);
    expect(cfg.annotations.highlightOpacity).toBe(0.9);
  });

  it('splits default copyright text into clickable name URL and email mailto segments', () => {
    const segments = splitCopyrightSegments(DEFAULT_CONFIG.copyright);
    expect(segments).toEqual([
      { text: '© 2026 ' },
      { text: 'Ahmed Fayyaz', url: 'https://ahmedfayyaz.vercel.app' },
      { text: ' · ' },
      { text: 'iamahmedfayyaz@gmail.com', url: 'mailto:iamahmedfayyaz@gmail.com' },
    ]);
  });
});
