import { describe, expect, it } from 'vitest';
import {
  AnnotationStore,
  hitTestAnnotation,
  moveAnnotation,
  snapSelectionToTextRects,
} from '../src/core/annotations';

describe('AnnotationStore & helpers', () => {
  it('supports add, update, undo, redo, and clearPage', () => {
    const store = new AnnotationStore();
    const added = store.add({
      page: 2,
      type: 'highlight',
      color: '#fde047',
      rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.03 }],
    });

    expect(store.getForPage(2)).toHaveLength(1);
    expect(store.canUndo()).toBe(true);

    store.update(added.id, { color: '#86efac' });
    expect(store.getById(added.id)?.color).toBe('#86efac');

    expect(store.undo()).toBe(true);
    expect(store.getById(added.id)?.color).toBe('#fde047');

    expect(store.redo()).toBe(true);
    expect(store.getById(added.id)?.color).toBe('#86efac');

    expect(store.clearPage(2)).toBe(true);
    expect(store.getForPage(2)).toHaveLength(0);
  });

  it('snaps drag highlight onto contiguous PDF text line rects', () => {
    const textRects = [
      { x: 0.1, y: 0.2, w: 0.12, h: 0.025 },
      { x: 0.23, y: 0.2, w: 0.15, h: 0.025 },
      { x: 0.1, y: 0.28, w: 0.2, h: 0.025 },
    ];
    const snapped = snapSelectionToTextRects(
      { x: 0.09, y: 0.19, w: 0.3, h: 0.04 },
      textRects,
    );

    expect(snapped).toHaveLength(1);
    expect(snapped[0].x).toBeCloseTo(0.1, 4);
    expect(snapped[0].w).toBeCloseTo(0.28, 4);
  });

  it('hit tests and moves annotations in normalized coordinates', () => {
    const store = new AnnotationStore();
    const note = store.add({
      page: 1,
      type: 'note',
      color: '#fde047',
      x: 0.4,
      y: 0.5,
      text: 'Check this paragraph',
    });

    const hit = hitTestAnnotation(store.getForPage(1), 0.41, 0.51);
    expect(hit?.id).toBe(note.id);

    const moved = moveAnnotation(note, 0.1, -0.2);
    expect(moved.x).toBeCloseTo(0.5, 4);
    expect(moved.y).toBeCloseTo(0.3, 4);
  });
});
