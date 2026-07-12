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

export function ticksToSeconds(ticks: number, ppq: number, beatsPerMinute: number): number {
  if (ppq <= 0 || beatsPerMinute <= 0) throw new RangeError("PPQ and tempo must be positive");
  return (ticks / ppq) * (60 / beatsPerMinute);
}

export function secondsToTicks(seconds: number, ppq: number, beatsPerMinute: number): number {
  if (ppq <= 0 || beatsPerMinute <= 0) throw new RangeError("PPQ and tempo must be positive");
  return Math.round(seconds * (beatsPerMinute / 60) * ppq);
}

export interface PlayableNote {
  readonly startTick: number;
  readonly durationTick: number;
  readonly pitch: number;
  readonly velocity: number;
}

interface ActiveVoice {
  readonly oscillators: readonly OscillatorNode[];
  readonly gains: readonly GainNode[];
}

export class WebAudioSynth {
  #context: AudioContext | undefined;
  #master: GainNode | undefined;
  readonly #voices = new Set<ActiveVoice>();

  async preview(pitch: number, velocity = 100, durationSeconds = 0.22): Promise<void> {
    const context = await this.#readyContext();
    this.#scheduleVoice(context, pitch, velocity, context.currentTime, durationSeconds);
  }

  async play(
    notes: readonly PlayableNote[],
    ppq: number,
    beatsPerMinute: number,
  ): Promise<number> {
    const context = await this.#readyContext();
    this.stop();
    const sequenceStart = context.currentTime + 0.04;
    let sequenceDuration = 0;

    for (const note of notes) {
      const start = ticksToSeconds(note.startTick, ppq, beatsPerMinute);
      const duration = Math.max(0.04, ticksToSeconds(note.durationTick, ppq, beatsPerMinute));
      this.#scheduleVoice(context, note.pitch, note.velocity, sequenceStart + start, duration);
      sequenceDuration = Math.max(sequenceDuration, start + duration);
    }

    return sequenceDuration;
  }

  stop(): void {
    for (const voice of this.#voices) {
      for (const oscillator of voice.oscillators) {
        try {
          oscillator.stop();
        } catch {
          // 이미 종료된 음성은 무시합니다.
        }
        oscillator.disconnect();
      }
      for (const gain of voice.gains) gain.disconnect();
    }
    this.#voices.clear();
  }

  async #readyContext(): Promise<AudioContext> {
    const context = this.#context ?? new AudioContext({ latencyHint: "interactive" });
    this.#context = context;

    if (!this.#master) {
      const master = context.createGain();
      master.gain.value = 0.72;
      master.connect(context.destination);
      this.#master = master;
    }

    if (context.state === "suspended") await context.resume();
    return context;
  }

  #scheduleVoice(
    context: AudioContext,
    pitch: number,
    velocity: number,
    startTime: number,
    durationSeconds: number,
  ): void {
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const velocityGain = Math.max(0.0001, Math.min(1, velocity / 127) * 0.2);
    const attackEnd = startTime + 0.006;
    const releaseStart = startTime + Math.max(0.06, durationSeconds * 0.72);
    const endTime = startTime + durationSeconds + 0.09;
    const partials = [
      { ratio: 1, level: 1, decay: 0.34 },
      { ratio: 2, level: 0.16, decay: 0.12 },
      { ratio: 3, level: 0.045, decay: 0.05 },
    ] as const;
    const oscillators: OscillatorNode[] = [];
    const gains: GainNode[] = [];

    for (const partial of partials) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const peakGain = Math.max(0.0001, velocityGain * partial.level);
      const releaseGain = Math.max(0.0001, peakGain * partial.decay);

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency * partial.ratio, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(peakGain, attackEnd);
      gain.gain.exponentialRampToValueAtTime(releaseGain, releaseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, endTime);
      oscillator.connect(gain);
      gain.connect(this.#master ?? context.destination);
      oscillator.start(startTime);
      oscillator.stop(endTime);
      oscillators.push(oscillator);
      gains.push(gain);
    }

    const voice: ActiveVoice = { oscillators, gains };
    this.#voices.add(voice);
    const finalOscillator = oscillators[0];
    if (!finalOscillator) return;
    finalOscillator.onended = () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      for (const gain of gains) gain.disconnect();
      this.#voices.delete(voice);
    };
  }
}
