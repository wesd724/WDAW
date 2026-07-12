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

export interface ProjectDocument {
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly sampleRate: number;
  readonly ppq: number;
  readonly tempoMap: readonly TempoEvent[];
  readonly tracks: readonly AudioTrack[];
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
