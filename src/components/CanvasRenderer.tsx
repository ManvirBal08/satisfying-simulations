/**
 * Draws one pre-baked frame snapshot onto a 1080x1920 canvas.
 * No physics happens here – the renderer is a pure function of (data, frame),
 * which is what makes Remotion's parallel, out-of-order rendering safe.
 *
 * Look: sharp scene pass + two additive blurred passes (bloom), ghost trails
 * pulled from the previous N snapshots, and an arena stroke that pulses on
 * every rule trigger.
 */
import React, {useLayoutEffect, useRef} from 'react';
import {
  ARENA_CENTER_X,
  ARENA_CENTER_Y,
  type FrameSnapshot,
  type FramesFile,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
} from '../engine/types';

const TAU = Math.PI * 2;
const RED = '#ff2d3d';

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;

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
    case 'none':
      break;
  }
};

const drawScene = (ctx: CanvasRenderingContext2D, data: FramesFile, frame: number) => {
  const snap = data.frames[frame];
  const hue = data.arenaHue;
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
    ctx.strokeStyle = hsl(hue, 90, 55 + snap.flash * 25, 0.55 + snap.flash * 0.35);
    ctx.lineWidth = 4 + snap.flash * 3;
    ctx.stroke();
  }

  // --- Arena ------------------------------------------------------------------
  if (snap.arena.kind !== 'none') {
    traceArena(ctx, snap);
    const doneGlow = snap.done ? 0.5 + 0.5 * Math.sin(frame * 0.25) : 0;
    ctx.strokeStyle = hsl(hue, 100, 60 + snap.flash * 30 + doneGlow * 10);
    ctx.lineWidth = 6 + snap.flash * 6 + doneGlow * 3;
    ctx.stroke();
  }
  if (snap.arena.kind === 'ellipse') {
    const c = Math.sqrt(snap.arena.a ** 2 - snap.arena.b ** 2);
    for (const fx of [-c, c]) {
      ctx.beginPath();
      ctx.arc(fx, 0, 7, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(fx, 0, 16 + snap.flash * 14, 0, TAU);
      ctx.strokeStyle = `rgba(255,255,255,${0.25 + snap.flash * 0.6})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // --- Extra solid segments (crusher arms) ------------------------------------
  for (let i = 0; i < snap.segments.length; i += 4) {
    ctx.beginPath();
    ctx.moveTo(snap.segments[i], snap.segments[i + 1]);
    ctx.lineTo(snap.segments[i + 2], snap.segments[i + 3]);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 10;
    ctx.stroke();
  }

  // --- Persistent bodies (frozen packed circles) -------------------------------
  const pCount = Math.min(snap.persistentCount, data.persistent.length / 4);
  for (let i = 0; i < pCount; i++) {
    const o = i * 4;
    drawBody(ctx, data.persistent[o], data.persistent[o + 1], data.persistent[o + 2], data.persistent[o + 3], data.ballStyle, 1);
  }

  // --- Ghost trails -------------------------------------------------------------
  const T = Math.min(data.trailFrames, frame);
  for (let k = T; k >= 1; k--) {
    const ghost = data.frames[frame - k].balls;
    const fade = 1 - k / (T + 1);
    ctx.globalAlpha = 0.45 * fade;
    for (let i = 0; i < ghost.length; i += 4) {
      ctx.beginPath();
      ctx.arc(ghost[i], ghost[i + 1], Math.max(1, ghost[i + 2] * (0.35 + 0.65 * fade)), 0, TAU);
      ctx.fillStyle = hsl(ghost[i + 3], 100, 60);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // --- Live bodies --------------------------------------------------------------
  const b = snap.balls;
  for (let i = 0; i < b.length; i += 4) {
    drawBody(ctx, b[i], b[i + 1], b[i + 2], b[i + 3], data.ballStyle, 1);
  }
  ctx.restore();
};

const drawBody = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  h: number,
  style: FramesFile['ballStyle'],
  alpha: number,
) => {
  if (r <= 0) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (style === 'ring') {
    ctx.fillStyle = hsl(h, 100, 50, 0.16 * alpha);
    ctx.fill();
    ctx.strokeStyle = hsl(h, 100, 62, alpha);
    ctx.lineWidth = Math.min(3, Math.max(1, r * 0.25));
    ctx.stroke();
    return;
  }
  ctx.fillStyle = hsl(h, 100, 60, alpha);
  ctx.fill();
  if (r >= 6) {
    // Hot core for a "lit from inside" look.
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.4, 0, TAU);
    ctx.fillStyle = `rgba(255,255,255,${0.55 * alpha})`;
    ctx.fill();
  }
};

export const CanvasRenderer: React.FC<{data: FramesFile; frame: number}> = ({data, frame}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HTMLCanvasElement | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!sceneRef.current) {
      sceneRef.current = document.createElement('canvas');
      sceneRef.current.width = VIDEO_WIDTH;
      sceneRef.current.height = VIDEO_HEIGHT;
    }
    const scene = sceneRef.current;
    const sctx = scene.getContext('2d');
    if (!sctx) return;

    const f = Math.max(0, Math.min(data.frames.length - 1, frame));
    drawScene(sctx, data, f);

    // Composite: sharp pass, then additive wide + tight bloom.
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    ctx.drawImage(scene, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.9;
    ctx.filter = 'blur(28px)';
    ctx.drawImage(scene, 0, 0);
    ctx.globalAlpha = 0.75;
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
