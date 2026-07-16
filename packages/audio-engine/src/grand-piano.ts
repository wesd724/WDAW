import type { ScheduledInstrumentVoice } from "./scheduled-voice";
import type { SynthEnvelopeSettings, SynthPresetId } from "./synth-presets";
import { scheduleGainEnvelope, voiceTiming } from "./modeled-voice";

export type GrandPianoCharacter = "grand" | "soft" | "bright";

export interface GrandPianoVoiceOptions {
  readonly pitch: number;
  readonly velocity: number;
  readonly startTime: number;
  readonly durationSeconds: number;
  readonly pedalHoldSeconds: number;
  readonly envelope: SynthEnvelopeSettings;
  readonly gain?: number;
}

interface PianoProfile {
  readonly partialLevels: readonly number[];
  readonly partialDecayRates: readonly number[];
  readonly stiffness: number;
  readonly stiffnessPitchScale: number;
  readonly stringSpreadCents: number;
  readonly velocityBrightness: number;
  readonly hammerNoise: number;
  readonly hammerHighpass: number;
  readonly hammerLowpass: number;
  readonly hammerSeconds: number;
  readonly toneCutoff: number;
  readonly bodyFilters: readonly {
    readonly frequency: number;
    readonly gain: number;
    readonly q: number;
  }[];
  readonly outputGain: number;
}

// 같은 가산 합성 구조 안에서도 해머, 현, 감쇠, 울림판 특성을 서로 다르게 계산합니다.
const PROFILES: Readonly<Record<GrandPianoCharacter, PianoProfile>> = {
  grand: {
    partialLevels: [1, 0.54, 0.34, 0.215, 0.132, 0.079, 0.045, 0.024],
    partialDecayRates: [0.42, 0.72, 1.08, 1.5, 2.02, 2.65, 3.4, 4.3],
    stiffness: 0.000055,
    stiffnessPitchScale: 0.0000015,
    stringSpreadCents: 0.62,
    velocityBrightness: 0.9,
    hammerNoise: 0.17,
    hammerHighpass: 260,
    hammerLowpass: 10_500,
    hammerSeconds: 0.045,
    toneCutoff: 11_500,
    bodyFilters: [
      { frequency: 108, gain: 2.8, q: 0.72 },
      { frequency: 390, gain: 2.1, q: 0.82 },
      { frequency: 1_080, gain: 1.4, q: 0.9 },
      { frequency: 2_700, gain: -1.1, q: 0.7 },
    ],
    outputGain: 0.07,
  },
  soft: {
    partialLevels: [1, 0.065, 0.013, 0.0025, 0.0006],
    partialDecayRates: [0.31, 1.05, 2.1, 3.6, 5.2],
    stiffness: 0.00004,
    stiffnessPitchScale: 0.0000008,
    stringSpreadCents: 0.14,
    velocityBrightness: 0.42,
    hammerNoise: 0.038,
    hammerHighpass: 70,
    hammerLowpass: 1_850,
    hammerSeconds: 0.082,
    toneCutoff: 2_750,
    bodyFilters: [
      { frequency: 96, gain: 3.8, q: 0.68 },
      { frequency: 315, gain: 2.4, q: 0.78 },
      { frequency: 820, gain: 0.8, q: 0.9 },
      { frequency: 2_200, gain: -4.5, q: 0.62 },
    ],
    outputGain: 0.11,
  },
  bright: {
    partialLevels: [1, 0.92, 0.72, 0.54, 0.39, 0.275, 0.185, 0.12, 0.075, 0.044],
    partialDecayRates: [0.62, 1.15, 1.85, 2.7, 3.75, 5, 6.4, 8, 9.8, 12],
    stiffness: 0.00007,
    stiffnessPitchScale: 0.0000019,
    stringSpreadCents: 1.08,
    velocityBrightness: 1.55,
    hammerNoise: 0.3,
    hammerHighpass: 1_300,
    hammerLowpass: 17_500,
    hammerSeconds: 0.022,
    toneCutoff: 18_000,
    bodyFilters: [
      { frequency: 145, gain: 1.4, q: 0.75 },
      { frequency: 610, gain: 2.5, q: 0.88 },
      { frequency: 1_650, gain: 2.1, q: 0.92 },
      { frequency: 3_400, gain: 3.2, q: 0.78 },
    ],
    outputGain: 0.046,
  },
};

export function pianoCharacterForPreset(presetId: SynthPresetId): GrandPianoCharacter | undefined {
  switch (presetId) {
    case "grand-piano": return "grand";
    case "soft-piano": return "soft";
    case "bright-piano": return "bright";
    default: return undefined;
  }
}

function midiFrequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

function hammerNoiseBuffer(
  context: BaseAudioContext,
  pitch: number,
  character: GrandPianoCharacter,
): AudioBuffer {
  const durationSeconds = 0.15;
  const frameCount = Math.ceil(context.sampleRate * durationSeconds);
  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const channel = buffer.getChannelData(0);
  const characterSeed = character === "soft" ? 0x31c8_5a17 : character === "bright" ? 0xa9e3_72d1 : 0x6d2b_79f5;
  let state = (characterSeed ^ Math.imul(pitch, 0x45d9_f3b)) >>> 0;
  for (let index = 0; index < frameCount; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    channel[index] = (state >>> 0) / 0xffff_ffff * 2 - 1;
  }
  return buffer;
}

/**
 * 비조화 배음, 현 묶음의 미세 조율 차이, 부분음별 자연 감쇠와 해머 충격을 계산합니다.
 * 녹음 샘플을 사용하지 않으며 캐릭터별 현과 울림판 계수를 독립적으로 적용합니다.
 */
export class GrandPianoEngine {
  constructor(
    readonly context: BaseAudioContext,
    readonly destination: AudioNode,
    readonly character: GrandPianoCharacter,
  ) {}

  scheduleVoice(options: GrandPianoVoiceOptions): ScheduledInstrumentVoice {
    const {
      pitch,
      velocity,
      startTime,
      pedalHoldSeconds,
      gain = 1,
    } = options;
    const context = this.context;
    const profile = PROFILES[this.character];
    const timing = voiceTiming(options);
    const frequency = midiFrequency(pitch);
    const velocityRatio = Math.max(0.001, Math.min(1, velocity / 127));
    const outputGain = Math.max(0, Math.min(1, gain));
    const releaseStart = timing.releaseStart;
    const releaseSeconds = timing.releaseSeconds;
    const endTime = timing.endTime;
    const stiffness = profile.stiffness
      + Math.max(pitch - 60, 0) * profile.stiffnessPitchScale;
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];

    const voiceInput = context.createGain();
    const toneFilter = context.createBiquadFilter();
    const stereoPosition = context.createStereoPanner();
    const voiceEnvelope = context.createGain();
    toneFilter.type = "lowpass";
    toneFilter.frequency.value = Math.min(
      context.sampleRate * 0.45,
      profile.toneCutoff * (0.68 + velocityRatio * 0.32),
    );
    toneFilter.Q.value = 0.32;
    stereoPosition.pan.value = Math.max(-0.7, Math.min(0.7, (pitch - 66) / 42));
    scheduleGainEnvelope(voiceEnvelope.gain, startTime, 1, timing);
    voiceInput.connect(toneFilter);
    let bodyOutput: AudioNode = toneFilter;
    for (const definition of profile.bodyFilters) {
      const filter = context.createBiquadFilter();
      filter.type = "peaking";
      filter.frequency.value = definition.frequency;
      filter.gain.value = definition.gain;
      filter.Q.value = definition.q;
      bodyOutput.connect(filter);
      bodyOutput = filter;
      nodes.push(filter);
    }
    bodyOutput.connect(stereoPosition);
    stereoPosition.connect(voiceEnvelope);
    voiceEnvelope.connect(this.destination);
    nodes.push(voiceInput, toneFilter, stereoPosition, voiceEnvelope);

    const stringDetunes = pitch < 40
      ? [0]
      : pitch < 76
        ? [-profile.stringSpreadCents * 0.5, profile.stringSpreadCents * 0.5]
        : [-profile.stringSpreadCents, 0, profile.stringSpreadCents];
    const stringNormalization = 1 / Math.sqrt(stringDetunes.length);
    for (const [index, level] of profile.partialLevels.entries()) {
      const harmonic = index + 1;
      const ratio = harmonic * Math.sqrt(1 + stiffness * harmonic * harmonic);
      const partialFrequency = frequency * ratio;
      if (partialFrequency >= context.sampleRate * 0.45) break;
      const velocityTilt = harmonic === 1
        ? 1
        : Math.max(0.18, 1 + (velocityRatio - 0.68) * profile.velocityBrightness * harmonic * 0.34);
      const naturalDecayRate = profile.partialDecayRates[index]
        ?? profile.partialDecayRates[profile.partialDecayRates.length - 1]!;
      for (const detune of stringDetunes) {
        const oscillator = context.createOscillator();
        const partialGain = context.createGain();
        const peak = Math.max(
          0.000001,
          level * velocityTilt * stringNormalization * profile.outputGain * velocityRatio * outputGain,
        );
        const naturalLevelAtRelease = Math.max(
          0.000001,
          peak * Math.exp(-naturalDecayRate * (releaseStart - startTime)),
        );
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(partialFrequency, startTime);
        oscillator.detune.setValueAtTime(detune, startTime);
        partialGain.gain.setValueAtTime(peak, startTime);
        partialGain.gain.exponentialRampToValueAtTime(naturalLevelAtRelease, releaseStart);
        partialGain.gain.exponentialRampToValueAtTime(0.000001, endTime);
        oscillator.connect(partialGain);
        partialGain.connect(voiceInput);
        oscillator.start(startTime);
        oscillator.stop(endTime);
        sources.push(oscillator);
        nodes.push(partialGain);
      }
    }

    const hammer = context.createBufferSource();
    const hammerHighpass = context.createBiquadFilter();
    const hammerLowpass = context.createBiquadFilter();
    const hammerGain = context.createGain();
    hammer.buffer = hammerNoiseBuffer(context, pitch, this.character);
    hammerHighpass.type = "highpass";
    hammerHighpass.frequency.value = profile.hammerHighpass;
    hammerHighpass.Q.value = 0.48;
    hammerLowpass.type = "lowpass";
    hammerLowpass.frequency.value = Math.min(context.sampleRate * 0.45, profile.hammerLowpass);
    hammerLowpass.Q.value = 0.42;
    const hammerPeak = Math.max(
      0.000001,
      profile.hammerNoise * profile.outputGain * velocityRatio * outputGain,
    );
    hammerGain.gain.setValueAtTime(hammerPeak, startTime);
    hammerGain.gain.exponentialRampToValueAtTime(0.000001, startTime + profile.hammerSeconds);
    hammer.connect(hammerHighpass);
    hammerHighpass.connect(hammerLowpass);
    hammerLowpass.connect(hammerGain);
    hammerGain.connect(voiceInput);
    hammer.start(startTime);
    hammer.stop(startTime + profile.hammerSeconds);
    sources.push(hammer);
    nodes.push(hammerHighpass, hammerLowpass, hammerGain);

    return {
      sources,
      nodes,
      tailSeconds: pedalHoldSeconds + releaseSeconds,
    };
  }

  reset(): void {}

  dispose(): void {}
}
