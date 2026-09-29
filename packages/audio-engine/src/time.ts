export type TransportStatus = "stopped" | "playing" | "paused";

export interface TransportSnapshot {
  readonly status: TransportStatus;
  readonly positionSeconds: number;
  readonly contextTime: number;
}

export interface AudioTransport {
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  seek(positionSeconds: number): void;
  snapshot(): TransportSnapshot;
}

export interface PlayableNote {
  readonly startTick: number;
  readonly durationTick: number;
  readonly pitch: number;
  readonly velocity: number;
  readonly gain?: number;
  readonly pedalHoldTick?: number;
}

export interface PlayableControlChange {
  readonly startTick: number;
  readonly controller: number;
  readonly value: number;
}

export function ticksToSeconds(ticks: number, ppq: number, beatsPerMinute: number): number {
  if (ppq <= 0 || beatsPerMinute <= 0) throw new RangeError("PPQ and tempo must be positive");
  return (ticks / ppq) * (60 / beatsPerMinute);
}

export function secondsToTicks(seconds: number, ppq: number, beatsPerMinute: number): number {
  if (ppq <= 0 || beatsPerMinute <= 0) throw new RangeError("PPQ and tempo must be positive");
  return Math.round(seconds * (beatsPerMinute / 60) * ppq);
}
