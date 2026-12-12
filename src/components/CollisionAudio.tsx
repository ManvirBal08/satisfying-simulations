/**
 * Turns events.json into frame-exact <Audio> tags. Each event becomes a
 * <Sequence> starting on its frame, trimmed to the sample's length so
 * finished voices don't linger in the render's audio mix.
 * Event density is already throttled at bake time (see bake.ts).
 */
import React from 'react';
import {Audio, Sequence, staticFile, useVideoConfig} from 'remotion';
import {type AudioEvent, CLIP_FRAMES, type SfxName} from '../engine/types';

/** Sample lengths in seconds (must match scripts/generate-sfx.ts). */
const SFX_SECONDS: Record<string, number> = {
  split: 0.25,
  escape: 0.4,
  crush: 0.32,
  morph: 0.5,
  converge: 0.8,
  freeze: 0.9,
  finish: 2.2,
  slice: 0.35,
  press: 0.7,
  whoosh: 0.4,
  clink: 0.3,
};
const NOTE_SECONDS = 0.7;

const lengthOf = (sfx: SfxName) => SFX_SECONDS[sfx] ?? NOTE_SECONDS;

export const CollisionAudio: React.FC<{events: AudioEvent[]; masterVolume?: number}> = ({
  events,
  masterVolume = 0.8,
}) => {
  // useVideoConfig() reports the whole composition; inside the compilation the
  // clip is shorter, so voices are trimmed against the clip length instead.
  const {fps} = useVideoConfig();
  const durationInFrames = CLIP_FRAMES;
  return (
    <>
      {events.map((e, i) => {
        const duration = Math.min(Math.ceil(lengthOf(e.sfx) * fps), durationInFrames - e.frame);
        if (duration <= 0) return null;
        return (
          <Sequence key={`${e.frame}-${i}`} from={e.frame} durationInFrames={duration} layout="none">
            <Audio src={staticFile(`sfx/${e.sfx}.wav`)} volume={e.volume * masterVolume} />
          </Sequence>
        );
      })}
    </>
  );
};
