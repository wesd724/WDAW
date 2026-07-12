import type { ControlChangeEvent, NoteEvent } from "@wdaw/daw-model";
import { create } from "zustand";

export const PPQ = 960;
export const DEFAULT_BARS = 16;
export const MAX_BARS = 64;
export const MIN_PITCH = 21;
export const MAX_PITCH = 108;

let noteSequence = 0;
let controlSequence = 0;

export type SelectionMode = "replace" | "add" | "toggle";
export type SnapDivision = 4 | 8 | 16 | 32;

export function ticksForDivision(division: SnapDivision): number {
  return (PPQ * 4) / division;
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

interface EditorState {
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
  addNote: (pitch: number, startTick: number, selectionMode: SelectionMode) => void;
  selectNotes: (noteIds: readonly string[], selectionMode: SelectionMode) => void;
  moveOrCopyNotes: (noteIds: readonly string[], deltaTick: number, deltaPitch: number, copy: boolean) => void;
  resizeNote: (noteId: string, durationTick: number) => void;
  removeNoteAt: (pitch: number, startTick: number) => void;
  selectAllNotes: () => void;
  deleteSelectedNote: () => void;
  clearAllNotes: () => void;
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

function clamp(value: number, min: number, max: number): number {
  const normalized = Number.isFinite(value) ? Math.round(value) : min;
  return Math.max(min, Math.min(max, normalized));
}

export const useEditorStore = create<EditorState>((set) => ({
  notes: [],
  sustainEvents: [],
  selectedNoteIds: [],
  inputPitch: 60,
  inputVelocity: 100,
  isPlaying: false,
  bpm: 120,
  totalBars: DEFAULT_BARS,
  snapDivision: 8,
  sustainEnabled: false,

  addNote: (pitch, startTick, selectionMode) => set((state) => {
    const note: NoteEvent = {
      id: `note-${++noteSequence}`,
      startTick,
      durationTick: ticksForDivision(state.snapDivision),
      pitch: clamp(pitch, MIN_PITCH, MAX_PITCH),
      velocity: state.inputVelocity,
    };
    const selectedNoteIds = mergeSelection(state.selectedNoteIds, [note.id], selectionMode);
    return { notes: [...state.notes, note], selectedNoteIds, inputPitch: note.pitch };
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
        id: `note-${++noteSequence}`,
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
    const totalTicks = state.totalBars * PPQ * 4;
    const maxDuration = totalTicks - note.startTick;
    const snapTicks = ticksForDivision(state.snapDivision);
    const snappedDuration = Math.round(durationTick / snapTicks) * snapTicks;
    const safeDuration = Math.max(snapTicks, Math.min(maxDuration, snappedDuration));
    return {
      notes: state.notes.map((candidate) => candidate.id === noteId
        ? { ...candidate, durationTick: safeDuration }
        : candidate),
    };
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

  toggleSustainAtTick: (startTick) => set((state) => {
    const existing = state.sustainEvents.find((event) => event.startTick === startTick);
    if (existing) {
      return { sustainEvents: state.sustainEvents.filter((event) => event.id !== existing.id) };
    }

    const previousState = [...state.sustainEvents]
      .filter((event) => event.startTick < startTick)
      .sort((left, right) => right.startTick - left.startTick)[0]?.value ?? 0;
    const event: ControlChangeEvent = {
      id: `cc64-${++controlSequence}`,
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
    const lastNoteTick = state.notes.reduce(
      (latest, note) => Math.max(latest, note.startTick + note.durationTick),
      0,
    );
    const lastControlTick = state.sustainEvents.reduce(
      (latest, event) => Math.max(latest, event.startTick + ticksForDivision(state.snapDivision)),
      0,
    );
    const minimumBars = Math.max(1, Math.ceil(Math.max(lastNoteTick, lastControlTick) / (PPQ * 4)));
    return { totalBars: Math.max(minimumBars, clamp(totalBars, 1, MAX_BARS)) };
  }),
  setSnapDivision: (snapDivision) => set({ snapDivision }),
  setSustainEnabled: (sustainEnabled) => set({ sustainEnabled }),
  setPlaying: (isPlaying) => set({ isPlaying }),
}));
