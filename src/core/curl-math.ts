export interface Point {
  x: number;
  y: number;
}

export type FlipSide = 'right' | 'left';
export type CornerAnchor = 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left';

export interface CurlGeometry {
  /** Whether a visible curl exists (false when drag is at rest corner). */
  active: boolean;
  /** Which side of the book spine is turning ('right' flips right->left, 'left' flips left->right). */
  side: FlipSide;
  /** Corner anchor being lifted. */
  corner: CornerAnchor;
  /** Clamped pointer position in local page coordinates [0..W, 0..H]. */
  pointer: Point;
  /** Original corner position in local page coordinates. */
  cornerPoint: Point;
  /** Midpoint on the fold line. */
  foldMidpoint: Point;
  /** Unit normal pointing from kept area toward the corner (peeled side). */
  foldNormal: Point;
  /** Fold line endpoints clipped to the turning page rectangle (for crease drawing). */
  foldSegment: [Point, Point] | null;
  /** Polygon of the remaining un-peeled front page in local page coordinates. */
  keptPolygon: Point[];
  /** Polygon of the peeled region (revealing the next page underneath) in local page coordinates. */
  peeledPolygon: Point[];
  /** Polygon of the curled flap (peeledPolygon reflected across the fold line) in local page coordinates. */
  flapPolygon: Point[];
  /**
   * 2D affine matrix [a, b, c, d, e, f] compatible with CanvasRenderingContext2D.transform()
   * mapping backside page coordinates (0..W, 0..H) directly onto the curled flap!
   */
  backsideTransform: [number, number, number, number, number, number];
  /** Normalized progress 0..1 of how far the page has turned across the spine. */
  progress: number;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clampToCircle(point: Point, center: Point, radius: number): Point {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d <= radius || d === 0) return point;
  const scale = radius / d;
  return {
    x: center.x + dx * scale,
    y: center.y + dy * scale,
  };
}

/**
 * Sutherland-Hodgman half-plane clipping.
 * Keeps points where ((p - origin) . normal) <= 0 when keepNegative is true,
 * or >= 0 when keepNegative is false.
 */
function clipPolygonHalfPlane(
  poly: Point[],
  origin: Point,
  normal: Point,
  keepNegative: boolean,
): Point[] {
  if (poly.length === 0) return [];
  const sign = keepNegative ? -1 : 1;
  const evalFn = (p: Point) => ((p.x - origin.x) * normal.x + (p.y - origin.y) * normal.y) * sign;

  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const currVal = evalFn(curr);
    const prevVal = evalFn(prev);
    const currIn = currVal >= -1e-6;
    const prevIn = prevVal >= -1e-6;

    if (currIn !== prevIn) {
      const denom = prevVal - currVal;
      const t = Math.abs(denom) < 1e-9 ? 0 : prevVal / denom;
      out.push({
        x: prev.x + (curr.x - prev.x) * t,
        y: prev.y + (curr.y - prev.y) * t,
      });
    }
    if (currIn) {
      out.push(curr);
    }
  }
  return out;
}

function reflectPointAcrossLine(p: Point, origin: Point, unitNormal: Point): Point {
  const dot = (p.x - origin.x) * unitNormal.x + (p.y - origin.y) * unitNormal.y;
  return {
    x: p.x - 2 * dot * unitNormal.x,
    y: p.y - 2 * dot * unitNormal.y,
  };
}

function computeFoldSegment(
  w: number,
  h: number,
  origin: Point,
  normal: Point,
): [Point, Point] | null {
  // Line equation: (x - origin.x)*nx + (y - origin.y)*ny = 0
  const c = origin.x * normal.x + origin.y * normal.y;
  const hits: Point[] = [];
  const eps = 1e-5;

  if (Math.abs(normal.y) > eps) {
    const yAtLeft = (c - 0 * normal.x) / normal.y;
    if (yAtLeft >= -eps && yAtLeft <= h + eps) {
      hits.push({ x: 0, y: Math.min(h, Math.max(0, yAtLeft)) });
    }
    const yAtRight = (c - w * normal.x) / normal.y;
    if (yAtRight >= -eps && yAtRight <= h + eps) {
      hits.push({ x: w, y: Math.min(h, Math.max(0, yAtRight)) });
    }
  }

  if (Math.abs(normal.x) > eps) {
    const xAtTop = (c - 0 * normal.y) / normal.x;
    if (xAtTop >= -eps && xAtTop <= w + eps) {
      hits.push({ x: Math.min(w, Math.max(0, xAtTop)), y: 0 });
    }
    const xAtBottom = (c - h * normal.y) / normal.x;
    if (xAtBottom >= -eps && xAtBottom <= w + eps) {
      hits.push({ x: Math.min(w, Math.max(0, xAtBottom)), y: h });
    }
  }

  // Deduplicate close corner hits
  const unique: Point[] = [];
  for (const pt of hits) {
    if (!unique.some((u) => dist(u, pt) < 0.5)) {
      unique.push(pt);
    }
  }

  if (unique.length < 2) return null;
  return [unique[0], unique[1]];
}

/**
 * Computes exact spine-constrained 2D page-curl geometry in local page coordinates [0..W, 0..H].
 *
 * When side === 'right', the spine is at x = 0 and the outer edge is at x = W.
 * When side === 'left', the spine is at x = W and the outer edge is at x = 0.
 */
export function computeCurlGeometry(
  pageWidth: number,
  pageHeight: number,
  corner: CornerAnchor,
  rawPointer: Point,
  spineBound = true,
): CurlGeometry {
  const w = Math.max(1, pageWidth);
  const h = Math.max(1, pageHeight);
  const isRightSide = corner === 'top-right' || corner === 'bottom-right';
  const isBottom = corner === 'bottom-right' || corner === 'bottom-left';
  const side: FlipSide = isRightSide ? 'right' : 'left';

  // Work in canonical right-side coordinates (spine at x = 0, outer edge at x = w),
  // then mirror X back if side === 'left'.
  const toCanonicalX = (x: number) => (isRightSide ? x : w - x);

  const cy = isBottom ? h : 0;
  const canonicalCorner: Point = { x: w, y: cy };
  let p: Point = {
    x: toCanonicalX(rawPointer.x),
    y: rawPointer.y,
  };

  // Prevent pointer from going beyond outer edge on the rest side
  if (p.x > w) p.x = w;

  if (spineBound) {
    // 1. Constrain distance from active spine corner (0, cy) <= w
    p = clampToCircle(p, { x: 0, y: cy }, w);
    // 2. Constrain distance from opposite spine corner (0, h - cy) <= diagonal
    p = clampToCircle(p, { x: 0, y: h - cy }, Math.hypot(w, h));
  } else {
    // Single-page unbound curl: still keep pointer within reasonable horizontal sweep [-w, w]
    p.x = Math.max(-w, p.x);
    p.y = Math.max(-h * 0.4, Math.min(h * 1.4, p.y));
  }

  const dx = canonicalCorner.x - p.x;
  const dy = canonicalCorner.y - p.y;
  const d = Math.hypot(dx, dy);

  const pageRect: Point[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];

  if (d < 0.75) {
    const cornerPt = { x: toCanonicalX(canonicalCorner.x), y: canonicalCorner.y };
    return {
      active: false,
      side,
      corner,
      pointer: cornerPt,
      cornerPoint: cornerPt,
      foldMidpoint: cornerPt,
      foldNormal: { x: isRightSide ? 1 : -1, y: 0 },
      foldSegment: null,
      keptPolygon: pageRect,
      peeledPolygon: [],
      flapPolygon: [],
      backsideTransform: [1, 0, 0, 1, 0, 0],
      progress: 0,
    };
  }

  const canonicalNormal: Point = { x: dx / d, y: dy / d };
  const canonicalMid: Point = {
    x: (canonicalCorner.x + p.x) / 2,
    y: (canonicalCorner.y + p.y) / 2,
  };

  const keptCanonical = clipPolygonHalfPlane(pageRect, canonicalMid, canonicalNormal, true);
  const peeledCanonical = clipPolygonHalfPlane(pageRect, canonicalMid, canonicalNormal, false);
  const flapCanonical = peeledCanonical.map((pt) =>
    reflectPointAcrossLine(pt, canonicalMid, canonicalNormal),
  );
  const segmentCanonical = computeFoldSegment(w, h, canonicalMid, canonicalNormal);

  // Convert back from canonical right-side coords to actual local page coords
  const fromCanonicalPt = (pt: Point): Point => ({
    x: toCanonicalX(pt.x),
    y: pt.y,
  });

  const pointer = fromCanonicalPt(p);
  const cornerPoint = fromCanonicalPt(canonicalCorner);
  const foldMidpoint = fromCanonicalPt(canonicalMid);
  const foldNormal: Point = {
    x: isRightSide ? canonicalNormal.x : -canonicalNormal.x,
    y: canonicalNormal.y,
  };

  const keptPolygon = isRightSide ? keptCanonical : keptCanonical.map(fromCanonicalPt);
  const peeledPolygon = isRightSide ? peeledCanonical : peeledCanonical.map(fromCanonicalPt);
  const flapPolygon = isRightSide ? flapCanonical : flapCanonical.map(fromCanonicalPt);
  const foldSegment: [Point, Point] | null = segmentCanonical
    ? [fromCanonicalPt(segmentCanonical[0]), fromCanonicalPt(segmentCanonical[1])]
    : null;

  // Compute backside affine transform in actual local page coords:
  // Maps backside image point (u, v) in [0..w, 0..h] to curled flap point in local page coords:
  // Step 1: map (u, v) to sheet coords (w - u, v) so backside text reads normally when flipped 180 deg.
  // Step 2: reflect sheet point across fold line (foldMidpoint, foldNormal).
  // Evaluate transform at origin (0,0), (1,0), (0,1) to get exact 2x3 Canvas transform matrix!
  const mapBackside = (u: number, v: number): Point =>
    reflectPointAcrossLine({ x: w - u, y: v }, foldMidpoint, foldNormal);

  const t0 = mapBackside(0, 0);
  const tx = mapBackside(1, 0);
  const ty = mapBackside(0, 1);
  const backsideTransform: [number, number, number, number, number, number] = [
    tx.x - t0.x,
    tx.y - t0.y,
    ty.x - t0.x,
    ty.y - t0.y,
    t0.x,
    t0.y,
  ];

  // Progress goes from 0 (p.x == w) to 1 (p.x == -w)
  const progress = Math.max(0, Math.min(1, (w - p.x) / (2 * w)));

  return {
    active: true,
    side,
    corner,
    pointer,
    cornerPoint,
    foldMidpoint,
    foldNormal,
    foldSegment,
    keptPolygon,
    peeledPolygon,
    flapPolygon,
    backsideTransform,
    progress,
  };
}

/**
 * Computes a smooth pointer trajectory along an arc from startCorner to targetCorner
 * for programmatic animations (0 <= t <= 1).
 */
export function getAnimatedCurlPointer(
  pageWidth: number,
  pageHeight: number,
  corner: CornerAnchor,
  t: number,
  arcLift = 0.14,
): Point {
  const clampedT = Math.max(0, Math.min(1, t));
  const isRightSide = corner === 'top-right' || corner === 'bottom-right';
  const isBottom = corner === 'bottom-right' || corner === 'bottom-left';

  const startX = isRightSide ? pageWidth : 0;
  const endX = isRightSide ? -pageWidth : 2 * pageWidth;
  const baseY = isBottom ? pageHeight : 0;
  const liftDir = isBottom ? -1 : 1;

  const x = startX + (endX - startX) * clampedT;
  const y = baseY + liftDir * Math.sin(Math.PI * clampedT) * pageHeight * arcLift;
  return { x, y };
}
