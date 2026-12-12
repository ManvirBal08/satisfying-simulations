/**
 * Rule 11 – Twin Wells: "Twin gravity wells bend every path."
 *
 * Two gravity nodes circle each other like a binary star (their shared orbit
 * slowly breathes in and out), and every orb in the arena is pulled by both.
 * Orbs whip around one well, get handed to the other and slingshot out across
 * the arena. Each close pass shifts the orb's colour between violet and gold.
 *
 * Reuses the Slingshot integrator (gravityOrbital.ts) in its binary-node mode.
 * Unlike Slingshot, the orbs are collisionless test bodies and the well cores
 * are not solid: contacts would thermalise the swarm and it would settle into
 * two static clumps. This way every orb keeps swinging through the wells, and
 * the walls are (almost) lossless so the system never cools down.
 */
import type {RuleText, Simulation} from '../engine/types';
import {createGravityOrbital, type GravityOrbitalParams} from './gravityOrbital';

export const GRAVITY_WELLS_RULE: RuleText = {
  lead: 'Twin gravity wells',
  punch: 'bend every path.',
};

export const GRAVITY_WELLS_DEFAULTS: Partial<GravityOrbitalParams> = {
  nodeCount: 2,
  ballCount: 40,
  ballRadius: 10,
  coreRadius: 26,
  passRadius: 72,
  binaryRadius: 165,
  binaryOmega: 0.55,
  binaryBreath: 0.4,
  binaryBreathOmega: 0.21,
  passHueShift: 45,
  targetPasses: 300,
  solidCores: 0,
  ballCollisions: 0,
  wallRestitution: 0.98,
  maxSpeed: 3200,
  hue: 20,
};

export const createGravityWells = (
  seed: number,
  params: Partial<GravityOrbitalParams> = {},
): Simulation => createGravityOrbital(seed, {...GRAVITY_WELLS_DEFAULTS, ...params});
