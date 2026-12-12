/**
 * Deterministic math & collision primitives. Pure functions, no globals,
 * no Math.random – every run with the same seed produces identical output.
 */

// ---------------------------------------------------------------------------
// PRNG
// ---------------------------------------------------------------------------

/** mulberry32: tiny, fast, well-distributed 32-bit PRNG. Returns [0, 1). */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export class Rng {
  private readonly next: () => number;
  constructor(seed: number) {
    this.next = mulberry32(seed);
  }
  float(): number {
    return this.next();
  }
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }
  angle(): number {
    return this.next() * Math.PI * 2;
  }
  sign(): 1 | -1 {
    return this.next() < 0.5 ? -1 : 1;
  }
}

// ---------------------------------------------------------------------------
// Vectors
// ---------------------------------------------------------------------------

export interface Vec2 {
  x: number;
  y: number;
}

export const vec = (x: number, y: number): Vec2 => ({x, y});
export const add = (a: Vec2, b: Vec2): Vec2 => ({x: a.x + b.x, y: a.y + b.y});
export const sub = (a: Vec2, b: Vec2): Vec2 => ({x: a.x - b.x, y: a.y - b.y});
export const scale = (a: Vec2, s: number): Vec2 => ({x: a.x * s, y: a.y * s});
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const rotate = (a: Vec2, angle: number): Vec2 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {x: a.x * c - a.y * s, y: a.x * s + a.y * c};
};
export const fromAngle = (angle: number, length = 1): Vec2 => ({
  x: Math.cos(angle) * length,
  y: Math.sin(angle) * length,
});
export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
/** Wrap an angle to (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  const t = Math.PI * 2;
  let r = a % t;
  if (r <= -Math.PI) r += t;
  if (r > Math.PI) r -= t;
  return r;
};
/** Round to 1 decimal – keeps baked JSON compact. */
export const r1 = (v: number): number => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------
// Bodies & collisions
// ---------------------------------------------------------------------------

/** Minimal mutable rigid circle. Simulations extend this with their own fields. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

/** Velocity of a point rigidly rotating about the origin with angular speed omega. */
export const rotationalVelocity = (px: number, py: number, omega: number): Vec2 => ({
  x: -omega * py,
  y: omega * px,
});

/**
 * Reflect a body's velocity off a surface with unit normal (nx, ny) pointing
 * from the surface toward the body. Optional wall velocity (wx, wy) handles
 * moving / rotating walls. Returns the impact speed (>0) or 0 if separating.
 */
export const reflect = (
  b: Body,
  nx: number,
  ny: number,
  restitution: number,
  wx = 0,
  wy = 0,
): number => {
  const rvx = b.vx - wx;
  const rvy = b.vy - wy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return 0;
  const k = (1 + restitution) * vn;
  b.vx = rvx - k * nx + wx;
  b.vy = rvy - k * ny + wy;
  return -vn;
};

/**
 * Keep a body inside a circle of radius R centred at the origin.
 * Returns impact speed (>0) when a bounce happened, else 0.
 */
export const collideInsideCircle = (b: Body, R: number, restitution = 1): number => {
  const d = Math.hypot(b.x, b.y);
  const limit = R - b.r;
  if (d <= limit || d === 0) return 0;
  const nx = -b.x / d; // inward normal
  const ny = -b.y / d;
  const safe = Math.max(limit, 0);
  b.x = -nx * safe;
  b.y = -ny * safe;
  return reflect(b, nx, ny, restitution);
};

export interface SegmentHit {
  /** Unit normal from the segment toward the body centre. */
  nx: number;
  ny: number;
  depth: number;
  /** Closest point on the segment. */
  cx: number;
  cy: number;
  /** Parametric position of the closest point along the segment [0, 1]. */
  t: number;
}

/**
 * Circle vs line-segment test. A zero-length segment degenerates into a
 * circle-vs-point test, which is used for the end caps of gaps.
 */
export const circleSegment = (
  px: number,
  py: number,
  r: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): SegmentHit | null => {
  const ex = bx - ax;
  const ey = by - ay;
  const ll = ex * ex + ey * ey;
  const t = ll === 0 ? 0 : clamp(((px - ax) * ex + (py - ay) * ey) / ll, 0, 1);
  const cx = ax + ex * t;
  const cy = ay + ey * t;
  const dx = px - cx;
  const dy = py - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  const d = Math.sqrt(d2);
  if (d < 1e-9) {
    // Centre exactly on the segment: use the segment's left-hand normal.
    const l = Math.sqrt(ll) || 1;
    return {nx: -ey / l, ny: ex / l, depth: r, cx, cy, t};
  }
  return {nx: dx / d, ny: dy / d, depth: r - d, cx, cy, t};
};

/**
 * Resolve a body against a (possibly moving) segment: push out + reflect.
 * `omega` makes the segment rotate rigidly about the origin.
 * Returns {impact, hit} – impact is 0 when the body was already separating.
 */
export const collideSegment = (
  b: Body,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  restitution = 1,
  omega = 0,
): {impact: number; hit: SegmentHit} | null => {
  const hit = circleSegment(b.x, b.y, b.r, ax, ay, bx, by);
  if (!hit) return null;
  b.x += hit.nx * hit.depth;
  b.y += hit.ny * hit.depth;
  const w = rotationalVelocity(hit.cx, hit.cy, omega);
  const impact = reflect(b, hit.nx, hit.ny, restitution, w.x, w.y);
  return {impact, hit};
};

/** Vertices of a regular polygon centred at the origin (counter-clockwise). */
export const regularPolygon = (sides: number, circumradius: number, rotation: number): Vec2[] => {
  const pts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    pts.push(fromAngle(rotation + (i / sides) * Math.PI * 2, circumradius));
  }
  return pts;
};

/**
 * Keep a body inside a convex CCW polygon using signed distances to each edge
 * line. Unlike closest-point tests this also recovers deep penetrations, e.g.
 * right after the polygon changes shape. Returns the largest impact speed.
 */
export const collideInsideConvexPolygon = (
  b: Body,
  verts: Vec2[],
  restitution = 1,
  omega = 0,
): number => {
  let impact = 0;
  const n = verts.length;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const a = verts[i];
      const c = verts[(i + 1) % n];
      const ex = c.x - a.x;
      const ey = c.y - a.y;
      const l = Math.hypot(ex, ey);
      // Inward normal for a CCW polygon is the left-hand normal.
      const nx = -ey / l;
      const ny = ex / l;
      const s = (b.x - a.x) * nx + (b.y - a.y) * ny;
      if (s >= b.r) continue;
      b.x += nx * (b.r - s);
      b.y += ny * (b.r - s);
      // Contact point projected onto the edge line, for wall velocity.
      const cx = b.x - nx * b.r;
      const cy = b.y - ny * b.r;
      const w = rotationalVelocity(cx, cy, omega);
      impact = Math.max(impact, reflect(b, nx, ny, restitution, w.x, w.y));
    }
  }
  return impact;
};

/** Equal-mass-density elastic collision between two bodies. Returns impact speed. */
export const collideBodies = (a: Body, b: Body, restitution = 1): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minD = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minD * minD || d2 === 0) return 0;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const ma = a.r * a.r;
  const mb = b.r * b.r;
  const overlap = minD - d;
  a.x -= nx * overlap * (mb / (ma + mb));
  a.y -= ny * overlap * (mb / (ma + mb));
  b.x += nx * overlap * (ma / (ma + mb));
  b.y += ny * overlap * (ma / (ma + mb));
  const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (vn >= 0) return 0;
  const j = (-(1 + restitution) * vn) / (1 / ma + 1 / mb);
  a.vx -= (j / ma) * nx;
  a.vy -= (j / ma) * ny;
  b.vx += (j / mb) * nx;
  b.vy += (j / mb) * ny;
  return -vn;
};

/** Scale velocity so speed never exceeds maxSpeed. */
export const capSpeed = (b: Body, maxSpeed: number): void => {
  const s = Math.hypot(b.vx, b.vy);
  if (s > maxSpeed) {
    b.vx *= maxSpeed / s;
    b.vy *= maxSpeed / s;
  }
};
