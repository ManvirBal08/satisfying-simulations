/**
 * Rule 09 – Slingshot: "Every close pass shifts its colour."
 *
 * Gravity nodes drift on slow Lissajous paths inside a circular arena and pull
 * on every ball (softened inverse-square attraction). Balls orbit, slingshot
 * and scatter. Each time a ball dives inside a node's influence radius it
 * counts as a close pass and its hue shifts; touching a node's core or another
 * ball counts as a collision. The rule completes after `targetPasses` passes;
 * the system keeps running afterwards.
 */
import {type Body, capSpeed, clamp, collideInsideCircle, r1, reflect, Rng} from '../engine/math';
import {
  type FrameSnapshot,
  noteSfx,
  type RuleText,
  type Simulation,
  SIM_HZ,
} from '../engine/types';
import {collideAllBodies, EventBuffer, flattenBodies} from './common';

export const GRAVITY_ORBITAL_RULE: RuleText = {
  lead: 'Every close pass',
  punch: 'shifts its colour.',
};

export interface GravityOrbitalParams {
  arenaRadius: number;
  ballCount: number;
  ballRadius: number;
  nodeCount: number;
  /** G·M of each node (px³/s²) – tuned at bake time. */
  gravityStrength: number;
  /** Softening length: keeps accelerations finite near a node. */
  softening: number;
  /** Solid core radius of a node. */
  coreRadius: number;
  /** Entering this radius around a node counts as a close pass. */
  passRadius: number;
  /** Node path amplitude (px) and base angular speed (rad/s). */
  nodeAmplitude: number;
  nodeSpeed: number;
  /** Hue shift applied on each close pass / collision. */
  passHueShift: number;
  wallRestitution: number;
  targetPasses: number;
  maxSpeed: number;
  hue: number;
  /**
   * 0 (default): nodes wander on Lissajous paths. > 0: nodes instead circle the
   * centre like a binary star at this mean radius (px), evenly spaced in angle.
   */
  binaryRadius: number;
  /** Binary mode: orbital angular speed of the nodes (rad/s). */
  binaryOmega: number;
  /** Binary mode: how much the orbit radius breathes in and out (fraction of binaryRadius). */
  binaryBreath: number;
  /** Binary mode: angular speed of the breathing (rad/s). */
  binaryBreathOmega: number;
  /** 1 (default): node cores are solid discs balls bounce off. 0: balls swing straight through. */
  solidCores: number;
  /**
   * 1 (default): balls collide with each other. 0: collisionless test bodies –
   * collisions thermalise the swarm, which then settles into the wells.
   */
  ballCollisions: number;
}

export const GRAVITY_ORBITAL_DEFAULTS: GravityOrbitalParams = {
  arenaRadius: 470,
  ballCount: 44,
  ballRadius: 10,
  nodeCount: 3,
  gravityStrength: 2e7,
  softening: 26,
  coreRadius: 24,
  passRadius: 66,
  nodeAmplitude: 230,
  nodeSpeed: 0.35,
  passHueShift: 33,
  wallRestitution: 0.9,
  targetPasses: 360,
  maxSpeed: 1700,
  hue: 170,
  binaryRadius: 0,
  binaryOmega: 0.55,
  binaryBreath: 0.35,
  binaryBreathOmega: 0.23,
  solidCores: 1,
  ballCollisions: 1,
};

interface Ball extends Body {
  hue: number;
  /** Bit k set while the ball is inside node k's pass radius. */
  inside: number;
}

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wx: number;
  wy: number;
  px: number;
  py: number;
  hue: number;
}

/** Exit hysteresis so a ball hovering on the boundary doesn't count twice. */
const EXIT_FACTOR = 1.4;

export const createGravityOrbital = (
  seed: number,
  params: Partial<GravityOrbitalParams> = {},
): Simulation => {
  const p: GravityOrbitalParams = {...GRAVITY_ORBITAL_DEFAULTS, ...params};
  const rng = new Rng(seed);
  const dt = 1 / SIM_HZ;
  const R = p.arenaRadius;
  const ev = new EventBuffer();
  const eps2 = p.softening * p.softening;

  let t = 0;
  let flash = 0;
  let passes = 0;
  let collisions = 0;
  let peakSpeed = 0;
  let done = false;

  const nodes: Node[] = Array.from({length: p.nodeCount}, (_, k) => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    wx: p.nodeSpeed * (1 + 0.37 * k),
    wy: p.nodeSpeed * (0.8 + 0.29 * k),
    px: rng.angle(),
    py: rng.angle(),
    hue: p.hue + k * 90,
  }));
  const placeLissajous = () => {
    for (const n of nodes) {
      n.x = p.nodeAmplitude * Math.sin(n.wx * t + n.px);
      n.y = p.nodeAmplitude * 0.85 * Math.sin(n.wy * t + n.py);
      n.vx = p.nodeAmplitude * n.wx * Math.cos(n.wx * t + n.px);
      n.vy = p.nodeAmplitude * 0.85 * n.wy * Math.cos(n.wy * t + n.py);
    }
  };
  /** Binary-star mode: nodes share one orbit, evenly spaced, with a breathing radius. */
  const binaryPhase = nodes.length > 0 ? nodes[0].px : 0;
  const binaryBreathPhase = nodes.length > 0 ? nodes[0].py : 0;
  const placeBinary = () => {
    const w = p.binaryOmega;
    const bw = p.binaryBreathOmega;
    const rho = p.binaryRadius * (1 + p.binaryBreath * Math.sin(bw * t + binaryBreathPhase));
    const rhoDot = p.binaryRadius * p.binaryBreath * bw * Math.cos(bw * t + binaryBreathPhase);
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k];
      const a = w * t + binaryPhase + (k * 2 * Math.PI) / nodes.length;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      n.x = rho * c;
      n.y = rho * sn;
      n.vx = rhoDot * c - rho * w * sn;
      n.vy = rhoDot * sn + rho * w * c;
    }
  };
  const placeNodes = p.binaryRadius > 0 ? placeBinary : placeLissajous;
  placeNodes();

  const balls: Ball[] = [];
  for (let i = 0; i < p.ballCount; i++) {
    const a = rng.angle();
    const d = rng.range(R * 0.35, R * 0.88);
    const speed = rng.range(220, 420);
    const spin = rng.sign();
    balls.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      vx: -Math.sin(a) * speed * spin,
      vy: Math.cos(a) * speed * spin,
      r: p.ballRadius,
      hue: p.hue + (i * 360) / p.ballCount,
      inside: 0,
    });
  }

  const step = () => {
    t += dt;
    flash = Math.max(0, flash - dt * 3);
    placeNodes();

    for (const b of balls) {
      // --- Softened inverse-square attraction ------------------------------
      let ax = 0;
      let ay = 0;
      for (const n of nodes) {
        const dx = n.x - b.x;
        const dy = n.y - b.y;
        const d2 = dx * dx + dy * dy + eps2;
        const inv = p.gravityStrength / (d2 * Math.sqrt(d2));
        ax += dx * inv;
        ay += dy * inv;
      }
      b.vx += ax * dt;
      b.vy += ay * dt;
      capSpeed(b, p.maxSpeed);
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // --- Node cores (moving solid discs) & close passes ------------------
      for (let k = 0; k < nodes.length; k++) {
        const n = nodes[k];
        const dx = b.x - n.x;
        const dy = b.y - n.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const minD = p.coreRadius + b.r;
        if (p.solidCores && d < minD) {
          b.x = n.x + (dx / d) * minD;
          b.y = n.y + (dy / d) * minD;
          const impact = reflect(b, dx / d, dy / d, 1, n.vx, n.vy);
          if (impact > 0) {
            collisions++;
            b.hue += p.passHueShift;
            flash = Math.max(flash, 0.6);
            ev.push({t, sfx: 'clink', volume: clamp(impact / 1500, 0.3, 0.9), priority: 2});
          }
        }
        const bit = 1 << k;
        if (d < p.passRadius && !(b.inside & bit)) {
          b.inside |= bit;
          passes++;
          b.hue += p.passHueShift;
          ev.push({t, sfx: noteSfx(k * 5 + (passes % 5)), volume: 0.4, priority: 1.5});
          if (!done && passes >= p.targetPasses) {
            done = true;
            flash = 1;
            ev.push({t, sfx: 'finish', volume: 1, priority: 10});
          }
        } else if (d > p.passRadius * EXIT_FACTOR) {
          b.inside &= ~bit;
        }
      }

      const wall = collideInsideCircle(b, R, p.wallRestitution);
      if (wall > 400) ev.push({t, sfx: 'whoosh', volume: clamp(wall / 3000, 0.1, 0.35), priority: 1});
    }

    if (p.ballCollisions) {
      collideAllBodies(balls, p.ballRadius * 2 + 2, (a, c, impact) => {
        collisions++;
        a.hue += p.passHueShift * 0.5;
        c.hue += p.passHueShift * 0.5;
        ev.push({t, sfx: 'clink', volume: clamp(impact / 1800, 0.15, 0.6), priority: 1.2});
      });
    }

    for (const b of balls) peakSpeed = Math.max(peakSpeed, Math.hypot(b.vx, b.vy));
  };

  const snapshot = (): FrameSnapshot => {
    const wells: number[] = [];
    for (const n of nodes) wells.push(r1(n.x), r1(n.y), p.coreRadius, p.passRadius, Math.round(n.hue % 360));
    return {
      arena: {kind: 'circle', r: R},
      balls: flattenBodies(balls),
      segments: [],
      flash: r1(flash),
      hud: [
        {label: 'SLINGSHOTS', value: String(passes), accent: true},
        {label: 'COLLISIONS', value: String(collisions)},
        {label: 'ORBITERS', value: String(balls.length)},
        {label: 'PEAK SPEED', value: String(Math.round(peakSpeed))},
      ],
      done,
      persistentCount: 0,
      wells,
    };
  };

  return {
    step,
    snapshot,
    drainEvents: () => ev.drain(),
    trailFrames: 14,
    get done() {
      return done;
    },
    get time() {
      return t;
    },
  };
};
