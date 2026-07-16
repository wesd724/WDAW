export const PROJECT_SCHEMA_VERSION = 2 as const;

export interface TempoEvent {
  readonly tick: number;
  readonly beatsPerMinute: number;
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

export type InstrumentKind = "soft-keys" | "procedural-synth" | "procedural-drums";

export interface InstrumentDefinition {
  readonly id: string;
  readonly name: string;
  readonly kind: InstrumentKind;
  readonly presetId?: string;
}

export interface SynthEnvelopeSettings {
  readonly attackSeconds: number;
  readonly decaySeconds: number;
  readonly sustainLevel: number;
  readonly releaseSeconds: number;
}

/** 패턴이 사용할 내장 합성 경로입니다. 기존 프로젝트는 참조 음색으로 해석합니다. */
export type SynthesisEngine = "reference" | "physical";

export interface ReverbSettings {
  readonly enabled: boolean;
  readonly returnLevel: number;
  readonly decaySeconds: number;
  readonly preDelaySeconds: number;
  readonly dampingFrequency: number;
}

export interface LimiterSettings {
  readonly enabled: boolean;
  readonly thresholdDb: number;
  readonly ceilingDb: number;
  readonly releaseSeconds: number;
}

export interface MasterEffectsSettings {
  readonly reverb: ReverbSettings;
  readonly limiter: LimiterSettings;
}

export const DEFAULT_MASTER_EFFECTS: MasterEffectsSettings = {
  reverb: {
    enabled: true,
    returnLevel: 0.22,
    decaySeconds: 1.8,
    preDelaySeconds: 0.018,
    dampingFrequency: 6_500,
  },
  limiter: {
    enabled: true,
    thresholdDb: -6,
    ceilingDb: -0.3,
    releaseSeconds: 0.08,
  },
};

export interface PatternDocument {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly instrumentId: string;
  readonly lengthTick: number;
  readonly drumVoicePitches?: readonly number[];
  readonly drumVoiceGains?: Readonly<Record<string, number>>;
  readonly pitchGains?: Readonly<Record<string, number>>;
  readonly synthEnvelope?: SynthEnvelopeSettings;
  readonly synthesisEngine?: SynthesisEngine;
  readonly reverbSend?: number;
  readonly notes: readonly NoteEvent[];
  readonly controlChanges: readonly ControlChangeEvent[];
}

export interface PlaylistTrack {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly muted: boolean;
}

export interface PatternClip {
  readonly kind: "pattern";
  readonly id: string;
  readonly trackId: string;
  readonly patternId: string;
  readonly startTick: number;
  readonly durationTick: number;
}

export type PlaylistClip = PatternClip;

export interface PlaylistDocument {
  readonly lengthTick: number;
  readonly tracks: readonly PlaylistTrack[];
  readonly clips: readonly PlaylistClip[];
}

export interface ProjectDocument {
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly sampleRate: number;
  readonly ppq: number;
  readonly tempoMap: readonly TempoEvent[];
  readonly instruments: readonly InstrumentDefinition[];
  readonly patterns: readonly PatternDocument[];
  readonly masterEffects?: MasterEffectsSettings;
  readonly playlist: PlaylistDocument;
  readonly updatedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isGainMap(value: unknown): value is Readonly<Record<string, number>> {
  return isRecord(value) && !Array.isArray(value) && Object.values(value).every((gain) =>
    isFiniteNumber(gain) && gain >= 0 && gain <= 1);
}

function isSynthEnvelope(value: unknown): value is SynthEnvelopeSettings {
  return isRecord(value)
    && isFiniteNumber(value.attackSeconds) && value.attackSeconds >= 0 && value.attackSeconds <= 5
    && isFiniteNumber(value.decaySeconds) && value.decaySeconds >= 0.001 && value.decaySeconds <= 10
    && isFiniteNumber(value.sustainLevel) && value.sustainLevel >= 0 && value.sustainLevel <= 1
    && isFiniteNumber(value.releaseSeconds) && value.releaseSeconds >= 0.001 && value.releaseSeconds <= 10;
}

function isMasterEffects(value: unknown): value is MasterEffectsSettings {
  if (!isRecord(value) || !isRecord(value.reverb) || !isRecord(value.limiter)) return false;
  return typeof value.reverb.enabled === "boolean"
    && isFiniteNumber(value.reverb.returnLevel) && value.reverb.returnLevel >= 0 && value.reverb.returnLevel <= 1
    && isFiniteNumber(value.reverb.decaySeconds) && value.reverb.decaySeconds >= 0.2 && value.reverb.decaySeconds <= 8
    && isFiniteNumber(value.reverb.preDelaySeconds) && value.reverb.preDelaySeconds >= 0 && value.reverb.preDelaySeconds <= 0.2
    && isFiniteNumber(value.reverb.dampingFrequency) && value.reverb.dampingFrequency >= 500 && value.reverb.dampingFrequency <= 20_000
    && typeof value.limiter.enabled === "boolean"
    && isFiniteNumber(value.limiter.thresholdDb) && value.limiter.thresholdDb >= -24 && value.limiter.thresholdDb <= 0
    && isFiniteNumber(value.limiter.ceilingDb) && value.limiter.ceilingDb >= -12 && value.limiter.ceilingDb <= 0
    && isFiniteNumber(value.limiter.releaseSeconds) && value.limiter.releaseSeconds >= 0.01 && value.limiter.releaseSeconds <= 1;
}

/** 저장소나 네트워크 경계에서 읽은 값이 현재 프로젝트 스키마인지 확인합니다. */
export function isProjectDocument(value: unknown): value is ProjectDocument {
  if (!isRecord(value) || value.schemaVersion !== PROJECT_SCHEMA_VERSION) return false;
  if (typeof value.id !== "string" || typeof value.name !== "string") return false;
  if (!isFiniteNumber(value.sampleRate) || !isFiniteNumber(value.ppq) || !isFiniteNumber(value.updatedAt)) return false;
  if (!Array.isArray(value.tempoMap) || !value.tempoMap.every((tempo) =>
    isRecord(tempo) && isFiniteNumber(tempo.tick) && isFiniteNumber(tempo.beatsPerMinute))) return false;
  if (!Array.isArray(value.instruments) || !value.instruments.every((instrument) =>
    isRecord(instrument)
    && typeof instrument.id === "string"
    && typeof instrument.name === "string"
    && (instrument.kind === "soft-keys"
      || instrument.kind === "procedural-synth"
      || instrument.kind === "procedural-drums")
    && (instrument.presetId === undefined || typeof instrument.presetId === "string"))) return false;
  if (!Array.isArray(value.patterns) || value.patterns.length === 0 || !value.patterns.every((pattern) =>
    isRecord(pattern)
    && typeof pattern.id === "string"
    && typeof pattern.name === "string"
    && typeof pattern.color === "string"
    && typeof pattern.instrumentId === "string"
    && isFiniteNumber(pattern.lengthTick)
    && (pattern.drumVoicePitches === undefined
      || (Array.isArray(pattern.drumVoicePitches) && pattern.drumVoicePitches.every(isFiniteNumber)))
    && (pattern.drumVoiceGains === undefined || isGainMap(pattern.drumVoiceGains))
    && (pattern.pitchGains === undefined || isGainMap(pattern.pitchGains))
    && (pattern.synthEnvelope === undefined || isSynthEnvelope(pattern.synthEnvelope))
    && (pattern.synthesisEngine === undefined
      || pattern.synthesisEngine === "reference"
      || pattern.synthesisEngine === "physical")
    && (pattern.reverbSend === undefined
      || (isFiniteNumber(pattern.reverbSend) && pattern.reverbSend >= 0 && pattern.reverbSend <= 1))
    && Array.isArray(pattern.notes)
    && pattern.notes.every((note) => isRecord(note)
      && typeof note.id === "string"
      && isFiniteNumber(note.startTick)
      && isFiniteNumber(note.durationTick)
      && isFiniteNumber(note.pitch)
      && isFiniteNumber(note.velocity))
    && Array.isArray(pattern.controlChanges)
    && pattern.controlChanges.every((control) => isRecord(control)
      && typeof control.id === "string"
      && isFiniteNumber(control.startTick)
      && isFiniteNumber(control.controller)
      && isFiniteNumber(control.value)))) return false;
  if (value.masterEffects !== undefined && !isMasterEffects(value.masterEffects)) return false;
  if (!isRecord(value.playlist) || !isFiniteNumber(value.playlist.lengthTick)) return false;
  if (!Array.isArray(value.playlist.tracks) || value.playlist.tracks.length === 0
    || !value.playlist.tracks.every((track) => isRecord(track)
      && typeof track.id === "string"
      && typeof track.name === "string"
      && typeof track.color === "string"
      && typeof track.muted === "boolean")) return false;
  return Array.isArray(value.playlist.clips) && value.playlist.clips.every((clip) =>
    isRecord(clip)
    && clip.kind === "pattern"
    && typeof clip.id === "string"
    && typeof clip.trackId === "string"
    && typeof clip.patternId === "string"
    && isFiniteNumber(clip.startTick)
    && isFiniteNumber(clip.durationTick));
}

export function createEmptyProject(id: string, name = "새 프로젝트"): ProjectDocument {
  const ppq = 960;
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id,
    name,
    sampleRate: 44_100,
    ppq,
    tempoMap: [{ tick: 0, beatsPerMinute: 120 }],
    instruments: [
      { id: "instrument-soft-keys", name: "소프트 피아노", kind: "soft-keys", presetId: "soft-piano" },
      { id: "instrument-procedural-drums", name: "절차적 드럼 키트", kind: "procedural-drums" },
    ],
    patterns: [{
      id: "pattern-1",
      name: "패턴 1",
      color: "#8bd5ca",
      instrumentId: "instrument-soft-keys",
      lengthTick: ppq * 4,
      notes: [],
      controlChanges: [],
    }],
    masterEffects: DEFAULT_MASTER_EFFECTS,
    playlist: {
      lengthTick: ppq * 4 * 16,
      tracks: [
        { id: "playlist-track-1", name: "트랙 1", color: "#8bd5ca", muted: false },
        { id: "playlist-track-2", name: "트랙 2", color: "#89b4fa", muted: false },
        { id: "playlist-track-3", name: "트랙 3", color: "#c6a0f6", muted: false },
        { id: "playlist-track-4", name: "트랙 4", color: "#f9e2af", muted: false },
      ],
      clips: [],
    },
    updatedAt: Date.now(),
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
