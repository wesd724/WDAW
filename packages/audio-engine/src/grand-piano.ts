import { energyNormalization, partialFilterCompensation, pianoAmplitude, pianoDecayRate } from "./acoustic-spectrum";
import type { ScheduledInstrumentVoice } from "./scheduled-voice";
import type { SynthEnvelopeSettings, SynthPresetId } from "./synth-presets";
import { scheduleGainEnvelope, sharedNoiseBuffer, voiceTiming } from "./modeled-voice";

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
  readonly stiffness: number;
  readonly stiffnessPitchScale: number;
  readonly stringSpreadCents: number;
  readonly voicingTilt: number;
  readonly decayScale: number;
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
    stiffness: 0.000055,
    stiffnessPitchScale: 0.0000015,
    stringSpreadCents: 0.62,
    voicingTilt: 0,
    decayScale: 1,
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
    stiffness: 0.00004,
    stiffnessPitchScale: 0.0000008,
    stringSpreadCents: 0.14,
    voicingTilt: -0.8,
    decayScale: 0.83,
    hammerNoise: 0.038,
    hammerHighpass: 70,
    hammerLowpass: 1_850,
    hammerSeconds: 0.082,
    toneCutoff: 5_800,
    bodyFilters: [
      { frequency: 96, gain: 3.8, q: 0.68 },
      { frequency: 315, gain: 2.4, q: 0.78 },
      { frequency: 820, gain: 0.8, q: 0.9 },
      { frequency: 2_200, gain: -4.5, q: 0.62 },
    ],
    outputGain: 0.11,
  },
  bright: {
    stiffness: 0.00007,
    stiffnessPitchScale: 0.0000019,
    stringSpreadCents: 1.08,
    voicingTilt: 0.58,
    decayScale: 1.12,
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
    outputGain: 0.064,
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
    const bodyFilters = [toneFilter];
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
      bodyFilters.push(filter);
    }
    bodyOutput.connect(stereoPosition);
    stereoPosition.connect(voiceEnvelope);
    voiceEnvelope.connect(this.destination);
    nodes.push(voiceInput, toneFilter, stereoPosition, voiceEnvelope);

    const extrapolatedDecay = 2 ** ((pitch - Math.min(96, Math.max(36, pitch))) / 36);
    const stringDetunes = pitch < 35
      ? [0]
      : pitch < 55
        ? [-profile.stringSpreadCents * 0.5, profile.stringSpreadCents * 0.5]
        : [-profile.stringSpreadCents, 0, profile.stringSpreadCents];
    const stringNormalization = 1 / Math.sqrt(stringDetunes.length);
    const partials = Array.from({ length: 16 }, (_, index) => {
      const harmonic = index + 1;
      const ratio = harmonic * Math.sqrt((1 + stiffness * harmonic * harmonic) / (1 + stiffness));
      return { index, frequency: frequency * ratio, level: pianoAmplitude(pitch, velocityRatio, index) * harmonic ** profile.voicingTilt };
    }).filter((part) => part.frequency < context.sampleRate * 0.45 && (part.index === 0 || part.level >= 0.006));
    // 그랜드 녹음의 스펙트럼에는 이미 해머와 울림판의 영향이 포함됩니다.
    // 소프트·브라이트는 별도 캐릭터이므로 고유 울림판 응답을 그대로 둡니다.
    const compensation = this.character === "grand"
      ? partialFilterCompensation(context.sampleRate, partials.map((part) => part.frequency), bodyFilters)
      : undefined;
    const normalization = energyNormalization(partials.map((part) => part.level));
    for (const [position, { index, frequency: partialFrequency, level }] of partials.entries()) {
      const naturalDecayRate = pianoDecayRate(pitch, index) * extrapolatedDecay * profile.decayScale;
      for (const [stringIndex, detune] of stringDetunes.entries()) {
        const oscillator = context.createOscillator();
        const partialGain = context.createGain();
        const peak = Math.max(
          0.000001,
          level * normalization * (compensation?.[position] ?? 1) * stringNormalization
            * profile.outputGain * velocityRatio * outputGain,
        );
        const stringDecay = naturalDecayRate * (0.9 + stringIndex * 0.16);
        const naturalLevelAtRelease = Math.max(
          0.000001,
          peak * Math.exp(-stringDecay * (releaseStart - startTime)),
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
    hammer.buffer = sharedNoiseBuffer(context);
    hammerHighpass.type = "highpass";
    hammerHighpass.frequency.value = profile.hammerHighpass;
    hammerHighpass.Q.value = 0.48;
    hammerLowpass.type = "lowpass";
    hammerLowpass.frequency.value = Math.min(context.sampleRate * 0.45, profile.hammerLowpass * (0.58 + 0.42 * velocityRatio));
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
    hammer.start(startTime, (pitch * 0.031 + startTime * 0.17) % (hammer.buffer.duration - profile.hammerSeconds));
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
