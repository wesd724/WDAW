import { create } from "zustand";

interface EditorState {
  readonly selectedTrackId: string;
  readonly isPlaying: boolean;
  readonly bpm: number;
  selectTrack: (trackId: string) => void;
  togglePlayback: () => void;
}

export const useEditorStore = create<EditorState>((set) => ({
  selectedTrackId: "track-drums",
  isPlaying: false,
  bpm: 120,
  selectTrack: (selectedTrackId) => set({ selectedTrackId }),
  togglePlayback: () => set((state) => ({ isPlaying: !state.isPlaying })),
}));
