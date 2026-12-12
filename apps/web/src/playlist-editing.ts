import type { PlaylistClip } from "@wdaw/daw-model";

export type IdSelectionMode = "replace" | "add" | "toggle";

export interface PlaylistClipDragDelta {
  readonly tick: number;
  readonly track: number;
}

/** 스냅 한 칸보다 빈 공간이 짧으면 실제 재생 경계를 우선합니다. */
export function constrainPlaylistClipDuration(requested: number, snapTick: number, maximum: number): number {
  return Math.min(maximum, Math.max(snapTick, Math.round(requested / snapTick) * snapTick));
}

export function mergeIdSelection(
  currentIds: readonly string[],
  incomingIds: readonly string[],
  mode: IdSelectionMode,
): readonly string[] {
  if (mode === "replace") return [...incomingIds];
  const selection = new Set(currentIds);
  for (const id of incomingIds) {
    if (mode === "toggle" && selection.has(id)) selection.delete(id);
    else selection.add(id);
  }
  return [...selection];
}

/** 여러 클립의 상대 시간과 트랙 간격을 보존하면서 프로젝트 경계를 넘지 않게 이동량을 제한합니다. */
export function constrainPlaylistClipDrag(
  clips: readonly PlaylistClip[],
  clipIds: readonly string[],
  requestedTick: number,
  requestedTrack: number,
  totalTicks: number,
  trackIds: readonly string[],
): PlaylistClipDragDelta {
  const idSet = new Set(clipIds);
  const movingClips = clips.filter((clip) => idSet.has(clip.id));
  if (movingClips.length === 0 || trackIds.length === 0) return { tick: 0, track: 0 };

  const minStartTick = Math.min(...movingClips.map((clip) => clip.startTick));
  const maxEndTick = Math.max(...movingClips.map((clip) => clip.startTick + clip.durationTick));
  const sourceTrackIndexes = movingClips
    .map((clip) => trackIds.indexOf(clip.trackId))
    .filter((index) => index >= 0);
  if (sourceTrackIndexes.length !== movingClips.length) return { tick: 0, track: 0 };

  const minTrackIndex = Math.min(...sourceTrackIndexes);
  const maxTrackIndex = Math.max(...sourceTrackIndexes);
  const normalizedTick = Number.isFinite(requestedTick) ? Math.round(requestedTick) : 0;
  const normalizedTrack = Number.isFinite(requestedTrack) ? Math.round(requestedTrack) : 0;
  return {
    tick: Math.max(-minStartTick, Math.min(totalTicks - maxEndTick, normalizedTick)),
    track: Math.max(-minTrackIndex, Math.min(trackIds.length - 1 - maxTrackIndex, normalizedTrack)),
  };
}
