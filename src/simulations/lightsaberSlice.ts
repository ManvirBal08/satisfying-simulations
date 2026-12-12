/**
 * Rule 07 – Beam Cut: "Touch the beam, get cut in two."
 *
 * Glowing balls fall and bounce inside a circular arena while a double-bladed
 * energy beam rotates through the centre. The beam is not solid: any ball it
 * touches (outside its cooldown) is sliced into two smaller pieces pushed apart
 * along the blade's normal. Pieces already too small to cut (their halves
 * would fall below `minRadius`) are deflected instead, as is everything once
 * the hard cap `maxBalls` is reached, so per-frame body counts stay bounded.
 */
import {type Body, capSpeed, circleSegment, clamp, collideInsideCircle, r1, rotationalVelocity, Rng} from '../engine/math';
import {
  BAR_BEAM,
  BAR_SOLID,
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {EventBuffer, flattenBodies} from './common';

export const LIGHTSABER_SLICE_RULE: RuleText = {
  index: 7,
  name: 'BEAM CUT',
  line1: 'Touch the beam,',
  line2: 'get cut in two.',
  doneLabel: 'CAP REACHED',
};

export interface LightsaberSliceParams {
  arenaRadius: number;
  startBalls: number;
  ballRadius: number;
  /** Balls whose halves would be smaller than this are deflected, not cut. */
  minRadius: number;
  /** Piece radius = parent radius * splitScale (≈1/√2 keeps total area). */
  splitScale: number;
  gravity: number;
  /** Beam angular speed (rad/s). */
  beamOmega: number;
  /** Half-length of the double-bladed beam as a fraction of the arena radius. */
  beamReach: number;
  beamWidth: number;
  beamHue: number;
  /** Separation speed given to the two halves (px/s). */
  sliceKick: number;
  /** Seconds a fresh piece is immune to the beam – tuned at bake time (sets the pace). */
  sliceCooldown: number;
  maxBalls: number;
  maxSpeed: number;
  hue: number;
}

export const LIGHTSABER_SLICE_DEFAULTS: LightsaberSliceParams = {
  arenaRadius: 460,
  startBalls: 4,
  ballRadius: 30,
  minRadius: 4.5,
  splitScale: 0.74,
  gravity: 520,
  beamOmega: 1.2,
  beamReach: 0.94,
  beamWidth: 14,
  beamHue: 275,
  sliceKick: 320,
  sliceCooldown: 0.45,
  maxBalls: 220,
  maxSpeed: 1800,
  hue: 150,
};

const MIN_WALL_IMPACT = 120;

interface Ball extends Body {
  hue: number;
  cooldown: number;
}

export const createLightsaberSlice = (
  seed: number,
  params: Partial<LightsaberSliceParams> = {},
): Simulation => {
  const p: LightsaberSliceParams = {...LIGHTSABER_SLICE_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const L = R * p.beamReach;
  const ev = new EventBuffer();

  let t = 0;
  let angle = rng.angle();
  let flash = 0;
  let slices = 0;
  let deflects = 0;
  let done = false;
  let balls: Ball[] = [];

  for (let i = 0; i < p.startBalls; i++) {
    const a = rng.angle();
    const d = rng.range(R * 0.25, R * 0.6);
    const dir = rng.angle();
    const speed = rng.range(300, 600);
    balls.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      r: p.ballRadius,
      hue: p.hue + i * 60,
      cooldown: 0.6, // let the opening frames breathe before the first cut
    });
  }

  const beamEnds = (): [number, number, number, number] => {
    const c = Math.cos(angle) * L;
    const s = Math.sin(angle) * L;
    return [-c, -s, c, s];
  };

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 4);
    angle += p.beamOmega * dt;
    const [ax, ay, bx, by] = beamEnds();
    const next: Ball[] = [];
    let i = 0;
    /** Bodies alive if the current ball is replaced by two halves. */
    const countIfSplit = () => next.length + (balls.length - i - 1) + 2;

    for (i = 0; i < balls.length; i++) {
      const b = balls[i];
      b.vy += p.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.cooldown -= dt;

      const impact = collideInsideCircle(b, R);
      if (impact > MIN_WALL_IMPACT) {
        ev.push({
          t,
          sfx: noteSfx(14 - Math.floor((b.r - p.minRadius) / 2.2)),
          volume: clamp(impact / 2000, 0.12, 0.45),
          priority: 1,
        });
      }

      const hit = b.cooldown <= 0 ? circleSegment(b.x, b.y, b.r, ax, ay, bx, by) : null;
      if (!hit) {
        capSpeed(b, p.maxSpeed);
        next.push(b);
        continue;
      }

      // --- The beam touched this ball ------------------------------------
      const w = rotationalVelocity(hit.cx, hit.cy, p.beamOmega);
      const childR = b.r * p.splitScale;
      flash = 1;
      if (childR < p.minRadius || countIfSplit() > p.maxBalls) {
        // Too small to cut, or at the cap: the beam deflects instead of splitting.
        deflects++;
        ev.push({t, sfx: 'clink', volume: 0.3, priority: 2});
        b.vx += hit.nx * p.sliceKick * 0.6 + w.x * 0.3;
        b.vy += hit.ny * p.sliceKick * 0.6 + w.y * 0.3;
        b.cooldown = p.sliceCooldown;
        capSpeed(b, p.maxSpeed);
        next.push(b);
        continue;
      }
      slices++;
      ev.push({t, sfx: 'slice', volume: clamp(0.5 + b.r / 60, 0.5, 1), priority: 3});
      for (const side of [1, -1]) {
        const piece: Ball = {
          x: b.x + hit.nx * side * childR * 0.9,
          y: b.y + hit.ny * side * childR * 0.9,
          vx: b.vx + hit.nx * side * p.sliceKick + w.x * 0.25,
          vy: b.vy + hit.ny * side * p.sliceKick + w.y * 0.25,
          r: childR,
          hue: b.hue + side * 28,
          cooldown: p.sliceCooldown,
        };
        collideInsideCircle(piece, R);
        capSpeed(piece, p.maxSpeed);
        next.push(piece);
      }
    }
    balls = next;

    if (!done && balls.length >= p.maxBalls - 1) {
      done = true;
      ev.push({t, sfx: 'finish', volume: 1, priority: 10});
    }
  };

  const snapshot = (): FrameSnapshot => {
    const [ax, ay, bx, by] = beamEnds();
    const hc = Math.cos(angle) * 34;
    const hs = Math.sin(angle) * 34;
    return {
      arena: {kind: 'circle', r: R},
      balls: flattenBodies(balls),
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'PIECES', value: String(balls.length), accent: true},
        {label: 'SLICES', value: String(slices)},
        {label: 'DEFLECTS', value: String(deflects)},
        {label: 'BEAM RPM', value: ((p.beamOmega * 60) / (Math.PI * 2)).toFixed(1)},
      ],
      done,
      persistentCount: 0,
      bars: [
        // Blade, then the hilt drawn over its centre.
        r1(ax), r1(ay), r1(bx), r1(by), p.beamWidth, BAR_BEAM, p.beamHue,
        r1(-hc), r1(-hs), r1(hc), r1(hs), 22, BAR_SOLID, 0,
      ],
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 6,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};
