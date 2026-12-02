import { describe, expect, it } from 'vitest';
import {
  buildSpreads,
  findSpreadIndexForPage,
  getPrimaryPageOfSpread,
} from '../src/core/spread';

describe('buildSpreads', () => {
  it('adds generated front-cover and back-cover spreads around all PDF pages', () => {
    const spreads = buildSpreads(6, 'book', true, false, true, 'auto', 'generated');
    expect(spreads).toHaveLength(5);
    expect(spreads[0]).toMatchObject({ kind: 'closed-front', visual: [null, 'front-cover'] });
    expect(spreads[1]).toMatchObject({ kind: 'open', visual: [1, 2] });
    expect(spreads[2]).toMatchObject({ kind: 'open', visual: [3, 4] });
    expect(spreads[3]).toMatchObject({ kind: 'open', visual: [5, 6] });
    expect(spreads[4]).toMatchObject({ kind: 'closed-back', visual: ['back-cover', null] });
  });

  it('builds 2-page spreads without front cover when showCover is false', () => {
    const spreads = buildSpreads(5, 'book', false, false, true, 'auto', 'generated');
    expect(spreads).toHaveLength(3);
    expect(spreads[0]).toMatchObject({ kind: 'open', visual: [1, 2] });
    expect(spreads[1]).toMatchObject({ kind: 'open', visual: [3, 4] });
    expect(spreads[2]).toMatchObject({ kind: 'closed-back', visual: [5, null] });
  });

  it('closes cleanly at start and end in first-page coverMode', () => {
    const spreads = buildSpreads(6, 'book', true, false, true, 'auto', 'first-page');
    expect(spreads).toHaveLength(4);
    expect(spreads[0]).toMatchObject({ kind: 'closed-front', visual: [null, 1] });
    expect(spreads[1]).toMatchObject({ kind: 'open', visual: [2, 3] });
    expect(spreads[2]).toMatchObject({ kind: 'open', visual: [4, 5] });
    expect(spreads[3]).toMatchObject({ kind: 'closed-back', visual: [6, null] });
  });

  it('appends back-cover in first-page mode on odd page count', () => {
    const spreads = buildSpreads(5, 'book', true, false, true, 'auto', 'first-page');
    expect(spreads).toHaveLength(4);
    expect(spreads[0]).toMatchObject({ kind: 'closed-front', visual: [null, 1] });
    expect(spreads[1]).toMatchObject({ kind: 'open', visual: [2, 3] });
    expect(spreads[2]).toMatchObject({ kind: 'open', visual: [4, 5] });
    expect(spreads[3]).toMatchObject({ kind: 'closed-back', visual: ['back-cover', null] });
  });

  it('reverses visual slots in RTL book mode', () => {
    const spreads = buildSpreads(4, 'book', false, true, false, false, 'none');
    expect(spreads[0].logical).toEqual([1, 2]);
    expect(spreads[0].visual).toEqual([2, 1]);
    expect(spreads[1].visual).toEqual([4, 3]);
  });

  it('builds single-mode spreads with generated front and back covers', () => {
    const spreads = buildSpreads(3, 'single', true, false, true, 'auto', 'generated');
    expect(spreads).toHaveLength(5);
    expect(spreads[0]).toMatchObject({ kind: 'single', visual: ['front-cover', null] });
    expect(spreads[1]).toMatchObject({ kind: 'single', visual: [1, null] });
    expect(spreads[3]).toMatchObject({ kind: 'single', visual: [3, null] });
    expect(spreads[4]).toMatchObject({ kind: 'single', visual: ['back-cover', null] });
  });

  it('finds correct spread index and primary page', () => {
    const spreads = buildSpreads(6, 'book', true, false, true, 'auto', 'generated');
    expect(findSpreadIndexForPage(spreads, 4)).toBe(2);
    expect(getPrimaryPageOfSpread(spreads[2])).toBe(3);
  });
});
