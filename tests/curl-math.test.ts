import { describe, expect, it } from 'vitest';
import { computeCurlGeometry, getAnimatedCurlPointer } from '../src/core/curl-math';

describe('computeCurlGeometry', () => {
  it('returns inactive curl when pointer is at the rest corner', () => {
    const geom = computeCurlGeometry(400, 600, 'bottom-right', { x: 400, y: 600 });
    expect(geom.active).toBe(false);
    expect(geom.progress).toBe(0);
    expect(geom.flapPolygon).toHaveLength(0);
  });

  it('constrains pointer to spine radius when dragged beyond page width', () => {
    const geom = computeCurlGeometry(400, 600, 'bottom-right', { x: -600, y: 600 }, true);
    expect(geom.active).toBe(true);
    // Spine corner is (0, 600); max radius is W = 400, so pointer.x >= -400
    expect(geom.pointer.x).toBeGreaterThanOrEqual(-400.001);
    expect(geom.progress).toBeCloseTo(1, 2);
  });

  it('produces non-empty kept, peeled, and flap polygons during mid-curl', () => {
    const geom = computeCurlGeometry(400, 600, 'bottom-right', { x: 240, y: 520 }, true);
    expect(geom.active).toBe(true);
    expect(geom.keptPolygon.length).toBeGreaterThanOrEqual(3);
    expect(geom.peeledPolygon.length).toBeGreaterThanOrEqual(3);
    expect(geom.flapPolygon.length).toBe(geom.peeledPolygon.length);
    expect(geom.foldSegment).not.toBeNull();
  });

  it('maps backside transform without mirroring (determinant = +1)', () => {
    const geom = computeCurlGeometry(400, 600, 'bottom-right', { x: 220, y: 490 }, true);
    const [a, b, c, d] = geom.backsideTransform;
    const det = a * d - b * c;
    expect(det).toBeCloseTo(1, 5);
  });

  it('maps backside transform cleanly for left-side flips too', () => {
    const geom = computeCurlGeometry(400, 600, 'bottom-left', { x: 180, y: 510 }, true);
    expect(geom.active).toBe(true);
    expect(geom.side).toBe('left');
    const [a, b, c, d] = geom.backsideTransform;
    const det = a * d - b * c;
    expect(det).toBeCloseTo(1, 5);
  });

  it('generates smooth arc points for programmatic animation', () => {
    const start = getAnimatedCurlPointer(400, 600, 'bottom-right', 0);
    const mid = getAnimatedCurlPointer(400, 600, 'bottom-right', 0.5);
    const end = getAnimatedCurlPointer(400, 600, 'bottom-right', 1);
    expect(start).toEqual({ x: 400, y: 600 });
    expect(mid.x).toBeCloseTo(0, 5);
    expect(mid.y).toBeLessThan(600);
    expect(end.x).toBeCloseTo(-400, 5);
    expect(end.y).toBeCloseTo(600, 5);
  });
});
