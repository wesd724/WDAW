import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  MAX_BARS,
  PPQ,
  committedPatterns,
  editorViewForPattern,
  ticksForDivision,
  type SnapDivision,
  type SelectionMode,
  useEditorStore,
} from "./editor-store";
import { instrumentForId } from "./instrument-catalog";
import { EditorGuide } from "./EditorGuide";
import {
  constrainPlaylistClipDrag,
  constrainPlaylistClipDuration,
  mergeIdSelection,
} from "./playlist-editing";
import { PlaybackPlayhead } from "./PlaybackPlayhead";
import { useTimelineRulerWheelZoom, useTimelineZoom } from "./timeline-zoom";

const TRACK_HEADER_WIDTH = 170;
const BASE_BAR_WIDTH = 160;
const TRACK_ROW_HEIGHT = 68;
const DRAG_THRESHOLD_PX = 3;
const MIN_CLIP_WIDTH = 4;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface SelectionRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface BackgroundGesture {
  readonly pointerId: number;
  readonly trackId: string;
  readonly start: Point;
  readonly selectionMode: SelectionMode;
  moved: boolean;
}

interface MoveClipDragState {
  readonly mode: "move";
  readonly anchorClipId: string;
  readonly clipIds: readonly string[];
  readonly pointerId: number;
  readonly selectionMode: SelectionMode;
  readonly originClientX: number;
  readonly anchorTrackIndex: number;
  readonly deltaTick: number;
  readonly deltaTrack: number;
  readonly copying: boolean;
  readonly moved: boolean;
}

interface ResizeClipDragState {
  readonly mode: "resize";
  readonly clipId: string;
  readonly pointerId: number;
  readonly originClientX: number;
  readonly originStartTick: number;
  readonly originDurationTick: number;
  readonly durationTick: number;
  readonly moved: boolean;
}

type ClipDragState = MoveClipDragState | ResizeClipDragState;

function selectionModeFromEvent(event: {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}): SelectionMode {
  if (event.ctrlKey || event.metaKey) return "toggle";
  if (event.shiftKey) return "add";
  return "replace";
}

function normalizedRect(start: Point, end: Point): SelectionRect {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  };
}

function rectanglesIntersect(left: SelectionRect, right: SelectionRect): boolean {
  return left.left <= right.right && left.right >= right.left
    && left.top <= right.bottom && left.bottom >= right.top;
}

function formatClipLength(durationTick: number): string {
  const bars = durationTick / (PPQ * 4);
  return `${Number.isInteger(bars) ? bars : Number(bars.toFixed(3))}마디`;
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}

export function PlaylistEditor() {
  const {
    patterns,
    activePatternId,
    draftPatternId,
    playlistTracks,
    playlistClips,
    playlistBars,
    playlistSnapDivision,
    createPlaylistTrack,
    renamePlaylistTrack,
    deletePlaylistTrack,
    togglePlaylistTrackMute,
    placeActivePattern,
    moveOrCopyPlaylistClips,
    resizePlaylistClip,
    removePlaylistClips,
    selectPattern,
    setEditorView,
    setPlaylistBars,
    setPlaylistSnapDivision,
  } = useEditorStore();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const backgroundGestureRef = useRef<BackgroundGesture | undefined>(undefined);
  const clipDragRef = useRef<ClipDragState | undefined>(undefined);
  const [selectedClipIds, setSelectedClipIds] = useState<readonly string[]>([]);
  const [selectionRect, setSelectionRect] = useState<SelectionRect>();
  const [clipDrag, setClipDrag] = useState<ClipDragState>();
  const { zoom, zoomPercent, zoomAtPointer } = useTimelineZoom("playlist");
  const barWidth = BASE_BAR_WIDTH * zoom;
  const timelineWidth = playlistBars * barWidth;
  useTimelineRulerWheelZoom({ rulerRef, scrollRef, timelineWidth, zoomAtPointer });
  const totalTicks = playlistBars * PPQ * 4;
  const savedPatterns = committedPatterns(patterns, draftPatternId);
  const activePattern = savedPatterns.find((pattern) => pattern.id === activePatternId);
  const selectedClipIdSet = new Set(selectedClipIds);
  const trackIds = playlistTracks.map((track) => track.id);

  const updateClipDrag = (next: ClipDragState | undefined) => {
    clipDragRef.current = next;
    setClipDrag(next);
  };

  useEffect(() => {
    const existingIds = new Set(playlistClips.map((clip) => clip.id));
    setSelectedClipIds((current) => {
      const next = current.filter((id) => existingIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [playlistClips]);

  useEffect(() => {
    const updateCopyMode = (copying: boolean) => {
      const drag = clipDragRef.current;
      if (drag?.mode !== "move" || !drag.moved || drag.copying === copying) return;
      updateClipDrag({ ...drag, copying });
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Control" || event.key === "Meta") updateCopyMode(true);
    };
    const handleKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Control" || event.key === "Meta") updateCopyMode(false);
    };
    const handleBlur = () => updateCopyMode(false);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  const pointInGrid = (event: PointerEvent<HTMLElement>): Point | undefined => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const bounds = grid.getBoundingClientRect();
    return {
      x: Math.max(TRACK_HEADER_WIDTH, Math.min(TRACK_HEADER_WIDTH + timelineWidth, event.clientX - bounds.left)),
      y: Math.max(0, event.clientY - bounds.top),
    };
  };

  const clipIdsInRect = (rect: SelectionRect): readonly string[] => {
    const grid = gridRef.current;
    if (!grid) return [];
    const gridBounds = grid.getBoundingClientRect();
    return [...grid.querySelectorAll<HTMLElement>(".playlist-clip[data-clip-id]")]
      .filter((element) => {
        const bounds = element.getBoundingClientRect();
        return rectanglesIntersect(rect, {
          left: bounds.left - gridBounds.left,
          top: bounds.top - gridBounds.top,
          right: bounds.right - gridBounds.left,
          bottom: bounds.bottom - gridBounds.top,
        });
      })
      .flatMap((element) => element.dataset.clipId ? [element.dataset.clipId] : []);
  };

  const beginBackgroundGesture = (event: PointerEvent<HTMLDivElement>, trackId: string) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    const start = pointInGrid(event);
    if (!start) return;
    event.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    backgroundGestureRef.current = {
      pointerId: event.pointerId,
      trackId,
      start,
      selectionMode: selectionModeFromEvent(event),
      moved: false,
    };
  };

  const continueBackgroundGesture = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = backgroundGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = pointInGrid(event);
    if (!point) return;
    if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) >= DRAG_THRESHOLD_PX) {
      gesture.moved = true;
    }
    if (gesture.moved) setSelectionRect(normalizedRect(gesture.start, point));
  };

  const finishBackgroundGesture = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = backgroundGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = pointInGrid(event) ?? gesture.start;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (gesture.moved) {
      const matchedIds = clipIdsInRect(normalizedRect(gesture.start, point));
      setSelectedClipIds((current) => mergeIdSelection(current, matchedIds, gesture.selectionMode));
    } else {
      const bounds = event.currentTarget.getBoundingClientRect();
      const rawTick = ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * totalTicks;
      const snapTick = ticksForDivision(playlistSnapDivision);
      const placedId = placeActivePattern(
        gesture.trackId,
        Math.round(rawTick / snapTick) * snapTick,
      );
      setSelectedClipIds((current) => mergeIdSelection(
        current,
        placedId ? [placedId] : [],
        gesture.selectionMode,
      ));
    }

    backgroundGestureRef.current = undefined;
    setSelectionRect(undefined);
  };

  const cancelBackgroundGesture = (event: PointerEvent<HTMLDivElement>) => {
    if (backgroundGestureRef.current?.pointerId !== event.pointerId) return;
    backgroundGestureRef.current = undefined;
    setSelectionRect(undefined);
  };

  const startClipDrag = (event: PointerEvent<HTMLElement>, clipId: string, mode: "move" | "resize") => {
    if (event.button !== 0) return;
    const clip = playlistClips.find((candidate) => candidate.id === clipId);
    if (!clip) return;
    event.stopPropagation();
    event.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);

    if (mode === "resize") {
      setSelectedClipIds([clipId]);
      updateClipDrag({
        mode,
        clipId,
        pointerId: event.pointerId,
        originClientX: event.clientX,
        originStartTick: clip.startTick,
        originDurationTick: clip.durationTick,
        durationTick: clip.durationTick,
        moved: false,
      });
      return;
    }

    const clipIds = selectedClipIdSet.has(clipId) ? selectedClipIds : [clipId];
    updateClipDrag({
      mode,
      anchorClipId: clipId,
      clipIds,
      pointerId: event.pointerId,
      selectionMode: selectionModeFromEvent(event),
      originClientX: event.clientX,
      anchorTrackIndex: trackIds.indexOf(clip.trackId),
      deltaTick: 0,
      deltaTrack: 0,
      copying: event.ctrlKey || event.metaKey,
      moved: false,
    });
  };

  const dragClip = (event: PointerEvent<HTMLElement>) => {
    const current = clipDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const snapTick = ticksForDivision(playlistSnapDivision);
    const requestedDeltaTick = Math.round(
      (((event.clientX - current.originClientX) / barWidth) * PPQ * 4) / snapTick,
    ) * snapTick;

    if (current.mode === "resize") {
      const clip = playlistClips.find((candidate) => candidate.id === current.clipId);
      const pattern = patterns.find((candidate) => candidate.id === clip?.patternId);
      const maximumDuration = Math.min(
        pattern?.lengthTick ?? current.originDurationTick,
        totalTicks - current.originStartTick,
      );
      if (maximumDuration <= 0) return;
      const durationTick = constrainPlaylistClipDuration(
        current.originDurationTick + requestedDeltaTick, snapTick, maximumDuration,
      );
      const moved = current.moved || Math.abs(event.clientX - current.originClientX) >= DRAG_THRESHOLD_PX;
      updateClipDrag({ ...current, durationTick, moved });
      return;
    }

    const candidateTrackId = [...document.querySelectorAll<HTMLElement>(".playlist-track-timeline")]
      .find((timeline) => {
        const bounds = timeline.getBoundingClientRect();
        return event.clientY >= bounds.top && event.clientY < bounds.bottom;
      })?.dataset.trackId;
    const candidateTrackIndex = candidateTrackId ? trackIds.indexOf(candidateTrackId) : -1;
    const requestedDeltaTrack = candidateTrackIndex >= 0
      ? candidateTrackIndex - current.anchorTrackIndex
      : current.deltaTrack;
    const safeDelta = constrainPlaylistClipDrag(
      playlistClips,
      current.clipIds,
      requestedDeltaTick,
      requestedDeltaTrack,
      totalTicks,
      trackIds,
    );
    const moved = current.moved
      || Math.abs(event.clientX - current.originClientX) >= DRAG_THRESHOLD_PX
      || safeDelta.track !== 0;
    updateClipDrag({
      ...current,
      deltaTick: safeDelta.tick,
      deltaTrack: safeDelta.track,
      copying: event.ctrlKey || event.metaKey,
      moved,
    });
  };

  const finishClipDrag = (event: PointerEvent<HTMLElement>) => {
    const current = clipDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (current.mode === "resize") {
      if (current.moved) resizePlaylistClip(current.clipId, current.durationTick);
    } else if (current.moved) {
      const affectedIds = moveOrCopyPlaylistClips(
        current.clipIds,
        current.deltaTick,
        current.deltaTrack,
        event.ctrlKey || event.metaKey,
      );
      if (affectedIds.length > 0) setSelectedClipIds(affectedIds);
    } else {
      setSelectedClipIds((selected) => mergeIdSelection(
        selected,
        [current.anchorClipId],
        current.selectionMode,
      ));
    }
    updateClipDrag(undefined);
  };

  const cancelClipDrag = (event: PointerEvent<HTMLElement>) => {
    if (clipDragRef.current?.pointerId !== event.pointerId) return;
    updateClipDrag(undefined);
  };

  const removeClipSelection = (clipId: string) => {
    const removedIds = selectedClipIdSet.has(clipId) ? selectedClipIds : [clipId];
    removePlaylistClips(removedIds);
    const removedIdSet = new Set(removedIds);
    setSelectedClipIds((current) => current.filter((id) => !removedIdSet.has(id)));
  };

  const handlePlaylistKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isTextEntryTarget(event.target)) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setSelectedClipIds(playlistClips.map((clip) => clip.id));
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedClipIds.length > 0) {
      event.preventDefault();
      removePlaylistClips(selectedClipIds);
      setSelectedClipIds([]);
    }
  };

  const timelineStyle = {
    width: timelineWidth,
    "--playlist-beat-width": `${barWidth / 4}px`,
    "--playlist-bar-width": `${barWidth}px`,
  } as CSSProperties;

  return (
    <section className="playlist-workspace">
      <header className="editor-header">
        <div className="editor-heading">
          <div className="editor-title-row">
            <strong>플레이리스트</strong>
            <EditorGuide label="플레이리스트 조작 도움말">
              클릭·Ctrl/Cmd·Shift 또는 빈 영역 드래그로 클립을 선택합니다. 드래그로 이동하고 Ctrl/Cmd와 함께 드래그해 복사합니다. 우클릭으로 삭제하고 Ctrl/Cmd+Z로 되돌립니다. 마디 눈금 위에서 휠을 돌리면 가로 배율이 바뀝니다.
            </EditorGuide>
          </div>
          <span>패턴을 트랙에 배치해 곡을 구성합니다.</span>
        </div>
        <div className="editor-controls playlist-editor-controls">
          <label className="playlist-pattern-picker">
            배치 패턴
            <select
              value={activePattern?.id ?? ""}
              disabled={savedPatterns.length === 0}
              aria-label="플레이리스트에 배치할 패턴"
              onChange={(event) => {
                if (event.currentTarget.value) selectPattern(event.currentTarget.value);
              }}
            >
              {!activePattern && (
                <option value="">
                  {savedPatterns.length === 0 ? "저장된 패턴 없음" : "배치 패턴 선택"}
                </option>
              )}
              {savedPatterns.map((pattern) => (
                <option key={pattern.id} value={pattern.id}>
                  {pattern.name} · {instrumentForId(pattern.instrumentId).name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!activePattern}
            title="선택한 배치 패턴의 편집기 열기"
            onClick={() => {
              if (activePattern) setEditorView(editorViewForPattern(activePattern));
            }}
          >
            편집 열기
          </button>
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
              key={playlistBars}
              defaultValue={playlistBars}
              onBlur={(event) => {
                const input = event.currentTarget;
                if (Number.isFinite(input.valueAsNumber)) setPlaylistBars(input.valueAsNumber);
                input.value = String(useEditorStore.getState().playlistBars);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") event.currentTarget.blur();
                if (event.key === "Escape") event.currentTarget.value = String(playlistBars);
                if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
              }}
            />
          </label>
          <button onClick={createPlaylistTrack}>＋ 트랙</button>
        </div>
      </header>
      <div
        ref={scrollRef}
        className="playlist-scroll"
        aria-label="플레이리스트 편집 영역"
        tabIndex={0}
        onKeyDown={handlePlaylistKeyDown}
      >
        <div
          ref={gridRef}
          className="playlist-grid"
          style={{ width: TRACK_HEADER_WIDTH + timelineWidth }}
        >
          <div className="playlist-corner" style={{ width: TRACK_HEADER_WIDTH }}>
            <span>트랙</span><small>{zoomPercent}%</small>
          </div>
          <div
            ref={rulerRef}
            className="playlist-ruler timeline-zoom-ruler"
            style={{ left: TRACK_HEADER_WIDTH, width: timelineWidth }}
            aria-label={`플레이리스트 마디 눈금, 가로 확대율 ${zoomPercent}%`}
            title="마디 눈금 위에서 휠을 돌려 가로 확대/축소"
          >
            {Array.from({ length: playlistBars }, (_, index) => (
              <span
                key={index}
                style={{
                  left: index * barWidth,
                  width: barWidth,
                  paddingInline: barWidth < 24 ? 2 : 6,
                  fontSize: barWidth < 24 ? 7 : 10,
                }}
              >
                {index + 1}
              </span>
            ))}
          </div>
          <PlaybackPlayhead
            scope="playlist"
            totalTicks={totalTicks}
            startX={TRACK_HEADER_WIDTH}
            timelineWidth={timelineWidth}
          />
          {selectionRect ? (
            <div
              className="playlist-selection-rect"
              aria-hidden="true"
              style={{
                left: selectionRect.left,
                top: selectionRect.top,
                width: selectionRect.right - selectionRect.left,
                height: selectionRect.bottom - selectionRect.top,
              }}
            />
          ) : null}
          <div className="playlist-track-list">
            {playlistTracks.map((track) => {
              const clips = playlistClips.filter((clip) => clip.trackId === track.id);
              return (
                <div className="playlist-track-row" key={track.id}>
                  <div className="playlist-track-header" style={{ width: TRACK_HEADER_WIDTH }}>
                    <button
                      className={track.muted ? "mute active" : "mute"}
                      aria-label={`트랙 음소거 · ${track.name}`}
                      aria-pressed={track.muted}
                      onClick={() => togglePlaylistTrackMute(track.id)}
                    >M</button>
                    <input
                      key={track.name}
                      defaultValue={track.name}
                      aria-label="트랙 이름"
                      onBlur={(event) => renamePlaylistTrack(track.id, event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") event.currentTarget.blur();
                        if (event.key === "Escape") event.currentTarget.value = track.name;
                        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
                      }}
                    />
                    <button
                      className="remove-track"
                      aria-label={`트랙 삭제 · ${track.name}`}
                      disabled={playlistTracks.length <= 1}
                      title="트랙과 트랙 위의 클립 삭제"
                      onClick={() => deletePlaylistTrack(track.id)}
                    >×</button>
                  </div>
                  <div
                    className="playlist-track-timeline"
                    data-track-id={track.id}
                    style={timelineStyle}
                    onPointerDown={(event) => beginBackgroundGesture(event, track.id)}
                    onPointerMove={continueBackgroundGesture}
                    onPointerUp={finishBackgroundGesture}
                    onPointerCancel={cancelBackgroundGesture}
                  >
                    {clips.map((clip) => {
                      const pattern = patterns.find((candidate) => candidate.id === clip.patternId);
                      if (!pattern) return null;
                      const moving = clipDrag?.mode === "move" && clipDrag.clipIds.includes(clip.id);
                      const resizing = clipDrag?.mode === "resize" && clipDrag.clipId === clip.id;
                      const dragging = moving || resizing;
                      const displayedStartTick = moving ? clip.startTick + clipDrag.deltaTick : clip.startTick;
                      const displayedDurationTick = resizing ? clipDrag.durationTick : clip.durationTick;
                      const copying = moving && clipDrag.copying && clipDrag.moved;
                      const selected = selectedClipIdSet.has(clip.id);
                      const classNames = [
                        "playlist-clip",
                        selected ? "selected" : "",
                        dragging ? "dragging" : "",
                        resizing ? "resizing" : moving ? "moving" : "",
                        copying ? "copying" : "",
                      ].filter(Boolean).join(" ");
                      const clipWidth = Math.max(
                        MIN_CLIP_WIDTH,
                        (displayedDurationTick / totalTicks) * timelineWidth,
                      );
                      return (
                        <div key={clip.id} className="playlist-clip-layer">
                          {copying ? (
                            <div
                              className="playlist-clip playlist-clip-copy-origin"
                              aria-hidden="true"
                              style={{
                                left: (clip.startTick / totalTicks) * timelineWidth,
                                width: Math.max(MIN_CLIP_WIDTH, (clip.durationTick / totalTicks) * timelineWidth),
                                backgroundColor: pattern.color,
                              }}
                            />
                          ) : null}
                          <div
                            className={classNames}
                            data-clip-id={clip.id}
                            style={{
                              left: (displayedStartTick / totalTicks) * timelineWidth,
                              width: clipWidth,
                              backgroundColor: pattern.color,
                              transform: moving
                                ? `translateY(${clipDrag.deltaTrack * TRACK_ROW_HEIGHT}px)`
                                : undefined,
                            }}
                            title={`${pattern.name} · 클릭/Ctrl/Cmd/Shift로 선택 · 선택 묶음을 드래그해 이동 · Ctrl/Cmd 드래그로 복사 · 우클릭으로 삭제`}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              if (!clipDragRef.current) removeClipSelection(clip.id);
                            }}
                          >
                            <button
                              className="playlist-clip-content"
                              aria-pressed={selected}
                              onPointerDown={(event) => startClipDrag(event, clip.id, "move")}
                              onPointerMove={dragClip}
                              onPointerUp={finishClipDrag}
                              onPointerCancel={cancelClipDrag}
                              onDoubleClick={() => {
                                selectPattern(pattern.id);
                                setEditorView(editorViewForPattern(pattern));
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  selectPattern(pattern.id);
                                  setEditorView(editorViewForPattern(pattern));
                                }
                              }}
                            >
                              <strong>{pattern.name}</strong>
                              <span>{pattern.notes.length} notes · {formatClipLength(displayedDurationTick)}</span>
                            </button>
                            {copying ? <span className="playlist-clip-copy-badge">복사</span> : null}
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
