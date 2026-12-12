import type { PlaylistClip, PlaylistTrack } from "@wdaw/daw-model";

export interface PlaylistSnapshot {
  readonly playlistTracks: readonly PlaylistTrack[];
  readonly playlistClips: readonly PlaylistClip[];
  readonly playlistBars: number;
}

interface PlaylistEdit {
  readonly before: PlaylistSnapshot;
  readonly after: PlaylistSnapshot;
}

export interface PlaylistHistory {
  readonly undo: readonly PlaylistEdit[];
  readonly redo: readonly PlaylistEdit[];
}

const HISTORY_LIMIT = 100;
export const EMPTY_PLAYLIST_HISTORY: PlaylistHistory = { undo: [], redo: [] };

function sameItems<T>(left: readonly T[], right: readonly T[]): boolean {
  return left === right || (left.length === right.length && left.every((item, index) => item === right[index]));
}

function sameSnapshot(left: PlaylistSnapshot, right: PlaylistSnapshot): boolean {
  return left.playlistBars === right.playlistBars
    && sameItems(left.playlistTracks, right.playlistTracks)
    && sameItems(left.playlistClips, right.playlistClips);
}

export function recordPlaylistEdit(
  state: PlaylistSnapshot & { readonly playlistHistory: PlaylistHistory },
  change: Partial<PlaylistSnapshot>,
): Partial<PlaylistSnapshot> & { readonly playlistHistory?: PlaylistHistory } {
  const before: PlaylistSnapshot = {
    playlistTracks: state.playlistTracks,
    playlistClips: state.playlistClips,
    playlistBars: state.playlistBars,
  };
  const after: PlaylistSnapshot = { ...before, ...change };
  if (sameSnapshot(before, after)) return {};
  return {
    ...change,
    playlistHistory: {
      undo: [...state.playlistHistory.undo, { before, after }].slice(-HISTORY_LIMIT),
      redo: [],
    },
  };
}

export function applyPlaylistHistory(history: PlaylistHistory, direction: "undo" | "redo") {
  const edit = history[direction].at(-1);
  if (!edit) return {};
  const playlistHistory: PlaylistHistory = direction === "undo"
    ? { undo: history.undo.slice(0, -1), redo: [...history.redo, edit] }
    : { undo: [...history.undo, edit], redo: history.redo.slice(0, -1) };
  return { ...(direction === "undo" ? edit.before : edit.after), playlistHistory };
}

/** 삭제된 패턴의 참조를 제거하면서 관련 없는 편곡 기록을 유지합니다. */
export function removePatternsFromPlaylistHistory(history: PlaylistHistory, patternIds: ReadonlySet<string>): PlaylistHistory {
  const snapshots = new Map<PlaylistSnapshot, PlaylistSnapshot>();
  const stripPattern = (snapshot: PlaylistSnapshot): PlaylistSnapshot => {
    const cached = snapshots.get(snapshot);
    if (cached) return cached;
    const playlistClips = snapshot.playlistClips.filter((clip) => !patternIds.has(clip.patternId));
    const result = playlistClips.length === snapshot.playlistClips.length ? snapshot : { ...snapshot, playlistClips };
    snapshots.set(snapshot, result);
    return result;
  };
  const stripHistory = (edits: readonly PlaylistEdit[]) => edits
    .map(({ before, after }) => ({ before: stripPattern(before), after: stripPattern(after) }))
    .filter(({ before, after }) => !sameSnapshot(before, after));
  return { undo: stripHistory(history.undo), redo: stripHistory(history.redo) };
}
