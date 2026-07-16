import { useRef, useState, type PointerEvent } from "react";
import {
  MAX_BARS,
  PPQ,
  editorViewForPattern,
  ticksForDivision,
  type SnapDivision,
  useEditorStore,
} from "./editor-store";

const TRACK_HEADER_WIDTH = 170;
const BAR_WIDTH = 160;
const TRACK_ROW_HEIGHT = 68;
const DRAG_THRESHOLD_PX = 3;

type ClipDragMode = "move" | "resize";

interface ClipDragState {
  readonly clipId: string;
  readonly pointerId: number;
  readonly mode: ClipDragMode;
  readonly originClientX: number;
  readonly originStartTick: number;
  readonly originDurationTick: number;
  readonly originTrackId: string;
  readonly trackId: string;
  readonly startTick: number;
  readonly durationTick: number;
  readonly moved: boolean;
}

function formatClipLength(durationTick: number): string {
  const bars = durationTick / (PPQ * 4);
  return `${Number.isInteger(bars) ? bars : Number(bars.toFixed(3))}마디`;
}

export function PlaylistEditor() {
  const {
    patterns,
    activePatternId,
    playlistTracks,
    playlistClips,
    playlistBars,
    playlistSnapDivision,
    createPlaylistTrack,
    renamePlaylistTrack,
    deletePlaylistTrack,
    togglePlaylistTrackMute,
    placeActivePattern,
    movePlaylistClip,
    resizePlaylistClip,
    removePlaylistClip,
    selectPattern,
    setEditorView,
    setPlaylistBars,
    setPlaylistSnapDivision,
  } = useEditorStore();
  const [clipDrag, setClipDrag] = useState<ClipDragState>();
  const clipDragRef = useRef<ClipDragState | undefined>(undefined);
  const timelineWidth = playlistBars * BAR_WIDTH;
  const totalTicks = playlistBars * PPQ * 4;
  const activePattern = patterns.find((pattern) => pattern.id === activePatternId);

  const updateClipDrag = (next: ClipDragState | undefined) => {
    clipDragRef.current = next;
    setClipDrag(next);
  };

  const placeClip = (event: PointerEvent<HTMLDivElement>, trackId: string) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const rawTick = ((event.clientX - bounds.left) / bounds.width) * totalTicks;
    const snapTick = ticksForDivision(playlistSnapDivision);
    placeActivePattern(trackId, Math.round(rawTick / snapTick) * snapTick);
  };

  const startClipDrag = (event: PointerEvent<HTMLElement>, clipId: string, mode: ClipDragMode) => {
    if (event.button !== 0) return;
    const clip = playlistClips.find((candidate) => candidate.id === clipId);
    if (!clip) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    updateClipDrag({
      clipId,
      pointerId: event.pointerId,
      mode,
      originClientX: event.clientX,
      originStartTick: clip.startTick,
      originDurationTick: clip.durationTick,
      originTrackId: clip.trackId,
      trackId: clip.trackId,
      startTick: clip.startTick,
      durationTick: clip.durationTick,
      moved: false,
    });
  };

  const dragClip = (event: PointerEvent<HTMLElement>) => {
    const current = clipDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const snapTick = ticksForDivision(playlistSnapDivision);
    const deltaTick = ((event.clientX - current.originClientX) / BAR_WIDTH) * PPQ * 4;
    if (current.mode === "resize") {
      const clip = playlistClips.find((candidate) => candidate.id === current.clipId);
      const pattern = patterns.find((candidate) => candidate.id === clip?.patternId);
      const maximumDuration = Math.min(
        pattern?.lengthTick ?? current.originDurationTick,
        totalTicks - current.originStartTick,
      );
      const durationTick = Math.max(
        snapTick,
        Math.min(
          maximumDuration,
          current.originDurationTick + Math.round(deltaTick / snapTick) * snapTick,
        ),
      );
      const moved = current.moved || Math.abs(event.clientX - current.originClientX) >= DRAG_THRESHOLD_PX;
      updateClipDrag({ ...current, durationTick, moved });
      return;
    }
    const maximumStart = Math.max(0, totalTicks - current.durationTick);
    const startTick = Math.max(
      0,
      Math.min(maximumStart, current.originStartTick + Math.round(deltaTick / snapTick) * snapTick),
    );
    const candidateTrackId = [...document.querySelectorAll<HTMLElement>(".playlist-track-timeline")]
      .find((timeline) => {
        const bounds = timeline.getBoundingClientRect();
        return event.clientY >= bounds.top && event.clientY < bounds.bottom;
      })?.dataset.trackId;
    const trackId = candidateTrackId && playlistTracks.some((track) => track.id === candidateTrackId)
      ? candidateTrackId
      : current.trackId;
    const moved = current.moved
      || Math.abs(event.clientX - current.originClientX) >= DRAG_THRESHOLD_PX
      || trackId !== current.originTrackId;
    updateClipDrag({ ...current, trackId, startTick, moved });
  };

  const finishClipDrag = (event: PointerEvent<HTMLElement>) => {
    const current = clipDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (current.moved) {
      if (current.mode === "resize") resizePlaylistClip(current.clipId, current.durationTick);
      else movePlaylistClip(current.clipId, current.trackId, current.startTick);
    }
    updateClipDrag(undefined);
  };

  const cancelClipDrag = (event: PointerEvent<HTMLElement>) => {
    if (clipDragRef.current?.pointerId !== event.pointerId) return;
    updateClipDrag(undefined);
  };

  return (
    <section className="playlist-workspace">
      <header className="editor-header">
        <div>
          <strong>플레이리스트</strong>
          <span>빈 곳 클릭: 패턴 배치 · 클립 드래그: 이동 · 오른쪽 끝 드래그: 길이 · 우클릭: 삭제</span>
        </div>
        <div className="editor-controls">
          <span>배치 패턴: {activePattern?.name ?? "없음"}</span>
          <label>
            스냅
            <select
              value={playlistSnapDivision}
              onChange={(event) => setPlaylistSnapDivision(Number(event.currentTarget.value) as SnapDivision)}
            >
              <option value="4">1/4</option>
              <option value="8">1/8</option>
              <option value="16">1/16</option>
              <option value="32">1/32</option>
            </select>
          </label>
          <label>
            마디
            <input
              type="number"
              min="1"
              max={MAX_BARS}
              value={playlistBars}
              onChange={(event) => setPlaylistBars(event.currentTarget.valueAsNumber)}
            />
          </label>
          <button onClick={createPlaylistTrack}>＋ 트랙</button>
        </div>
      </header>
      <div className="playlist-scroll">
        <div className="playlist-grid" style={{ width: TRACK_HEADER_WIDTH + timelineWidth }}>
          <div className="playlist-corner" style={{ width: TRACK_HEADER_WIDTH }}>트랙</div>
          <div className="playlist-ruler" style={{ left: TRACK_HEADER_WIDTH, width: timelineWidth }}>
            {Array.from({ length: playlistBars }, (_, index) => (
              <span key={index} style={{ left: index * BAR_WIDTH, width: BAR_WIDTH }}>{index + 1}</span>
            ))}
          </div>
          <div className="playlist-track-list">
            {playlistTracks.map((track) => {
              const clips = playlistClips.filter((clip) => clip.trackId === track.id);
              return (
                <div className="playlist-track-row" key={track.id}>
                  <div className="playlist-track-header" style={{ width: TRACK_HEADER_WIDTH }}>
                    <button
                      className={track.muted ? "mute active" : "mute"}
                      aria-pressed={track.muted}
                      onClick={() => togglePlaylistTrackMute(track.id)}
                    >M</button>
                    <input
                      value={track.name}
                      aria-label="트랙 이름"
                      onChange={(event) => renamePlaylistTrack(track.id, event.currentTarget.value)}
                    />
                    <button
                      className="remove-track"
                      disabled={playlistTracks.length <= 1}
                      title="트랙과 트랙 위의 클립 삭제"
                      onClick={() => deletePlaylistTrack(track.id)}
                    >×</button>
                  </div>
                  <div
                    className="playlist-track-timeline"
                    data-track-id={track.id}
                    style={{ width: timelineWidth }}
                    onPointerDown={(event) => placeClip(event, track.id)}
                  >
                    {clips.map((clip) => {
                      const pattern = patterns.find((candidate) => candidate.id === clip.patternId);
                      if (!pattern) return null;
                      const displayedStartTick = clipDrag?.clipId === clip.id ? clipDrag.startTick : clip.startTick;
                      const displayedDurationTick = clipDrag?.clipId === clip.id
                        ? clipDrag.durationTick
                        : clip.durationTick;
                      const dragging = clipDrag?.clipId === clip.id;
                      const sourceTrackIndex = playlistTracks.findIndex((candidate) => candidate.id === clip.trackId);
                      const targetTrackIndex = dragging
                        && clipDrag.mode === "move"
                        ? playlistTracks.findIndex((candidate) => candidate.id === clipDrag.trackId)
                        : sourceTrackIndex;
                      return (
                        <div
                          key={clip.id}
                          className={dragging
                            ? `playlist-clip dragging ${clipDrag.mode === "resize" ? "resizing" : "moving"}`
                            : "playlist-clip"}
                          style={{
                            left: (displayedStartTick / totalTicks) * timelineWidth,
                            width: Math.max(16, (displayedDurationTick / totalTicks) * timelineWidth),
                            backgroundColor: pattern.color,
                            transform: dragging && clipDrag.mode === "move"
                              ? `translateY(${(targetTrackIndex - sourceTrackIndex) * TRACK_ROW_HEIGHT}px)`
                              : undefined,
                          }}
                          title={`${pattern.name} · 드래그로 이동 · 오른쪽 끝을 드래그해 길이 조절`}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            if (!clipDragRef.current) removePlaylistClip(clip.id);
                          }}
                        >
                          <button
                            className="playlist-clip-content"
                            onPointerDown={(event) => startClipDrag(event, clip.id, "move")}
                            onPointerMove={dragClip}
                            onPointerUp={finishClipDrag}
                            onPointerCancel={cancelClipDrag}
                            onDoubleClick={() => {
                              if (clipDragRef.current?.moved) return;
                              selectPattern(pattern.id);
                              setEditorView(editorViewForPattern(pattern));
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                selectPattern(pattern.id);
                                setEditorView(editorViewForPattern(pattern));
                              }
                              if (event.key === "Delete") removePlaylistClip(clip.id);
                            }}
                          >
                            <strong>{pattern.name}</strong>
                            <span>{pattern.notes.length} notes · {formatClipLength(displayedDurationTick)}</span>
                          </button>
                          <button
                            className="playlist-clip-resize-handle"
                            aria-label={`${pattern.name} 클립 길이 조절`}
                            title="드래그하거나 좌우 화살표로 클립 길이 조절"
                            onPointerDown={(event) => startClipDrag(event, clip.id, "resize")}
                            onPointerMove={dragClip}
                            onPointerUp={finishClipDrag}
                            onPointerCancel={cancelClipDrag}
                            onClick={(event) => event.stopPropagation()}
                            onDoubleClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                              event.preventDefault();
                              event.stopPropagation();
                              const direction = event.key === "ArrowLeft" ? -1 : 1;
                              resizePlaylistClip(
                                clip.id,
                                clip.durationTick + direction * ticksForDivision(playlistSnapDivision),
                              );
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
