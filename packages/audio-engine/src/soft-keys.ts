import { ticksToSeconds, type PlayableControlChange, type PlayableNote } from "./time";
import { defaultSynthEnvelope, synthPreset, type SynthEnvelopeSettings, type SynthPresetId } from "./synth-presets";
import type { WebAudioMasterBus } from "./master-bus";
import { scheduleModeledInstrumentVoice } from "./modeled-instruments";
import { GrandPianoEngine, pianoCharacterForPreset } from "./grand-piano";
import { PhysicalModelEngine } from "./physical-model";
import { scheduleGainEnvelope, voiceTiming } from "./modeled-voice";
import {
  supportsPhysicalModel,
  type SynthesisEngineMode,
} from "./physical-model-contract";

interface ActiveVoice {
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly nodes: readonly AudioNode[];
  readonly cleanup: (() => void) | undefined;
}

export class WebAudioSynth {
  #context: AudioContext | undefined;
  #localOutput: DynamicsCompressorNode | undefined;
  #master: GainNode | undefined;
  #piano: GrandPianoEngine | undefined;
  #physicalModel: PhysicalModelEngine | undefined;
  #synthesisEngine: SynthesisEngineMode = "reference";
  #outputGain = 1;
  #disposed = false;
  readonly #voices = new Set<ActiveVoice>();

  constructor(
    readonly presetId: SynthPresetId = "soft-piano",
    readonly masterBus?: WebAudioMasterBus,
    readonly channelId: string = presetId,
  ) {}

  setReverbSend(amount: number): void {
    this.masterBus?.setChannelSend(this.channelId, amount);
  }

  setOutputGain(amount: number): void {
    const safeAmount = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
    this.#outputGain = safeAmount;
    if (this.masterBus) {
      this.masterBus.setChannelGain(this.channelId, safeAmount);
    } else if (this.#master && this.#context) {
      this.#master.gain.setTargetAtTime(0.68 * safeAmount, this.#context.currentTime, 0.012);
    }
  }

  setSynthesisEngine(mode: SynthesisEngineMode): SynthesisEngineMode {
    const nextMode = mode === "physical" && supportsPhysicalModel(this.presetId)
      ? "physical"
      : "reference";
    if (nextMode === this.#synthesisEngine) return nextMode;
    this.stop();
    this.#synthesisEngine = nextMode;
    if (nextMode === "physical") {
      this.#piano?.dispose();
      this.#piano = undefined;
    } else {
      this.#physicalModel?.dispose();
      this.#physicalModel = undefined;
    }
    return nextMode;
  }

  async preview(
    pitch: number,
    velocity = 100,
    durationSeconds = 0.22,
    envelope: SynthEnvelopeSettings = defaultSynthEnvelope(this.presetId),
    gain = 1,
  ): Promise<void> {
    const context = await this.#readyContext();
    this.#scheduleVoice(
      context,
      pitch,
      velocity,
      context.currentTime,
      durationSeconds,
      0,
      envelope,
      gain,
    );
  }

  async play(
    notes: readonly PlayableNote[],
    ppq: number,
    beatsPerMinute: number,
    controlChanges: readonly PlayableControlChange[] = [],
    envelope: SynthEnvelopeSettings = defaultSynthEnvelope(this.presetId),
    requestedStartTime?: number,
  ): Promise<number> {
    const context = await this.#readyContext();
    this.stop();
    const sequenceStart = requestedStartTime === undefined
      ? context.currentTime + 0.04
      : Math.max(context.currentTime, requestedStartTime);
    let sequenceDuration = 0;
    const sustainEvents = controlChanges
      .filter((event) => event.controller === 64)
      .sort((left, right) => left.startTick - right.startTick);

    for (const note of notes) {
      const start = ticksToSeconds(note.startTick, ppq, beatsPerMinute);
      const duration = Math.max(0.04, ticksToSeconds(note.durationTick, ppq, beatsPerMinute));
      let pedalHoldSeconds = 0;
      if (note.pedalHoldTick !== undefined) {
        pedalHoldSeconds = Math.min(12, Math.max(0, ticksToSeconds(note.pedalHoldTick, ppq, beatsPerMinute)));
      } else {
        const noteOffTick = note.startTick + note.durationTick;
        const pedalState = [...sustainEvents]
          .filter((event) => event.startTick <= noteOffTick)
          .at(-1)?.value ?? 0;
        if (pedalState >= 64) {
          const nextPedalOff = sustainEvents.find((event) => event.startTick > noteOffTick && event.value < 64);
          pedalHoldSeconds = nextPedalOff
            ? Math.min(12, ticksToSeconds(nextPedalOff.startTick - noteOffTick, ppq, beatsPerMinute))
            : this.#naturalSustainHold(note.pitch);
        }
      }
      const tail = this.#scheduleVoice(
        context,
        note.pitch,
        note.velocity,
        sequenceStart + start,
        duration,
        pedalHoldSeconds,
        envelope,
        note.gain ?? 1,
      );
      sequenceDuration = Math.max(sequenceDuration, start + duration + tail);
    }

    return sequenceDuration;
  }

  stop(): void {
    for (const voice of [...this.#voices]) {
      for (const source of voice.sources) {
        try {
          source.stop();
        } catch {
          // 이미 종료된 소스는 무시합니다.
        }
      }
      this.#releaseVoice(voice);
    }
    this.#piano?.reset();
    this.#physicalModel?.reset();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.stop();
    this.#piano?.dispose();
    this.#piano = undefined;
    this.#physicalModel?.dispose();
    this.#physicalModel = undefined;
    this.#master?.disconnect();
    this.#master = undefined;
    this.#localOutput?.disconnect();
    this.#localOutput = undefined;
    this.masterBus?.releaseChannel(this.channelId);
    if (!this.masterBus) {
      const context = this.#context;
      this.#context = undefined;
      if (context && context.state !== "closed") void context.close();
    }
  }

  async #readyContext(): Promise<AudioContext> {
    if (this.#disposed) throw new Error("종료된 악기는 재생할 수 없습니다.");
    const channel = this.masterBus ? await this.masterBus.readyChannel(this.channelId) : undefined;
    if (this.#disposed) {
      this.masterBus?.releaseChannel(this.channelId);
      throw new Error("종료된 악기는 재생할 수 없습니다.");
    }
    const context = channel?.context ?? this.#context ?? new AudioContext({ latencyHint: "interactive" });
    this.#context = context;

    if (!this.#master) {
      const master = context.createGain();
      master.gain.value = 0.68 * (this.masterBus ? 1 : this.#outputGain);
      if (channel) {
        master.connect(channel.destination);
      } else {
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 14;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.18;
        compressor.connect(context.destination);
        master.connect(compressor);
        this.#localOutput = compressor;
      }
      this.#master = master;
    }

    if (context.state === "suspended") await context.resume();
    if (this.#disposed) throw new Error("종료된 악기는 재생할 수 없습니다.");

    if (this.#synthesisEngine === "physical") {
      if (!this.#physicalModel) {
        const physicalModel = await PhysicalModelEngine.create(context, this.#master, this.presetId);
        if (this.#disposed) {
          physicalModel.dispose();
          throw new Error("종료된 악기는 재생할 수 없습니다.");
        }
        this.#physicalModel = physicalModel;
      }
    } else {
      const pianoCharacter = pianoCharacterForPreset(this.presetId);
      if (pianoCharacter && !this.#piano) {
        this.#piano = new GrandPianoEngine(context, this.#master, pianoCharacter);
      }
    }
    return context;
  }

  #scheduleVoice(
    context: AudioContext,
    pitch: number,
    velocity: number,
    startTime: number,
    durationSeconds: number,
    pedalHoldSeconds: number,
    envelope: SynthEnvelopeSettings,
    gain: number,
  ): number {
    if (this.#physicalModel) {
      return this.#physicalModel.scheduleVoice({
        pitch,
        velocity,
        startTime,
        durationSeconds,
        pedalHoldSeconds,
        envelope,
        gain,
      });
    }

    if (this.#piano) {
      const pianoVoice = this.#piano.scheduleVoice({
        pitch,
        velocity,
        startTime,
        durationSeconds,
        pedalHoldSeconds,
        envelope,
        gain,
      });
      this.#trackVoice(pianoVoice.sources, pianoVoice.nodes, pianoVoice.cleanup);
      return pianoVoice.tailSeconds;
    }

    const modeledVoice = scheduleModeledInstrumentVoice(
      context,
      this.#master ?? context.destination,
      this.presetId,
      {
        pitch,
        velocity,
        startTime,
        durationSeconds,
        pedalHoldSeconds,
        envelope,
        gain,
      },
    );
    if (modeledVoice) {
      this.#trackVoice(modeledVoice.sources, modeledVoice.nodes, modeledVoice.cleanup);
      return modeledVoice.tailSeconds;
    }

    const preset = synthPreset(this.presetId);
    const timing = voiceTiming({
      pitch,
      velocity,
      startTime,
      durationSeconds,
      pedalHoldSeconds,
      envelope,
      gain,
    });
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const velocityGain = Math.max(
      0.0001,
      Math.min(1, velocity / 127) * preset.masterGain * Math.max(0, Math.min(1, gain)),
    );
    const oscillators: OscillatorNode[] = [];
    const gains: GainNode[] = [];
    const tone = context.createBiquadFilter();
    const lead = this.presetId === "analog-lead";
    const cutoff = (lead ? 1_650 : 980) + frequency * 1.25 + (lead ? 4_000 : 1_700) * timing.velocity ** 2;
    tone.type = "lowpass";
    tone.Q.value = lead ? 0.94 : 0.45;
    tone.frequency.setValueAtTime(Math.min(context.sampleRate * 0.45, cutoff), startTime);
    tone.frequency.setTargetAtTime(Math.min(context.sampleRate * 0.45, cutoff * (lead ? 0.64 : 0.79)), startTime, lead ? 0.13 : 0.47);
    tone.connect(this.#master ?? context.destination);

    for (const partial of preset.partials) {
      if (frequency * partial.ratio >= context.sampleRate * 0.45) continue;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const peakGain = Math.max(0.0001, velocityGain * partial.level);
      oscillator.type = partial.waveform;
      oscillator.frequency.setValueAtTime(frequency * partial.ratio, startTime);
      scheduleGainEnvelope(gain.gain, startTime, peakGain, timing, 1, 1, 1, lead ? "exponential" : "linear");
      oscillator.connect(gain);
      gain.connect(tone);
      oscillator.start(startTime);
      oscillator.stop(timing.endTime);
      oscillators.push(oscillator);
      gains.push(gain);
    }

    if (oscillators.length > 0) this.#trackVoice(oscillators, [tone, ...gains]);
    else tone.disconnect();
    return pedalHoldSeconds + timing.releaseSeconds;
  }

  #trackVoice(
    sources: readonly AudioScheduledSourceNode[],
    nodes: readonly AudioNode[],
    cleanup?: () => void,
  ): void {
    const voice: ActiveVoice = { sources, nodes, cleanup };
    this.#voices.add(voice);
    sources[0]?.addEventListener("ended", () => {
      this.#releaseVoice(voice);
    });
  }

  #releaseVoice(voice: ActiveVoice): void {
    if (!this.#voices.delete(voice)) return;
    for (const source of voice.sources) source.disconnect();
    for (const node of voice.nodes) node.disconnect();
    voice.cleanup?.();
  }

  #naturalSustainHold(pitch: number): number {
    const preset = synthPreset(this.presetId);
    const pitchFactor = 1 - Math.max(0, pitch - 48) / 120;
    return preset.sustainMinimumSeconds
      + (preset.sustainMaximumSeconds - preset.sustainMinimumSeconds) * pitchFactor;
  }
}
