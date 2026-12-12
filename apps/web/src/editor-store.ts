import {
  DEFAULT_MASTER_EFFECTS,
  PROJECT_SCHEMA_VERSION,
  createEmptyProject,
  type ControlChangeEvent,
  type NoteEvent,
  type PatternDocument,
  type PlaylistClip,
  type PlaylistTrack,
  type ProjectDocument,
  type LimiterSettings,
  type MasterEffectsSettings,
  type ReverbSettings,
  type SynthesisEngine,
  type SynthEnvelopeSettings,
} from "@wdaw/daw-model";
import { defaultSynthEnvelope } from "@wdaw/audio-engine";
import { create } from "zustand";
import {
  DEFAULT_DRUM_VOICE_PITCHES,
  drumVoiceForPitch,
  drumVoicePitchesForPattern,
} from "./drum-voices";
import { instrumentForId, projectInstrumentDefinitions } from "./instrument-catalog";
import { constrainPlaylistClipDrag, constrainPlaylistClipDuration } from "./playlist-editing";
import {
  applyPlaylistHistory,
  EMPTY_PLAYLIST_HISTORY,
  recordPlaylistEdit,
  removePatternsFromPlaylistHistory,
  type PlaylistHistory,
} from "./playlist-history";

export const PPQ = 960;
export const MAX_BARS = 64;
export const MIN_PITCH = 21;
export const MAX_PITCH = 108;

let entitySequence = 0;

export type SelectionMode = "replace" | "add" | "toggle";
export type SnapDivision = 4 | 8 | 16 | 32;
export type EditorView = "playlist" | "piano-roll" | "drum-sequencer";

export interface NoteDragDelta {
  readonly tick: number;
  readonly pitch: number;
}

const MAX_PATTERN_EDIT_HISTORY = 100;

interface PatternEditSnapshot {
  readonly notes: readonly NoteEvent[];
  readonly sustainEvents: readonly ControlChangeEvent[];
  readonly selectedNoteIds: readonly string[];
  readonly inputVelocity: number;
}

interface PatternEditCommand {
  readonly patternId: string;
  readonly before: PatternEditSnapshot;
  readonly after: PatternEditSnapshot;
}

interface PatternEditHistory {
  readonly undo: readonly PatternEditCommand[];
  readonly redo: readonly PatternEditCommand[];
  readonly transactionStart?: PatternEditSnapshot;
}

type PatternEditHistories = Readonly<Record<string, PatternEditHistory | undefined>>;

export function ticksForDivision(division: SnapDivision): number {
  return (PPQ * 4) / division;
}

function newId(prefix: string): string {
  entitySequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${entitySequence.toString(36)}`;
}

function clamp(value: number, min: number, max: number): number {
  const normalized = Number.isFinite(value) ? Math.round(value) : min;
  return Math.max(min, Math.min(max, normalized));
}

function clampGain(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1));
}

function mergeSelection(
  currentIds: readonly string[],
  incomingIds: readonly string[],
  mode: SelectionMode,
): readonly string[] {
  if (mode === "replace") return [...incomingIds];
  const selection = new Set(currentIds);
  for (const id of incomingIds) {
    if (mode === "toggle" && selection.has(id)) selection.delete(id);
    else selection.add(id);
  }
  return [...selection];
}

export function constrainNoteDrag(
  notes: readonly NoteEvent[],
  noteIds: readonly string[],
  deltaTick: number,
  deltaPitch: number,
  totalTicks: number,
): NoteDragDelta {
  const idSet = new Set(noteIds);
  const movingNotes = notes.filter((note) => idSet.has(note.id));
  if (movingNotes.length === 0) return { tick: 0, pitch: 0 };
  const minStartTick = Math.min(...movingNotes.map((note) => note.startTick));
  const maxEndTick = Math.max(...movingNotes.map((note) => note.startTick + note.durationTick));
  const minNotePitch = Math.min(...movingNotes.map((note) => note.pitch));
  const maxNotePitch = Math.max(...movingNotes.map((note) => note.pitch));
  return {
    tick: Math.max(-minStartTick, Math.min(totalTicks - maxEndTick, deltaTick)),
    pitch: Math.max(MIN_PITCH - minNotePitch, Math.min(MAX_PITCH - maxNotePitch, deltaPitch)),
  };
}

function patternBars(pattern: PatternDocument): number {
  return Math.max(1, Math.ceil(pattern.lengthTick / (PPQ * 4)));
}

function patternEditSnapshot(
  state: EditorState,
  change: Partial<Pick<EditorState, "notes" | "sustainEvents" | "selectedNoteIds" | "inputVelocity">> = {},
): PatternEditSnapshot {
  return {
    notes: change.notes ?? state.notes,
    sustainEvents: change.sustainEvents ?? state.sustainEvents,
    selectedNoteIds: change.selectedNoteIds ?? state.selectedNoteIds,
    inputVelocity: change.inputVelocity ?? state.inputVelocity,
  };
}

function patternEventsEqual(left: PatternEditSnapshot, right: PatternEditSnapshot): boolean {
  if (left.notes.length !== right.notes.length || left.sustainEvents.length !== right.sustainEvents.length) {
    return false;
  }
  const notesEqual = left.notes.every((note, index) => {
    const candidate = right.notes[index];
    return candidate !== undefined
      && note.id === candidate.id
      && note.startTick === candidate.startTick
      && note.durationTick === candidate.durationTick
      && note.pitch === candidate.pitch
      && note.velocity === candidate.velocity;
  });
  if (!notesEqual) return false;
  return left.sustainEvents.every((event, index) => {
    const candidate = right.sustainEvents[index];
    return candidate !== undefined
      && event.id === candidate.id
      && event.startTick === candidate.startTick
      && event.controller === candidate.controller
      && event.value === candidate.value;
  });
}

function patternEditHistory(state: EditorState): PatternEditHistory {
  return state.patternEditHistories[state.activePatternId] ?? { undo: [], redo: [] };
}

function recordPatternEdit(
  state: EditorState,
  change: Partial<Pick<EditorState, "notes" | "sustainEvents" | "selectedNoteIds" | "inputVelocity">>,
): Partial<EditorState> {
  const history = patternEditHistory(state);
  const before = patternEditSnapshot(state);
  const after = patternEditSnapshot(state, change);
  const commitsDraft = state.draftPatternId === state.activePatternId && after.notes.length > 0;
  if (history.transactionStart) {
    return {
      ...change,
      ...(commitsDraft ? { draftPatternId: undefined } : {}),
    };
  }
  if (patternEventsEqual(before, after)) return change;
  const command: PatternEditCommand = { patternId: state.activePatternId, before, after };
  return {
    ...change,
    ...(commitsDraft ? { draftPatternId: undefined } : {}),
    patternEditHistories: {
      ...state.patternEditHistories,
      [state.activePatternId]: {
        undo: [...history.undo, command].slice(-MAX_PATTERN_EDIT_HISTORY),
        redo: [],
      },
    },
  };
}

export function editorViewForPattern(pattern: PatternDocument): EditorView {
  return pattern.instrumentId === "instrument-procedural-drums" ? "drum-sequencer" : "piano-roll";
}

export function synthEnvelopeForPattern(pattern: PatternDocument): SynthEnvelopeSettings {
  if (pattern.synthEnvelope) return pattern.synthEnvelope;
  const instrument = instrumentForId(pattern.instrumentId);
  return defaultSynthEnvelope(instrument.presetId ?? "soft-piano");
}

function synchronizeActivePattern(state: EditorState): readonly PatternDocument[] {
  return state.patterns.map((pattern) => pattern.id === state.activePatternId
    ? {
        ...pattern,
        lengthTick: state.totalBars * PPQ * 4,
        notes: state.notes,
        controlChanges: state.sustainEvents,
      }
    : pattern);
}

const PATTERN_COLORS = ["#c6a0f6", "#89b4fa", "#8bd5ca", "#f9e2af", "#f38ba8"] as const;

function createDraftPattern(instrumentId: string, committedPatternCount: number): PatternDocument {
  const instrument = instrumentForId(instrumentId);
  const isDrumPattern = instrument.kind === "procedural-drums";
  return {
    id: newId("pattern"),
    name: `${instrument.name} 패턴 ${committedPatternCount + 1}`,
    color: PATTERN_COLORS[committedPatternCount % PATTERN_COLORS.length]!,
    instrumentId: instrument.id,
    lengthTick: PPQ * 4,
    reverbSend: isDrumPattern ? 0.08 : 0.12,
    ...(isDrumPattern
      ? { drumVoicePitches: [...DEFAULT_DRUM_VOICE_PITCHES] }
      : {
          synthEnvelope: defaultSynthEnvelope(instrument.presetId ?? "soft-piano"),
          synthesisEngine: "reference" as const,
        }),
    notes: [],
    controlChanges: [],
  };
}

export function committedPatterns(
  patterns: readonly PatternDocument[],
  draftPatternId: string | undefined,
): readonly PatternDocument[] {
  return draftPatternId === undefined
    ? patterns
    : patterns.filter((pattern) => pattern.id !== draftPatternId);
}

const initialProject = createEmptyProject("local-project");
const initialDraftPattern = createDraftPattern("instrument-soft-keys", 0);

export interface EditorState {
  readonly projectId: string;
  readonly projectName: string;
  readonly patterns: readonly PatternDocument[];
  readonly masterEffects: MasterEffectsSettings;
  readonly playlistTracks: readonly PlaylistTrack[];
  readonly playlistClips: readonly PlaylistClip[];
  readonly playlistBars: number;
  readonly playlistHistory: PlaylistHistory;
  readonly activePatternId: string;
  readonly draftPatternId: string | undefined;
  readonly editorView: EditorView;
  readonly notes: readonly NoteEvent[];
  readonly sustainEvents: readonly ControlChangeEvent[];
  readonly selectedNoteIds: readonly string[];
  readonly inputVelocity: number;
  readonly isPlaying: boolean;
  readonly bpm: number;
  readonly totalBars: number;
  readonly pianoRollSnapDivision: SnapDivision;
  readonly playlistSnapDivision: SnapDivision;
  readonly patternEditHistories: PatternEditHistories;
  loadProject: (project: ProjectDocument) => void;
  setProjectName: (name: string) => void;
  setEditorView: (view: EditorView) => void;
  createPattern: (instrumentId: string) => void;
  selectPattern: (patternId: string) => void;
  renamePattern: (patternId: string, name: string) => void;
  deletePatterns: (patternIds: readonly string[]) => void;
  createPlaylistTrack: () => void;
  renamePlaylistTrack: (trackId: string, name: string) => void;
  deletePlaylistTrack: (trackId: string) => void;
  togglePlaylistTrackMute: (trackId: string) => void;
  placeActivePattern: (trackId: string, startTick: number) => string | undefined;
  moveOrCopyPlaylistClips: (
    clipIds: readonly string[],
    deltaTick: number,
    deltaTrack: number,
    copy: boolean,
  ) => readonly string[];
  resizePlaylistClip: (clipId: string, durationTick: number) => void;
  removePlaylistClips: (clipIds: readonly string[]) => void;
  setPlaylistBars: (bars: number) => void;
  undoPlaylistEdit: () => void;
  redoPlaylistEdit: () => void;
  addNote: (pitch: number, startTick: number, selectionMode: SelectionMode) => void;
  selectNotes: (noteIds: readonly string[], selectionMode: SelectionMode) => void;
  moveOrCopyNotes: (noteIds: readonly string[], deltaTick: number, deltaPitch: number, copy: boolean) => void;
  resizeNote: (noteId: string, durationTick: number) => void;
  removeNote: (noteId: string) => void;
  selectAllNotes: () => void;
  deleteSelectedNote: () => void;
  clearAllNotes: () => void;
  setDrumStep: (pitch: number, startTick: number, enabled: boolean) => void;
  addDrumVoice: (pitch: number) => void;
  removeDrumVoice: (pitch: number) => void;
  setDrumVoiceGain: (pitch: number, gain: number) => void;
  setPitchGain: (pitch: number, gain: number) => void;
  setSynthEnvelope: (settings: SynthEnvelopeSettings) => void;
  setSynthesisEngine: (engine: SynthesisEngine) => void;
  setPatternOutputGain: (gain: number) => void;
  setPatternReverbSend: (gain: number) => void;
  setMasterReverb: (settings: ReverbSettings) => void;
  setMasterLimiter: (settings: LimiterSettings) => void;
  toggleSustainAtTick: (startTick: number) => void;
  removeSustainAtTick: (startTick: number) => void;
  clearSustainEvents: () => void;
  setInputVelocity: (velocity: number) => void;
  setBpm: (bpm: number) => void;
  setTotalBars: (totalBars: number) => void;
  setPianoRollSnapDivision: (snapDivision: SnapDivision) => void;
  setPlaylistSnapDivision: (snapDivision: SnapDivision) => void;
  beginPatternEdit: () => void;
  endPatternEdit: () => void;
  undoPatternEdit: () => void;
  redoPatternEdit: () => void;
  setPlaying: (isPlaying: boolean) => void;
}

export function editorStateToProject(state: EditorState): ProjectDocument {
  const patterns = committedPatterns(synchronizeActivePattern(state), state.draftPatternId);
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: state.projectId,
    name: state.projectName,
    sampleRate: 44_100,
    ppq: PPQ,
    tempoMap: [{ tick: 0, beatsPerMinute: state.bpm }],
    instruments: projectInstrumentDefinitions(),
    patterns,
    masterEffects: state.masterEffects,
    playlist: {
      lengthTick: state.playlistBars * PPQ * 4,
      tracks: state.playlistTracks,
      clips: state.playlistClips,
    },
    updatedAt: Date.now(),
  };
}

export const useEditorStore = create<EditorState>((set) => ({
  projectId: initialProject.id,
  projectName: initialProject.name,
  patterns: [initialDraftPattern],
  masterEffects: initialProject.masterEffects ?? DEFAULT_MASTER_EFFECTS,
  playlistTracks: initialProject.playlist.tracks,
  playlistClips: initialProject.playlist.clips,
  playlistBars: Math.ceil(initialProject.playlist.lengthTick / (PPQ * 4)),
  playlistHistory: EMPTY_PLAYLIST_HISTORY,
  activePatternId: initialDraftPattern.id,
  draftPatternId: initialDraftPattern.id,
  editorView: "playlist",
  notes: initialDraftPattern.notes,
  sustainEvents: initialDraftPattern.controlChanges,
  selectedNoteIds: [],
  inputVelocity: 100,
  isPlaying: false,
  bpm: initialProject.tempoMap[0]?.beatsPerMinute ?? 120,
  totalBars: patternBars(initialDraftPattern),
  pianoRollSnapDivision: 8,
  playlistSnapDivision: 8,
  patternEditHistories: {},

  loadProject: (project) => set((state) => {
    const activePattern = project.patterns.find((pattern) => pattern.id === state.activePatternId)
      ?? project.patterns[0];
    const draftPattern = activePattern ? undefined : createDraftPattern("instrument-soft-keys", 0);
    const nextPattern = activePattern ?? draftPattern!;
    return {
      projectId: project.id,
      projectName: project.name,
      patterns: activePattern ? project.patterns : [nextPattern],
      masterEffects: project.masterEffects ?? DEFAULT_MASTER_EFFECTS,
      playlistTracks: project.playlist.tracks,
      playlistClips: project.playlist.clips,
      playlistBars: Math.max(1, Math.ceil(project.playlist.lengthTick / (PPQ * 4))),
      playlistHistory: EMPTY_PLAYLIST_HISTORY,
      activePatternId: nextPattern.id,
      draftPatternId: draftPattern?.id,
      notes: nextPattern.notes,
      sustainEvents: nextPattern.controlChanges,
      selectedNoteIds: [],
      bpm: project.tempoMap[0]?.beatsPerMinute ?? 120,
      totalBars: patternBars(nextPattern),
      isPlaying: false,
      patternEditHistories: {},
      editorView: state.editorView === "playlist" ? "playlist" : editorViewForPattern(nextPattern),
    };
  }),
  setProjectName: (name) => set({ projectName: name }),
  setEditorView: (editorView) => set((state) => ({
    editorView,
    ...(editorView === "playlist" ? { patterns: synchronizeActivePattern(state) } : {}),
  })),
  createPattern: (instrumentId) => set((state) => {
    const synchronizedPatterns = synchronizeActivePattern(state);
    const patterns = committedPatterns(synchronizedPatterns, state.draftPatternId);
    const pattern = createDraftPattern(instrumentId, patterns.length);
    const patternEditHistories = state.draftPatternId === undefined
      ? state.patternEditHistories
      : Object.fromEntries(
          Object.entries(state.patternEditHistories)
            .filter(([patternId]) => patternId !== state.draftPatternId),
        ) as PatternEditHistories;
    return {
      patterns: [...patterns, pattern],
      activePatternId: pattern.id,
      draftPatternId: pattern.id,
      notes: [],
      sustainEvents: [],
      selectedNoteIds: [],
      totalBars: 1,
      patternEditHistories,
      editorView: editorViewForPattern(pattern),
    };
  }),
  selectPattern: (patternId) => set((state) => {
    if (patternId === state.activePatternId) return {};
    const synchronizedPatterns = synchronizeActivePattern(state);
    const pattern = synchronizedPatterns.find((candidate) => candidate.id === patternId);
    if (!pattern) return {};
    const patterns = committedPatterns(synchronizedPatterns, state.draftPatternId);
    if (!patterns.some((candidate) => candidate.id === patternId)) return {};
    return {
      patterns,
      activePatternId: pattern.id,
      draftPatternId: undefined,
      notes: pattern.notes,
      sustainEvents: pattern.controlChanges,
      selectedNoteIds: [],
      totalBars: patternBars(pattern),
      ...(state.editorView === "playlist" ? {} : { editorView: editorViewForPattern(pattern) }),
    };
  }),
  renamePattern: (patternId, name) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === patternId
      ? { ...pattern, name }
      : pattern),
  })),
  deletePatterns: (patternIds) => set((state) => {
    const requestedIds = new Set(patternIds);
    const deletedIds = new Set(state.patterns
      .filter((pattern) => pattern.id !== state.draftPatternId && requestedIds.has(pattern.id))
      .map((pattern) => pattern.id));
    if (deletedIds.size === 0) return state;

    const synchronizedPatterns = synchronizeActivePattern(state);
    const patterns = synchronizedPatterns.filter((pattern) => !deletedIds.has(pattern.id));
    const patternEditHistories = Object.fromEntries(
      Object.entries(state.patternEditHistories).filter(([candidateId]) => !deletedIds.has(candidateId)),
    ) as PatternEditHistories;
    const baseChange = {
      patterns,
      patternEditHistories,
      playlistClips: state.playlistClips.filter((clip) => !deletedIds.has(clip.patternId)),
      playlistHistory: removePatternsFromPlaylistHistory(state.playlistHistory, deletedIds),
    };
    if (!deletedIds.has(state.activePatternId)) return baseChange;
    const next = patterns[0];
    if (next) {
      return {
        ...baseChange,
        draftPatternId: undefined,
        activePatternId: next.id,
        notes: next.notes,
        sustainEvents: next.controlChanges,
        selectedNoteIds: [],
        totalBars: patternBars(next),
        ...(state.editorView === "playlist" ? {} : { editorView: editorViewForPattern(next) }),
      };
    }
    const target = synchronizedPatterns.find((pattern) => pattern.id === state.activePatternId)!;
    const draftPattern = createDraftPattern(target.instrumentId, 0);
    return {
      ...baseChange,
      patterns: [draftPattern],
      activePatternId: draftPattern.id,
      draftPatternId: draftPattern.id,
      notes: [],
      sustainEvents: [],
      selectedNoteIds: [],
      totalBars: 1,
      ...(state.editorView === "playlist" ? {} : { editorView: editorViewForPattern(draftPattern) }),
    };
  }),
  createPlaylistTrack: () => set((state) => recordPlaylistEdit(state, {
    playlistTracks: [...state.playlistTracks, {
      id: newId("track"),
      name: `트랙 ${state.playlistTracks.length + 1}`,
      color: "#667085",
      muted: false,
    }],
  })),
  renamePlaylistTrack: (trackId, name) => set((state) => recordPlaylistEdit(state, {
    playlistTracks: state.playlistTracks.map((track) => track.id === trackId && track.name !== name
      ? { ...track, name }
      : track),
  })),
  deletePlaylistTrack: (trackId) => set((state) => {
    if (state.playlistTracks.length <= 1) return {};
    return recordPlaylistEdit(state, {
      playlistTracks: state.playlistTracks.filter((track) => track.id !== trackId),
      playlistClips: state.playlistClips.filter((clip) => clip.trackId !== trackId),
    });
  }),
  togglePlaylistTrackMute: (trackId) => set((state) => recordPlaylistEdit(state, {
    playlistTracks: state.playlistTracks.map((track) => track.id === trackId
      ? { ...track, muted: !track.muted }
      : track),
  })),
  placeActivePattern: (trackId, startTick) => {
    let placedClipId: string | undefined;
    set((state) => {
      if (state.activePatternId === state.draftPatternId) return {};
      if (!state.playlistTracks.some((track) => track.id === trackId)) return {};
      const patterns = synchronizeActivePattern(state);
      const pattern = patterns.find((candidate) => candidate.id === state.activePatternId);
      if (!pattern || pattern.lengthTick <= 0 || !Number.isFinite(startTick)) return {};
      const ticksPerBar = PPQ * 4;
      const playlistBars = Math.max(state.playlistBars, Math.min(MAX_BARS, patternBars(pattern)));
      const durationTick = Math.min(playlistBars * ticksPerBar, pattern.lengthTick);
      const maximumStart = playlistBars * ticksPerBar - durationTick;
      const clip: PlaylistClip = {
        kind: "pattern",
        id: newId("clip"),
        trackId,
        patternId: pattern.id,
        startTick: Math.max(0, Math.min(maximumStart, startTick)),
        durationTick,
      };
      placedClipId = clip.id;
      return { patterns, ...recordPlaylistEdit(state, { playlistBars, playlistClips: [...state.playlistClips, clip] }) };
    });
    return placedClipId;
  },
  moveOrCopyPlaylistClips: (clipIds, deltaTick, deltaTrack, copy) => {
    let affectedClipIds: readonly string[] = [];
    set((state) => {
      const selectedIds = new Set(clipIds);
      const selectedClips = state.playlistClips.filter((clip) => selectedIds.has(clip.id));
      if (selectedClips.length === 0) return {};
      const trackIds = state.playlistTracks.map((track) => track.id);
      const safeDelta = constrainPlaylistClipDrag(
        state.playlistClips,
        selectedClips.map((clip) => clip.id),
        deltaTick,
        deltaTrack,
        state.playlistBars * PPQ * 4,
        trackIds,
      );
      if (copy) {
        const copies = selectedClips.map<PlaylistClip>((clip) => {
          const sourceTrackIndex = trackIds.indexOf(clip.trackId);
          return {
            ...clip,
            id: newId("clip"),
            trackId: trackIds[sourceTrackIndex + safeDelta.track]!,
            startTick: clip.startTick + safeDelta.tick,
          };
        });
        affectedClipIds = copies.map((clip) => clip.id);
        return recordPlaylistEdit(state, { playlistClips: [...state.playlistClips, ...copies] });
      }
      affectedClipIds = selectedClips.map((clip) => clip.id);
      if (safeDelta.tick === 0 && safeDelta.track === 0) return {};
      return recordPlaylistEdit(state, {
        playlistClips: state.playlistClips.map((clip) => {
          if (!selectedIds.has(clip.id)) return clip;
          const sourceTrackIndex = trackIds.indexOf(clip.trackId);
          return {
            ...clip,
            trackId: trackIds[sourceTrackIndex + safeDelta.track]!,
            startTick: clip.startTick + safeDelta.tick,
          };
        }),
      });
    });
    return affectedClipIds;
  },
  resizePlaylistClip: (clipId, durationTick) => set((state) => {
    const patterns = synchronizeActivePattern(state);
    const clip = state.playlistClips.find((candidate) => candidate.id === clipId);
    if (!clip) return {};
    const pattern = patterns.find((candidate) => candidate.id === clip.patternId);
    if (!pattern) return {};
    const snapTick = ticksForDivision(state.playlistSnapDivision);
    const maximumDuration = Math.min(
      pattern.lengthTick,
      state.playlistBars * PPQ * 4 - clip.startTick,
    );
    if (!Number.isFinite(durationTick) || maximumDuration <= 0) return {};
    const safeDuration = constrainPlaylistClipDuration(durationTick, snapTick, maximumDuration);
    if (safeDuration === clip.durationTick) return {};
    return {
      patterns,
      ...recordPlaylistEdit(state, {
        playlistClips: state.playlistClips.map((candidate) => candidate.id === clipId
          ? { ...candidate, durationTick: safeDuration }
          : candidate),
      }),
    };
  }),
  removePlaylistClips: (clipIds) => set((state) => {
    const removedIds = new Set(clipIds);
    return recordPlaylistEdit(state, {
      playlistClips: state.playlistClips.filter((clip) => !removedIds.has(clip.id)),
    });
  }),
  setPlaylistBars: (bars) => set((state) => {
    const latestClipTick = state.playlistClips.reduce(
      (latest, clip) => Math.max(latest, clip.startTick + clip.durationTick),
      0,
    );
    const minimumBars = Math.max(1, Math.ceil(latestClipTick / (PPQ * 4)));
    return recordPlaylistEdit(state, { playlistBars: Math.max(minimumBars, clamp(bars, 1, MAX_BARS)) });
  }),
  undoPlaylistEdit: () => set((state) => applyPlaylistHistory(state.playlistHistory, "undo")),
  redoPlaylistEdit: () => set((state) => applyPlaylistHistory(state.playlistHistory, "redo")),

  addNote: (pitch, startTick, selectionMode) => set((state) => {
    const note: NoteEvent = {
      id: newId("note"),
      startTick,
      durationTick: ticksForDivision(state.pianoRollSnapDivision),
      pitch: clamp(pitch, MIN_PITCH, MAX_PITCH),
      velocity: state.inputVelocity,
    };
    return {
      ...recordPatternEdit(state, {
        notes: [...state.notes, note],
        selectedNoteIds: mergeSelection(state.selectedNoteIds, [note.id], selectionMode),
      }),
    };
  }),
  selectNotes: (noteIds, selectionMode) => set((state) => {
    const selectedNoteIds = mergeSelection(state.selectedNoteIds, noteIds, selectionMode);
    const selectedNote = selectedNoteIds.length === 1
      ? state.notes.find((note) => note.id === selectedNoteIds[0])
      : undefined;
    return {
      selectedNoteIds,
      ...(selectedNote ? { inputVelocity: selectedNote.velocity } : {}),
    };
  }),
  moveOrCopyNotes: (noteIds, deltaTick, deltaPitch, copy) => set((state) => {
    const idSet = new Set(noteIds);
    const movingNotes = state.notes.filter((note) => idSet.has(note.id));
    if (movingNotes.length === 0) return {};
    const totalTicks = state.totalBars * PPQ * 4;
    const safeDelta = constrainNoteDrag(state.notes, noteIds, deltaTick, deltaPitch, totalTicks);
    if (copy) {
      const copies = movingNotes.map<NoteEvent>((note) => ({
        ...note,
        id: newId("note"),
        startTick: note.startTick + safeDelta.tick,
        pitch: note.pitch + safeDelta.pitch,
      }));
      return recordPatternEdit(state, {
        notes: [...state.notes, ...copies],
        selectedNoteIds: copies.map((note) => note.id),
      });
    }
    return recordPatternEdit(state, {
      notes: state.notes.map((note) => idSet.has(note.id)
        ? { ...note, startTick: note.startTick + safeDelta.tick, pitch: note.pitch + safeDelta.pitch }
        : note),
      selectedNoteIds: [...noteIds],
    });
  }),
  resizeNote: (noteId, durationTick) => set((state) => {
    const note = state.notes.find((candidate) => candidate.id === noteId);
    if (!note) return {};
    const snapTicks = ticksForDivision(state.pianoRollSnapDivision);
    const safeDuration = Math.max(
      snapTicks,
      Math.min(state.totalBars * PPQ * 4 - note.startTick, Math.round(durationTick / snapTicks) * snapTicks),
    );
    if (safeDuration === note.durationTick) return {};
    return recordPatternEdit(state, {
      notes: state.notes.map((candidate) => candidate.id === noteId
        ? { ...candidate, durationTick: safeDuration }
        : candidate),
    });
  }),
  removeNote: (noteId) => set((state) => {
    if (!state.notes.some((note) => note.id === noteId)) return {};
    return recordPatternEdit(state, {
      notes: state.notes.filter((note) => note.id !== noteId),
      selectedNoteIds: state.selectedNoteIds.filter((id) => id !== noteId),
    });
  }),
  selectAllNotes: () => set((state) => ({ selectedNoteIds: state.notes.map((note) => note.id) })),
  deleteSelectedNote: () => set((state) => state.selectedNoteIds.length === 0
    ? {}
    : recordPatternEdit(state, {
        notes: state.notes.filter((note) => !state.selectedNoteIds.includes(note.id)),
        selectedNoteIds: [],
      })),
  clearAllNotes: () => set((state) => state.notes.length === 0
    ? {}
    : recordPatternEdit(state, { notes: [], selectedNoteIds: [] })),
  setDrumStep: (pitch, startTick, enabled) => set((state) => {
    const existing = state.notes.find((note) => note.pitch === pitch && note.startTick === startTick);
    if (!enabled) {
      return existing
        ? recordPatternEdit(state, {
            notes: state.notes.filter((note) => note.id !== existing.id),
            selectedNoteIds: state.selectedNoteIds.filter((id) => id !== existing.id),
          })
        : {};
    }
    if (existing) return {};
    const note: NoteEvent = {
      id: newId("drum-hit"),
      startTick,
      durationTick: ticksForDivision(16),
      pitch,
      velocity: state.inputVelocity,
    };
    return recordPatternEdit(state, { notes: [...state.notes, note] });
  }),
  addDrumVoice: (pitch) => set((state) => {
    if (!drumVoiceForPitch(pitch)) return {};
    const patterns = synchronizeActivePattern(state);
    const activePattern = patterns.find((pattern) => pattern.id === state.activePatternId);
    if (!activePattern || activePattern.instrumentId !== "instrument-procedural-drums") return {};
    const currentPitches = drumVoicePitchesForPattern(activePattern);
    if (currentPitches.includes(pitch)) return {};
    return {
      patterns: patterns.map((pattern) => pattern.id === state.activePatternId
        ? { ...pattern, drumVoicePitches: [...currentPitches, pitch] }
        : pattern),
    };
  }),
  removeDrumVoice: (pitch) => set((state) => {
    const removedIds = new Set(state.notes.filter((note) => note.pitch === pitch).map((note) => note.id));
    const notes = state.notes.filter((note) => note.pitch !== pitch);
    const patterns = synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? {
          ...pattern,
          drumVoicePitches: drumVoicePitchesForPattern(pattern).filter((candidate) => candidate !== pitch),
          drumVoiceGains: Object.fromEntries(
            Object.entries(pattern.drumVoiceGains ?? {}).filter(([key]) => key !== String(pitch)),
          ),
          notes,
        }
      : pattern);
    return {
      patterns,
      notes,
      selectedNoteIds: state.selectedNoteIds.filter((id) => !removedIds.has(id)),
    };
  }),
  setDrumVoiceGain: (pitch, gain) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? { ...pattern, drumVoiceGains: { ...pattern.drumVoiceGains, [pitch]: clampGain(gain) } }
      : pattern),
  })),
  setPitchGain: (pitch, gain) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? { ...pattern, pitchGains: { ...pattern.pitchGains, [pitch]: clampGain(gain) } }
      : pattern),
  })),
  setSynthEnvelope: (synthEnvelope) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? { ...pattern, synthEnvelope }
      : pattern),
  })),
  setSynthesisEngine: (synthesisEngine) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? { ...pattern, synthesisEngine }
      : pattern),
  })),
  setPatternOutputGain: (outputGain) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? { ...pattern, outputGain: clampGain(outputGain) }
      : pattern),
  })),
  setPatternReverbSend: (reverbSend) => set((state) => ({
    patterns: synchronizeActivePattern(state).map((pattern) => pattern.id === state.activePatternId
      ? { ...pattern, reverbSend: clampGain(reverbSend) }
      : pattern),
  })),
  setMasterReverb: (reverb) => set((state) => ({
    masterEffects: { ...state.masterEffects, reverb },
  })),
  setMasterLimiter: (limiter) => set((state) => ({
    masterEffects: { ...state.masterEffects, limiter },
  })),
  toggleSustainAtTick: (startTick) => set((state) => {
    const existing = state.sustainEvents.find((event) => event.startTick === startTick);
    if (existing) {
      return recordPatternEdit(state, {
        sustainEvents: state.sustainEvents.filter((event) => event.id !== existing.id),
      });
    }
    const previousState = [...state.sustainEvents]
      .filter((event) => event.startTick < startTick)
      .sort((left, right) => right.startTick - left.startTick)[0]?.value ?? 0;
    const event: ControlChangeEvent = {
      id: newId("cc64"),
      startTick,
      controller: 64,
      value: previousState >= 64 ? 0 : 127,
    };
    return recordPatternEdit(state, {
      sustainEvents: [...state.sustainEvents, event].sort((left, right) => left.startTick - right.startTick),
    });
  }),
  removeSustainAtTick: (startTick) => set((state) => {
    if (!state.sustainEvents.some((event) => event.startTick === startTick)) return {};
    return recordPatternEdit(state, {
      sustainEvents: state.sustainEvents.filter((event) => event.startTick !== startTick),
    });
  }),
  clearSustainEvents: () => set((state) => state.sustainEvents.length === 0
    ? {}
    : recordPatternEdit(state, { sustainEvents: [] })),
  setInputVelocity: (velocity) => set((state) => {
    const inputVelocity = clamp(velocity, 1, 127);
    const selectedIds = new Set(state.selectedNoteIds);
    const hasNoteChange = state.notes.some((note) => selectedIds.has(note.id) && note.velocity !== inputVelocity);
    if (!hasNoteChange) return { inputVelocity };
    return recordPatternEdit(state, {
      inputVelocity,
      notes: state.notes.map((note) => selectedIds.has(note.id)
        ? { ...note, velocity: inputVelocity }
        : note),
    });
  }),
  setBpm: (bpm) => set({ bpm: clamp(bpm, 30, 300) }),
  setTotalBars: (totalBars) => set((state) => {
    const latestTick = Math.max(
      state.notes.reduce((latest, note) => Math.max(latest, note.startTick + note.durationTick), 0),
      state.sustainEvents.reduce((latest, event) => Math.max(latest, event.startTick), 0),
    );
    const minimumBars = Math.max(1, Math.ceil(latestTick / (PPQ * 4)));
    return { totalBars: Math.max(minimumBars, clamp(totalBars, 1, MAX_BARS)) };
  }),
  setPianoRollSnapDivision: (pianoRollSnapDivision) => set({ pianoRollSnapDivision }),
  setPlaylistSnapDivision: (playlistSnapDivision) => set({ playlistSnapDivision }),
  beginPatternEdit: () => set((state) => {
    const history = patternEditHistory(state);
    if (history.transactionStart) return {};
    return {
      patternEditHistories: {
        ...state.patternEditHistories,
        [state.activePatternId]: {
          ...history,
          transactionStart: patternEditSnapshot(state),
        },
      },
    };
  }),
  endPatternEdit: () => set((state) => {
    const history = patternEditHistory(state);
    if (!history.transactionStart) return {};
    const after = patternEditSnapshot(state);
    const changed = !patternEventsEqual(history.transactionStart, after);
    const settledHistory: PatternEditHistory = changed
      ? {
          undo: [...history.undo, {
            patternId: state.activePatternId,
            before: history.transactionStart,
            after,
          }].slice(-MAX_PATTERN_EDIT_HISTORY),
          redo: [],
        }
      : { undo: history.undo, redo: history.redo };
    return {
      patternEditHistories: {
        ...state.patternEditHistories,
        [state.activePatternId]: settledHistory,
      },
    };
  }),
  undoPatternEdit: () => set((state) => {
    const history = patternEditHistory(state);
    if (history.transactionStart || history.undo.length === 0) return {};
    const command = history.undo[history.undo.length - 1];
    if (!command || command.patternId !== state.activePatternId) return {};
    return {
      notes: command.before.notes,
      sustainEvents: command.before.sustainEvents,
      selectedNoteIds: command.before.selectedNoteIds,
      inputVelocity: command.before.inputVelocity,
      patternEditHistories: {
        ...state.patternEditHistories,
        [state.activePatternId]: {
          undo: history.undo.slice(0, -1),
          redo: [...history.redo, command],
        },
      },
    };
  }),
  redoPatternEdit: () => set((state) => {
    const history = patternEditHistory(state);
    if (history.transactionStart || history.redo.length === 0) return {};
    const command = history.redo[history.redo.length - 1];
    if (!command || command.patternId !== state.activePatternId) return {};
    return {
      notes: command.after.notes,
      sustainEvents: command.after.sustainEvents,
      selectedNoteIds: command.after.selectedNoteIds,
      inputVelocity: command.after.inputVelocity,
      patternEditHistories: {
        ...state.patternEditHistories,
        [state.activePatternId]: {
          undo: [...history.undo, command].slice(-MAX_PATTERN_EDIT_HISTORY),
          redo: history.redo.slice(0, -1),
        },
      },
    };
  }),
  setPlaying: (isPlaying) => set({ isPlaying }),
}));
