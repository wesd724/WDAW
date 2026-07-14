import type { PlayableDrumHit } from "@wdaw/audio-engine";
import type {
  ControlChangeEvent,
  NoteEvent,
  PatternDocument,
  ProjectDocument,
} from "@wdaw/daw-model";
import { drumVoiceForPitch } from "./drum-voices";

export interface PlaybackMaterial {
  readonly notes: readonly NoteEvent[];
  readonly controls: readonly ControlChangeEvent[];
  readonly drums: readonly PlayableDrumHit[];
}

function drumHitsForPattern(
  pattern: PatternDocument,
  offsetTick = 0,
  maximumDurationTick = pattern.lengthTick,
): readonly PlayableDrumHit[] {
  return pattern.notes.flatMap((note) => {
    if (note.startTick >= maximumDurationTick) return [];
    const voice = drumVoiceForPitch(note.pitch);
    return voice ? [{ startTick: offsetTick + note.startTick, sound: voice.sound, velocity: note.velocity }] : [];
  });
}

export function patternPlaybackMaterial(pattern: PatternDocument): PlaybackMaterial {
  if (pattern.instrumentId === "instrument-procedural-drums") {
    return { notes: [], controls: [], drums: drumHitsForPattern(pattern) };
  }
  return { notes: pattern.notes, controls: pattern.controlChanges, drums: [] };
}

export function playlistPlaybackMaterial(project: ProjectDocument): PlaybackMaterial {
  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  const mutedTracks = new Set(project.playlist.tracks.filter((track) => track.muted).map((track) => track.id));
  const notes: NoteEvent[] = [];
  const controls: ControlChangeEvent[] = [];
  const drums: PlayableDrumHit[] = [];

  for (const clip of project.playlist.clips) {
    if (mutedTracks.has(clip.trackId)) continue;
    const pattern = patterns.get(clip.patternId);
    if (!pattern) continue;
    if (pattern.instrumentId === "instrument-procedural-drums") {
      drums.push(...drumHitsForPattern(pattern, clip.startTick, clip.durationTick));
      continue;
    }
    for (const note of pattern.notes) {
      if (note.startTick >= clip.durationTick) continue;
      notes.push({
        ...note,
        id: `${clip.id}:${note.id}`,
        startTick: clip.startTick + note.startTick,
        durationTick: Math.min(note.durationTick, clip.durationTick - note.startTick),
      });
    }
    for (const control of pattern.controlChanges) {
      if (control.startTick >= clip.durationTick) continue;
      controls.push({ ...control, id: `${clip.id}:${control.id}`, startTick: clip.startTick + control.startTick });
    }
  }

  return { notes, controls, drums };
}
