export interface MasterReverbSettings {
  readonly enabled: boolean;
  readonly returnLevel: number;
  readonly decaySeconds: number;
  readonly preDelaySeconds: number;
  readonly dampingFrequency: number;
}

export interface MasterLimiterSettings {
  readonly enabled: boolean;
  readonly thresholdDb: number;
  readonly ceilingDb: number;
  readonly releaseSeconds: number;
}

export interface MasterBusSettings {
  readonly reverb: MasterReverbSettings;
  readonly limiter: MasterLimiterSettings;
}

export const DEFAULT_MASTER_BUS_SETTINGS: MasterBusSettings = {
  reverb: {
    enabled: true,
    returnLevel: 0.22,
    decaySeconds: 1.8,
    preDelaySeconds: 0.018,
    dampingFrequency: 6_500,
  },
  limiter: {
    enabled: true,
    thresholdDb: -6,
    ceilingDb: -0.3,
    releaseSeconds: 0.08,
  },
};

interface ChannelNodes {
  readonly input: GainNode;
  readonly send: GainNode;
}

export interface MasterBusChannel {
  readonly context: AudioContext;
  readonly destination: AudioNode;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Number.isFinite(value) ? value : minimum));
}

function decibelsToGain(decibels: number): number {
  return 10 ** (decibels / 20);
}

/** 모든 내장 악기의 dry 신호, 공용 리버브 return과 최종 출력 리미터를 소유합니다. */
export class WebAudioMasterBus {
  #context: AudioContext | undefined;
  #dryInput: GainNode | undefined;
  #reverbInput: GainNode | undefined;
  #preDelay: DelayNode | undefined;
  #convolver: ConvolverNode | undefined;
  #damping: BiquadFilterNode | undefined;
  #reverbReturn: GainNode | undefined;
  #limiter: DynamicsCompressorNode | undefined;
  #peakGuard: WaveShaperNode | undefined;
  #ceiling: GainNode | undefined;
  #settings: MasterBusSettings = DEFAULT_MASTER_BUS_SETTINGS;
  #impulseDecaySeconds = 0;
  readonly #channels = new Map<string, ChannelNodes>();
  readonly #channelGains = new Map<string, number>();
  readonly #channelSends = new Map<string, number>();

  setSettings(settings: MasterBusSettings): void {
    this.#settings = settings;
    if (this.#context) this.#applySettings(this.#context);
  }

  setChannelSend(channelId: string, amount: number): void {
    const safeAmount = clamp(amount, 0, 1);
    this.#channelSends.set(channelId, safeAmount);
    const channel = this.#channels.get(channelId);
    if (channel && this.#context) {
      channel.send.gain.setTargetAtTime(safeAmount, this.#context.currentTime, 0.012);
    }
  }

  setChannelGain(channelId: string, amount: number): void {
    const safeAmount = clamp(amount, 0, 1);
    this.#channelGains.set(channelId, safeAmount);
    const channel = this.#channels.get(channelId);
    if (channel && this.#context) {
      channel.input.gain.setTargetAtTime(safeAmount, this.#context.currentTime, 0.012);
    }
  }

  /** 모든 내장 악기가 공유할 절대 재생 시작 시각을 공용 오디오 시계에서 만듭니다. */
  async preparePlaybackStart(lookAheadSeconds = 0.06): Promise<number> {
    const context = await this.#readyContext();
    return context.currentTime + clamp(lookAheadSeconds, 0.01, 0.5);
  }

  /** UI 재생 커서가 오디오 예약과 같은 시계를 읽되 AudioContext 자체는 노출하지 않습니다. */
  playbackContextTime(): number | undefined {
    return this.#context?.currentTime;
  }

  async readyChannel(channelId: string): Promise<MasterBusChannel> {
    const context = await this.#readyContext();
    let channel = this.#channels.get(channelId);
    if (!channel) {
      const input = context.createGain();
      const send = context.createGain();
      input.connect(this.#dryInput ?? context.destination);
      input.connect(send);
      send.connect(this.#reverbInput ?? context.destination);
      input.gain.value = this.#channelGains.get(channelId) ?? 1;
      send.gain.value = this.#channelSends.get(channelId) ?? 0;
      channel = { input, send };
      this.#channels.set(channelId, channel);
    }
    return { context, destination: channel.input };
  }

  releaseChannel(channelId: string): void {
    const channel = this.#channels.get(channelId);
    channel?.input.disconnect();
    channel?.send.disconnect();
    this.#channels.delete(channelId);
    this.#channelGains.delete(channelId);
    this.#channelSends.delete(channelId);
  }

  dispose(): void {
    for (const channel of this.#channels.values()) {
      channel.input.disconnect();
      channel.send.disconnect();
    }
    this.#channels.clear();
    this.#channelGains.clear();
    this.#channelSends.clear();
    this.#dryInput?.disconnect();
    this.#reverbInput?.disconnect();
    this.#preDelay?.disconnect();
    this.#convolver?.disconnect();
    this.#damping?.disconnect();
    this.#reverbReturn?.disconnect();
    this.#limiter?.disconnect();
    this.#peakGuard?.disconnect();
    this.#ceiling?.disconnect();
    const context = this.#context;
    this.#context = undefined;
    if (context && context.state !== "closed") void context.close();
  }

  async #readyContext(): Promise<AudioContext> {
    const context = this.#context ?? new AudioContext({ latencyHint: "interactive" });
    if (!this.#context) {
      this.#context = context;
      this.#buildGraph(context);
    }
    if (context.state === "suspended") await context.resume();
    return context;
  }

  #buildGraph(context: AudioContext): void {
    const dryInput = context.createGain();
    const reverbInput = context.createGain();
    const preDelay = context.createDelay(0.2);
    const convolver = context.createConvolver();
    const damping = context.createBiquadFilter();
    const reverbReturn = context.createGain();
    const limiter = context.createDynamicsCompressor();
    const peakGuard = context.createWaveShaper();
    const ceiling = context.createGain();

    damping.type = "lowpass";
    dryInput.connect(limiter);
    reverbInput.connect(preDelay);
    preDelay.connect(convolver);
    convolver.connect(damping);
    damping.connect(reverbReturn);
    reverbReturn.connect(limiter);
    limiter.connect(peakGuard);
    peakGuard.connect(ceiling);
    ceiling.connect(context.destination);

    this.#dryInput = dryInput;
    this.#reverbInput = reverbInput;
    this.#preDelay = preDelay;
    this.#convolver = convolver;
    this.#damping = damping;
    this.#reverbReturn = reverbReturn;
    this.#limiter = limiter;
    this.#peakGuard = peakGuard;
    this.#ceiling = ceiling;
    this.#applySettings(context);
  }

  #applySettings(context: AudioContext): void {
    const { reverb, limiter } = this.#settings;
    const now = context.currentTime;
    this.#preDelay?.delayTime.setTargetAtTime(clamp(reverb.preDelaySeconds, 0, 0.2), now, 0.01);
    this.#damping?.frequency.setTargetAtTime(clamp(reverb.dampingFrequency, 500, 20_000), now, 0.02);
    this.#reverbReturn?.gain.setTargetAtTime(
      reverb.enabled ? clamp(reverb.returnLevel, 0, 1) : 0,
      now,
      0.02,
    );
    const decaySeconds = clamp(reverb.decaySeconds, 0.2, 8);
    if (this.#convolver && Math.abs(decaySeconds - this.#impulseDecaySeconds) > 0.001) {
      this.#convolver.buffer = this.#createImpulse(context, decaySeconds);
      this.#impulseDecaySeconds = decaySeconds;
    }

    if (this.#limiter) {
      this.#limiter.threshold.setTargetAtTime(limiter.enabled ? clamp(limiter.thresholdDb, -24, 0) : 0, now, 0.01);
      this.#limiter.knee.setTargetAtTime(0, now, 0.01);
      this.#limiter.ratio.setTargetAtTime(limiter.enabled ? 20 : 1, now, 0.01);
      this.#limiter.attack.setTargetAtTime(limiter.enabled ? 0.001 : 0.01, now, 0.01);
      this.#limiter.release.setTargetAtTime(clamp(limiter.releaseSeconds, 0.01, 1), now, 0.01);
    }
    if (this.#peakGuard) {
      this.#peakGuard.curve = this.#limiterCurve(limiter.enabled);
      this.#peakGuard.oversample = limiter.enabled ? "4x" : "none";
    }
    this.#ceiling?.gain.setTargetAtTime(
      limiter.enabled ? decibelsToGain(clamp(limiter.ceilingDb, -12, 0)) : 1,
      now,
      0.01,
    );
  }

  #createImpulse(context: AudioContext, decaySeconds: number): AudioBuffer {
    const frameCount = Math.max(1, Math.ceil(context.sampleRate * decaySeconds));
    const impulse = context.createBuffer(2, frameCount, context.sampleRate);
    let seed = 0x5f37_59df;
    for (let channelIndex = 0; channelIndex < impulse.numberOfChannels; channelIndex += 1) {
      const channel = impulse.getChannelData(channelIndex);
      for (let index = 0; index < frameCount; index += 1) {
        seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
        const noise = seed / 0xffff_ffff * 2 - 1;
        const progress = index / frameCount;
        channel[index] = noise * (1 - progress) ** 2.7;
      }
    }
    return impulse;
  }

  #limiterCurve(enabled: boolean): Float32Array<ArrayBuffer> {
    const curve = new Float32Array(4_096);
    const drive = 2;
    const normalization = Math.tanh(drive);
    for (let index = 0; index < curve.length; index += 1) {
      const input = index / (curve.length - 1) * 2 - 1;
      curve[index] = enabled ? Math.tanh(input * drive) / normalization : input;
    }
    return curve;
  }
}
