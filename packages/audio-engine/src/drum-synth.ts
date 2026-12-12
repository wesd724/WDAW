import { CYMBAL_BANDS, CYMBAL_PROFILES, type CymbalProfile } from "./cymbal-profiles";
import { ticksToSeconds } from "./time";
import type { DrumSound, PlayableDrumHit } from "./drum-types";
import type { WebAudioMasterBus } from "./master-bus";

const drumNoiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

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
      case "acoustic-bass-drum": this.#membrane(context, startTime, strength, 54, 0.39, 0.22, 0.56, 0.17, 1_600); return 0.39;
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
      case "crash-1":
      case "crash-2":
      case "ride-1":
      case "ride-2":
      case "ride-bell":
      case "china-cymbal":
      case "splash-cymbal": return this.#cymbal(context, startTime, strength, CYMBAL_PROFILES[sound]);
      case "high-tom": this.#tom(context, startTime, strength, 295, 175, 0.35); return 0.35;
      case "tambourine": this.#tambourine(context, startTime, strength); return 0.48;
      case "cowbell": this.#cowbell(context, startTime, strength); return 0.48;
      case "vibraslap": this.#vibraslap(context, startTime, strength); return 0.72;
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
      oscillator.frequency.setTargetAtTime(endFrequency * ratio, startTime, 0.016 + strength * 0.008);
      partialGain.gain.setValueAtTime(index === 0 ? 1 : 0.09 + 0.11 * strength, startTime);
      if (index > 0) partialGain.gain.setTargetAtTime(0.004, startTime, 0.035);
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
    this.#prepareNoise(context, click);
    clickFilter.type = "highpass";
    clickFilter.frequency.value = 1_500 + 1_350 * strength;
    clickGain.gain.setValueAtTime(Math.max(0.0001, 0.14 * strength), startTime);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.075);
    click.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(this.#destination(context));
    this.#track(click);
    this.#startNoise(click, startTime, 0.075);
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
    this.#prepareNoise(context, noise);
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = electronic ? 2_100 : 1_650 + 1_500 * strength;
    noiseFilter.Q.value = electronic ? 1.4 : 0.7;
    noiseGain.gain.setValueAtTime(0.0001, startTime);
    noiseGain.gain.linearRampToValueAtTime((electronic ? 0.68 : 0.64) * strength, startTime + (electronic ? 0.001 : 0.006));
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.86);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(this.#destination(context));

    const bodyGain = context.createGain();
    bodyGain.gain.setValueAtTime(Math.max(0.0001, (electronic ? 0.2 : 0.27) * strength), startTime);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);
    bodyGain.connect(this.#destination(context));
    const bodyFrequencies = electronic ? [245, 490] : [184, 292, 385, 494];
    const bodies = bodyFrequencies.map((frequency, index) => {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      oscillator.type = electronic && index === 0 ? "square" : "sine";
      oscillator.frequency.setValueAtTime(frequency, startTime);
      if (electronic && index === 0) oscillator.frequency.exponentialRampToValueAtTime(175, startTime + 0.15);
      partialGain.gain.setValueAtTime((electronic ? [0.72, 0.28] : [0.74, 0.32, 0.19, 0.09])[index]!, startTime);
      if (!electronic) partialGain.gain.setTargetAtTime(0.0001, startTime, 0.105 / (1 + index * 0.65));
      oscillator.connect(partialGain);
      partialGain.connect(bodyGain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + 0.25);
      return { oscillator, partialGain };
    });

    this.#track(noise);
    this.#startNoise(noise, startTime, duration);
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
    this.#prepareNoise(context, noise);
    highpass.type = "highpass";
    highpass.frequency.value = 4_600 + 1_500 * strength;
    bandpass.type = "bandpass";
    bandpass.frequency.value = Math.min(context.sampleRate * 0.45, centerFrequency * (0.87 + 0.13 * strength));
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
      metalGain.gain.setValueAtTime(0.35 / Math.max(1, metalFrequencies.length), startTime);
      metalGain.gain.setTargetAtTime(0.001, startTime, duration * 0.22);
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
    this.#startNoise(noise, startTime, duration);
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
    this.#membrane(context, startTime, strength, endFrequency, duration,
      (startFrequency / endFrequency - 1) * 0.19, 0.59, 0.22, 2_300);
  }

  #membrane(
    context: AudioContext,
    startTime: number,
    strength: number,
    frequency: number,
    duration: number,
    bend: number,
    bodyLevel: number,
    strikeLevel: number,
    strikeFrequency: number,
  ): void {
    const modes = [
      { ratio: 1, level: 0.77, decay: 0.96 },
      { ratio: 1.59, level: 0.32, decay: 0.71 },
      { ratio: 2.14, level: 0.19, decay: 0.49 },
      { ratio: 2.30, level: 0.12, decay: 0.32 },
    ];
    for (const [index, mode] of modes.entries()) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const resonance = frequency * mode.ratio;
      oscillator.frequency.setValueAtTime(resonance * (1 + bend * strength / (1 + 0.25 * index)), startTime);
      oscillator.frequency.exponentialRampToValueAtTime(resonance, startTime + duration * 0.15);
      const peak = bodyLevel * strength * mode.level * (index === 0 ? 1 : 0.45 + 0.55 * strength);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peak, startTime + 0.0017);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * mode.decay);
      oscillator.connect(gain);
      gain.connect(this.#destination(context));
      this.#track(oscillator);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(startTime);
      oscillator.stop(startTime + duration * mode.decay);
    }
    this.#noiseBurst(context, startTime, strength * strikeLevel, 0.034, strikeFrequency * (0.78 + 0.22 * strength));
  }

  #clap(context: AudioContext, startTime: number, strength: number): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    this.#prepareNoise(context, noise);
    bandpass.type = "bandpass";
    bandpass.frequency.value = 1_650;
    bandpass.Q.value = 0.65;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (const [offset, level] of [[0, 0.54], [0.013, 0.43], [0.032, 0.36]] as const) {
      gain.gain.setValueAtTime(level * strength, startTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + offset + 0.009);
    }
    gain.gain.setValueAtTime(Math.max(0.0001, 0.23 * strength), startTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.32);
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    this.#startNoise(noise, startTime, 0.38);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #cymbal(context: AudioContext, startTime: number, strength: number, profile: CymbalProfile): number {
    const noise = context.createBufferSource();
    const output = context.createGain();
    const stop = startTime + profile.duration;
    const fadeStart = stop - Math.min(0.3, profile.duration * 0.16);
    const nodes: AudioNode[] = [output];
    this.#prepareNoise(context, noise);
    output.gain.setValueAtTime(profile.level * strength ** 1.15, startTime);
    output.gain.setValueAtTime(profile.level * strength ** 1.15, fadeStart);
    output.gain.linearRampToValueAtTime(0, stop);
    output.connect(this.#destination(context));
    for (const [index, [low, high]] of CYMBAL_BANDS.entries()) {
      const upper = Math.min(high, context.sampleRate * 0.45);
      if (upper <= low) continue;
      const center = Math.sqrt(low * upper);
      const filter = context.createBiquadFilter();
      const slope = context.createBiquadFilter();
      const gain = context.createGain();
      const tau = profile.decaySeconds[index]! * (0.78 + 0.22 * strength);
      const brightness = (0.45 + 0.55 * strength) ** (index / 2);
      const initial = 10 ** (profile.levelsDb[index]! / 20) * brightness * Math.exp(0.08 / tau)
        * Math.sqrt(2_000 / (upper - low));
      for (const section of [filter, slope]) {
        section.type = "bandpass";
        section.frequency.value = center;
        section.Q.value = center / (upper - low) * 1.15;
      }
      gain.gain.setValueAtTime(initial * 0.2, startTime);
      gain.gain.linearRampToValueAtTime(initial, startTime + 0.012 + (5 - index) * 0.002);
      gain.gain.setTargetAtTime(0, startTime + 0.026, tau);
      noise.connect(filter);
      filter.connect(slope);
      slope.connect(gain);
      gain.connect(output);
      nodes.push(filter, slope, gain);
    }
    for (const [index, frequency] of profile.modes.entries()) {
      if (frequency >= context.sampleRate * 0.45) continue;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const band = CYMBAL_BANDS.findIndex(([, high]) => frequency < high);
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(profile.modeLevel / Math.sqrt(index + 1), startTime);
      gain.gain.setTargetAtTime(0, startTime, profile.decaySeconds[Math.max(0, band)]!);
      oscillator.connect(gain);
      gain.connect(output);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(stop);
      nodes.push(oscillator, gain);
    }
    this.#track(noise);
    this.#startNoise(noise, startTime, profile.duration);
    noise.addEventListener("ended", () => {
      noise.disconnect();
      nodes.forEach((node) => node.disconnect());
    }, { once: true });
    return profile.duration;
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
      partialGain.gain.setValueAtTime(0.39 / Math.sqrt(index + 1), startTime);
      partialGain.gain.setTargetAtTime(0.0001, startTime, duration * (0.34 - 0.026 * index));
      oscillator.connect(partialGain);
      partialGain.connect(highpass);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, partialGain };
    });
    const wash = context.createBufferSource();
    const washGain = context.createGain();
    this.#prepareNoise(context, wash);
    washGain.gain.setValueAtTime(0.11, startTime);
    washGain.gain.linearRampToValueAtTime(0.66, startTime + Math.min(0.025, duration * 0.04));
    wash.connect(washGain);
    washGain.connect(highpass);
    this.#track(wash);
    this.#startNoise(wash, startTime, duration);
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
    this.#membrane(context, startTime, strength, frequency * endRatio, duration,
      (1.08 / endRatio - 1) * 0.38, 0.52, 0.33, 2_400 + frequency);
  }

  #stick(context: AudioContext, startTime: number, strength: number, frequency: number, duration: number): void {
    const gain = context.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, 0.3 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.9);
    gain.connect(this.#destination(context));
    const oscillators = [frequency, frequency * 2.12, frequency * 3.48].map((value, index) => {
      const oscillator = context.createOscillator();
      oscillator.frequency.value = value;
      const mode = context.createGain();
      mode.gain.setValueAtTime([0.77, 0.25, 0.1][index]!, startTime);
      mode.gain.setTargetAtTime(0.0001, startTime, duration / (3 + index * 3));
      oscillator.connect(mode);
      mode.connect(gain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, mode };
    });
    this.#noiseBurst(context, startTime, strength * 0.15, 0.017, 2_350 + frequency * 0.65);
    oscillators[0]?.oscillator.addEventListener("ended", () => {
      for (const { oscillator, mode } of oscillators) { oscillator.disconnect(); mode.disconnect(); }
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
    const oscillators = frequencies.filter((frequency) => frequency < context.sampleRate * 0.45).map((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.frequency.value = frequency;
      const mode = context.createGain();
      mode.gain.setValueAtTime(1 / (1 + index * (2 - strength)), startTime);
      mode.gain.setTargetAtTime(0.0001, startTime, duration / (3 + index * 2.4));
      oscillator.connect(mode);
      mode.connect(gain);
      this.#track(oscillator);
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
      return { oscillator, mode };
    });
    if (oscillators.length === 0) gain.disconnect();
    this.#noiseBurst(context, startTime, strength * 0.13, 0.02, frequencies[0]! * 1.6);
    oscillators[0]?.oscillator.addEventListener("ended", () => {
      for (const { oscillator, mode } of oscillators) { oscillator.disconnect(); mode.disconnect(); }
      gain.disconnect();
    });
  }

  #cowbell(context: AudioContext, startTime: number, strength: number): void {
    this.#bell(context, startTime, strength, [548, 814, 1_341, 1_957, 2_681], 0.48, 0.27);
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
    this.#prepareNoise(context, noise);
    bandpass.type = "bandpass";
    bandpass.frequency.value = Math.min(context.sampleRate * 0.45, centerFrequency * (0.77 + strength * 0.23));
    bandpass.Q.value = 0.8;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (let index = 0; index < pulses; index += 1) {
      const pulseStart = startTime + ((index + 0.16 * Math.sin(index * 2.35)) / pulses) * duration;
      gain.gain.setValueAtTime(Math.max(0.0001, 0.28 * strength * (1 - index / (pulses * 1.3))), pulseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, pulseStart + duration / pulses * 0.65);
    }
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    this.#startNoise(noise, startTime, duration);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #whistle(context: AudioContext, startTime: number, strength: number, frequency: number, duration: number): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency * 0.93, startTime);
    oscillator.frequency.setTargetAtTime(frequency * (0.99 + strength * 0.022), startTime, 0.011);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, 0.22 * strength), startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    oscillator.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(oscillator);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    this.#noiseBurst(context, startTime, strength * 0.16, Math.min(0.075, duration), frequency * 1.45);
  }

  #guiro(context: AudioContext, startTime: number, strength: number, duration: number, pulses: number): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    this.#prepareNoise(context, noise);
    bandpass.type = "bandpass";
    bandpass.frequency.value = 2_900;
    bandpass.Q.value = 2.5;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (let index = 0; index < pulses; index += 1) {
      const pulseStart = startTime + ((index + 0.18 * Math.sin(index * 1.8)) / pulses) * duration;
      gain.gain.setValueAtTime(0.24 * strength * (0.62 + 0.38 * Math.cos(index * 0.9) ** 2), pulseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, pulseStart + duration / pulses * 0.5);
    }
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    this.#startNoise(noise, startTime, duration);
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
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.34 * strength, startTime + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    gain.connect(this.#destination(context));
    for (const [index, level] of [0.75, 0.29, 0.11].entries()) {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      const harmonic = index + 1;
      oscillator.frequency.setValueAtTime(startFrequency * harmonic, startTime);
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency * harmonic, startTime + duration * 0.56);
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency * harmonic * 0.91, startTime + duration * 0.9);
      partialGain.gain.value = level;
      oscillator.connect(partialGain);
      partialGain.connect(gain);
      this.#track(oscillator);
      oscillator.onended = () => {
        oscillator.disconnect();
        partialGain.disconnect();
        if (index === 0) gain.disconnect();
      };
      oscillator.start(startTime);
      oscillator.stop(startTime + duration);
    }
    this.#noiseBurst(context, startTime, strength * 0.24, Math.min(0.09, duration), 1_400);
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
    this.#prepareNoise(context, noise);
    bandpass.type = "bandpass";
    bandpass.frequency.value = Math.min(context.sampleRate * 0.45, frequency);
    bandpass.Q.value = 1.2;
    gain.gain.setValueAtTime(Math.max(0.0001, 0.25 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.95);
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    this.#track(noise);
    this.#startNoise(noise, startTime, duration);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #prepareNoise(context: BaseAudioContext, source: AudioBufferSourceNode): void {
    const cached = drumNoiseBuffers.get(context);
    if (cached) {
      source.buffer = cached;
      return;
    }
    const frameCount = Math.ceil(context.sampleRate * 3);
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const channel = buffer.getChannelData(0);
    let previous = 0;
    let seed = 0x8c5d_7b13;
    for (let index = 0; index < frameCount; index += 1) {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      const white = seed / 0xffff_ffff * 2 - 1;
      previous = previous * 0.18 + white * 0.82;
      channel[index] = previous;
    }
    drumNoiseBuffers.set(context, buffer);
    source.buffer = buffer;
  }

  #startNoise(source: AudioBufferSourceNode, startTime: number, duration: number): void {
    const length = source.buffer!.duration;
    const availableOffset = length - duration;
    source.loop = availableOffset <= 0;
    const offset = (startTime * 0.173 + duration * 1.37) % (source.loop ? length : availableOffset);
    source.start(startTime, offset, duration);
  }

  #destination(context: AudioContext): AudioNode {
    return this.#output ?? context.destination;
  }

  #track(source: AudioScheduledSourceNode): void {
    this.#sources.add(source);
    source.addEventListener("ended", () => this.#sources.delete(source), { once: true });
  }
}
