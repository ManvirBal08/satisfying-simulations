/**
 * Registers every baked clip as its own composition (grouped by rule) and
 * sequences them all into one 8-minute "Compilation" (16 clips x 30 s, 1920x1080 at 60 fps).
 */
import React from 'react';
import {Composition, Folder, Series} from 'remotion';
import {CLIPS, COMPILATION_CLIPS, RULE_TEXT} from './clips';
import {SimulationStage} from './components/SimulationStage';
import {CLIP_FRAMES, type RuleId, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH} from './engine/types';

const RULE_FOLDERS: Record<RuleId, string> = {
  shrinkingCircle: 'shrinking-circle',
  splitterCrusher: 'splitter-crusher',
  polygonMorph: 'polygon-morph',
  ellipseFocus: 'ellipse-focus',
  circlePacking: 'circle-packing',
  spiralTrack: 'spiral-track',
  lightsaberSlice: 'lightsaber-slice',
  hydraulicPress: 'hydraulic-press',
  gravityOrbital: 'gravity-orbital',
  cellMitosis: 'cell-mitosis',
  gravityWells: 'gravity-wells',
  paintReveal: 'paint-reveal',
  pendulumWave: 'pendulum-wave',
  galtonBoard: 'galton-board',
  mergeBalls: 'merge-balls',
  ringEscape: 'ring-escape',
};

export const Compilation: React.FC = () => (
  <Series>
    {COMPILATION_CLIPS.map((clip) => (
      <Series.Sequence key={clip.id} durationInFrames={CLIP_FRAMES} name={clip.id}>
        <SimulationStage clipId={clip.id} rule={RULE_TEXT[clip.rule]} palette={clip.palette} />
      </Series.Sequence>
    ))}
  </Series>
);

export const RemotionRoot: React.FC = () => {
  const rules = Object.keys(RULE_FOLDERS) as RuleId[];
  return (
    <>
      <Composition
        id="Compilation"
        component={Compilation}
        durationInFrames={CLIP_FRAMES * COMPILATION_CLIPS.length}
        fps={VIDEO_FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
      />
      {rules.map((rule) => (
        <Folder key={rule} name={RULE_FOLDERS[rule]}>
          {CLIPS.filter((c) => c.rule === rule).map((clip) => (
            <Composition
              key={clip.id}
              id={clip.id}
              component={SimulationStage}
              durationInFrames={CLIP_FRAMES}
              fps={VIDEO_FPS}
              width={VIDEO_WIDTH}
              height={VIDEO_HEIGHT}
              defaultProps={{clipId: clip.id, rule: RULE_TEXT[clip.rule], palette: clip.palette}}
            />
          ))}
        </Folder>
      ))}
    </>
  );
};
