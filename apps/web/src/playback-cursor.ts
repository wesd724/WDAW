export type PlaybackCursorScope =
  | { readonly kind: "playlist" }
  | { readonly kind: "pattern"; readonly patternId: string };

interface PlaybackCursorStart {
  readonly scope: PlaybackCursorScope;
  readonly startContextTime: number;
  readonly beatsPerMinute: number;
  readonly ppq: number;
  readonly totalTicks: number;
  readonly readContextTime: () => number | undefined;
}

export interface PlaybackCursorSnapshot {
  readonly playing: boolean;
  readonly scope: PlaybackCursorScope | undefined;
  readonly positionTick: number;
  readonly totalTicks: number;
}

const STOPPED_SNAPSHOT: PlaybackCursorSnapshot = {
  playing: false,
  scope: undefined,
  positionTick: 0,
  totalTicks: 0,
};

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** React 렌더 주기와 독립적으로 공용 오디오 시계의 재생 위치를 읽습니다. */
class PlaybackCursorClock {
  #active: PlaybackCursorStart | undefined;
  readonly #listeners = new Set<() => void>();

  start(options: PlaybackCursorStart): void {
    this.#active = {
      ...options,
      startContextTime: Math.max(0, finiteOr(options.startContextTime, 0)),
      beatsPerMinute: Math.max(1, finiteOr(options.beatsPerMinute, 120)),
      ppq: Math.max(1, finiteOr(options.ppq, 96)),
      totalTicks: Math.max(1, finiteOr(options.totalTicks, 1)),
    };
    this.#emit();
  }

  stop(): void {
    if (!this.#active) return;
    this.#active = undefined;
    this.#emit();
  }

  snapshot(): PlaybackCursorSnapshot {
    const active = this.#active;
    if (!active) return STOPPED_SNAPSHOT;
    const contextTime = finiteOr(active.readContextTime() ?? active.startContextTime, active.startContextTime);
    const elapsedSeconds = Math.max(0, contextTime - active.startContextTime);
    const positionTick = Math.min(
      active.totalTicks,
      elapsedSeconds * (active.beatsPerMinute / 60) * active.ppq,
    );
    return {
      playing: true,
      scope: active.scope,
      positionTick,
      totalTicks: active.totalTicks,
    };
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }
}

export function playbackScopeMatches(
  active: PlaybackCursorScope | undefined,
  expectedKind: PlaybackCursorScope["kind"],
  expectedPatternId?: string,
): boolean {
  if (!active || active.kind !== expectedKind) return false;
  return active.kind === "playlist" || active.patternId === expectedPatternId;
}

export const playbackCursorClock = new PlaybackCursorClock();
