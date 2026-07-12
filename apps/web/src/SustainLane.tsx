import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { ControlChangeEvent } from "@wdaw/daw-model";
import {
  drawSustainLane,
  sustainLaneTickAtX,
  type SustainLaneView,
} from "@wdaw/timeline-renderer";

const LANE_HEIGHT = 66;

interface SustainLaneProps {
  readonly canvasWidth: number;
  readonly ppq: number;
  readonly totalTicks: number;
  readonly subdivision: number;
  readonly events: readonly ControlChangeEvent[];
  readonly scrollRef: RefObject<HTMLDivElement | null>;
  readonly onToggle: (startTick: number) => void;
  readonly onRemove: (startTick: number) => void;
}

export function SustainLane({
  canvasWidth,
  ppq,
  totalTicks,
  subdivision,
  events,
  scrollRef,
  onToggle,
  onRemove,
}: SustainLaneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useMemo<SustainLaneView>(() => ({
    ppq,
    totalTicks,
    subdivision,
    events: events.map((event) => ({ id: event.id, startTick: event.startTick, enabled: event.value >= 64 })),
  }), [events, ppq, subdivision, totalTicks]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = canvasWidth;
    canvas.height = LANE_HEIGHT;
    const context = canvas.getContext("2d");
    if (context) drawSustainLane(context, canvasWidth, LANE_HEIGHT, view);
  }, [canvasWidth, view]);

  const tickFromPointer = (event: React.MouseEvent<HTMLCanvasElement> | React.PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return sustainLaneTickAtX(event.clientX - bounds.left, canvasWidth, view);
  };

  return (
    <div ref={scrollRef} className="sustain-lane-scroll">
      <canvas
        ref={canvasRef}
        className="sustain-lane-canvas"
        style={{ width: canvasWidth, height: LANE_HEIGHT }}
        aria-label="CC64 서스테인 자동화 레인. 클릭해 페달 상태를 전환합니다."
        onPointerDown={(event) => {
          if (event.button === 0) onToggle(tickFromPointer(event));
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          onRemove(tickFromPointer(event));
        }}
      />
    </div>
  );
}
