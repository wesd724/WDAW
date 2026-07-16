import type { PlayableDrumHit, PlayableNote } from "@wdaw/audio-engine";
import type {
  ControlChangeEvent,
  NoteEvent,
  PatternDocument,
  ProjectDocument,
  SynthesisEngine,
  SynthEnvelopeSettings,
} from "@wdaw/daw-model";
import { drumVoiceForPitch } from "./drum-voices";

export interface PitchedPlaybackMaterial {
  readonly playbackId: string;
  readonly instrumentId: string;
  readonly synthesisEngine: SynthesisEngine;
  readonly envelope: SynthEnvelopeSettings | undefined;
  readonly outputGain: number;
  readonly reverbSend: number;
  readonly notes: readonly PlayableNote[];
  readonly controls: readonly ControlChangeEvent[];
}

export interface DrumPlaybackMaterial {
  readonly playbackId: string;
  readonly outputGain: number;
  readonly reverbSend: number;
  readonly hits: readonly PlayableDrumHit[];
}

export interface PlaybackMaterial {
  readonly pitched: readonly PitchedPlaybackMaterial[];
  readonly drums: readonly DrumPlaybackMaterial[];
}

function scaledVelocity(velocity: number, gain: number): number {
  return Math.max(0, Math.min(127, Math.round(velocity * gain)));
}

function pitchGain(pattern: PatternDocument, pitch: number): number {
  return pattern.pitchGains?.[String(pitch)] ?? 1;
}

function drumGain(pattern: PatternDocument, pitch: number): number {
  return pattern.drumVoiceGains?.[String(pitch)] ?? 1;
}

function drumHitsForPattern(
  pattern: PatternDocument,
  offsetTick = 0,
  maximumDurationTick = pattern.lengthTick,
): readonly PlayableDrumHit[] {
  return pattern.notes.flatMap((note) => {
    if (note.startTick >= maximumDurationTick) return [];
    const voice = drumVoiceForPitch(note.pitch);
    const velocity = scaledVelocity(note.velocity, drumGain(pattern, note.pitch));
    return voice && velocity > 0
      ? [{ startTick: offsetTick + note.startTick, sound: voice.sound, velocity }]
      : [];
  });
}

function playableNote(pattern: PatternDocument, note: NoteEvent): PlayableNote | undefined {
  const gain = pitchGain(pattern, note.pitch);
  return gain > 0 ? {
    startTick: note.startTick,
    durationTick: note.durationTick,
    pitch: note.pitch,
    velocity: note.velocity,
    gain,
  } : undefined;
}

export function patternPlaybackMaterial(pattern: PatternDocument): PlaybackMaterial {
  if (pattern.instrumentId === "instrument-procedural-drums") {
    return {
      pitched: [],
      drums: [{
        playbackId: pattern.id,
        outputGain: pattern.outputGain ?? 1,
        reverbSend: pattern.reverbSend ?? 0.08,
        hits: drumHitsForPattern(pattern),
      }],
    };
  }
  const notes = pattern.notes.flatMap((note) => {
    const playable = playableNote(pattern, note);
    return playable ? [playable] : [];
  });
  return {
    pitched: [{
      playbackId: pattern.id,
      instrumentId: pattern.instrumentId,
      synthesisEngine: pattern.synthesisEngine ?? "reference",
      envelope: pattern.synthEnvelope,
      outputGain: pattern.outputGain ?? 1,
      reverbSend: pattern.reverbSend ?? 0.12,
      notes,
      controls: pattern.controlChanges,
    }],
    drums: [],
  };
}

export function playlistPlaybackMaterial(project: ProjectDocument): PlaybackMaterial {
  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  const mutedTracks = new Set(project.playlist.tracks.filter((track) => track.muted).map((track) => track.id));
  const pitchedByPattern = new Map<string, {
    instrumentId: string;
    synthesisEngine: SynthesisEngine;
    envelope: SynthEnvelopeSettings | undefined;
    outputGain: number;
    reverbSend: number;
    notes: PlayableNote[];
    controls: ControlChangeEvent[];
  }>();
  const drumsByPattern = new Map<string, {
    outputGain: number;
    reverbSend: number;
    hits: PlayableDrumHit[];
  }>();

  for (const clip of project.playlist.clips) {
    if (mutedTracks.has(clip.trackId)) continue;
    const pattern = patterns.get(clip.patternId);
    if (!pattern) continue;
    if (pattern.instrumentId === "instrument-procedural-drums") {
      const part = drumsByPattern.get(pattern.id) ?? {
        outputGain: pattern.outputGain ?? 1,
        reverbSend: pattern.reverbSend ?? 0.08,
        hits: [],
      };
      drumsByPattern.set(pattern.id, part);
      part.hits.push(...drumHitsForPattern(pattern, clip.startTick, clip.durationTick));
      continue;
    }
    const part: {
      instrumentId: string;
      synthesisEngine: SynthesisEngine;
      envelope: SynthEnvelopeSettings | undefined;
      outputGain: number;
      reverbSend: number;
      notes: PlayableNote[];
      controls: ControlChangeEvent[];
    } = pitchedByPattern.get(pattern.id) ?? {
      instrumentId: pattern.instrumentId,
      synthesisEngine: pattern.synthesisEngine ?? "reference",
      envelope: pattern.synthEnvelope,
      outputGain: pattern.outputGain ?? 1,
      reverbSend: pattern.reverbSend ?? 0.12,
      notes: [],
      controls: [],
    };
    pitchedByPattern.set(pattern.id, part);
    for (const note of pattern.notes) {
      if (note.startTick >= clip.durationTick) continue;
      const playable = playableNote(pattern, note);
      if (!playable) continue;
      part.notes.push({
        ...playable,
        startTick: clip.startTick + note.startTick,
        durationTick: Math.min(note.durationTick, clip.durationTick - note.startTick),
      });
    }
    for (const control of pattern.controlChanges) {
      if (control.startTick >= clip.durationTick) continue;
      part.controls.push({
        ...control,
        id: `${clip.id}:${control.id}`,
        startTick: clip.startTick + control.startTick,
      });
    }
  }

  return {
    pitched: [...pitchedByPattern].map(([playbackId, part]) => ({ playbackId, ...part })),
    drums: [...drumsByPattern].map(([playbackId, part]) => ({ playbackId, ...part })),
  };
}
