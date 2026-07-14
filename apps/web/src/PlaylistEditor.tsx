import { useRef, useState, type PointerEvent } from "react";
import { MAX_BARS, PPQ, editorViewForPattern, ticksForDivision, useEditorStore } from "./editor-store";

const TRACK_HEADER_WIDTH = 170;
const BAR_WIDTH = 160;
const TRACK_ROW_HEIGHT = 68;
const DRAG_THRESHOLD_PX = 3;

interface ClipDragState {
  readonly clipId: string;
  readonly pointerId: number;
  readonly originClientX: number;
  readonly originStartTick: number;
  readonly originTrackId: string;
  readonly trackId: string;
  readonly startTick: number;
  readonly durationTick: number;
  readonly moved: boolean;
}

export function PlaylistEditor() {
  const {
    patterns,
    activePatternId,
    playlistTracks,
    playlistClips,
    playlistBars,
    snapDivision,
    createPlaylistTrack,
    renamePlaylistTrack,
    deletePlaylistTrack,
    togglePlaylistTrackMute,
    placeActivePattern,
    movePlaylistClip,
    removePlaylistClip,
    selectPattern,
    setEditorView,
    setPlaylistBars,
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
    const snapTick = ticksForDivision(snapDivision);
    placeActivePattern(trackId, Math.round(rawTick / snapTick) * snapTick);
  };

  const startClipDrag = (event: PointerEvent<HTMLButtonElement>, clipId: string) => {
    if (event.button !== 0) return;
    const clip = playlistClips.find((candidate) => candidate.id === clipId);
    if (!clip) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    updateClipDrag({
      clipId,
      pointerId: event.pointerId,
      originClientX: event.clientX,
      originStartTick: clip.startTick,
      originTrackId: clip.trackId,
      trackId: clip.trackId,
      startTick: clip.startTick,
      durationTick: clip.durationTick,
      moved: false,
    });
  };

  const dragClip = (event: PointerEvent<HTMLButtonElement>) => {
    const current = clipDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const snapTick = ticksForDivision(snapDivision);
    const deltaTick = ((event.clientX - current.originClientX) / BAR_WIDTH) * PPQ * 4;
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

  const finishClipDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const current = clipDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (current.moved) movePlaylistClip(current.clipId, current.trackId, current.startTick);
    updateClipDrag(undefined);
  };

  const cancelClipDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (clipDragRef.current?.pointerId !== event.pointerId) return;
    updateClipDrag(undefined);
  };

  return (
    <section className="playlist-workspace">
      <header className="editor-header">
        <div>
          <strong>플레이리스트</strong>
          <span>빈 곳 클릭: 패턴 배치 · 클립 드래그: 시간/트랙 이동 · 우클릭: 삭제 · 더블클릭: 편집</span>
        </div>
        <div className="editor-controls">
          <span>배치 패턴: {activePattern?.name ?? "없음"}</span>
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
                      const dragging = clipDrag?.clipId === clip.id;
                      const sourceTrackIndex = playlistTracks.findIndex((candidate) => candidate.id === clip.trackId);
                      const targetTrackIndex = dragging
                        ? playlistTracks.findIndex((candidate) => candidate.id === clipDrag.trackId)
                        : sourceTrackIndex;
                      return (
                        <button
                          key={clip.id}
                          className={dragging ? "playlist-clip dragging" : "playlist-clip"}
                          style={{
                            left: (displayedStartTick / totalTicks) * timelineWidth,
                            width: Math.max(28, (clip.durationTick / totalTicks) * timelineWidth),
                            backgroundColor: pattern.color,
                            transform: dragging
                              ? `translateY(${(targetTrackIndex - sourceTrackIndex) * TRACK_ROW_HEIGHT}px)`
                              : undefined,
                          }}
                          title={`${pattern.name} · 드래그로 이동 · 우클릭으로 삭제`}
                          onPointerDown={(event) => startClipDrag(event, clip.id)}
                          onPointerMove={dragClip}
                          onPointerUp={finishClipDrag}
                          onPointerCancel={cancelClipDrag}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            if (!clipDragRef.current) removePlaylistClip(clip.id);
                          }}
                          onDoubleClick={() => {
                            if (clipDragRef.current?.moved) return;
                            selectPattern(pattern.id);
                            setEditorView(editorViewForPattern(pattern));
                          }}
                        >
                          <strong>{pattern.name}</strong>
                          <span>{pattern.notes.length} notes</span>
                        </button>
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
