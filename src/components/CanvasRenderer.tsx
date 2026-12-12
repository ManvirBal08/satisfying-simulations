/**
 * Draws one pre-baked frame snapshot onto a 1080x1920 canvas.
 * No physics happens here – the renderer is a pure function of (data, frame),
 * which is what makes Remotion's parallel, out-of-order rendering safe.
 *
 * Look: sharp scene pass + two additive blurred passes (bloom), ghost trails
 * pulled from the previous N snapshots, and an arena stroke that warms toward
 * amber on every rule trigger. The canvas is transparent so the stage's
 * midnight background and vignette show through.
 */
import React, {useLayoutEffect, useRef} from 'react';
import {
  ARENA_CENTER_X,
  ARENA_CENTER_Y,
  BAR_BEAM,
  BAR_STRIDE,
  type FrameSnapshot,
  type FramesFile,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  WELL_STRIDE,
} from '../engine/types';
import {AMBER_GLOW_RGB, ICE_RGB, mix, paletteRgb, rgba, type Rgb, SOLID_ICE_RGB} from './theme';

const TAU = Math.PI * 2;
const WHITE: Rgb = [255, 255, 255];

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

/** Frames over which the arena eases from brand colour to amber after the finish. */
const FINISH_EASE_FRAMES = 20;

/**
 * Arena colour: brand hue leaning ice. Rule triggers pulse it toward white;
 * amber is reserved for the state change at the finish.
 */
const arenaColor = (data: FramesFile, snap: FrameSnapshot, frame: number): {color: Rgb; heat: number} => {
  const base = mix(paletteRgb(data.arenaHue), ICE_RGB, 0.35);
  const finish =
    snap.done && data.doneFrame !== null ? Math.min(1, (frame - data.doneFrame) / FINISH_EASE_FRAMES) : 0;
  const settled = mix(base, AMBER_GLOW_RGB, finish);
  const pulse = snap.flash * 0.6;
  return {color: mix(settled, WHITE, pulse), heat: Math.max(pulse, finish * (0.55 + 0.15 * Math.sin(frame * 0.2)))};
};

const drawBody = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  hue: number,
  style: FramesFile['ballStyle'],
) => {
  if (r <= 0) return;
  const c = paletteRgb(hue);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (style === 'ring') {
    ctx.fillStyle = rgba(c, 0.12);
    ctx.fill();
    ctx.strokeStyle = rgba(c, 0.95);
    ctx.lineWidth = Math.min(2.5, Math.max(1, r * 0.22));
    ctx.stroke();
    return;
  }
  ctx.fillStyle = rgba(c);
  ctx.fill();
  if (r >= 6) {
    // Crisp inner core for a "lit from inside" look.
    ctx.beginPath();
    ctx.arc(x - r * 0.22, y - r * 0.22, r * 0.38, 0, TAU);
    ctx.fillStyle = rgba(mix(c, WHITE, 0.75), 0.8);
    ctx.fill();
  }
};

/** Gravity wells: soft halo, dashed influence ring, dark core with a bright rim. */
const drawWells = (ctx: CanvasRenderingContext2D, wells: number[]) => {
  for (let i = 0; i < wells.length; i += WELL_STRIDE) {
    const [x, y, core, reach, hue] = wells.slice(i, i + WELL_STRIDE);
    const c = paletteRgb(hue);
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
    ctx.fillStyle = 'rgba(7, 9, 14, 0.92)';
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

/** Thick strokes over the bodies: solid machine parts or glowing energy beams. */
const drawBars = (ctx: CanvasRenderingContext2D, bars: number[]) => {
  for (let i = 0; i < bars.length; i += BAR_STRIDE) {
    const [x1, y1, x2, y2, width, kind, hue] = bars.slice(i, i + BAR_STRIDE);
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    };
    if (kind === BAR_BEAM) {
      const c = paletteRgb(hue);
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
      // Machine part: thin ice rim around a dark steel body, so it reads as metal
      // and doesn't bloom into a white slab.
      ctx.lineCap = 'butt';
      trace();
      ctx.strokeStyle = rgba(SOLID_ICE_RGB, 0.75);
      ctx.lineWidth = width;
      ctx.stroke();
      trace();
      ctx.strokeStyle = 'rgb(28, 38, 56)';
      ctx.lineWidth = Math.max(1, width - 5);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'round';
};

const drawScene = (ctx: CanvasRenderingContext2D, data: FramesFile, frame: number) => {
  const snap = data.frames[frame];
  const {color: arena, heat} = arenaColor(data, snap, frame);
  ctx.save();
  ctx.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
  ctx.translate(ARENA_CENTER_X, ARENA_CENTER_Y);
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
      ctx.fillStyle = rgba(SOLID_ICE_RGB);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(fx, 0, 15 + snap.flash * 14, 0, TAU);
      ctx.strokeStyle = rgba(mix(ICE_RGB, AMBER_GLOW_RGB, snap.flash), 0.3 + snap.flash * 0.6);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // --- Extra solid segments (crusher arms) ------------------------------------
  for (let i = 0; i < snap.segments.length; i += 4) {
    ctx.beginPath();
    ctx.moveTo(snap.segments[i], snap.segments[i + 1]);
    ctx.lineTo(snap.segments[i + 2], snap.segments[i + 3]);
    ctx.strokeStyle = rgba(SOLID_ICE_RGB, 0.92);
    ctx.lineWidth = 9;
    ctx.stroke();
  }

  // --- Gravity wells -------------------------------------------------------------
  if (snap.wells) drawWells(ctx, snap.wells);

  // --- Persistent bodies (frozen packed circles) -------------------------------
  const p = data.persistent;
  const pCount = Math.min(snap.persistentCount, p.length / 4);
  for (let i = 0; i < pCount; i++) {
    const o = i * 4;
    drawBody(ctx, p[o], p[o + 1], p[o + 2], p[o + 3], data.ballStyle);
  }

  // --- Ghost trails -------------------------------------------------------------
  const T = Math.min(data.trailFrames, frame);
  for (let k = T; k >= 1; k--) {
    const ghost = data.frames[frame - k].balls;
    const fade = 1 - k / (T + 1);
    for (let i = 0; i < ghost.length; i += 4) {
      ctx.beginPath();
      ctx.arc(ghost[i], ghost[i + 1], Math.max(1, ghost[i + 2] * (0.35 + 0.65 * fade)), 0, TAU);
      ctx.fillStyle = rgba(paletteRgb(ghost[i + 3]), 0.4 * fade);
      ctx.fill();
    }
  }

  // --- Live bodies --------------------------------------------------------------
  const b = snap.balls;
  for (let i = 0; i < b.length; i += 4) drawBody(ctx, b[i], b[i + 1], b[i + 2], b[i + 3], data.ballStyle);

  // --- Beams, plates, rods (over the bodies) -------------------------------------
  if (snap.bars) drawBars(ctx, snap.bars);
  ctx.restore();
};

export const CanvasRenderer: React.FC<{data: FramesFile; frame: number}> = ({data, frame}) => {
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

    drawScene(sctx, data, Math.max(0, Math.min(data.frames.length - 1, frame)));

    // Composite onto a transparent canvas: sharp pass, then additive wide + tight bloom.
    ctx.save();
    ctx.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(scene, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.75;
    ctx.filter = 'blur(30px)';
    ctx.drawImage(scene, 0, 0);
    ctx.globalAlpha = 0.6;
    ctx.filter = 'blur(8px)';
    ctx.drawImage(scene, 0, 0);
    ctx.restore();
  }, [data, frame]);

  return (
    <canvas
      ref={canvasRef}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
      style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}
    />
  );
};
