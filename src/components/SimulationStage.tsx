/**
 * Reusable stage for every clip: pure #000000 background, left-aligned rule
 * text (white line + red line), a live HUD fed by the baked snapshots, the
 * canvas renderer and frame-exact collision audio.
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
import {CLIP_FRAMES, type EventsFile, type FramesFile, type HudEntry, type RuleText} from '../engine/types';
import {CanvasRenderer} from './CanvasRenderer';
import {CollisionAudio} from './CollisionAudio';

const RED = '#ff2d3d';
const FONT = '"Inter", "Helvetica Neue", Arial, sans-serif';
const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, monospace';
const FADE_FRAMES = 12;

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

const RuleHeader: React.FC<{rule: RuleText}> = ({rule}) => (
  <div style={{position: 'absolute', left: 80, right: 80, top: 150, textAlign: 'left', fontFamily: FONT}}>
    <div style={{color: RED, fontSize: 34, fontWeight: 800, letterSpacing: 8, marginBottom: 18}}>{rule.tag}</div>
    <div style={{color: '#ffffff', fontSize: 64, fontWeight: 800, lineHeight: 1.12}}>{rule.white}</div>
    <div style={{color: RED, fontSize: 64, fontWeight: 800, lineHeight: 1.12}}>{rule.red}</div>
  </div>
);

const Hud: React.FC<{entries: HudEntry[]; done: boolean}> = ({entries, done}) => (
  <div
    style={{
      position: 'absolute',
      left: 80,
      right: 80,
      top: 1600,
      display: 'flex',
      flexWrap: 'wrap',
      gap: '18px 56px',
      fontFamily: MONO,
    }}
  >
    {entries.map((e) => (
      <div key={e.label} style={{display: 'flex', flexDirection: 'column'}}>
        <span style={{color: 'rgba(255,255,255,0.55)', fontSize: 24, letterSpacing: 4}}>{e.label}</span>
        <span
          style={{
            color: e.accent ? RED : '#ffffff',
            fontSize: 56,
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {e.value}
        </span>
      </div>
    ))}
    {done ? (
      <div style={{alignSelf: 'flex-end', color: RED, fontSize: 30, fontWeight: 800, letterSpacing: 6, paddingBottom: 10}}>
        ● COMPLETE
      </div>
    ) : null}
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
    <AbsoluteFill style={{backgroundColor: '#000000'}}>
      <AbsoluteFill style={{opacity}}>
        {data ? <CanvasRenderer data={data.frames} frame={frame} /> : null}
        <RuleHeader rule={rule} />
        {snap ? <Hud entries={snap.hud} done={snap.done} /> : null}
        {index !== undefined && total !== undefined ? (
          <div
            style={{
              position: 'absolute',
              right: 80,
              top: 160,
              color: 'rgba(255,255,255,0.4)',
              fontFamily: MONO,
              fontSize: 28,
            }}
          >
            {String(index).padStart(2, '0')}/{String(total).padStart(2, '0')}
          </div>
        ) : null}
        {error ? (
          <div style={{position: 'absolute', left: 80, right: 80, top: 900, color: RED, fontFamily: MONO, fontSize: 32}}>
            {error}
          </div>
        ) : null}
      </AbsoluteFill>
      {data ? <CollisionAudio events={data.events.events} /> : null}
    </AbsoluteFill>
  );
};
