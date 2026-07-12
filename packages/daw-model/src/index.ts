export const PROJECT_SCHEMA_VERSION = 1 as const;

export interface TempoEvent {
  readonly tick: number;
  readonly beatsPerMinute: number;
}
export interface AudioClip {
  readonly kind: "audio";
  readonly id: string;
  readonly assetId: string;
  readonly startTick: number;
  readonly durationTick: number;
  readonly sourceStartFrame: number;
  readonly sourceDurationFrames: number;
  readonly gain: number;
}

export interface AudioTrack {
  readonly kind: "audio";
  readonly id: string;
  readonly name: string;
  readonly gain: number;
  readonly pan: number;
  readonly clips: readonly AudioClip[];
}

export interface NoteEvent {
  readonly id: string;
  readonly startTick: number;
  readonly durationTick: number;
  readonly pitch: number;
  readonly velocity: number;
}

export interface ControlChangeEvent {
  readonly id: string;
  readonly startTick: number;
  readonly controller: number;
  readonly value: number;
}

export interface NoteClip {
  readonly kind: "notes";
  readonly id: string;
  readonly name: string;
  readonly startTick: number;
  readonly durationTick: number;
  readonly notes: readonly NoteEvent[];
  readonly controlChanges: readonly ControlChangeEvent[];
}

export interface InstrumentTrack {
  readonly kind: "instrument";
  readonly id: string;
  readonly name: string;
  readonly gain: number;
  readonly pan: number;
  readonly clips: readonly NoteClip[];
}

export interface ProjectDocument {
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly sampleRate: number;
  readonly ppq: number;
  readonly tempoMap: readonly TempoEvent[];
  readonly tracks: readonly (AudioTrack | InstrumentTrack)[];
}

export function createEmptyProject(id: string, name = "Untitled Project"): ProjectDocument {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id,
    name,
    sampleRate: 44_100,
    ppq: 960,
    tempoMap: [{ tick: 0, beatsPerMinute: 120 }],
    tracks: [],
  };
}

export interface ProjectCommand {
  readonly type: string;
  apply(project: ProjectDocument): ProjectDocument;
}

export function applyCommand(project: ProjectDocument, command: ProjectCommand): ProjectDocument {
  return command.apply(project);
}

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"] as const;

export function midiNoteName(pitch: number): string {
  const normalizedPitch = Math.round(pitch);
  const noteName = NOTE_NAMES[((normalizedPitch % 12) + 12) % 12];
  const octave = Math.floor(normalizedPitch / 12) - 1;
  return `${noteName}${octave}`;
}
