import { scheduleKeyboardInstrumentVoice } from "./keyboard-instruments";
import {
  connectBody,
  frequencyForPitch,
  sharedNoiseBuffer,
  voiceTiming,
  type BodyFilterDefinition,
  type ModeledInstrumentVoiceOptions,
} from "./modeled-voice";
import { scheduleOrchestralInstrumentVoice } from "./orchestral-instruments";
import { schedulePluckedInstrumentVoice } from "./plucked-instruments";
import type { ScheduledInstrumentVoice } from "./scheduled-voice";
import type { SynthPresetId } from "./synth-presets";

export type { ModeledInstrumentVoiceOptions } from "./modeled-voice";

interface ModalPartial {
  readonly ratio: number;
  readonly level: number;
  readonly decaySeconds: number;
}

interface ModalProfile {
  readonly gain: number;
  readonly partials: readonly ModalPartial[];
  readonly lowpassFrequency: number;
  readonly bodyFilters: readonly BodyFilterDefinition[];
  readonly transientFrequency: number;
  readonly transientLevel: number;
}

const MODAL_PROFILES: Readonly<Record<"celesta" | "bell", ModalProfile>> = {
  celesta: {
    gain: 0.125,
    lowpassFrequency: 13_000,
    transientFrequency: 5_800,
    transientLevel: 0.018,
    partials: [
      { ratio: 1, level: 1, decaySeconds: 2.4 },
      { ratio: 2.76, level: 0.29, decaySeconds: 0.58 },
      { ratio: 5.4, level: 0.13, decaySeconds: 0.26 },
      { ratio: 8.93, level: 0.044, decaySeconds: 0.13 },
    ],
    bodyFilters: [
      { frequency: 980, gain: 2.6, q: 0.72 },
      { frequency: 3_300, gain: 2.4, q: 0.84 },
    ],
  },
  bell: {
    gain: 0.105,
    lowpassFrequency: 15_000,
    transientFrequency: 6_300,
    transientLevel: 0.014,
    partials: [
      { ratio: 1, level: 0.74, decaySeconds: 4.1 },
      { ratio: 2.71, level: 0.55, decaySeconds: 3.2 },
      { ratio: 4.08, level: 0.34, decaySeconds: 2.4 },
      { ratio: 5.43, level: 0.21, decaySeconds: 1.85 },
      { ratio: 6.8, level: 0.13, decaySeconds: 1.35 },
      { ratio: 8.21, level: 0.07, decaySeconds: 0.95 },
    ],
    bodyFilters: [
      { frequency: 1_250, gain: 2.3, q: 0.82 },
      { frequency: 4_800, gain: 2.8, q: 0.76 },
    ],
  },
};

function scheduleModalVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ModeledInstrumentVoiceOptions,
  profile: ModalProfile,
): ScheduledInstrumentVoice {
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const body = connectBody(
    context,
    destination,
    profile.lowpassFrequency * (0.74 + timing.velocity * 0.34),
    profile.bodyFilters,
  );
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [...body.nodes];
  const energy = profile.gain * (0.15 + timing.velocity ** 1.35 * 0.85) * timing.outputGain;

  for (const definition of profile.partials) {
    const partialFrequency = frequency * definition.ratio;
    if (partialFrequency >= context.sampleRate * 0.45) continue;
    const oscillator = context.createOscillator();
    const partialGain = context.createGain();
    const registerDecay = 2 ** (Math.max(0, options.pitch - 60) / 40);
    const brightness = definition.ratio === 1 ? 1 : 0.3 + 0.7 * timing.velocity;
    const peak = Math.max(0.0001, energy * definition.level * brightness);
    const attackEnd = options.startTime + Math.min(timing.releaseStart - options.startTime, Math.max(0.001, timing.attackSeconds * 0.72));
    const releaseLevel = Math.max(
      0.0001,
      peak * Math.exp(-(timing.releaseStart - attackEnd) * registerDecay / definition.decaySeconds),
    );
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(partialFrequency, options.startTime);
    partialGain.gain.setValueAtTime(0.0001, options.startTime);
    partialGain.gain.exponentialRampToValueAtTime(
      peak,
      attackEnd,
    );
    if (attackEnd < timing.releaseStart) partialGain.gain.exponentialRampToValueAtTime(releaseLevel, timing.releaseStart);
    partialGain.gain.exponentialRampToValueAtTime(0.0001, timing.endTime);
    oscillator.connect(partialGain);
    partialGain.connect(body.input);
    oscillator.start(options.startTime);
    oscillator.stop(timing.endTime);
    sources.push(oscillator);
    nodes.push(partialGain);
  }

  const transient = context.createBufferSource();
  const transientFilter = context.createBiquadFilter();
  const transientGain = context.createGain();
  transient.buffer = sharedNoiseBuffer(context);
  transientFilter.type = "bandpass";
  transientFilter.frequency.value = Math.min(
    context.sampleRate * 0.42,
    profile.transientFrequency + frequency * 0.65,
  );
  transientFilter.Q.value = 0.78;
  transientGain.gain.setValueAtTime(
    Math.max(0.0001, profile.transientLevel * timing.velocity * timing.outputGain),
    options.startTime,
  );
  transientGain.gain.exponentialRampToValueAtTime(0.0001, options.startTime + 0.038);
  transient.connect(transientFilter);
  transientFilter.connect(transientGain);
  transientGain.connect(body.input);
  transient.start(options.startTime, (options.pitch % 10) * 0.009);
  transient.stop(options.startTime + 0.045);
  sources.push(transient);
  nodes.push(transientFilter, transientGain);

  return {
    sources,
    nodes,
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}

/** 악기군마다 다른 절차적 발생기로 연결하고, 의도적인 전자 음색만 공용 오실레이터 경로에 남깁니다. */
export function scheduleModeledInstrumentVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  presetId: SynthPresetId,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice | undefined {
  switch (presetId) {
    case "electric-piano":
    case "organ":
    case "synth-bass": return scheduleKeyboardInstrumentVoice(context, destination, presetId, options);
    case "harpsichord":
    case "acoustic-bass":
    case "plucked-string": return schedulePluckedInstrumentVoice(context, destination, presetId, options);
    case "string-ensemble":
    case "violin":
    case "cello":
    case "brass":
    case "flute":
    case "clarinet": return scheduleOrchestralInstrumentVoice(context, destination, presetId, options);
    case "celesta":
    case "bell": return scheduleModalVoice(context, destination, options, MODAL_PROFILES[presetId]);
    case "grand-piano":
    case "soft-piano":
    case "bright-piano":
    case "analog-lead":
    case "warm-pad": return undefined;
  }
}
