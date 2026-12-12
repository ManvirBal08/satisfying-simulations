/**
 * Ellipse Focus Bounce – "Rays meet at a focus? 4 more rays launch."
 *
 * Rays leave focus F1 of an ellipse. Because every path F1 → wall → F2 has the
 * same length (2a), all rays reconverge on the opposite focus at the same
 * instant, then on F1 again, and so on. Each measured convergence launches
 * `raysPerConvergence` new rays from that focus and nudges everyone's speed
 * up, so meetings come faster and faster.
 *
 * Rays are points for collision purposes (reflection about the exact
 * boundary normal) – the focal property only holds for points, not for discs.
 */
import {clamp, r1, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies} from './common';

export const ELLIPSE_FOCUS_RULE: RuleText = {
  index: 4,
  name: 'FOCAL ECHO',
  line1: 'Rays reunite at a focus.',
  line2: 'Four more join them.',
  doneLabel: 'CAP REACHED',
};

export interface EllipseFocusParams {
  /** Semi-major axis (horizontal), px. */
  a: number;
  /** Semi-minor axis (vertical), px. */
  b: number;
  startRays: number;
  raysPerConvergence: number;
  maxRays: number;
  startSpeed: number;
  /** Speed multiplier applied on every convergence – tuned at bake time. */
  speedGrowth: number;
  maxSpeed: number;
  /** Drawn radius of each ray head. */
  rayRadius: number;
  hue: number;
}

export const ELLIPSE_FOCUS_DEFAULTS: EllipseFocusParams = {
  a: 470,
  b: 320,
  startRays: 4,
  raysPerConvergence: 4,
  maxRays: 120,
  startSpeed: 600,
  speedGrowth: 1.05,
  maxSpeed: 4200,
  rayRadius: 6,
  hue: 160,
};

interface Ray {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hue: number;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Fraction of rays that must be at a focus at once to count as a convergence. */
const CONVERGE_FRACTION = 0.8;

export const createEllipseFocus = (
  seed: number,
  params: Partial<EllipseFocusParams> = {},
): Simulation => {
  const p: EllipseFocusParams = {...ELLIPSE_FOCUS_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const ev = new EventBuffer();
  const a2 = p.a * p.a;
  const b2 = p.b * p.b;
  const c = Math.sqrt(a2 - b2);
  const foci: [number, number][] = [
    [-c, 0],
    [c, 0],
  ];

  let t = 0;
  let speed = p.startSpeed;
  let flash = 0;
  let bounces = 0;
  let convergences = 0;
  let launched = 0;
  let lastFocus = 0; // rays start at F1 (index 0)
  let done = false;
  const baseAngle = rng.angle();
  const rays: Ray[] = [];

  const launch = (focus: number, count: number) => {
    const [fx, fy] = foci[focus];
    for (let i = 0; i < count && rays.length < p.maxRays; i++) {
      const dir = baseAngle + launched * GOLDEN_ANGLE;
      rays.push({
        x: fx,
        y: fy,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed,
        r: p.rayRadius,
        hue: p.hue + launched * 23,
      });
      launched++;
    }
  };
  launch(0, p.startRays);

  /** Move a point ray by its velocity for dt, reflecting exactly off the ellipse. */
  const advance = (ray: Ray) => {
    let remaining = 1;
    for (let iter = 0; iter < 3 && remaining > 1e-9; iter++) {
      const dx = ray.vx * dt * remaining;
      const dy = ray.vy * dt * remaining;
      const nx = ray.x + dx;
      const ny = ray.y + dy;
      if ((nx * nx) / a2 + (ny * ny) / b2 <= 1) {
        ray.x = nx;
        ray.y = ny;
        return;
      }
      // Solve |p + s d| on the ellipse for s in (0, 1].
      const A = (dx * dx) / a2 + (dy * dy) / b2;
      const B = 2 * ((ray.x * dx) / a2 + (ray.y * dy) / b2);
      const C = (ray.x * ray.x) / a2 + (ray.y * ray.y) / b2 - 1;
      const s = clamp((-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A), 0, 1);
      const hx = ray.x + dx * s;
      const hy = ray.y + dy * s;
      let gx = hx / a2;
      let gy = hy / b2;
      const gl = Math.hypot(gx, gy);
      gx /= gl;
      gy /= gl;
      const vn = ray.vx * gx + ray.vy * gy;
      ray.vx -= 2 * vn * gx;
      ray.vy -= 2 * vn * gy;
      // Nudge a hair inside so the next test starts from a valid point.
      ray.x = hx - gx * 1e-6;
      ray.y = hy - gy * 1e-6;
      remaining *= 1 - s;
      bounces++;
    }
  };

  const setSpeed = (v: number) => {
    for (const ray of rays) {
      const s = Math.hypot(ray.vx, ray.vy);
      ray.vx *= v / s;
      ray.vy *= v / s;
    }
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);
    const before = bounces;
    for (const ray of rays) advance(ray);
    if (bounces > before) {
      ev.push({t, sfx: noteSfx(convergences + (bounces % 3)), volume: 0.25, priority: 1});
    }

    // --- Measured convergence: most rays inside a small disc around a focus.
    const radius = Math.max(10, speed * dt * 0.75);
    const target = 1 - lastFocus;
    const [fx, fy] = foci[target];
    let near = 0;
    for (const ray of rays) {
      if (Math.hypot(ray.x - fx, ray.y - fy) <= radius) near++;
    }
    if (rays.length >= 2 && near >= Math.ceil(rays.length * CONVERGE_FRACTION)) {
      convergences++;
      lastFocus = target;
      flash = 1;
      ev.push({t, sfx: 'converge', volume: 1, priority: 4});
      speed = Math.min(p.maxSpeed, speed * p.speedGrowth);
      setSpeed(speed);
      if (!done) {
        launch(target, p.raysPerConvergence);
        if (rays.length >= p.maxRays) {
          done = true;
          ev.push({t, sfx: 'finish', volume: 1, priority: 10});
        }
      }
    }
  };

  const snapshot = (): FrameSnapshot => ({
    arena: {kind: 'ellipse', a: p.a, b: p.b},
    balls: flattenBodies(rays),
    segments: [],
    flash: r1(flash),
    hud: [
      {label: 'RAYS', value: String(rays.length), accent: true},
      {label: 'REUNIONS', value: String(convergences)},
      {label: 'REFLECTIONS', value: String(bounces)},
    ],
    done,
    persistentCount: 0,
  });

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 18,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};
