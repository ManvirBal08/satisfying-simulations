/**
 * Reusable stage for every clip: midnight background (#07090E) with a soft
 * radial lift behind the arena, the numbered rule header, the canvas
 * renderer, a telemetry panel fed by the baked snapshots, and frame-exact
 * collision audio.
 *
 * Baked data is fetched from public/baked/<clipId>/ with delayRender so
 * Remotion waits for it before capturing any frame.
 */
import React, {useEffect, useState} from 'react';
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
  getRemotionEnvironment,
  interpolate,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import {
  ARENA_CENTER_X,
  ARENA_CENTER_Y,
  CLIP_FRAMES,
  type EventsFile,
  type FramesFile,
  type HudEntry,
  type RuleText,
} from '../engine/types';
import {CanvasRenderer} from './CanvasRenderer';
import {CollisionAudio} from './CollisionAudio';
import {COLORS, FONTS} from './theme';

const FADE_FRAMES = 12;
const SIDE = 80;
const pad2 = (n: number) => String(n).padStart(2, '0');

interface Baked {
  frames: FramesFile;
  events: EventsFile;
}

const useBakedClip = (clipId: string): {data: Baked | null; error: string | null} => {
  const [handle] = useState(() => delayRender(`Loading baked clip ${clipId}`));
  const [data, setData] = useState<Baked | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (file: string) => {
      const res = await fetch(staticFile(`baked/${clipId}/${file}`));
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      return res.json();
    };
    Promise.all([load('frames.json'), load('events.json')])
      .then(([frames, events]) => {
        if (cancelled) return;
        setData({frames, events});
        continueRender(handle);
      })
      .catch((err: unknown) => {
        const msg = `Missing baked data for "${clipId}" – run \`npm run bake\`. (${String(err)})`;
        if (getRemotionEnvironment().isRendering) {
          cancelRender(new Error(msg));
          return;
        }
        if (cancelled) return;
        setError(msg);
        continueRender(handle);
      });
    return () => {
      cancelled = true;
    };
  }, [clipId, handle]);

  return {data, error};
};

const Backdrop: React.FC = () => (
  <AbsoluteFill
    style={{
      backgroundColor: COLORS.background,
      backgroundImage: [
        // Edge vignette.
        'radial-gradient(ellipse 115% 80% at 50% 54%, transparent 58%, rgba(2, 3, 6, 0.6) 100%)',
        // Soft lift behind the arena.
        `radial-gradient(circle 720px at ${ARENA_CENTER_X}px ${ARENA_CENTER_Y}px, rgba(34, 54, 88, 0.34) 0%, rgba(14, 21, 34, 0.16) 48%, transparent 78%)`,
      ].join(', '),
    }}
  />
);

const RuleHeader: React.FC<{rule: RuleText; index?: number; total?: number}> = ({rule, index, total}) => (
  <div style={{position: 'absolute', left: SIDE, right: SIDE, top: 132, textAlign: 'left'}}>
    <div style={{display: 'flex', alignItems: 'center', gap: 18, fontFamily: FONTS.mono, fontSize: 25, letterSpacing: 5}}>
      <span style={{color: COLORS.mint, fontWeight: 600}}>RULE {pad2(rule.index)}</span>
      <span style={{width: 36, height: 1, background: COLORS.hairline}} />
      <span style={{color: COLORS.textMuted}}>{rule.name}</span>
      {index !== undefined && total !== undefined ? (
        <span style={{marginLeft: 'auto', color: COLORS.textFaint, fontVariantNumeric: 'tabular-nums', letterSpacing: 2}}>
          {pad2(index)} / {pad2(total)}
        </span>
      ) : null}
    </div>
    <div
      style={{
        marginTop: 30,
        fontFamily: FONTS.display,
        fontWeight: 700,
        fontSize: 66,
        lineHeight: 1.08,
        letterSpacing: -1,
      }}
    >
      <div style={{color: COLORS.text}}>{rule.line1}</div>
      <div style={{color: COLORS.cyan}}>{rule.line2}</div>
    </div>
  </div>
);

const StatusPill: React.FC<{done: boolean; doneLabel: string}> = ({done, doneLabel}) => {
  const color = done ? COLORS.amber : COLORS.mint;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '8px 18px',
        borderRadius: 999,
        border: `1px solid ${done ? 'rgba(255, 181, 71, 0.6)' : 'rgba(94, 242, 194, 0.32)'}`,
        background: done ? 'rgba(255, 181, 71, 0.13)' : 'rgba(94, 242, 194, 0.05)',
        color,
        fontFamily: FONTS.mono,
        fontWeight: 600,
        fontSize: 19,
        letterSpacing: 4,
      }}
    >
      <span style={{width: 9, height: 9, borderRadius: 999, background: color}} />
      {done ? doneLabel : 'RUNNING'}
    </div>
  );
};

const Telemetry: React.FC<{entries: HudEntry[]; done: boolean; doneLabel: string}> = ({entries, done, doneLabel}) => (
  <div
    style={{
      position: 'absolute',
      left: SIDE,
      right: SIDE,
      top: 1606,
      borderRadius: 22,
      border: `1px solid ${COLORS.hairline}`,
      background: COLORS.panel,
      overflow: 'hidden',
    }}
  >
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 26px',
        borderBottom: `1px solid ${COLORS.hairline}`,
      }}
    >
      <span style={{fontFamily: FONTS.mono, fontSize: 19, letterSpacing: 5, color: COLORS.textFaint}}>TELEMETRY</span>
      <StatusPill done={done} doneLabel={doneLabel} />
    </div>
    <div style={{display: 'grid', gridTemplateColumns: `repeat(${entries.length}, minmax(0, 1fr))`}}>
      {entries.map((e, i) => (
        <div
          key={e.label}
          style={{
            padding: '20px 26px 24px',
            borderLeft: i === 0 ? 'none' : `1px solid ${COLORS.hairline}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            minWidth: 0,
          }}
        >
          <span style={{fontFamily: FONTS.mono, fontSize: 18, letterSpacing: 4, color: COLORS.textMuted, whiteSpace: 'nowrap'}}>
            {e.label}
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontWeight: 600,
              fontSize: e.value.length > 6 ? 36 : 50,
              lineHeight: '58px',
              color: e.accent ? COLORS.cyan : COLORS.text,
              fontVariantNumeric: 'tabular-nums',
              fontFeatureSettings: '"tnum" 1',
              whiteSpace: 'nowrap',
            }}
          >
            {e.value}
          </span>
        </div>
      ))}
    </div>
  </div>
);

export type SimulationStageProps = {
  clipId: string;
  rule: RuleText;
  /** 1-based position in the compilation, shown as a small counter. */
  index?: number;
  total?: number;
};

export const SimulationStage: React.FC<SimulationStageProps> = ({clipId, rule, index, total}) => {
  const frame = useCurrentFrame();
  const {data, error} = useBakedClip(clipId);

  const length = data?.frames.durationInFrames ?? CLIP_FRAMES;
  const opacity = interpolate(frame, [0, FADE_FRAMES, length - FADE_FRAMES, length], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const snap = data ? data.frames.frames[Math.min(frame, data.frames.frames.length - 1)] : null;

  return (
    <AbsoluteFill>
      <Backdrop />
      <AbsoluteFill style={{opacity}}>
        {data ? <CanvasRenderer data={data.frames} frame={frame} /> : null}
        <RuleHeader rule={rule} index={index} total={total} />
        {snap ? <Telemetry entries={snap.hud} done={snap.done} doneLabel={rule.doneLabel} /> : null}
        {error ? (
          <div
            style={{position: 'absolute', left: SIDE, right: SIDE, top: 900, color: COLORS.amber, fontFamily: FONTS.mono, fontSize: 30}}
          >
            {error}
          </div>
        ) : null}
      </AbsoluteFill>
      {data ? <CollisionAudio events={data.events.events} /> : null}
    </AbsoluteFill>
  );
};
