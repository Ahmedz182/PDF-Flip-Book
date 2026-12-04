import { describe, expect, it } from 'vitest';
import {
  getSourcePersistenceKey,
  isSamePdfSource,
  loadSavedPagePosition,
  parseUrlPageTarget,
  savePagePosition,
} from '../src/core/page-state';

describe('page-state persistence', () => {
  it('parses URL hash and query page/cover targets for link refreshes', () => {
    expect(parseUrlPageTarget('https://example.com/book#page=4')).toEqual({
      page: 4,
      spreadKind: 'open',
    });
    expect(parseUrlPageTarget('https://example.com/book?page=7')).toEqual({
      page: 7,
      spreadKind: 'open',
    });
    expect(parseUrlPageTarget('https://example.com/book#cover=front')).toEqual({
      page: 1,
      spreadKind: 'closed-front',
    });
    expect(parseUrlPageTarget('https://example.com/book#cover=back')).toEqual({
      page: Number.MAX_SAFE_INTEGER,
      spreadKind: 'closed-back',
    });
    expect(parseUrlPageTarget('https://example.com/book')).toBeNull();
  });

  it('derives stable storage keys per source across reloads', () => {
    const k1 = getSourcePersistenceKey('./sample.pdf', 'http://localhost:5173/#page=3');
    const k2 = getSourcePersistenceKey('./sample.pdf', 'http://localhost:5173/');
    expect(k1).toBe(k2);
    expect(k1).toBe('upv:page:http://localhost:5173/sample.pdf');
  });

  it('compares PDF sources by value for URL objects to prevent accidental resets', () => {
    expect(isSamePdfSource('/a.pdf', '/a.pdf')).toBe(true);
    expect(isSamePdfSource({ url: '/a.pdf' }, { url: '/a.pdf' })).toBe(true);
    expect(isSamePdfSource({ url: '/a.pdf' }, { url: '/b.pdf' })).toBe(false);
    expect(isSamePdfSource('https://x.test/a.pdf', new URL('https://x.test/a.pdf'))).toBe(true);
  });

  it('saves and loads page positions safely when storage is available', () => {
    const store = new Map<string, string>();
    const prevSession = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    try {
      const key = 'upv:page:test-doc';
      savePagePosition(key, { page: 5, spreadKind: 'open' });
      expect(loadSavedPagePosition(key)).toEqual({ page: 5, spreadKind: 'open' });
    } finally {
      if (prevSession === undefined) {
        delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
      } else {
        Object.defineProperty(globalThis, 'sessionStorage', {
          configurable: true,
          value: prevSession,
        });
      }
    }
  });
});
