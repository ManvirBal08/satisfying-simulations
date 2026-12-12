/**
 * Reusable stage for every clip: rich dark background (#07080C) with a faint
 * palette-tinted lift behind the arena, a single-line headline at the top,
 * the canvas renderer and frame-exact collision audio. No HUD.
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
import {ARENA_CENTER_X, ARENA_CENTER_Y, CLIP_FRAMES, type EventsFile, type FramesFile, type RuleText} from '../engine/types';
import {CanvasRenderer} from './CanvasRenderer';
import {CollisionAudio} from './CollisionAudio';
import {cssRgb, PALETTES, type PaletteId, rgba} from './palettes';
import {COLORS, FONTS} from './theme';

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

const Backdrop: React.FC<{palette: PaletteId}> = ({palette}) => {
  const tint = PALETTES[palette].arena;
  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.background,
        backgroundImage: [
          // Edge vignette.
          'radial-gradient(ellipse 85% 95% at 50% 55%, transparent 60%, rgba(0, 0, 0, 0.55) 100%)',
          // Faint palette-tinted lift behind the arena.
          `radial-gradient(circle 560px at ${ARENA_CENTER_X}px ${ARENA_CENTER_Y}px, ${rgba(tint, 0.09)} 0%, ${rgba(tint, 0.03)} 50%, transparent 80%)`,
        ].join(', '),
      }}
    />
  );
};

const Headline: React.FC<{rule: RuleText; palette: PaletteId}> = ({rule, palette}) => (
  <div
    style={{
      position: 'absolute',
      left: 0,
      right: 0,
      top: 46,
      textAlign: 'center',
      whiteSpace: 'nowrap',
      fontFamily: FONTS.display,
      fontWeight: 700,
      fontSize: 62,
      lineHeight: 1.1,
      letterSpacing: -1,
      color: COLORS.text,
    }}
  >
    {rule.lead} <span style={{color: cssRgb(PALETTES[palette].accent)}}>{rule.punch}</span>
  </div>
);

export type SimulationStageProps = {
  clipId: string;
  rule: RuleText;
  palette: PaletteId;
};

export const SimulationStage: React.FC<SimulationStageProps> = ({clipId, rule, palette}) => {
  const frame = useCurrentFrame();
  const {data, error} = useBakedClip(clipId);

  const length = data?.frames.durationInFrames ?? CLIP_FRAMES;
  const opacity = interpolate(frame, [0, FADE_FRAMES, length - FADE_FRAMES, length], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <Backdrop palette={palette} />
      <AbsoluteFill style={{opacity}}>
        {data ? <CanvasRenderer data={data.frames} frame={frame} palette={palette} /> : null}
        <Headline rule={rule} palette={palette} />
        {error ? (
          <div
            style={{position: 'absolute', left: 80, right: 80, top: 520, color: '#FF6B6B', fontFamily: FONTS.mono, fontSize: 28}}
          >
            {error}
          </div>
        ) : null}
      </AbsoluteFill>
      {data ? <CollisionAudio events={data.events.events} /> : null}
    </AbsoluteFill>
  );
};
