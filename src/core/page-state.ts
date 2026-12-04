import type { PdfSource } from '../types';
import type { SpreadKind } from './spread';

export interface SavedPagePosition {
  page: number;
  spreadKind?: SpreadKind;
}

const STORAGE_PREFIX = 'upv:page:';

export function getSourcePersistenceKey(
  source: PdfSource | undefined,
  currentHref?: string,
): string | null {
  if (!source) return null;

  let rawId: string | null = null;

  if (typeof source === 'string') {
    if (source.startsWith('blob:') || source.startsWith('data:')) {
      rawId = currentHref ? `inline:${safeUrlPath(currentHref)}` : null;
    } else if (currentHref) {
      try {
        const u = new URL(source, currentHref);
        rawId = `${u.origin}${u.pathname}${u.search}`;
      } catch {
        rawId = source;
      }
    } else {
      rawId = source;
    }
  } else if (source instanceof URL) {
    rawId = `${source.origin}${source.pathname}${source.search}`;
  } else if (typeof File !== 'undefined' && source instanceof File) {
    rawId = `file:${source.name}:${source.size}:${source.lastModified}`;
  } else if (typeof source === 'object') {
    if ('url' in source && typeof source.url === 'string') {
      if (currentHref) {
        try {
          const u = new URL(source.url, currentHref);
          rawId = `${u.origin}${u.pathname}${u.search}`;
        } catch {
          rawId = source.url;
        }
      } else {
        rawId = source.url;
      }
    } else if (currentHref) {
      rawId = `bin:${safeUrlPath(currentHref)}`;
    }
  }

  return rawId ? `${STORAGE_PREFIX}${rawId}` : null;
}

function safeUrlPath(href: string): string {
  try {
    const u = new URL(href);
    return `${u.origin}${u.pathname}${u.search}`;
  } catch {
    return href;
  }
}

export function isSamePdfSource(a?: PdfSource, b?: PdfSource): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (typeof a === 'string' && b instanceof URL) return a === b.toString();
  if (a instanceof URL && typeof b === 'string') return a.toString() === b;
  if (a instanceof URL && b instanceof URL) return a.toString() === b.toString();
  if (typeof a === 'object' && typeof b === 'object' && 'url' in a && 'url' in b) {
    return (
      a.url === b.url &&
      Boolean(a.withCredentials) === Boolean(b.withCredentials) &&
      JSON.stringify(a.httpHeaders ?? null) === JSON.stringify(b.httpHeaders ?? null)
    );
  }
  return false;
}

export function parseUrlPageTarget(href: string): SavedPagePosition | null {
  try {
    const url = new URL(href, 'http://localhost');
    const hashRaw = url.hash.replace(/^#/, '');
    if (hashRaw) {
      const hashParams = new URLSearchParams(hashRaw);
      const cover = hashParams.get('cover');
      if (cover === 'front') return { page: 1, spreadKind: 'closed-front' };
      if (cover === 'back') return { page: Number.MAX_SAFE_INTEGER, spreadKind: 'closed-back' };
      const pStr = hashParams.get('page') ?? hashParams.get('p');
      if (pStr) {
        const p = parseInt(pStr, 10);
        if (!Number.isNaN(p) && p >= 1) {
          return { page: p, spreadKind: 'open' };
        }
      }
    }
    const qPage = url.searchParams.get('page');
    if (qPage) {
      const p = parseInt(qPage, 10);
      if (!Number.isNaN(p) && p >= 1) {
        return { page: p, spreadKind: 'open' };
      }
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

export function loadSavedPagePosition(key: string | null): SavedPagePosition | null {
  if (!key) return null;
  for (const store of getAvailableStorages()) {
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<SavedPagePosition>;
      if (typeof parsed.page === 'number' && parsed.page >= 1) {
        return {
          page: Math.floor(parsed.page),
          spreadKind: parsed.spreadKind,
        };
      }
    } catch {
      // Ignore storage access/parse errors
    }
  }
  return null;
}

export function savePagePosition(
  key: string | null,
  pos: SavedPagePosition,
): void {
  if (!key) return;
  const payload = JSON.stringify({
    page: Math.max(1, Math.floor(pos.page)),
    spreadKind: pos.spreadKind,
  });
  for (const store of getAvailableStorages()) {
    try {
      store.setItem(key, payload);
    } catch {
      // Ignore quota / security errors
    }
  }
}

export function syncHashPagePosition(pos: SavedPagePosition): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    hashParams.delete('cover');
    hashParams.delete('page');
    if (pos.spreadKind === 'closed-front') {
      hashParams.set('cover', 'front');
    } else if (pos.spreadKind === 'closed-back') {
      hashParams.set('cover', 'back');
    } else {
      hashParams.set('page', String(Math.max(1, Math.floor(pos.page))));
    }
    const nextHash = `#${hashParams.toString()}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${nextHash}`,
      );
    }
  } catch {
    // Ignore history API restrictions in sandboxed iframes/custom schemes
  }
}

function getAvailableStorages(): Storage[] {
  const list: Storage[] = [];
  try {
    if (typeof sessionStorage !== 'undefined') list.push(sessionStorage);
  } catch {
    // Ignore
  }
  try {
    if (typeof localStorage !== 'undefined') list.push(localStorage);
  } catch {
    // Ignore
  }
  return list;
}
