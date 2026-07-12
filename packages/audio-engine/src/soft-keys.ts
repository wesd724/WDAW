import { ticksToSeconds, type PlayableControlChange, type PlayableNote } from "./time";

interface ActiveVoice {
  readonly oscillators: readonly OscillatorNode[];
  readonly gains: readonly GainNode[];
}

export class WebAudioSynth {
  #context: AudioContext | undefined;
  #master: GainNode | undefined;
  readonly #voices = new Set<ActiveVoice>();

  async preview(
    pitch: number,
    velocity = 100,
    durationSeconds = 0.22,
    sustain = false,
  ): Promise<void> {
    const context = await this.#readyContext();
    this.#scheduleVoice(
      context,
      pitch,
      velocity,
      context.currentTime,
      durationSeconds,
      sustain ? this.#naturalSustainHold(pitch) : 0,
    );
  }

  async play(
    notes: readonly PlayableNote[],
    ppq: number,
    beatsPerMinute: number,
    controlChanges: readonly PlayableControlChange[] = [],
  ): Promise<number> {
    const context = await this.#readyContext();
    this.stop();
    const sequenceStart = context.currentTime + 0.04;
    let sequenceDuration = 0;
    const sustainEvents = controlChanges
      .filter((event) => event.controller === 64)
      .sort((left, right) => left.startTick - right.startTick);

    for (const note of notes) {
      const start = ticksToSeconds(note.startTick, ppq, beatsPerMinute);
      const duration = Math.max(0.04, ticksToSeconds(note.durationTick, ppq, beatsPerMinute));
      const noteOffTick = note.startTick + note.durationTick;
      const pedalState = [...sustainEvents]
        .filter((event) => event.startTick <= noteOffTick)
        .at(-1)?.value ?? 0;
      const nextPedalOff = pedalState >= 64
        ? sustainEvents.find((event) => event.startTick > noteOffTick && event.value < 64)
        : undefined;
      const pedalHoldSeconds = pedalState >= 64
        ? nextPedalOff
          ? Math.min(12, ticksToSeconds(nextPedalOff.startTick - noteOffTick, ppq, beatsPerMinute))
          : this.#naturalSustainHold(note.pitch)
        : 0;
      const tail = this.#scheduleVoice(
        context,
        note.pitch,
        note.velocity,
        sequenceStart + start,
        duration,
        pedalHoldSeconds,
      );
      sequenceDuration = Math.max(sequenceDuration, start + duration + tail);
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
      const compressor = context.createDynamicsCompressor();
      master.gain.value = 0.68;
      compressor.threshold.value = -12;
      compressor.knee.value = 14;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.18;
      master.connect(compressor);
      compressor.connect(context.destination);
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
    pedalHoldSeconds: number,
  ): number {
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const velocityGain = Math.max(0.0001, Math.min(1, velocity / 127) * 0.2);
    const attackEnd = startTime + 0.006;
    const noteOffTime = startTime + durationSeconds;
    const releaseDuration = pedalHoldSeconds > 0 ? 0.2 : 0.09;
    const releaseStart = pedalHoldSeconds > 0
      ? noteOffTime + pedalHoldSeconds
      : startTime + Math.max(0.06, durationSeconds * 0.72);
    const endTime = pedalHoldSeconds > 0 ? releaseStart + releaseDuration : noteOffTime + releaseDuration;
    const partials = [
      { ratio: 1, level: 1, decay: pedalHoldSeconds > 0 ? 0.26 : 0.34 },
      { ratio: 2.003, level: 0.16, decay: pedalHoldSeconds > 0 ? 0.075 : 0.12 },
      { ratio: 3.009, level: 0.045, decay: pedalHoldSeconds > 0 ? 0.028 : 0.05 },
      { ratio: 4.018, level: 0.018, decay: 0.012 },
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
    oscillators[0]?.addEventListener("ended", () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      for (const gain of gains) gain.disconnect();
      this.#voices.delete(voice);
    });
    return pedalHoldSeconds + releaseDuration;
  }

  #naturalSustainHold(pitch: number): number {
    return Math.max(1.15, Math.min(2.7, 2.45 - (pitch - 48) * 0.018));
  }
}
