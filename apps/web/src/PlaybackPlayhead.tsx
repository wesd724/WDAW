import { useEffect, useRef } from "react";
import { playbackCursorClock, playbackScopeMatches, type PlaybackCursorScope } from "./playback-cursor";

interface PlaybackPlayheadProps {
  readonly scope: PlaybackCursorScope["kind"];
  readonly patternId?: string;
  readonly totalTicks: number;
  readonly startX: number;
  readonly timelineWidth: number;
  readonly className?: string;
}

/** 재생 중 DOM 위치만 갱신하며 React 상태나 Canvas 기준 그림을 매 프레임 변경하지 않습니다. */
export function PlaybackPlayhead({
  scope,
  patternId,
  totalTicks,
  startX,
  timelineWidth,
  className = "",
}: PlaybackPlayheadProps) {
  const playheadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let animationFrame: number | undefined;

    const render = () => {
      const playhead = playheadRef.current;
      if (!playhead) return;
      const snapshot = playbackCursorClock.snapshot();
      const visible = snapshot.playing && playbackScopeMatches(snapshot.scope, scope, patternId);
      playhead.hidden = !visible;
      if (!visible) return;
      const safeTotalTicks = Math.max(1, totalTicks);
      const position = Math.max(0, Math.min(1, snapshot.positionTick / safeTotalTicks));
      playhead.style.transform = `translate3d(${position * timelineWidth}px, 0, 0)`;
      playhead.dataset.tick = String(Math.floor(snapshot.positionTick));
      animationFrame = window.requestAnimationFrame(render);
    };

    const synchronize = () => {
      if (animationFrame !== undefined) window.cancelAnimationFrame(animationFrame);
      animationFrame = undefined;
      render();
    };

    const unsubscribe = playbackCursorClock.subscribe(synchronize);
    synchronize();
    return () => {
      unsubscribe();
      if (animationFrame !== undefined) window.cancelAnimationFrame(animationFrame);
    };
  }, [patternId, scope, timelineWidth, totalTicks]);

  return (
    <div
      ref={playheadRef}
      className={`timeline-playhead ${className}`.trim()}
      style={{ left: startX }}
      aria-hidden="true"
      hidden
    />
  );
}
