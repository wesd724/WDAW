import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

export type TimelineZoomScope = "piano-roll" | "drum-sequencer" | "playlist";

export const MIN_TIMELINE_ZOOM = 0.05;
export const MAX_TIMELINE_ZOOM = 4;

const STORAGE_KEY_PREFIX = "wdaw:timeline-zoom:";

function clampZoom(value: number): number {
  const finiteValue = Number.isFinite(value) ? value : 1;
  return Math.max(MIN_TIMELINE_ZOOM, Math.min(MAX_TIMELINE_ZOOM, finiteValue));
}

function readZoom(scope: TimelineZoomScope): number {
  if (typeof window === "undefined") return 1;
  try {
    const stored = Number(window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${scope}`));
    return stored > 0 ? clampZoom(stored) : 1;
  } catch {
    return 1;
  }
}

function wheelDeltaInPixels(event: WheelEvent, viewportWidth: number): number {
  const primaryDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  if (event.deltaMode === 1) return primaryDelta * 16;
  if (event.deltaMode === 2) return primaryDelta * Math.max(1, viewportWidth);
  return primaryDelta;
}

/** 마디 눈금 위 휠을 가로 확대율로 바꾸고 포인터가 가리킨 시간 위치를 유지합니다. */
export function useTimelineZoom(scope: TimelineZoomScope) {
  const [zoom, setZoom] = useState(() => readZoom(scope));
  const zoomRef = useRef(zoom);
  const scrollFrameRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    zoomRef.current = zoom;
    try {
      window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${scope}`, String(zoom));
    } catch {
      // UI 환경설정을 저장할 수 없어도 현재 세션의 확대/축소는 계속 동작합니다.
    }
  }, [scope, zoom]);

  useEffect(() => () => {
    if (scrollFrameRef.current !== undefined) window.cancelAnimationFrame(scrollFrameRef.current);
  }, []);

  const zoomAtPointer = useCallback((
    event: WheelEvent,
    scrollElement: HTMLElement | null,
    anchorX: number,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (!scrollElement) return;
    const delta = wheelDeltaInPixels(event, scrollElement.clientWidth);
    if (delta === 0) return;

    const currentZoom = zoomRef.current;
    const nextZoom = clampZoom(currentZoom * Math.exp(-delta * 0.0015));
    if (Math.abs(nextZoom - currentZoom) < 0.0001) return;

    const safeAnchorX = Math.max(0, Number.isFinite(anchorX) ? anchorX : 0);
    const originalScrollLeft = scrollElement.scrollLeft;
    const nextScrollLeft = originalScrollLeft + safeAnchorX * (nextZoom / currentZoom - 1);
    zoomRef.current = nextZoom;
    setZoom(nextZoom);

    if (scrollFrameRef.current !== undefined) window.cancelAnimationFrame(scrollFrameRef.current);
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollElement.scrollLeft = Math.max(0, nextScrollLeft);
      scrollFrameRef.current = undefined;
    });
  }, []);

  return {
    zoom,
    zoomPercent: Math.round(zoom * 100),
    zoomAtPointer,
  };
}

interface TimelineRulerWheelZoomOptions {
  readonly rulerRef: RefObject<HTMLElement | null>;
  readonly scrollRef: RefObject<HTMLElement | null>;
  readonly timelineWidth: number;
  readonly leadingWidth?: number;
  readonly zoomAtPointer: (
    event: WheelEvent,
    scrollElement: HTMLElement | null,
    anchorX: number,
  ) => void;
}

/** passive가 아닌 wheel 리스너로 눈금 휠을 소비해 세로 스크롤 없이 가로 배율만 바꿉니다. */
export function useTimelineRulerWheelZoom({
  rulerRef,
  scrollRef,
  timelineWidth,
  leadingWidth = 0,
  zoomAtPointer,
}: TimelineRulerWheelZoomOptions): void {
  useEffect(() => {
    const rulerElement = rulerRef.current;
    if (!rulerElement) return;

    const handleWheel = (event: WheelEvent) => {
      const bounds = rulerElement.getBoundingClientRect();
      const pointerX = event.clientX - bounds.left - leadingWidth;
      zoomAtPointer(
        event,
        scrollRef.current,
        Math.max(0, Math.min(timelineWidth, pointerX)),
      );
    };

    rulerElement.addEventListener("wheel", handleWheel, { passive: false });
    return () => rulerElement.removeEventListener("wheel", handleWheel);
  }, [leadingWidth, rulerRef, scrollRef, timelineWidth, zoomAtPointer]);
}
