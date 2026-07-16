import { useEffect, useMemo, useRef, useState } from "react";
import {
  drawPianoRoll,
  drawPianoRollRuler,
  pianoRollCellAtPoint,
  pianoRollKeyboardPitchAtPoint,
  pianoRollNoteAtPoint,
  pianoRollNoteRect,
  pianoRollNotesInRect,
  pianoRollTickAtX,
  type PianoRollDragPreview,
  type PianoRollRect,
  type PianoRollView,
} from "@wdaw/timeline-renderer";
import {
  MAX_PITCH,
  MIN_PITCH,
  PPQ,
  constrainNoteDrag,
  type SelectionMode,
  useEditorStore,
} from "./editor-store";
import { PlaybackPlayhead } from "./PlaybackPlayhead";
import { SustainLane } from "./SustainLane";
import { useTimelineRulerWheelZoom, useTimelineZoom } from "./timeline-zoom";

const KEYBOARD_WIDTH = 68;
const RULER_HEIGHT = 28;
const ROW_HEIGHT = 20;
const BASE_BEAT_WIDTH = 64;
const CANVAS_HEIGHT = RULER_HEIGHT + (MAX_PITCH - MIN_PITCH + 1) * ROW_HEIGHT;

interface PianoRollCanvasProps {
  previewNote: (pitch: number, velocity: number) => void;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface NoteDragPreviewState {
  readonly noteIds: readonly string[];
  readonly deltaTick: number;
  readonly deltaPitch: number;
  readonly copying: boolean;
}

type Gesture =
  | {
      readonly kind: "background";
      readonly start: Point;
      readonly selectionMode: SelectionMode;
      moved: boolean;
    }
  | {
      readonly kind: "notes";
      readonly start: Point;
      readonly noteId: string;
      readonly noteIds: readonly string[];
      readonly selectionMode: SelectionMode;
      moved: boolean;
    }
  | {
      readonly kind: "resize";
      readonly start: Point;
      readonly noteId: string;
      moved: boolean;
    };

function selectionModeFromEvent(event: React.MouseEvent | React.PointerEvent): SelectionMode {
  if (event.ctrlKey || event.metaKey) return "toggle";
  if (event.shiftKey) return "add";
  return "replace";
}

function normalizedRect(start: Point, end: Point): PianoRollRect {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  };
}

export function PianoRollCanvas({ previewNote }: PianoRollCanvasProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sustainScrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rulerCanvasRef = useRef<HTMLCanvasElement>(null);
  const gestureRef = useRef<Gesture | undefined>(undefined);
  const keyHighlightTimer = useRef<number | undefined>(undefined);
  const [selectionRect, setSelectionRect] = useState<PianoRollRect | undefined>(undefined);
  const [activePitch, setActivePitch] = useState<number | undefined>(undefined);
  const [noteDragPreview, setNoteDragPreview] = useState<NoteDragPreviewState>();
  const { zoom, zoomPercent, zoomAtPointer } = useTimelineZoom("piano-roll");
  const {
    activePatternId,
    notes,
    sustainEvents,
    selectedNoteIds,
    totalBars,
    pianoRollSnapDivision,
    inputVelocity,
    addNote,
    selectNotes,
    moveOrCopyNotes,
    resizeNote,
    toggleSustainAtTick,
    removeSustainAtTick,
    removeNote,
    selectAllNotes,
    deleteSelectedNote,
    beginPatternEdit,
    endPatternEdit,
  } = useEditorStore();
  const totalTicks = totalBars * PPQ * 4;
  const canvasWidth = KEYBOARD_WIDTH + (totalTicks / PPQ) * BASE_BEAT_WIDTH * zoom;
  const dragPreview = useMemo<PianoRollDragPreview | undefined>(() => {
    if (!noteDragPreview) return undefined;
    const noteIdSet = new Set(noteDragPreview.noteIds);
    return {
      sourceNoteIds: noteDragPreview.noteIds,
      notes: notes
        .filter((note) => noteIdSet.has(note.id))
        .map((note) => ({
          ...note,
          startTick: note.startTick + noteDragPreview.deltaTick,
          pitch: note.pitch + noteDragPreview.deltaPitch,
        })),
      copying: noteDragPreview.copying,
    };
  }, [noteDragPreview, notes]);
  const view = useMemo<PianoRollView>(() => ({
    ppq: PPQ,
    totalTicks,
    subdivision: pianoRollSnapDivision / 4,
    minPitch: MIN_PITCH,
    maxPitch: MAX_PITCH,
    notes,
    selectedNoteIds,
    ...(activePitch !== undefined ? { activePitch } : {}),
    ...(dragPreview ? { dragPreview } : {}),
  }), [activePitch, dragPreview, notes, pianoRollSnapDivision, selectedNoteIds, totalTicks]);

  useTimelineRulerWheelZoom({
    rulerRef: rulerCanvasRef,
    scrollRef,
    timelineWidth: canvasWidth - KEYBOARD_WIDTH,
    leadingWidth: KEYBOARD_WIDTH,
    zoomAtPointer,
  });

  useEffect(() => {
    const scrollArea = scrollRef.current;
    if (!scrollArea) return;
    const c4Row = MAX_PITCH - 60;
    scrollArea.scrollTop = Math.max(0, RULER_HEIGHT + c4Row * ROW_HEIGHT - scrollArea.clientHeight / 2);
  }, []);

  useEffect(() => () => {
    if (keyHighlightTimer.current !== undefined) window.clearTimeout(keyHighlightTimer.current);
  }, []);

  useEffect(() => {
    const updateCopyMode = (copying: boolean) => {
      const gesture = gestureRef.current;
      if (gesture?.kind !== "notes" || !gesture.moved) return;
      setNoteDragPreview((current) => current ? { ...current, copying } : current);
      if (canvasRef.current) canvasRef.current.style.cursor = copying ? "copy" : "grabbing";
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Control" || event.key === "Meta") updateCopyMode(true);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = canvasWidth;
    canvas.height = CANVAS_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) return;
    drawPianoRoll(context, canvasWidth, CANVAS_HEIGHT, view);
    if (selectionRect) {
      context.save();
      context.fillStyle = "rgba(137, 180, 250, 0.14)";
      context.strokeStyle = "#89b4fa";
      context.setLineDash([5, 4]);
      context.fillRect(
        selectionRect.left,
        selectionRect.top,
        selectionRect.right - selectionRect.left,
        selectionRect.bottom - selectionRect.top,
      );
      context.strokeRect(
        selectionRect.left + 0.5,
        selectionRect.top + 0.5,
        selectionRect.right - selectionRect.left,
        selectionRect.bottom - selectionRect.top,
      );
      context.restore();
    }
  }, [canvasWidth, selectionRect, view]);

  useEffect(() => {
    const ruler = rulerCanvasRef.current;
    if (!ruler) return;
    ruler.width = canvasWidth;
    ruler.height = RULER_HEIGHT;
    const context = ruler.getContext("2d");
    if (context) drawPianoRollRuler(context, canvasWidth, RULER_HEIGHT, view);
  }, [canvasWidth, view]);

  const pointFromEvent = (event: React.MouseEvent<HTMLCanvasElement> | React.PointerEvent<HTMLCanvasElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  return (
    <div className="piano-editor-stack">
      <span className="timeline-zoom-status" aria-hidden="true">{zoomPercent}%</span>
      <div
        ref={scrollRef}
        className="piano-roll-scroll"
        aria-label="스크롤 가능한 피아노 롤 편집 영역"
        onScroll={(event) => {
          if (sustainScrollRef.current) sustainScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
        }}
      >
        <div className="piano-roll-sticky-ruler" style={{ width: canvasWidth }}>
          <canvas
            ref={rulerCanvasRef}
            className="piano-roll-ruler-canvas timeline-zoom-ruler"
            style={{ width: canvasWidth, height: RULER_HEIGHT }}
            aria-label={`피아노 롤 마디 눈금, 가로 확대율 ${zoomPercent}%`}
            title="마디 눈금 위에서 휠을 돌려 가로 확대/축소"
          />
        </div>
        <div className="piano-roll-canvas-layer" style={{ width: canvasWidth, height: CANVAS_HEIGHT }}>
          <canvas
            ref={canvasRef}
            className="piano-roll-canvas"
            style={{ width: canvasWidth, height: CANVAS_HEIGHT }}
            aria-label="피아노 롤. 빈 칸을 클릭해 노트를 추가하고, 드래그해 선택 노트를 이동하며, Ctrl 또는 Cmd를 누른 채 드래그해 복사합니다."
            tabIndex={0}
            onPointerDown={(event) => {
          if (event.button !== 0) return;
          const point = pointFromEvent(event);
          const keyboardPitch = pianoRollKeyboardPitchAtPoint(point.x, point.y, CANVAS_HEIGHT, view);
          if (keyboardPitch !== undefined) {
            previewNote(keyboardPitch, inputVelocity);
            setActivePitch(keyboardPitch);
            if (keyHighlightTimer.current !== undefined) window.clearTimeout(keyHighlightTimer.current);
            keyHighlightTimer.current = window.setTimeout(() => {
              setActivePitch(undefined);
              keyHighlightTimer.current = undefined;
            }, 180);
            return;
          }
          const note = pianoRollNoteAtPoint(point.x, point.y, canvasWidth, CANVAS_HEIGHT, view);
          const selectionMode = selectionModeFromEvent(event);
          beginPatternEdit();
          if (note) {
            const rect = pianoRollNoteRect(note, canvasWidth, CANVAS_HEIGHT, view);
            if (Math.abs(point.x - rect.right) <= 7) {
              gestureRef.current = { kind: "resize", start: point, noteId: note.id, moved: false };
              selectNotes([note.id], "replace");
            } else {
              const noteIds = selectedNoteIds.includes(note.id) ? selectedNoteIds : [note.id];
              gestureRef.current = { kind: "notes", start: point, noteId: note.id, noteIds, selectionMode, moved: false };
            }
            previewNote(note.pitch, note.velocity);
          } else {
            gestureRef.current = { kind: "background", start: point, selectionMode, moved: false };
          }
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const point = pointFromEvent(event);
          const gesture = gestureRef.current;
          if (!gesture) {
            const note = pianoRollNoteAtPoint(point.x, point.y, canvasWidth, CANVAS_HEIGHT, view);
            const nearEdge = note
              ? Math.abs(point.x - pianoRollNoteRect(note, canvasWidth, CANVAS_HEIGHT, view).right) <= 7
              : false;
            event.currentTarget.style.cursor = nearEdge ? "ew-resize" : note ? "grab" : "crosshair";
            return;
          }
          if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) >= 4) gesture.moved = true;
          if (gesture.kind === "background" && gesture.moved) setSelectionRect(normalizedRect(gesture.start, point));
          if (gesture.kind === "notes" && gesture.moved) {
            const startCell = pianoRollCellAtPoint(gesture.start.x, gesture.start.y, canvasWidth, CANVAS_HEIGHT, view);
            const endCell = pianoRollCellAtPoint(point.x, point.y, canvasWidth, CANVAS_HEIGHT, view);
            if (startCell && endCell) {
              const delta = constrainNoteDrag(
                notes,
                gesture.noteIds,
                endCell.startTick - startCell.startTick,
                endCell.pitch - startCell.pitch,
                totalTicks,
              );
              const copying = event.ctrlKey || event.metaKey;
              setNoteDragPreview({
                noteIds: gesture.noteIds,
                deltaTick: delta.tick,
                deltaPitch: delta.pitch,
                copying,
              });
              event.currentTarget.style.cursor = copying ? "copy" : "grabbing";
            }
          }
          if (gesture.kind === "resize" && gesture.moved) {
            const note = notes.find((candidate) => candidate.id === gesture.noteId);
            if (note) resizeNote(note.id, pianoRollTickAtX(point.x, canvasWidth, view) - note.startTick);
          }
        }}
        onPointerUp={(event) => {
          const gesture = gestureRef.current;
          if (!gesture) return;
          const point = pointFromEvent(event);

          if (gesture.kind === "background") {
            if (gesture.moved) {
              const rect = normalizedRect(gesture.start, point);
              const selected = pianoRollNotesInRect(rect, canvasWidth, CANVAS_HEIGHT, view);
              selectNotes(selected.map((note) => note.id), gesture.selectionMode);
            } else {
              const cell = pianoRollCellAtPoint(point.x, point.y, canvasWidth, CANVAS_HEIGHT, view);
              if (cell) {
                addNote(cell.pitch, cell.startTick, gesture.selectionMode);
                previewNote(cell.pitch, inputVelocity);
              }
            }
          } else if (gesture.kind === "notes" && gesture.moved) {
            const startCell = pianoRollCellAtPoint(gesture.start.x, gesture.start.y, canvasWidth, CANVAS_HEIGHT, view);
            const endCell = pianoRollCellAtPoint(point.x, point.y, canvasWidth, CANVAS_HEIGHT, view);
            if (startCell && endCell) {
              moveOrCopyNotes(
                gesture.noteIds,
                endCell.startTick - startCell.startTick,
                endCell.pitch - startCell.pitch,
                event.ctrlKey || event.metaKey,
              );
            }
          } else if (gesture.kind === "notes") {
            selectNotes([gesture.noteId], gesture.selectionMode);
          }

          setSelectionRect(undefined);
          setNoteDragPreview(undefined);
          gestureRef.current = undefined;
          endPatternEdit();
          event.currentTarget.style.cursor = "crosshair";
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          setSelectionRect(undefined);
          setNoteDragPreview(undefined);
          gestureRef.current = undefined;
          endPatternEdit();
          if (canvasRef.current) canvasRef.current.style.cursor = "crosshair";
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          const point = pointFromEvent(event);
          const note = pianoRollNoteAtPoint(point.x, point.y, canvasWidth, CANVAS_HEIGHT, view);
          if (note) removeNote(note.id);
        }}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
            event.preventDefault();
            selectAllNotes();
            return;
          }
          if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            deleteSelectedNote();
          }
            }}
          />
          <PlaybackPlayhead
            scope="pattern"
            patternId={activePatternId}
            totalTicks={totalTicks}
            startX={KEYBOARD_WIDTH}
            timelineWidth={canvasWidth - KEYBOARD_WIDTH}
          />
        </div>
      </div>
      <SustainLane
        patternId={activePatternId}
        canvasWidth={canvasWidth}
        ppq={PPQ}
        totalTicks={totalTicks}
        subdivision={pianoRollSnapDivision / 4}
        events={sustainEvents}
        scrollRef={sustainScrollRef}
        onToggle={toggleSustainAtTick}
        onRemove={removeSustainAtTick}
      />
    </div>
  );
}
