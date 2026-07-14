import {
  PROJECT_SCHEMA_VERSION,
  createEmptyProject,
  type ControlChangeEvent,
  type InstrumentKind,
  type NoteEvent,
  type PatternDocument,
  type PlaylistClip,
  type PlaylistTrack,
  type ProjectDocument,
} from "@wdaw/daw-model";
import { create } from "zustand";

export const PPQ = 960;
export const MAX_BARS = 64;
export const MIN_PITCH = 21;
export const MAX_PITCH = 108;

let entitySequence = 0;

export type SelectionMode = "replace" | "add" | "toggle";
export type SnapDivision = 4 | 8 | 16 | 32;
export type EditorView = "playlist" | "piano-roll" | "drum-sequencer";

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

function patternBars(pattern: PatternDocument): number {
  return Math.max(1, Math.ceil(pattern.lengthTick / (PPQ * 4)));
}

export function editorViewForPattern(pattern: PatternDocument): EditorView {
  return pattern.instrumentId === "instrument-procedural-drums" ? "drum-sequencer" : "piano-roll";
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

const initialProject = createEmptyProject("local-project");

export interface EditorState {
  readonly projectId: string;
  readonly projectName: string;
  readonly patterns: readonly PatternDocument[];
  readonly playlistTracks: readonly PlaylistTrack[];
  readonly playlistClips: readonly PlaylistClip[];
  readonly playlistBars: number;
  readonly activePatternId: string;
  readonly editorView: EditorView;
  readonly notes: readonly NoteEvent[];
  readonly sustainEvents: readonly ControlChangeEvent[];
  readonly selectedNoteIds: readonly string[];
  readonly inputPitch: number;
  readonly inputVelocity: number;
  readonly isPlaying: boolean;
  readonly bpm: number;
  readonly totalBars: number;
  readonly snapDivision: SnapDivision;
  readonly sustainEnabled: boolean;
  loadProject: (project: ProjectDocument) => void;
  setProjectName: (name: string) => void;
  setEditorView: (view: EditorView) => void;
  createPattern: (kind: InstrumentKind) => void;
  selectPattern: (patternId: string) => void;
  renamePattern: (patternId: string, name: string) => void;
  deletePattern: (patternId: string) => void;
  createPlaylistTrack: () => void;
  renamePlaylistTrack: (trackId: string, name: string) => void;
  deletePlaylistTrack: (trackId: string) => void;
  togglePlaylistTrackMute: (trackId: string) => void;
  placeActivePattern: (trackId: string, startTick: number) => void;
  movePlaylistClip: (clipId: string, trackId: string, startTick: number) => void;
  removePlaylistClip: (clipId: string) => void;
  setPlaylistBars: (bars: number) => void;
  addNote: (pitch: number, startTick: number, selectionMode: SelectionMode) => void;
  selectNotes: (noteIds: readonly string[], selectionMode: SelectionMode) => void;
  moveOrCopyNotes: (noteIds: readonly string[], deltaTick: number, deltaPitch: number, copy: boolean) => void;
  resizeNote: (noteId: string, durationTick: number) => void;
  removeNoteAt: (pitch: number, startTick: number) => void;
  selectAllNotes: () => void;
  deleteSelectedNote: () => void;
  clearAllNotes: () => void;
  setDrumStep: (pitch: number, startTick: number, enabled: boolean) => void;
  clearDrumVoice: (pitch: number) => void;
  toggleSustainAtTick: (startTick: number) => void;
  removeSustainAtTick: (startTick: number) => void;
  clearSustainEvents: () => void;
  setInputPitch: (pitch: number) => void;
  setInputVelocity: (velocity: number) => void;
  setBpm: (bpm: number) => void;
  setTotalBars: (totalBars: number) => void;
  setSnapDivision: (snapDivision: SnapDivision) => void;
  setSustainEnabled: (sustainEnabled: boolean) => void;
  setPlaying: (isPlaying: boolean) => void;
}

export function editorStateToProject(state: EditorState): ProjectDocument {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: state.projectId,
    name: state.projectName,
    sampleRate: 44_100,
    ppq: PPQ,
    tempoMap: [{ tick: 0, beatsPerMinute: state.bpm }],
    instruments: [
      { id: "instrument-soft-keys", name: "소프트 키", kind: "soft-keys" },
      { id: "instrument-procedural-drums", name: "절차적 드럼", kind: "procedural-drums" },
    ],
    patterns: synchronizeActivePattern(state),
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
  patterns: initialProject.patterns,
  playlistTracks: initialProject.playlist.tracks,
  playlistClips: initialProject.playlist.clips,
  playlistBars: Math.ceil(initialProject.playlist.lengthTick / (PPQ * 4)),
  activePatternId: initialProject.patterns[0]!.id,
  editorView: "playlist",
  notes: initialProject.patterns[0]!.notes,
  sustainEvents: initialProject.patterns[0]!.controlChanges,
  selectedNoteIds: [],
  inputPitch: 60,
  inputVelocity: 100,
  isPlaying: false,
  bpm: initialProject.tempoMap[0]?.beatsPerMinute ?? 120,
  totalBars: patternBars(initialProject.patterns[0]!),
  snapDivision: 8,
  sustainEnabled: false,

  loadProject: (project) => set((state) => {
    const activePattern = project.patterns.find((pattern) => pattern.id === state.activePatternId)
      ?? project.patterns[0];
    if (!activePattern) return {};
    return {
      projectId: project.id,
      projectName: project.name,
      patterns: project.patterns,
      playlistTracks: project.playlist.tracks,
      playlistClips: project.playlist.clips,
      playlistBars: Math.max(1, Math.ceil(project.playlist.lengthTick / (PPQ * 4))),
      activePatternId: activePattern.id,
      notes: activePattern.notes,
      sustainEvents: activePattern.controlChanges,
      selectedNoteIds: [],
      bpm: project.tempoMap[0]?.beatsPerMinute ?? 120,
      totalBars: patternBars(activePattern),
      isPlaying: false,
      editorView: state.editorView === "playlist" ? "playlist" : editorViewForPattern(activePattern),
    };
  }),
  setProjectName: (name) => set({ projectName: name }),
  setEditorView: (editorView) => set((state) => ({
    editorView,
    ...(editorView === "playlist" ? { patterns: synchronizeActivePattern(state) } : {}),
  })),
  createPattern: (kind) => set((state) => {
    const patterns = synchronizeActivePattern(state);
    const isDrumPattern = kind === "procedural-drums";
    const pattern: PatternDocument = {
      id: newId("pattern"),
      name: isDrumPattern ? `드럼 패턴 ${patterns.length + 1}` : `건반 패턴 ${patterns.length + 1}`,
      color: ["#c6a0f6", "#89b4fa", "#8bd5ca", "#f9e2af", "#f38ba8"][patterns.length % 5]!,
      instrumentId: isDrumPattern ? "instrument-procedural-drums" : "instrument-soft-keys",
      lengthTick: PPQ * 4,
      notes: [],
      controlChanges: [],
    };
    return {
      patterns: [...patterns, pattern],
      activePatternId: pattern.id,
      notes: [],
      sustainEvents: [],
      selectedNoteIds: [],
      totalBars: 1,
      editorView: editorViewForPattern(pattern),
    };
  }),
  selectPattern: (patternId) => set((state) => {
    if (patternId === state.activePatternId) return {};
    const patterns = synchronizeActivePattern(state);
    const pattern = patterns.find((candidate) => candidate.id === patternId);
    if (!pattern) return {};
    return {
      patterns,
      activePatternId: pattern.id,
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
  deletePattern: (patternId) => set((state) => {
    if (state.patterns.length <= 1) return {};
    const patterns = synchronizeActivePattern(state).filter((pattern) => pattern.id !== patternId);
    const next = patternId === state.activePatternId ? patterns[0]! : undefined;
    return {
      patterns,
      playlistClips: state.playlistClips.filter((clip) => clip.patternId !== patternId),
      ...(next ? {
        activePatternId: next.id,
        notes: next.notes,
        sustainEvents: next.controlChanges,
        selectedNoteIds: [],
        totalBars: patternBars(next),
        ...(state.editorView === "playlist" ? {} : { editorView: editorViewForPattern(next) }),
      } : {}),
    };
  }),
  createPlaylistTrack: () => set((state) => ({
    playlistTracks: [...state.playlistTracks, {
      id: newId("track"),
      name: `트랙 ${state.playlistTracks.length + 1}`,
      color: "#667085",
      muted: false,
    }],
  })),
  renamePlaylistTrack: (trackId, name) => set((state) => ({
    playlistTracks: state.playlistTracks.map((track) => track.id === trackId ? { ...track, name } : track),
  })),
  deletePlaylistTrack: (trackId) => set((state) => {
    if (state.playlistTracks.length <= 1) return {};
    return {
      playlistTracks: state.playlistTracks.filter((track) => track.id !== trackId),
      playlistClips: state.playlistClips.filter((clip) => clip.trackId !== trackId),
    };
  }),
  togglePlaylistTrackMute: (trackId) => set((state) => ({
    playlistTracks: state.playlistTracks.map((track) => track.id === trackId
      ? { ...track, muted: !track.muted }
      : track),
  })),
  placeActivePattern: (trackId, startTick) => set((state) => {
    const pattern = synchronizeActivePattern(state).find((candidate) => candidate.id === state.activePatternId);
    if (!pattern) return {};
    const maximumStart = Math.max(0, state.playlistBars * PPQ * 4 - pattern.lengthTick);
    const clip: PlaylistClip = {
      kind: "pattern",
      id: newId("clip"),
      trackId,
      patternId: pattern.id,
      startTick: Math.max(0, Math.min(maximumStart, startTick)),
      durationTick: pattern.lengthTick,
    };
    return { patterns: synchronizeActivePattern(state), playlistClips: [...state.playlistClips, clip] };
  }),
  movePlaylistClip: (clipId, trackId, startTick) => set((state) => {
    if (!state.playlistTracks.some((track) => track.id === trackId)) return {};
    const clip = state.playlistClips.find((candidate) => candidate.id === clipId);
    if (!clip) return {};
    const maximumStart = Math.max(0, state.playlistBars * PPQ * 4 - clip.durationTick);
    const safeStartTick = Math.max(0, Math.min(maximumStart, Math.round(startTick)));
    return {
      playlistClips: state.playlistClips.map((candidate) => candidate.id === clipId
        ? { ...candidate, trackId, startTick: safeStartTick }
        : candidate),
    };
  }),
  removePlaylistClip: (clipId) => set((state) => ({
    playlistClips: state.playlistClips.filter((clip) => clip.id !== clipId),
  })),
  setPlaylistBars: (bars) => set((state) => {
    const latestClipTick = state.playlistClips.reduce(
      (latest, clip) => Math.max(latest, clip.startTick + clip.durationTick),
      0,
    );
    const minimumBars = Math.max(1, Math.ceil(latestClipTick / (PPQ * 4)));
    return { playlistBars: Math.max(minimumBars, clamp(bars, 1, MAX_BARS)) };
  }),

  addNote: (pitch, startTick, selectionMode) => set((state) => {
    const note: NoteEvent = {
      id: newId("note"),
      startTick,
      durationTick: ticksForDivision(state.snapDivision),
      pitch: clamp(pitch, MIN_PITCH, MAX_PITCH),
      velocity: state.inputVelocity,
    };
    return {
      notes: [...state.notes, note],
      selectedNoteIds: mergeSelection(state.selectedNoteIds, [note.id], selectionMode),
      inputPitch: note.pitch,
    };
  }),
  selectNotes: (noteIds, selectionMode) => set((state) => {
    const selectedNoteIds = mergeSelection(state.selectedNoteIds, noteIds, selectionMode);
    const selectedNote = selectedNoteIds.length === 1
      ? state.notes.find((note) => note.id === selectedNoteIds[0])
      : undefined;
    return {
      selectedNoteIds,
      ...(selectedNote ? { inputPitch: selectedNote.pitch, inputVelocity: selectedNote.velocity } : {}),
    };
  }),
  moveOrCopyNotes: (noteIds, deltaTick, deltaPitch, copy) => set((state) => {
    const idSet = new Set(noteIds);
    const movingNotes = state.notes.filter((note) => idSet.has(note.id));
    if (movingNotes.length === 0) return {};
    const minStartTick = Math.min(...movingNotes.map((note) => note.startTick));
    const maxEndTick = Math.max(...movingNotes.map((note) => note.startTick + note.durationTick));
    const minNotePitch = Math.min(...movingNotes.map((note) => note.pitch));
    const maxNotePitch = Math.max(...movingNotes.map((note) => note.pitch));
    const totalTicks = state.totalBars * PPQ * 4;
    const safeDeltaTick = Math.max(-minStartTick, Math.min(totalTicks - maxEndTick, deltaTick));
    const safeDeltaPitch = Math.max(MIN_PITCH - minNotePitch, Math.min(MAX_PITCH - maxNotePitch, deltaPitch));
    if (copy) {
      const copies = movingNotes.map<NoteEvent>((note) => ({
        ...note,
        id: newId("note"),
        startTick: note.startTick + safeDeltaTick,
        pitch: note.pitch + safeDeltaPitch,
      }));
      return { notes: [...state.notes, ...copies], selectedNoteIds: copies.map((note) => note.id) };
    }
    return {
      notes: state.notes.map((note) => idSet.has(note.id)
        ? { ...note, startTick: note.startTick + safeDeltaTick, pitch: note.pitch + safeDeltaPitch }
        : note),
      selectedNoteIds: [...noteIds],
    };
  }),
  resizeNote: (noteId, durationTick) => set((state) => {
    const note = state.notes.find((candidate) => candidate.id === noteId);
    if (!note) return {};
    const snapTicks = ticksForDivision(state.snapDivision);
    const safeDuration = Math.max(
      snapTicks,
      Math.min(state.totalBars * PPQ * 4 - note.startTick, Math.round(durationTick / snapTicks) * snapTicks),
    );
    return { notes: state.notes.map((candidate) => candidate.id === noteId ? { ...candidate, durationTick: safeDuration } : candidate) };
  }),
  removeNoteAt: (pitch, startTick) => set((state) => {
    const removed = state.notes.find((note) => note.pitch === pitch && note.startTick === startTick);
    return {
      notes: state.notes.filter((note) => note !== removed),
      selectedNoteIds: removed ? state.selectedNoteIds.filter((id) => id !== removed.id) : state.selectedNoteIds,
    };
  }),
  selectAllNotes: () => set((state) => ({ selectedNoteIds: state.notes.map((note) => note.id) })),
  deleteSelectedNote: () => set((state) => ({
    notes: state.notes.filter((note) => !state.selectedNoteIds.includes(note.id)),
    selectedNoteIds: [],
  })),
  clearAllNotes: () => set({ notes: [], selectedNoteIds: [] }),
  setDrumStep: (pitch, startTick, enabled) => set((state) => {
    const existing = state.notes.find((note) => note.pitch === pitch && note.startTick === startTick);
    if (!enabled) {
      return existing
        ? {
            notes: state.notes.filter((note) => note.id !== existing.id),
            selectedNoteIds: state.selectedNoteIds.filter((id) => id !== existing.id),
          }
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
    return { notes: [...state.notes, note] };
  }),
  clearDrumVoice: (pitch) => set((state) => {
    const removedIds = new Set(state.notes.filter((note) => note.pitch === pitch).map((note) => note.id));
    return {
      notes: state.notes.filter((note) => note.pitch !== pitch),
      selectedNoteIds: state.selectedNoteIds.filter((id) => !removedIds.has(id)),
    };
  }),
  toggleSustainAtTick: (startTick) => set((state) => {
    const existing = state.sustainEvents.find((event) => event.startTick === startTick);
    if (existing) return { sustainEvents: state.sustainEvents.filter((event) => event.id !== existing.id) };
    const previousState = [...state.sustainEvents]
      .filter((event) => event.startTick < startTick)
      .sort((left, right) => right.startTick - left.startTick)[0]?.value ?? 0;
    const event: ControlChangeEvent = {
      id: newId("cc64"),
      startTick,
      controller: 64,
      value: previousState >= 64 ? 0 : 127,
    };
    return { sustainEvents: [...state.sustainEvents, event].sort((left, right) => left.startTick - right.startTick) };
  }),
  removeSustainAtTick: (startTick) => set((state) => ({
    sustainEvents: state.sustainEvents.filter((event) => event.startTick !== startTick),
  })),
  clearSustainEvents: () => set({ sustainEvents: [] }),
  setInputPitch: (pitch) => set((state) => {
    const inputPitch = clamp(pitch, MIN_PITCH, MAX_PITCH);
    const selectedNoteId = state.selectedNoteIds.length === 1 ? state.selectedNoteIds[0] : undefined;
    return {
      inputPitch,
      notes: state.notes.map((note) => note.id === selectedNoteId ? { ...note, pitch: inputPitch } : note),
    };
  }),
  setInputVelocity: (velocity) => set((state) => {
    const inputVelocity = clamp(velocity, 1, 127);
    return {
      inputVelocity,
      notes: state.notes.map((note) => state.selectedNoteIds.includes(note.id) ? { ...note, velocity: inputVelocity } : note),
    };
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
  setSnapDivision: (snapDivision) => set({ snapDivision }),
  setSustainEnabled: (sustainEnabled) => set({ sustainEnabled }),
  setPlaying: (isPlaying) => set({ isPlaying }),
}));
