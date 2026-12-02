import type { ResolvedViewMode } from '../types';
import type { BookCoverMode } from '../types';

export type PageSlot = number | 'front-cover' | 'back-cover' | null;
export type SpreadKind = 'single' | 'closed-front' | 'open' | 'closed-back';

export interface SpreadInfo {
  index: number;
  kind: SpreadKind;
  /** [leftPage, rightPage] in visual order. */
  visual: [PageSlot, PageSlot];
  /** [firstPage, secondPage] in logical reading order. */
  logical: [PageSlot, PageSlot];
}

export function buildSpreads(
  totalPages: number,
  mode: ResolvedViewMode,
  showCover: boolean,
  rtl: boolean,
  closeAtEnds = true,
  closedBackCover: boolean | 'auto' = 'auto',
  coverMode: BookCoverMode = 'generated',
): SpreadInfo[] {
  if (totalPages <= 0) return [];

  const spreads: SpreadInfo[] = [];
  const effectiveCoverMode: BookCoverMode = showCover ? coverMode : 'none';

  if (mode === 'single') {
    if (effectiveCoverMode === 'generated' || effectiveCoverMode === 'image') {
      spreads.push({
        index: 0,
        kind: 'single',
        visual: ['front-cover', null],
        logical: ['front-cover', null],
      });
    }
    for (let p = 1; p <= totalPages; p++) {
      spreads.push({
        index: spreads.length,
        kind: 'single',
        visual: [p, null],
        logical: [p, null],
      });
    }
    if (
      (effectiveCoverMode === 'generated' || effectiveCoverMode === 'image') &&
      (closedBackCover === true || closedBackCover === 'auto')
    ) {
      spreads.push({
        index: spreads.length,
        kind: 'single',
        visual: ['back-cover', null],
        logical: ['back-cover', null],
      });
    }
    return spreads;
  }

  let cursor = 1;

  if (effectiveCoverMode === 'generated' || effectiveCoverMode === 'image') {
    const logical: [PageSlot, PageSlot] = [null, 'front-cover'];
    const visual: [PageSlot, PageSlot] = rtl
      ? ['front-cover', null]
      : [null, 'front-cover'];
    spreads.push({
      index: 0,
      kind: closeAtEnds ? 'closed-front' : 'open',
      logical,
      visual,
    });
  } else if (effectiveCoverMode === 'first-page') {
    const logical: [PageSlot, PageSlot] = [null, 1];
    const visual: [PageSlot, PageSlot] = rtl ? [1, null] : [null, 1];
    spreads.push({
      index: 0,
      kind: closeAtEnds ? 'closed-front' : 'open',
      logical,
      visual,
    });
    cursor = 2;
  }

  while (cursor <= totalPages) {
    const p1: PageSlot = cursor;
    const p2: PageSlot = cursor + 1 <= totalPages ? cursor + 1 : null;
    const logical: [PageSlot, PageSlot] = [p1, p2];
    const visual: [PageSlot, PageSlot] = rtl ? [p2, p1] : [p1, p2];
    const isTrailingSingle =
      p2 === null && effectiveCoverMode === 'first-page';
    spreads.push({
      index: spreads.length,
      kind:
        isTrailingSingle && closeAtEnds
          ? 'closed-back'
          : p2 === null && effectiveCoverMode === 'none' && closeAtEnds
            ? 'closed-back'
            : 'open',
      logical,
      visual,
    });
    cursor += 2;
  }

  const shouldAddDedicatedBack =
    effectiveCoverMode === 'generated' || effectiveCoverMode === 'image'
      ? closedBackCover !== false
      : closeAtEnds &&
        (closedBackCover === true ||
          (closedBackCover === 'auto' && effectiveCoverMode === 'first-page')) &&
        spreads.length > 0 &&
        spreads[spreads.length - 1].kind === 'open';

  if (shouldAddDedicatedBack) {
    const logical: [PageSlot, PageSlot] = ['back-cover', null];
    const visual: [PageSlot, PageSlot] = rtl
      ? [null, 'back-cover']
      : ['back-cover', null];
    spreads.push({
      index: spreads.length,
      kind: closeAtEnds ? 'closed-back' : 'open',
      logical,
      visual,
    });
  }

  return spreads;
}

export function findSpreadIndexForPage(
  spreads: SpreadInfo[],
  pageNumber: number,
): number {
  if (spreads.length === 0) return 0;
  const clamped = Math.max(1, pageNumber);
  const idx = spreads.findIndex(
    (s) => s.logical[0] === clamped || s.logical[1] === clamped,
  );
  return idx >= 0 ? idx : 0;
}

export function getPrimaryPageOfSpread(
  spread: SpreadInfo,
  totalPages = 1,
): number {
  if (typeof spread.logical[0] === 'number') return spread.logical[0];
  if (typeof spread.logical[1] === 'number') return spread.logical[1];
  if (spread.logical[1] === 'front-cover' || spread.logical[0] === 'front-cover') {
    return 1;
  }
  return Math.max(1, totalPages);
}
