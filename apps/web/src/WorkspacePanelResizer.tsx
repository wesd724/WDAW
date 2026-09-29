import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

export const WORKSPACE_RESIZE_HANDLE_WIDTH = 7;
export const MIN_WORKSPACE_EDITOR_WIDTH = 520;

type WorkspacePanelSide = "browser" | "inspector";

interface WorkspacePanelSizes {
  readonly browserWidth: number;
  readonly inspectorWidth: number;
}

interface WorkspacePanelLimit {
  readonly defaultWidth: number;
  readonly minWidth: number;
  readonly maxWidth: number;
}

const PANEL_SIZE_STORAGE_KEY = "wdaw:workspace-panel-sizes";

const PANEL_LIMITS: Record<WorkspacePanelSide, WorkspacePanelLimit> = {
  browser: { defaultWidth: 232, minWidth: 150, maxWidth: 420 },
  inspector: { defaultWidth: 230, minWidth: 190, maxWidth: 480 },
};

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

function defaultPanelSizes(): WorkspacePanelSizes {
  return {
    browserWidth: PANEL_LIMITS.browser.defaultWidth,
    inspectorWidth: PANEL_LIMITS.inspector.defaultWidth,
  };
}

function readPanelSizes(): WorkspacePanelSizes {
  if (typeof window === "undefined") return defaultPanelSizes();
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(PANEL_SIZE_STORAGE_KEY) ?? "null");
    if (!parsed || typeof parsed !== "object") return defaultPanelSizes();
    const browserWidth = "browserWidth" in parsed ? parsed.browserWidth : undefined;
    const inspectorWidth = "inspectorWidth" in parsed ? parsed.inspectorWidth : undefined;
    if (typeof browserWidth !== "number" || typeof inspectorWidth !== "number") return defaultPanelSizes();
    return {
      browserWidth: clamp(browserWidth, PANEL_LIMITS.browser.minWidth, PANEL_LIMITS.browser.maxWidth),
      inspectorWidth: clamp(inspectorWidth, PANEL_LIMITS.inspector.minWidth, PANEL_LIMITS.inspector.maxWidth),
    };
  } catch {
    return defaultPanelSizes();
  }
}

function fitPanelSizes(sizes: WorkspacePanelSizes, workspaceWidth: number, inspectorOpen: boolean): WorkspacePanelSizes {
  let browserWidth = clamp(
    sizes.browserWidth,
    PANEL_LIMITS.browser.minWidth,
    PANEL_LIMITS.browser.maxWidth,
  );
  let inspectorWidth = clamp(
    sizes.inspectorWidth,
    PANEL_LIMITS.inspector.minWidth,
    PANEL_LIMITS.inspector.maxWidth,
  );
  if (!inspectorOpen) {
    const maximumBrowserWidth = workspaceWidth - MIN_WORKSPACE_EDITOR_WIDTH - WORKSPACE_RESIZE_HANDLE_WIDTH;
    return {
      browserWidth: clamp(browserWidth, PANEL_LIMITS.browser.minWidth, Math.min(PANEL_LIMITS.browser.maxWidth, maximumBrowserWidth)),
      inspectorWidth,
    };
  }
  const minimumPanelWidth = PANEL_LIMITS.browser.minWidth + PANEL_LIMITS.inspector.minWidth;
  const availablePanelWidth = Math.max(
    minimumPanelWidth,
    workspaceWidth - MIN_WORKSPACE_EDITOR_WIDTH - WORKSPACE_RESIZE_HANDLE_WIDTH * 2,
  );
  let excess = Math.max(0, browserWidth + inspectorWidth - availablePanelWidth);
  const inspectorReduction = Math.min(excess, inspectorWidth - PANEL_LIMITS.inspector.minWidth);
  inspectorWidth -= inspectorReduction;
  excess -= inspectorReduction;
  browserWidth -= Math.min(excess, browserWidth - PANEL_LIMITS.browser.minWidth);
  return { browserWidth, inspectorWidth };
}

function maximumPanelWidth(
  side: WorkspacePanelSide,
  sizes: WorkspacePanelSizes,
  workspaceWidth: number,
  inspectorOpen: boolean,
): number {
  const limits = PANEL_LIMITS[side];
  const oppositeWidth = side === "browser" && !inspectorOpen ? 0 : side === "browser" ? sizes.inspectorWidth : sizes.browserWidth;
  const availableWidth = workspaceWidth
    - MIN_WORKSPACE_EDITOR_WIDTH
    - WORKSPACE_RESIZE_HANDLE_WIDTH * (side === "browser" && !inspectorOpen ? 1 : 2)
    - oppositeWidth;
  return clamp(availableWidth, limits.minWidth, limits.maxWidth);
}

function currentWorkspaceWidth(workspaceRef: RefObject<HTMLElement | null>): number {
  if (workspaceRef.current) return workspaceRef.current.clientWidth;
  if (typeof window !== "undefined") return window.innerWidth;
  return 1280;
}

export function useWorkspacePanelSizes(workspaceRef: RefObject<HTMLElement | null>, inspectorOpen: boolean) {
  const [sizes, setSizes] = useState<WorkspacePanelSizes>(readPanelSizes);

  const resizePanel = useCallback((side: WorkspacePanelSide, requestedWidth: number) => {
    setSizes((current) => {
      const workspaceWidth = currentWorkspaceWidth(workspaceRef);
      const fitted = fitPanelSizes(current, workspaceWidth, inspectorOpen);
      const limits = PANEL_LIMITS[side];
      const maximumWidth = maximumPanelWidth(side, fitted, workspaceWidth, inspectorOpen);
      const next = side === "browser"
        ? { ...fitted, browserWidth: clamp(requestedWidth, limits.minWidth, maximumWidth) }
        : { ...fitted, inspectorWidth: clamp(requestedWidth, limits.minWidth, maximumWidth) };
      return next.browserWidth === current.browserWidth && next.inspectorWidth === current.inspectorWidth
        ? current
        : next;
    });
  }, [workspaceRef, inspectorOpen]);

  const resetPanel = useCallback((side: WorkspacePanelSide) => {
    resizePanel(side, PANEL_LIMITS[side].defaultWidth);
  }, [resizePanel]);

  useEffect(() => {
    const fitToWorkspace = () => {
      setSizes((current) => {
        const next = fitPanelSizes(current, currentWorkspaceWidth(workspaceRef), inspectorOpen);
        return next.browserWidth === current.browserWidth && next.inspectorWidth === current.inspectorWidth
          ? current
          : next;
      });
    };
    fitToWorkspace();
    window.addEventListener("resize", fitToWorkspace);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fitToWorkspace);
    if (workspaceRef.current) observer?.observe(workspaceRef.current);
    return () => {
      window.removeEventListener("resize", fitToWorkspace);
      observer?.disconnect();
    };
  }, [workspaceRef, inspectorOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(sizes));
    } catch {
      // 저장소를 사용할 수 없어도 현재 세션의 크기 조절은 계속 동작한다.
    }
  }, [sizes]);

  const workspaceWidth = currentWorkspaceWidth(workspaceRef);
  return {
    ...sizes,
    browserMinimumWidth: PANEL_LIMITS.browser.minWidth,
    browserMaximumWidth: maximumPanelWidth("browser", sizes, workspaceWidth, inspectorOpen),
    inspectorMinimumWidth: PANEL_LIMITS.inspector.minWidth,
    inspectorMaximumWidth: maximumPanelWidth("inspector", sizes, workspaceWidth, inspectorOpen),
    resizePanel,
    resetPanel,
  };
}

interface WorkspacePanelResizeHandleProps {
  readonly side: WorkspacePanelSide;
  readonly value: number;
  readonly minimum: number;
  readonly maximum: number;
  readonly onChange: (width: number) => void;
  readonly onReset: () => void;
}

interface PanelResizeDrag {
  readonly pointerId: number;
  readonly originClientX: number;
  readonly originWidth: number;
}

export function WorkspacePanelResizeHandle({
  side,
  value,
  minimum,
  maximum,
  onChange,
  onReset,
}: WorkspacePanelResizeHandleProps) {
  const dragRef = useRef<PanelResizeDrag | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const browserSide = side === "browser";
  const label = browserSide ? "왼쪽 사이드바 너비 조절" : "오른쪽 사이드바 너비 조절";

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      originClientX: event.clientX,
      originWidth: value,
    };
    setDragging(true);
  };

  const continueResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const pointerDelta = event.clientX - drag.originClientX;
    onChange(drag.originWidth + (browserSide ? pointerDelta : -pointerDelta));
  };

  const finishResize = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = undefined;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Home") {
      event.preventDefault();
      onChange(minimum);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      onChange(maximum);
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const positionDelta = (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 32 : 8);
    onChange(value + (browserSide ? positionDelta : -positionDelta));
  };

  return (
    <div
      className={dragging ? "workspace-resize-handle dragging" : "workspace-resize-handle"}
      role="separator"
      aria-label={label}
      aria-controls={browserSide ? "browser-panel" : "inspector-panel"}
      aria-orientation="vertical"
      aria-valuemin={minimum}
      aria-valuemax={maximum}
      aria-valuenow={value}
      aria-valuetext={`${value}px`}
      tabIndex={0}
      title="드래그 또는 방향키로 조절 · Shift+방향키로 크게 조절 · 더블클릭으로 초기화"
      onPointerDown={startResize}
      onPointerMove={continueResize}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      onLostPointerCapture={() => {
        dragRef.current = undefined;
        setDragging(false);
      }}
      onDoubleClick={onReset}
      onKeyDown={resizeWithKeyboard}
    />
  );
}
