/**
 * Draws one pre-baked frame snapshot onto a 1920x1080 canvas.
 * No physics happens here – the renderer is a pure function of
 * (data, frame, palette), which is what makes Remotion's parallel,
 * out-of-order rendering safe.
 *
 * Look: sharp scene pass + two additive blurred passes (bloom), ghost trails
 * pulled from the previous N snapshots and tinted toward the palette's trail
 * colour, and an arena stroke that pulses white on rule triggers and eases to
 * the palette accent once the rule completes. Bodies draw as glowing balls,
 * outlined rings (packing) or membrane cells (mitosis); a 'revealMask' clip
 * instead uses its persistent circles to cut a dark matte away from a
 * gradient canvas. World coordinates are scaled by
 * ARENA_VIEW_SCALE and clipped below SCENE_TOP so the headline stays clean.
 * The canvas is transparent so the stage background shows through.
 */
import React, {useLayoutEffect, useRef} from 'react';
import {
  ARENA_CENTER_X,
  ARENA_CENTER_Y,
  ARENA_VIEW_SCALE,
  BAR_BEAM,
  BAR_STRIDE,
  BAR_THREAD,
  type FrameSnapshot,
  type FramesFile,
  RING_STRIDE,
  SCENE_TOP,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  WELL_STRIDE,
} from '../engine/types';
import {bodyLut, lutColor, mix, type Palette, PALETTES, type PaletteId, rgba, type Rgb} from './palettes';
import {STEEL_RGB, STEEL_RIM_RGB, WHITE} from './theme';

const TAU = Math.PI * 2;
/** Frames over which the arena eases to the accent colour after the finish. */
const FINISH_EASE_FRAMES = 20;

interface Colors {
  palette: Palette;
  lut: Rgb[];
}

const traceArena = (ctx: CanvasRenderingContext2D, snap: FrameSnapshot) => {
  const arena = snap.arena;
  ctx.beginPath();
  switch (arena.kind) {
    case 'circle':
      if (arena.gap) {
        ctx.arc(0, 0, arena.r, arena.gap.angle + arena.gap.half, arena.gap.angle - arena.gap.half + TAU);
      } else {
        ctx.arc(0, 0, arena.r, 0, TAU);
      }
      break;
    case 'polygon':
      for (let i = 0; i <= arena.sides; i++) {
        const a = arena.rotation + (i / arena.sides) * TAU;
        const x = Math.cos(a) * arena.r;
        const y = Math.sin(a) * arena.r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      break;
    case 'ellipse':
      ctx.ellipse(0, 0, arena.a, arena.b, 0, 0, TAU);
      break;
    case 'rect':
      ctx.roundRect(-arena.hw, -arena.hh, arena.hw * 2, arena.hh * 2, 18);
      break;
    case 'none':
      break;
  }
};

/** Arena colour: palette arena colour, white pulse on triggers, easing to accent after the finish. */
const arenaColor = (
  data: FramesFile,
  snap: FrameSnapshot,
  frame: number,
  palette: Palette,
): {color: Rgb; heat: number} => {
  const finish =
    snap.done && data.doneFrame !== null ? Math.min(1, (frame - data.doneFrame) / FINISH_EASE_FRAMES) : 0;
  const settled = mix(palette.arena, palette.accent, finish);
  const pulse = snap.flash * 0.6;
  return {color: mix(settled, WHITE, pulse), heat: Math.max(pulse, finish * (0.55 + 0.15 * Math.sin(frame * 0.2)))};
};

const drawBody = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  c: Rgb,
  style: FramesFile['ballStyle'],
) => {
  if (r <= 0) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (style === 'ring') {
    ctx.fillStyle = rgba(c, 0.14);
    ctx.fill();
    ctx.strokeStyle = rgba(c, 0.95);
    ctx.lineWidth = Math.min(2.5, Math.max(1, r * 0.22));
    ctx.stroke();
    return;
  }
  if (style === 'cell') {
    // Translucent cytoplasm that thickens toward the membrane, then a nucleus.
    const body = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    body.addColorStop(0, rgba(c, 0.1));
    body.addColorStop(0.7, rgba(c, 0.2));
    body.addColorStop(1, rgba(c, 0.42));
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = rgba(mix(c, WHITE, 0.25), 0.95);
    ctx.lineWidth = Math.min(3.5, Math.max(1.5, r * 0.08));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + r * 0.08, y - r * 0.06, r * 0.3, 0, TAU);
    ctx.fillStyle = rgba(mix(c, WHITE, 0.45), 0.9);
    ctx.fill();
    return;
  }
  ctx.fillStyle = rgba(c);
  ctx.fill();
  if (r >= 6) {
    // Crisp inner core for a "lit from inside" look.
    ctx.beginPath();
    ctx.arc(x - r * 0.22, y - r * 0.22, r * 0.38, 0, TAU);
    ctx.fillStyle = rgba(mix(c, WHITE, 0.7), 0.8);
    ctx.fill();
  }
};

/** Gravity wells: soft halo, dashed influence ring, dark core with a bright rim. */
const drawWells = (ctx: CanvasRenderingContext2D, wells: number[], {lut}: Colors) => {
  for (let i = 0; i < wells.length; i += WELL_STRIDE) {
    const [x, y, core, reach, hue] = wells.slice(i, i + WELL_STRIDE);
    const c = lutColor(lut, hue);
    const halo = ctx.createRadialGradient(x, y, core * 0.6, x, y, reach * 1.7);
    halo.addColorStop(0, rgba(c, 0.32));
    halo.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, reach * 1.7, 0, TAU);
    ctx.fill();

    ctx.setLineDash([6, 12]);
    ctx.beginPath();
    ctx.arc(x, y, reach, 0, TAU);
    ctx.strokeStyle = rgba(c, 0.35);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(x, y, core, 0, TAU);
    ctx.fillStyle = 'rgba(7, 8, 12, 0.92)';
    ctx.fill();
    ctx.strokeStyle = rgba(c);
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, TAU);
    ctx.fillStyle = rgba(mix(c, WHITE, 0.8));
    ctx.fill();
  }
};

/** Rotating rings with one gap each (ring escape), coloured through the palette by hue. */
const drawRings = (ctx: CanvasRenderingContext2D, rings: number[], {lut}: Colors) => {
  ctx.lineCap = 'round';
  for (let i = 0; i < rings.length; i += RING_STRIDE) {
    const [r, gap, half, hue, width] = rings.slice(i, i + RING_STRIDE);
    ctx.beginPath();
    ctx.arc(0, 0, r, gap + half, gap - half + TAU);
    ctx.strokeStyle = rgba(lutColor(lut, hue), 0.95);
    ctx.lineWidth = width;
    ctx.stroke();
  }
};

/** Strokes over the bodies: solid machine parts, glowing energy beams (accent) or thin threads. */
const drawBars = (ctx: CanvasRenderingContext2D, bars: number[], {palette, lut}: Colors) => {
  for (let i = 0; i < bars.length; i += BAR_STRIDE) {
    const [x1, y1, x2, y2, width, kind, hue] = bars.slice(i, i + BAR_STRIDE);
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    };
    if (kind === BAR_THREAD) {
      ctx.lineCap = 'round';
      trace();
      ctx.strokeStyle = rgba(mix(lutColor(lut, hue), WHITE, 0.3), 0.5);
      ctx.lineWidth = width;
      ctx.stroke();
    } else if (kind === BAR_BEAM) {
      const c = palette.accent;
      ctx.lineCap = 'round';
      trace();
      ctx.strokeStyle = rgba(c, 0.4);
      ctx.lineWidth = width * 2.4;
      ctx.stroke();
      trace();
      ctx.strokeStyle = rgba(c);
      ctx.lineWidth = width;
      ctx.stroke();
      trace();
      ctx.strokeStyle = rgba(mix(c, WHITE, 0.88));
      ctx.lineWidth = width * 0.38;
      ctx.stroke();
    } else {
      // Machine part: thin light rim around a dark steel body, so it reads as
      // metal and doesn't bloom into a white slab.
      ctx.lineCap = 'butt';
      trace();
      ctx.strokeStyle = rgba(STEEL_RIM_RGB, 0.75);
      ctx.lineWidth = width;
      ctx.stroke();
      trace();
      ctx.strokeStyle = rgba(STEEL_RGB);
      ctx.lineWidth = Math.max(1, width - 5);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'round';
};

/** Matte fill for the hidden canvas of a 'revealMask' clip. */
const MATTE_RGB: Rgb = [16, 18, 24];
/** Frames over which the last of the matte dissolves once a reveal completes. */
const REVEAL_FINISH_FRAMES = 45;

/**
 * 'revealMask' clips: a dark matte rectangle, with every persistent circle
 * visible on this frame cut out of it to show a left-to-right gradient through
 * the palette's body stops (the same mapping the orb's hue uses). Once the rule
 * completes, whatever matte is left dissolves so the whole canvas shows.
 */
const drawReveal = (
  ctx: CanvasRenderingContext2D,
  data: FramesFile,
  snap: FrameSnapshot,
  frame: number,
  {palette}: Colors,
) => {
  const arena = snap.arena;
  const rect = data.revealCanvas ?? (arena.kind === 'rect' ? {hw: arena.hw, hh: arena.hh} : {hw: 600, hh: 400});
  const {hw, hh} = rect;
  const paint = () => {
    const stops = palette.bodies;
    const across = ctx.createLinearGradient(-hw, 0, hw, 0);
    stops.forEach((c, i) => across.addColorStop(i / (stops.length - 1), rgba(c)));
    ctx.fillStyle = across;
    ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
    // Gentle top-light / bottom-shade so the canvas has depth.
    const depth = ctx.createLinearGradient(0, -hh, 0, hh);
    depth.addColorStop(0, rgba(WHITE, 0.16));
    depth.addColorStop(0.45, rgba(WHITE, 0));
    depth.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = depth;
    ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(-hw, -hh, hw * 2, hh * 2);
  ctx.fillStyle = rgba(MATTE_RGB);
  ctx.fill();
  ctx.strokeStyle = rgba(WHITE, 0.07);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

  // After the finish: fade the full canvas in over the leftover matte (smoothstep).
  const finish =
    snap.done && data.doneFrame !== null ? Math.min(1, (frame - data.doneFrame) / REVEAL_FINISH_FRAMES) : 0;
  if (finish > 0) {
    ctx.globalAlpha = finish * finish * (3 - 2 * finish);
    paint();
    ctx.globalAlpha = 1;
  }

  const p = data.persistent;
  const count = Math.min(snap.persistentCount, p.length / 4);
  if (count > 0) {
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      ctx.moveTo(p[o] + p[o + 2], p[o + 1]);
      ctx.arc(p[o], p[o + 1], p[o + 2], 0, TAU);
    }
    ctx.clip();
    paint();
  }
  ctx.restore();
};

const drawScene = (ctx: CanvasRenderingContext2D, data: FramesFile, frame: number, colors: Colors) => {
  const snap = data.frames[frame];
  const {palette, lut} = colors;
  const {color: arena, heat} = arenaColor(data, snap, frame, palette);
  ctx.save();
  ctx.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
  ctx.beginPath();
  ctx.rect(0, SCENE_TOP, VIDEO_WIDTH, VIDEO_HEIGHT - SCENE_TOP);
  ctx.clip();
  ctx.translate(ARENA_CENTER_X, ARENA_CENTER_Y);
  ctx.scale(ARENA_VIEW_SCALE, ARENA_VIEW_SCALE);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // --- Static geometry (tracks) ---------------------------------------------
  for (const path of data.staticPaths) {
    ctx.beginPath();
    for (let i = 0; i < path.length; i += 2) {
      if (i === 0) ctx.moveTo(path[i], path[i + 1]);
      else ctx.lineTo(path[i], path[i + 1]);
    }
    ctx.strokeStyle = rgba(arena, 0.42 + heat * 0.4);
    ctx.lineWidth = 3 + heat * 2;
    ctx.stroke();
  }

  // --- Hidden canvas (paint reveal) --------------------------------------------
  const reveal = data.persistentMode === 'revealMask';
  if (reveal) drawReveal(ctx, data, snap, frame, colors);

  // --- Arena ------------------------------------------------------------------
  if (snap.arena.kind !== 'none') {
    traceArena(ctx, snap);
    ctx.strokeStyle = rgba(arena);
    ctx.lineWidth = 5 + heat * 5;
    ctx.stroke();
  }
  if (snap.arena.kind === 'ellipse') {
    const c = Math.sqrt(snap.arena.a ** 2 - snap.arena.b ** 2);
    for (const fx of [-c, c]) {
      ctx.beginPath();
      ctx.arc(fx, 0, 6, 0, TAU);
      ctx.fillStyle = rgba(mix(palette.arena, WHITE, 0.6));
      ctx.fill();
      ctx.beginPath();
      ctx.arc(fx, 0, 15 + snap.flash * 14, 0, TAU);
      ctx.strokeStyle = rgba(mix(palette.arena, palette.accent, snap.flash), 0.3 + snap.flash * 0.6);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // --- Extra solid segments (crusher arms) ------------------------------------
  for (let i = 0; i < snap.segments.length; i += 4) {
    ctx.beginPath();
    ctx.moveTo(snap.segments[i], snap.segments[i + 1]);
    ctx.lineTo(snap.segments[i + 2], snap.segments[i + 3]);
    ctx.strokeStyle = rgba(mix(palette.accent, WHITE, 0.35), 0.92);
    ctx.lineWidth = 9;
    ctx.stroke();
  }

  // --- Gravity wells, rotating rings ---------------------------------------------
  if (snap.wells) drawWells(ctx, snap.wells, colors);
  if (snap.rings) drawRings(ctx, snap.rings, colors);

  // --- Persistent bodies (frozen packed circles) -------------------------------
  const p = data.persistent;
  const pCount = reveal ? 0 : Math.min(snap.persistentCount, p.length / 4);
  for (let i = 0; i < pCount; i++) {
    const o = i * 4;
    drawBody(ctx, p[o], p[o + 1], p[o + 2], lutColor(lut, p[o + 3]), data.ballStyle);
  }

  // --- Ghost trails (tinted toward the palette's trail colour) ------------------
  const T = Math.min(data.trailFrames, frame);
  for (let k = T; k >= 1; k--) {
    const ghost = data.frames[frame - k].balls;
    const fade = 1 - k / (T + 1);
    const tint = 0.55 * (1 - fade);
    for (let i = 0; i < ghost.length; i += 4) {
      ctx.beginPath();
      ctx.arc(ghost[i], ghost[i + 1], Math.max(1, ghost[i + 2] * (0.35 + 0.65 * fade)), 0, TAU);
      ctx.fillStyle = rgba(mix(lutColor(lut, ghost[i + 3]), palette.trail, tint), 0.42 * fade);
      ctx.fill();
    }
  }

  // --- Live bodies (a revealing orb glows near-white over its own colour) ---------
  const b = snap.balls;
  for (let i = 0; i < b.length; i += 4) {
    const c = lutColor(lut, b[i + 3]);
    drawBody(ctx, b[i], b[i + 1], b[i + 2], reveal ? mix(c, WHITE, 0.6) : c, data.ballStyle);
  }

  // --- Beams, plates, rods (over the bodies) -------------------------------------
  if (snap.bars) drawBars(ctx, snap.bars, colors);
  ctx.restore();
};

export const CanvasRenderer: React.FC<{data: FramesFile; frame: number; palette: PaletteId}> = ({
  data,
  frame,
  palette,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HTMLCanvasElement | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    if (!sceneRef.current) {
      sceneRef.current = document.createElement('canvas');
      sceneRef.current.width = VIDEO_WIDTH;
      sceneRef.current.height = VIDEO_HEIGHT;
    }
    const scene = sceneRef.current;
    const sctx = scene.getContext('2d');
    if (!sctx) return;

    const colors: Colors = {palette: PALETTES[palette], lut: bodyLut(palette)};
    drawScene(sctx, data, Math.max(0, Math.min(data.frames.length - 1, frame)), colors);

    // Composite onto a transparent canvas: sharp pass, then additive wide + tight bloom.
    ctx.save();
    ctx.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(scene, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const bloom = data.bloom ?? 1;
    ctx.globalAlpha = 0.75 * bloom;
    ctx.filter = 'blur(28px)';
    ctx.drawImage(scene, 0, 0);
    ctx.globalAlpha = 0.6 * bloom;
    ctx.filter = 'blur(7px)';
    ctx.drawImage(scene, 0, 0);
    ctx.restore();
  }, [data, frame, palette]);

  return (
    <canvas
      ref={canvasRef}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
      style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}
    />
  );
};
