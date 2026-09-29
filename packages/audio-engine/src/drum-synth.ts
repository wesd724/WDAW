import { ticksToSeconds } from "./time";
import type { DrumSound, PlayableDrumHit } from "./drum-types";
import type { WebAudioMasterBus } from "./master-bus";

interface ChokableHat {
  readonly gain: GainNode;
}

export class WebAudioDrumSynth {
  #context: AudioContext | undefined;
  #output: GainNode | undefined;
  #outputGain = 1;
  #disposed = false;
  readonly #sources = new Set<AudioScheduledSourceNode>();
  readonly #openHats = new Set<ChokableHat>();

  constructor(
    readonly masterBus?: WebAudioMasterBus,
    readonly channelId = "procedural-drums",
  ) {}

  setReverbSend(amount: number): void {
    this.masterBus?.setChannelSend(this.channelId, amount);
  }

  setOutputGain(amount: number): void {
    const safeAmount = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
    this.#outputGain = safeAmount;
    if (this.masterBus) {
      this.masterBus.setChannelGain(this.channelId, safeAmount);
    } else if (this.#output && this.#context) {
      this.#output.gain.setTargetAtTime(0.72 * safeAmount, this.#context.currentTime, 0.012);
    }
  }

  async trigger(sound: DrumSound, velocity = 110): Promise<void> {
    const context = await this.#readyContext();
    const strength = Math.max(0.05, Math.min(1, velocity / 127));
    this.#triggerAt(context, sound, context.currentTime, strength);
  }

  async play(
    hits: readonly PlayableDrumHit[],
    ppq: number,
    beatsPerMinute: number,
    requestedStartTime?: number,
  ): Promise<number> {
    const context = await this.#readyContext();
    this.stop();
    const sequenceStart = requestedStartTime === undefined
      ? context.currentTime + 0.04
      : Math.max(context.currentTime, requestedStartTime);
    let sequenceDuration = 0;

    for (const hit of [...hits].sort((left, right) => left.startTick - right.startTick)) {
      const start = ticksToSeconds(hit.startTick, ppq, beatsPerMinute);
      const strength = Math.max(0.05, Math.min(1, hit.velocity / 127));
      const tail = this.#triggerAt(context, hit.sound, sequenceStart + start, strength);
      sequenceDuration = Math.max(sequenceDuration, start + tail);
    }

    return sequenceDuration;
  }

  stop(): void {
    for (const source of this.#sources) {
      try {
        source.stop();
      } catch {
        // 이미 종료된 소스는 무시합니다.
      }
    }
    this.#sources.clear();
    this.#openHats.clear();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.stop();
    this.#output?.disconnect();
    this.#output = undefined;
    this.masterBus?.releaseChannel(this.channelId);
    const context = this.#context;
    this.#context = undefined;
    if (!this.masterBus && context && context.state !== "closed") void context.close();
  }

  #triggerAt(context: AudioContext, sound: DrumSound, startTime: number, strength: number): number {
    switch (sound) {
      case "acoustic-bass-drum": this.#kick(context, startTime, strength, 125, 42, 0.56); return 0.56;
      case "kick": this.#kick(context, startTime, strength, 155, 47, 0.5); return 0.5;
      case "side-stick": this.#stick(context, startTime, strength, 920, 0.09); return 0.09;
      case "snare": this.#snare(context, startTime, strength, false); return 0.28;
      case "clap": this.#clap(context, startTime, strength); return 0.38;
      case "electric-snare": this.#snare(context, startTime, strength, true); return 0.32;
      case "low-floor-tom": this.#tom(context, startTime, strength, 120, 68, 0.56); return 0.56;
      case "closed-hat": this.#hat(context, startTime, strength, 0.09, 9_700, true); return 0.09;
      case "high-floor-tom": this.#tom(context, startTime, strength, 145, 82, 0.52); return 0.52;
      case "pedal-hat": this.#hat(context, startTime, strength, 0.16, 8_700, true); return 0.16;
      case "low-tom": this.#tom(context, startTime, strength, 175, 95, 0.47); return 0.47;
      case "open-hat": this.#hat(context, startTime, strength, 0.72, 9_200, false); return 0.72;
      case "low-mid-tom": this.#tom(context, startTime, strength, 205, 115, 0.43); return 0.43;
      case "high-mid-tom": this.#tom(context, startTime, strength, 245, 140, 0.39); return 0.39;
      case "crash-1": this.#metal(context, startTime, strength, [2_870, 4_210, 5_630, 7_480, 9_310, 11_740, 13_960], 1.5, 2_500, 0.2); return 1.5;
      case "high-tom": this.#tom(context, startTime, strength, 295, 175, 0.35); return 0.35;
      case "ride-1": this.#metal(context, startTime, strength, [2_450, 3_690, 5_220, 7_110, 9_470, 12_300], 1.85, 2_200, 0.12); return 1.85;
      case "china-cymbal": this.#metal(context, startTime, strength, [1_850, 2_860, 4_210, 6_370, 8_700, 11_200], 1.4, 1_500, 0.22); return 1.4;
      case "ride-bell": this.#bell(context, startTime, strength, [920, 1_471, 2_231], 0.95, 0.3); return 0.95;
      case "tambourine": this.#tambourine(context, startTime, strength); return 0.48;
      case "splash-cymbal": this.#metal(context, startTime, strength, [3_900, 5_600, 7_600, 10_100, 13_200], 0.72, 3_300, 0.18); return 0.72;
      case "cowbell": this.#cowbell(context, startTime, strength); return 0.48;
      case "crash-2": this.#metal(context, startTime, strength, [2_630, 3_890, 5_370, 7_260, 9_720, 12_580, 14_610], 1.72, 2_300, 0.21); return 1.72;
      case "vibraslap": this.#vibraslap(context, startTime, strength); return 0.72;
      case "ride-2": this.#metal(context, startTime, strength, [2_720, 4_030, 5_680, 7_730, 10_250, 13_100], 1.95, 2_400, 0.12); return 1.95;
      case "high-bongo": this.#skinDrum(context, startTime, strength, 330, 0.25, 0.72); return 0.25;
      case "low-bongo": this.#skinDrum(context, startTime, strength, 250, 0.32, 0.75); return 0.32;
      case "mute-high-conga": this.#skinDrum(context, startTime, strength, 305, 0.23, 0.86); return 0.23;
      case "open-high-conga": this.#skinDrum(context, startTime, strength, 270, 0.5, 0.78); return 0.5;
      case "low-conga": this.#skinDrum(context, startTime, strength, 195, 0.58, 0.76); return 0.58;
      case "high-timbale": this.#skinDrum(context, startTime, strength, 430, 0.31, 0.82); return 0.31;
      case "low-timbale": this.#skinDrum(context, startTime, strength, 325, 0.39, 0.8); return 0.39;
      case "high-agogo": this.#bell(context, startTime, strength, [880, 1_771], 0.58, 0.28); return 0.58;
      case "low-agogo": this.#bell(context, startTime, strength, [660, 1_327], 0.68, 0.3); return 0.68;
      case "cabasa": this.#shaker(context, startTime, strength, 0.38, 7_200, 10); return 0.38;
      case "maracas": this.#shaker(context, startTime, strength, 0.2, 8_700, 3); return 0.2;
      case "short-whistle": this.#whistle(context, startTime, strength, 1_900, 0.15); return 0.15;
      case "long-whistle": this.#whistle(context, startTime, strength, 1_650, 0.72); return 0.72;
      case "short-guiro": this.#guiro(context, startTime, strength, 0.31, 6); return 0.31;
      case "long-guiro": this.#guiro(context, startTime, strength, 0.78, 14); return 0.78;
      case "claves": this.#stick(context, startTime, strength, 1_260, 0.13); return 0.13;
      case "high-wood-block": this.#stick(context, startTime, strength, 930, 0.22); return 0.22;
      case "low-wood-block": this.#stick(context, startTime, strength, 620, 0.29); return 0.29;
      case "mute-cuica": this.#cuica(context, startTime, strength, 430, 760, 0.25); return 0.25;
      case "open-cuica": this.#cuica(context, startTime, strength, 330, 680, 0.64); return 0.64;
      case "mute-triangle": this.#bell(context, startTime, strength, [3_100, 6_170], 0.24, 0.17); return 0.24;
      case "open-triangle": this.#bell(context, startTime, strength, [2_850, 5_690], 1.45, 0.16); return 1.45;
    }
    const unsupportedSound: never = sound;
    throw new RangeError(`지원하지 않는 드럼 음색입니다: ${String(unsupportedSound)}`);
  }

  async #readyContext(): Promise<AudioContext> {
    if (this.#disposed) throw new Error("종료된 드럼 악기는 재생할 수 없습니다.");
    const channel = this.masterBus ? await this.masterBus.readyChannel(this.channelId) : undefined;
    if (this.#disposed) {
      this.masterBus?.releaseChannel(this.channelId);
      throw new Error("종료된 드럼 악기는 재생할 수 없습니다.");
    }
    const context = channel?.context ?? this.#context ?? new AudioContext({ latencyHint: "interactive" });
    this.#context = context;
    if (!this.#output) {
      const output = context.createGain();
      output.gain.value = 0.72 * (this.masterBus ? 1 : this.#outputGain);
      if (channel) {
        output.connect(channel.destination);
      } else {
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -10;
        compressor.knee.value = 12;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.002;
        compressor.release.value = 0.12;
        output.connect(compressor);
        compressor.connect(context.destination);
      }
      this.#output = output;
    }
    if (context.state === "suspended") await context.resume();
    if (this.#disposed) throw new Error("종료된 드럼 악기는 재생할 수 없습니다.");
    return context;
  }

  #kick(
    context: AudioContext,
    startTime: number,
    strength: number,
    startFrequency: number,
    endFrequency: number,
    duration: number,
  ): void {
    const bodyGain = context.createGain();
    bodyGain.gain.setValueAtTime(0.0001, startTime);
    bodyGain.gain.linearRampToValueAtTime(Math.max(0.0001, 0.78 * strength), startTime + 0.0018);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.96);
    bodyGain.connect(this.#destination(context));
    const oscillators = [1, 2.01].map((ratio, index) => {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(startFrequency * ratio, startTime);
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency * ratio, startTime + duration * 0.24);
      partialGain.gain.value = index === 0 ? 1 : 0.16;
      oscillator.connect(partialGain);
      partialGain.connect(bodyGain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, partialGain };
    });
    const click = context.createBufferSource();
    const clickFilter = context.createBiquadFilter();
    const clickGain = context.createGain();
    click.buffer = this.#noiseBuffer(context, 0.075);
    clickFilter.type = "highpass";
    clickFilter.frequency.value = 2_200;
    clickGain.gain.setValueAtTime(Math.max(0.0001, 0.14 * strength), startTime);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.075);
    click.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(this.#destination(context));
    this.#track(click);
    click.start(startTime);
    oscillators[0]?.oscillator.addEventListener("ended", () => {
      for (const partial of oscillators) {
        partial.oscillator.disconnect();
        partial.partialGain.disconnect();
      }
      bodyGain.disconnect();
    });
    click.addEventListener("ended", () => {
      click.disconnect();
      clickFilter.disconnect();
      clickGain.disconnect();
    });
  }

  #snare(context: AudioContext, startTime: number, strength: number, electronic: boolean): void {
    const duration = electronic ? 0.32 : 0.28;
    const noise = context.createBufferSource();
    const noiseFilter = context.createBiquadFilter();
    const noiseGain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, duration);
    noiseFilter.type = electronic ? "bandpass" : "highpass";
    noiseFilter.frequency.value = electronic ? 2_100 : 1_300;
    noiseFilter.Q.value = electronic ? 1.4 : 0.7;
    noiseGain.gain.setValueAtTime(Math.max(0.0001, (electronic ? 0.68 : 0.55) * strength), startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.86);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(this.#destination(context));

    const bodyGain = context.createGain();
    bodyGain.gain.setValueAtTime(Math.max(0.0001, (electronic ? 0.2 : 0.27) * strength), startTime);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);
    bodyGain.connect(this.#destination(context));
    const bodyFrequencies = electronic ? [245, 490] : [212, 326];
    const bodies = bodyFrequencies.map((frequency, index) => {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      oscillator.type = electronic && index === 0 ? "square" : "sine";
      oscillator.frequency.setValueAtTime(frequency, startTime);
      if (index === 0) oscillator.frequency.exponentialRampToValueAtTime(electronic ? 175 : 178, startTime + 0.15);
      partialGain.gain.value = index === 0 ? 0.72 : 0.28;
      oscillator.connect(partialGain);
      partialGain.connect(bodyGain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + 0.25);
      return { oscillator, partialGain };
    });

    this.#track(noise);
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); noiseFilter.disconnect(); noiseGain.disconnect(); };
    bodies[0]?.oscillator.addEventListener("ended", () => {
      for (const body of bodies) {
        body.oscillator.disconnect();
        body.partialGain.disconnect();
      }
      bodyGain.disconnect();
    });
  }

  #hat(
    context: AudioContext,
    startTime: number,
    strength: number,
    duration: number,
    centerFrequency: number,
    chokeOpenHat: boolean,
  ): void {
    if (chokeOpenHat) this.#chokeOpenHats(startTime);
    const noise = context.createBufferSource();
    const highpass = context.createBiquadFilter();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, duration);
    highpass.type = "highpass";
    highpass.frequency.value = 6_500;
    bandpass.type = "bandpass";
    bandpass.frequency.value = centerFrequency;
    bandpass.Q.value = 0.75;
    gain.gain.setValueAtTime(Math.max(0.0001, 0.34 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.92);
    noise.connect(highpass);
    highpass.connect(bandpass);
    const metalFrequencies = [5_420, 7_310, 8_870, 10_640, 12_830, 14_920]
      .filter((frequency) => frequency < context.sampleRate * 0.45);
    const metalOscillators = metalFrequencies.map((frequency) => {
      const oscillator = context.createOscillator();
      const metalGain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      metalGain.gain.value = 0.58 / Math.max(1, metalFrequencies.length);
      oscillator.connect(metalGain);
      metalGain.connect(bandpass);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, metalGain };
    });
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    const hat: ChokableHat = { gain };
    if (!chokeOpenHat) this.#openHats.add(hat);
    this.#track(noise);
    noise.start(startTime);
    noise.onended = () => {
      this.#openHats.delete(hat);
      noise.disconnect();
      highpass.disconnect();
      bandpass.disconnect();
      gain.disconnect();
      for (const metal of metalOscillators) {
        metal.oscillator.disconnect();
        metal.metalGain.disconnect();
      }
    };
  }

  #chokeOpenHats(chokeTime: number): void {
    for (const hat of this.#openHats) {
      hat.gain.gain.cancelAndHoldAtTime(chokeTime);
      hat.gain.gain.exponentialRampToValueAtTime(0.0001, chokeTime + 0.018);
    }
    this.#openHats.clear();
  }

  #tom(
    context: AudioContext,
    startTime: number,
    strength: number,
    startFrequency: number,
    endFrequency: number,
    duration: number,
  ): void {
    const gain = context.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, 0.72 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.96);
    gain.connect(this.#destination(context));
    const oscillators = [1, 1.51].map((ratio, index) => {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(startFrequency * ratio, startTime);
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency * ratio, startTime + duration * 0.7);
      partialGain.gain.value = index === 0 ? 0.88 : 0.12;
      oscillator.connect(partialGain);
      partialGain.connect(gain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, partialGain };
    });
    this.#noiseBurst(context, startTime, strength * 0.18, Math.min(0.07, duration), 2_400);
    oscillators[0]?.oscillator.addEventListener("ended", () => {
      for (const partial of oscillators) {
        partial.oscillator.disconnect();
        partial.partialGain.disconnect();
      }
      gain.disconnect();
    });
  }

  #clap(context: AudioContext, startTime: number, strength: number): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, 0.38);
    bandpass.type = "bandpass";
    bandpass.frequency.value = 1_650;
    bandpass.Q.value = 0.65;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (const offset of [0, 0.027, 0.054]) {
      gain.gain.setValueAtTime(Math.max(0.0001, 0.48 * strength), startTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + offset + 0.014);
    }
    gain.gain.setValueAtTime(Math.max(0.0001, 0.3 * strength), startTime + 0.072);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.32);
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #metal(
    context: AudioContext,
    startTime: number,
    strength: number,
    frequencies: readonly number[],
    duration: number,
    highpassFrequency: number,
    level: number,
  ): void {
    const highpass = context.createBiquadFilter();
    const gain = context.createGain();
    highpass.type = "highpass";
    highpass.frequency.value = highpassFrequency;
    gain.gain.setValueAtTime(Math.max(0.0001, level * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.96);
    highpass.connect(gain);
    gain.connect(this.#destination(context));
    const oscillators = frequencies
      .filter((frequency) => frequency < context.sampleRate * 0.45)
      .map((frequency, index) => {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index * 7 - 16;
      partialGain.gain.value = 0.58 / Math.sqrt(index + 1);
      oscillator.connect(partialGain);
      partialGain.connect(highpass);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, partialGain };
    });
    const wash = context.createBufferSource();
    const washGain = context.createGain();
    wash.buffer = this.#noiseBuffer(context, duration);
    washGain.gain.value = 0.35;
    wash.connect(washGain);
    washGain.connect(highpass);
    this.#track(wash);
    wash.start(startTime);
    (oscillators[0]?.oscillator ?? wash).addEventListener("ended", () => {
      for (const partial of oscillators) {
        partial.oscillator.disconnect();
        partial.partialGain.disconnect();
      }
      wash.disconnect();
      washGain.disconnect();
      highpass.disconnect();
      gain.disconnect();
    });
  }

  #skinDrum(
    context: AudioContext,
    startTime: number,
    strength: number,
    frequency: number,
    duration: number,
    endRatio: number,
  ): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency * 1.08, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * endRatio, startTime + duration * 0.75);
    gain.gain.setValueAtTime(Math.max(0.0001, 0.58 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.95);
    oscillator.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(oscillator);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    this.#noiseBurst(context, startTime, strength * 0.22, Math.min(0.05, duration), 2_400);
  }

  #stick(context: AudioContext, startTime: number, strength: number, frequency: number, duration: number): void {
    const gain = context.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, 0.3 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.9);
    gain.connect(this.#destination(context));
    const oscillators = [frequency, frequency * 1.61].map((value, index) => {
      const oscillator = context.createOscillator();
      oscillator.type = index === 0 ? "triangle" : "sine";
      oscillator.frequency.value = value;
      oscillator.connect(gain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return oscillator;
    });
    oscillators[0]?.addEventListener("ended", () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      gain.disconnect();
    });
  }

  #bell(
    context: AudioContext,
    startTime: number,
    strength: number,
    frequencies: readonly number[],
    duration: number,
    level: number,
  ): void {
    const gain = context.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, level * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.97);
    gain.connect(this.#destination(context));
    const oscillators = frequencies.map((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.type = index === 0 ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      oscillator.connect(gain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return oscillator;
    });
    oscillators[0]?.addEventListener("ended", () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      gain.disconnect();
    });
  }

  #cowbell(context: AudioContext, startTime: number, strength: number): void {
    const gain = context.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, 0.24 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.46);
    gain.connect(this.#destination(context));
    const oscillators = [540, 800].map((frequency) => {
      const oscillator = context.createOscillator();
      oscillator.type = "square";
      oscillator.frequency.value = frequency;
      oscillator.connect(gain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + 0.48);
      return oscillator;
    });
    oscillators[0]?.addEventListener("ended", () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      gain.disconnect();
    });
  }

  #tambourine(context: AudioContext, startTime: number, strength: number): void {
    this.#shaker(context, startTime, strength, 0.42, 7_800, 6);
    this.#metal(context, startTime, strength * 0.7, [6_200, 7_800, 9_800, 12_200, 14_600], 0.48, 5_500, 0.1);
  }

  #shaker(
    context: AudioContext,
    startTime: number,
    strength: number,
    duration: number,
    centerFrequency: number,
    pulses: number,
  ): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, duration);
    bandpass.type = "bandpass";
    bandpass.frequency.value = centerFrequency;
    bandpass.Q.value = 0.8;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (let index = 0; index < pulses; index += 1) {
      const pulseStart = startTime + (index / pulses) * duration;
      gain.gain.setValueAtTime(Math.max(0.0001, 0.28 * strength * (1 - index / (pulses * 1.3))), pulseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, pulseStart + duration / pulses * 0.65);
    }
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #whistle(context: AudioContext, startTime: number, strength: number, frequency: number, duration: number): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency * 0.98, startTime);
    oscillator.frequency.linearRampToValueAtTime(frequency * 1.02, startTime + duration * 0.65);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, 0.22 * strength), startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    oscillator.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(oscillator);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  #guiro(context: AudioContext, startTime: number, strength: number, duration: number, pulses: number): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, duration);
    bandpass.type = "bandpass";
    bandpass.frequency.value = 2_900;
    bandpass.Q.value = 5;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (let index = 0; index < pulses; index += 1) {
      const pulseStart = startTime + index * duration / pulses;
      gain.gain.setValueAtTime(Math.max(0.0001, 0.24 * strength), pulseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, pulseStart + duration / pulses * 0.5);
    }
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #cuica(
    context: AudioContext,
    startTime: number,
    strength: number,
    startFrequency: number,
    endFrequency: number,
    duration: number,
  ): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(startFrequency, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, startTime + duration * 0.72);
    gain.gain.setValueAtTime(Math.max(0.0001, 0.32 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    oscillator.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(oscillator);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  #vibraslap(context: AudioContext, startTime: number, strength: number): void {
    for (let index = 0; index < 6; index += 1) {
      this.#stick(context, startTime + index * 0.085, strength * (1 - index * 0.1), 510 + index * 31, 0.12);
    }
    this.#noiseBurst(context, startTime, strength * 0.35, 0.68, 1_800);
  }

  #noiseBurst(
    context: AudioContext,
    startTime: number,
    strength: number,
    duration: number,
    frequency: number,
  ): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, duration);
    bandpass.type = "bandpass";
    bandpass.frequency.value = frequency;
    bandpass.Q.value = 1.2;
    gain.gain.setValueAtTime(Math.max(0.0001, 0.25 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.95);
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #noiseBuffer(context: AudioContext, durationSeconds: number): AudioBuffer {
    const frameCount = Math.ceil(context.sampleRate * durationSeconds);
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const channel = buffer.getChannelData(0);
    let previous = 0;
    for (let index = 0; index < frameCount; index += 1) {
      const white = Math.random() * 2 - 1;
      previous = previous * 0.18 + white * 0.82;
      channel[index] = previous;
    }
    return buffer;
  }

  #destination(context: AudioContext): AudioNode {
    return this.#output ?? context.destination;
  }

  #track(source: AudioScheduledSourceNode): void {
    this.#sources.add(source);
    source.addEventListener("ended", () => this.#sources.delete(source), { once: true });
  }
}
