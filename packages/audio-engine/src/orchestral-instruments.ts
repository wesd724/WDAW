import { ORCHESTRAL_SPECTRA, type SpectrumCurve } from "./acoustic-reference-data";
import { energyNormalization, orchestralAmplitude, partialFilterCompensation } from "./acoustic-spectrum";
import type { ScheduledInstrumentVoice } from "./scheduled-voice";
import type { SynthPresetId } from "./synth-presets";
import {
  clamp,
  connectBody,
  frequencyForPitch,
  scheduleGainEnvelope,
  sharedNoiseBuffer,
  voiceTiming,
  type BodyFilterDefinition,
  type ModeledInstrumentVoiceOptions,
} from "./modeled-voice";

type OrchestralPresetId = Extract<
  SynthPresetId,
  "string-ensemble" | "violin" | "cello" | "brass" | "flute" | "clarinet"
>;

interface DynamicPartial {
  readonly ratio: number;
  readonly level: number;
  readonly attackScale: number;
  readonly decayScale: number;
  readonly sustainScale: number;
}

interface BowedProfile {
  readonly gain: number;
  readonly partials: readonly DynamicPartial[];
  readonly detunes: readonly number[];
  readonly cutoffMinimum: number;
  readonly cutoffMaximum: number;
  readonly bodyFilters: readonly BodyFilterDefinition[];
  readonly bowNoiseFrequency: number;
  readonly bowNoiseQ: number;
  readonly bowNoiseLevel: number;
  readonly vibratoRate: number;
  readonly vibratoDepth: number;
  readonly captureBendCents: number;
}

interface WindProfile {
  readonly gain: number;
  readonly partials: readonly DynamicPartial[];
  readonly cutoffMinimum: number;
  readonly cutoffMaximum: number;
  readonly brightnessBloom: number;
  readonly bodyFilters: readonly BodyFilterDefinition[];
  readonly noiseType: BiquadFilterType;
  readonly noiseFrequency: number;
  readonly noiseQ: number;
  readonly noiseLevel: number;
  readonly vibratoRate: number;
  readonly vibratoDepth: number;
  readonly attackBendCents: number;
  readonly register: "brass" | "flute" | "clarinet";
}

const partial = (
  ratio: number,
  level: number,
  attackScale: number,
  decayScale: number,
  sustainScale: number,
): DynamicPartial => ({ ratio, level, attackScale, decayScale, sustainScale });

const BOWED_PROFILES: Readonly<Record<"string-ensemble" | "violin" | "cello", BowedProfile>> = {
  "string-ensemble": {
    gain: 0.044,
    partials: [
      partial(1, 1, 1, 1, 0.92),
      partial(2, 0.56, 1.08, 0.9, 0.9),
      partial(3, 0.35, 1.18, 0.82, 0.84),
      partial(4, 0.23, 1.28, 0.76, 0.78),
      partial(5, 0.15, 1.38, 0.7, 0.72),
      partial(6, 0.095, 1.48, 0.65, 0.65),
      partial(7, 0.055, 1.58, 0.6, 0.58),
    ],
    detunes: [-5.7, 0, 4.2],
    cutoffMinimum: 2_100,
    cutoffMaximum: 7_400,
    bodyFilters: [
      { frequency: 390, gain: 2.4, q: 0.72 },
      { frequency: 1_050, gain: 2.8, q: 0.86 },
      { frequency: 2_650, gain: 2.2, q: 1.05 },
    ],
    bowNoiseFrequency: 3_000,
    bowNoiseQ: 0.58,
    bowNoiseLevel: 0.0048,
    vibratoRate: 5.05,
    vibratoDepth: 5.2,
    captureBendCents: -5,
  },
  violin: {
    gain: 0.076,
    partials: [
      partial(1, 0.74, 0.78, 1, 0.88),
      partial(2, 0.88, 0.9, 0.94, 0.94),
      partial(3, 0.71, 1.02, 0.88, 0.9),
      partial(4, 0.48, 1.12, 0.8, 0.83),
      partial(5, 0.32, 1.22, 0.74, 0.76),
      partial(6, 0.23, 1.34, 0.68, 0.69),
      partial(7, 0.16, 1.46, 0.62, 0.61),
      partial(8, 0.095, 1.6, 0.56, 0.53),
      partial(9, 0.05, 1.72, 0.5, 0.45),
    ],
    detunes: [0],
    cutoffMinimum: 3_400,
    cutoffMaximum: 8_800,
    bodyFilters: [
      { frequency: 470, gain: 1.7, q: 0.85 },
      { frequency: 1_050, gain: 2.4, q: 1.1 },
      { frequency: 2_750, gain: 3.8, q: 1.05 },
      { frequency: 4_200, gain: -2.2, q: 0.82 },
    ],
    bowNoiseFrequency: 4_200,
    bowNoiseQ: 0.72,
    bowNoiseLevel: 0.0085,
    vibratoRate: 5.65,
    vibratoDepth: 10.5,
    captureBendCents: -8,
  },
  cello: {
    gain: 0.092,
    partials: [
      partial(1, 1, 0.9, 1, 0.96),
      partial(2, 0.67, 1, 0.94, 0.92),
      partial(3, 0.38, 1.12, 0.86, 0.84),
      partial(4, 0.22, 1.24, 0.78, 0.74),
      partial(5, 0.13, 1.36, 0.7, 0.64),
      partial(6, 0.072, 1.48, 0.62, 0.54),
      partial(7, 0.038, 1.6, 0.56, 0.45),
    ],
    detunes: [0],
    cutoffMinimum: 1_700,
    cutoffMaximum: 7_100,
    bodyFilters: [
      { frequency: 215, gain: 4.2, q: 0.78 },
      { frequency: 480, gain: 3.5, q: 0.92 },
      { frequency: 930, gain: 2.6, q: 1.05 },
      { frequency: 2_200, gain: -1.8, q: 0.75 },
    ],
    bowNoiseFrequency: 2_250,
    bowNoiseQ: 0.62,
    bowNoiseLevel: 0.0065,
    vibratoRate: 4.85,
    vibratoDepth: 8.2,
    captureBendCents: -6,
  },
};

const WIND_PROFILES: Readonly<Record<"brass" | "flute" | "clarinet", WindProfile>> = {
  brass: {
    register: "brass",
    gain: 0.066,
    partials: [
      partial(1, 0.72, 0.72, 1.1, 0.9),
      partial(2, 1, 0.86, 1.05, 1),
      partial(3, 0.76, 1.02, 0.95, 1.04),
      partial(4, 0.54, 1.18, 0.84, 1.08),
      partial(5, 0.38, 1.35, 0.76, 1.1),
      partial(6, 0.25, 1.52, 0.68, 1.08),
      partial(7, 0.15, 1.68, 0.62, 1.02),
      partial(8, 0.085, 1.84, 0.56, 0.94),
    ],
    cutoffMinimum: 1_250,
    cutoffMaximum: 9_200,
    brightnessBloom: 1.5,
    bodyFilters: [
      { frequency: 520, gain: 3.3, q: 0.78 },
      { frequency: 1_250, gain: 3.8, q: 0.94 },
      { frequency: 2_450, gain: 2.8, q: 1.08 },
      { frequency: 5_200, gain: -2.4, q: 0.72 },
    ],
    noiseType: "bandpass",
    noiseFrequency: 1_450,
    noiseQ: 0.7,
    noiseLevel: 0.009,
    vibratoRate: 5.05,
    vibratoDepth: 3.2,
    attackBendCents: -19,
  },
  flute: {
    register: "flute",
    gain: 0.14,
    partials: [
      partial(1, 1, 0.86, 1, 0.98),
      partial(2, 0.19, 1.05, 0.92, 0.9),
      partial(3, 0.032, 1.18, 0.82, 0.8),
      partial(4, 0.012, 1.32, 0.74, 0.7),
    ],
    cutoffMinimum: 4_600,
    cutoffMaximum: 15_500,
    brightnessBloom: 0.82,
    bodyFilters: [
      { frequency: 780, gain: 1.2, q: 0.68 },
      { frequency: 1_900, gain: -1.6, q: 0.8 },
      { frequency: 4_600, gain: 1.8, q: 0.66 },
    ],
    noiseType: "bandpass",
    noiseFrequency: 2_650,
    noiseQ: 0.55,
    noiseLevel: 0.042,
    vibratoRate: 5.45,
    vibratoDepth: 7.5,
    attackBendCents: 7,
  },
  clarinet: {
    register: "clarinet",
    gain: 0.1,
    partials: [
      partial(1, 1, 0.72, 1, 0.96),
      partial(2, 0.24, 0.98, 0.9, 0.9),
      partial(3, 0.58, 0.9, 0.94, 0.98),
      partial(4, 0.15, 1.05, 0.87, 0.86),
      partial(5, 0.31, 1.08, 0.86, 0.92),
      partial(7, 0.17, 1.26, 0.78, 0.82),
      partial(9, 0.085, 1.44, 0.7, 0.7),
      partial(11, 0.038, 1.62, 0.62, 0.58),
    ],
    cutoffMinimum: 2_000,
    cutoffMaximum: 8_600,
    brightnessBloom: 1.05,
    bodyFilters: [
      { frequency: 720, gain: 2.5, q: 0.82 },
      { frequency: 1_480, gain: 4.2, q: 1.15 },
      { frequency: 2_850, gain: 2.7, q: 1.02 },
      { frequency: 4_600, gain: -3.1, q: 0.72 },
    ],
    noiseType: "bandpass",
    noiseFrequency: 2_700,
    noiseQ: 0.88,
    noiseLevel: 0.0065,
    vibratoRate: 4.75,
    vibratoDepth: 1.1,
    attackBendCents: -5,
  },
};

function referencePartials(
  context: BaseAudioContext,
  spectrum: SpectrumCurve,
  defaults: readonly DynamicPartial[],
  pitch: number,
  frequency: number,
  filters: readonly BiquadFilterNode[],
): { readonly definition: DynamicPartial; readonly amplitude: number }[] {
  const measured = Array.from({ length: 16 }, (_, index) => {
    const ratio = index + 1;
    const definition = defaults.find((candidate) => candidate.ratio === ratio)
      ?? partial(ratio, 0, Math.min(2.1, 1 + index * 0.07), 0.6, 0.62);
    return { definition, amplitude: orchestralAmplitude(spectrum, pitch, index) };
  }).filter(({ definition, amplitude }) => definition.ratio * frequency < context.sampleRate * 0.45
    && (definition.ratio === 1 || amplitude >= 0.007));
  const compensation = partialFilterCompensation(
    context.sampleRate,
    measured.map(({ definition }) => definition.ratio * frequency),
    filters,
  );
  const normalization = energyNormalization(measured.map(({ amplitude }) => amplitude));
  return measured.map(({ definition, amplitude }, index) => ({
    definition,
    amplitude: amplitude * normalization * compensation[index]! / definition.sustainScale,
  }));
}

function calibratedBrightness(harmonic: number, velocity: number, amount: number): number {
  return harmonic === 1 ? 1 : Math.min(1.08, (0.26 + velocity * 0.74) ** (amount * Math.log2(harmonic)));
}

function stereoDestination(
  context: BaseAudioContext,
  destination: AudioNode,
  pitch: number,
): { readonly panner: StereoPannerNode; readonly destination: AudioNode } {
  const panner = context.createStereoPanner();
  panner.pan.value = clamp((pitch - 64) / 72, -0.42, 0.42);
  panner.connect(destination);
  return { panner, destination: panner };
}

function scheduleBowedVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ModeledInstrumentVoiceOptions,
  profile: BowedProfile,
  spectrum?: SpectrumCurve,
): ScheduledInstrumentVoice {
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const stereo = stereoDestination(context, destination, options.pitch);
  const cutoff = profile.cutoffMinimum
    + (profile.cutoffMaximum - profile.cutoffMinimum) * timing.velocity ** 0.72;
  const body = connectBody(context, stereo.destination, cutoff, profile.bodyFilters);
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [stereo.panner, ...body.nodes];
  const vibrato = context.createOscillator();
  const vibratoDepth = context.createGain();
  const energy = profile.gain * (0.2 + timing.velocity ** 1.25 * 0.8) * timing.outputGain;
  const layerNormalization = 1 / Math.sqrt(profile.detunes.length);

  vibrato.frequency.setValueAtTime(profile.vibratoRate, options.startTime);
  vibratoDepth.gain.setValueAtTime(0, options.startTime);
  vibratoDepth.gain.setValueAtTime(0, options.startTime + Math.min(0.18, timing.attackSeconds));
  vibratoDepth.gain.linearRampToValueAtTime(
    profile.vibratoDepth * (0.72 + timing.velocity * 0.28),
    options.startTime + Math.max(0.3, timing.attackSeconds + 0.34),
  );
  vibrato.connect(vibratoDepth);
  nodes.push(vibratoDepth);

  const partials = spectrum
    ? referencePartials(context, spectrum, profile.partials, options.pitch, frequency, body.filters)
    : profile.partials.map((definition) => ({ definition, amplitude: definition.level }));
  for (const [partialIndex, { definition, amplitude }] of partials.entries()) {
    const partialFrequency = frequency * definition.ratio;
    if (partialFrequency >= context.sampleRate * 0.45) continue;
    const velocityTilt = spectrum ? calibratedBrightness(definition.ratio, timing.velocity, 0.65) : partialIndex === 0
      ? 1
      : clamp(0.3 + timing.velocity * (0.78 + partialIndex * 0.045), 0.28, 1.25);
    for (const [layerIndex, detune] of profile.detunes.entries()) {
      const oscillator = context.createOscillator();
      const partialGain = context.createGain();
      const peak = energy * amplitude * velocityTilt * layerNormalization;
      const layerAttack = 1 + layerIndex * 0.13;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(partialFrequency, options.startTime);
      oscillator.detune.setValueAtTime(detune + profile.captureBendCents, options.startTime);
      oscillator.detune.linearRampToValueAtTime(
        detune,
        options.startTime + Math.max(0.02, timing.attackSeconds * 0.78),
      );
      vibratoDepth.connect(oscillator.detune);
      scheduleGainEnvelope(
        partialGain.gain,
        options.startTime,
        peak,
        timing,
        definition.attackScale * layerAttack,
        definition.decayScale,
        definition.sustainScale,
        "linear",
      );
      oscillator.connect(partialGain);
      partialGain.connect(body.input);
      oscillator.start(options.startTime);
      oscillator.stop(timing.endTime);
      sources.push(oscillator);
      nodes.push(partialGain);
    }
  }

  const bowNoise = context.createBufferSource();
  const bowFilter = context.createBiquadFilter();
  const bowGain = context.createGain();
  bowNoise.buffer = sharedNoiseBuffer(context);
  bowNoise.loop = true;
  bowFilter.type = "bandpass";
  bowFilter.frequency.value = Math.min(context.sampleRate * 0.42, profile.bowNoiseFrequency + frequency * 0.3);
  bowFilter.Q.value = profile.bowNoiseQ;
  scheduleGainEnvelope(
    bowGain.gain,
    options.startTime,
    profile.bowNoiseLevel * (0.3 + timing.velocity * 0.7) * timing.outputGain,
    timing,
    0.39,
    0.54,
    0.30,
    "linear",
  );
  bowNoise.connect(bowFilter);
  bowFilter.connect(bowGain);
  bowGain.connect(body.input);
  bowNoise.start(options.startTime, (options.pitch * 0.009 + options.startTime * 0.093) % bowNoise.buffer.duration);
  bowNoise.stop(timing.endTime);
  vibrato.start(options.startTime);
  vibrato.stop(timing.endTime);
  sources.push(bowNoise, vibrato);
  nodes.push(bowFilter, bowGain);

  return {
    sources,
    nodes,
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}

function scheduleWindVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ModeledInstrumentVoiceOptions,
  profile: WindProfile,
): ScheduledInstrumentVoice {
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const stereo = stereoDestination(context, destination, options.pitch);
  const targetCutoff = profile.cutoffMinimum
    + (profile.cutoffMaximum - profile.cutoffMinimum) * timing.velocity ** 1.25;
  const body = connectBody(context, stereo.destination, targetCutoff, profile.bodyFilters);
  const partials = referencePartials(
    context, ORCHESTRAL_SPECTRA[profile.register], profile.partials, options.pitch, frequency, body.filters,
  );
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [stereo.panner, ...body.nodes];
  const vibrato = context.createOscillator();
  const vibratoDepth = context.createGain();
  const energy = profile.gain * (0.16 + timing.velocity ** 1.4 * 0.84) * timing.outputGain;

  body.lowpass.frequency.setValueAtTime(profile.cutoffMinimum, options.startTime);
  body.lowpass.frequency.exponentialRampToValueAtTime(
    Math.min(context.sampleRate * 0.45, targetCutoff),
    options.startTime + Math.max(0.025, timing.attackSeconds * profile.brightnessBloom),
  );
  vibrato.frequency.setValueAtTime(profile.vibratoRate, options.startTime);
  vibratoDepth.gain.setValueAtTime(0, options.startTime);
  vibratoDepth.gain.setValueAtTime(0, options.startTime + 0.18);
  vibratoDepth.gain.linearRampToValueAtTime(
    profile.vibratoDepth * (0.62 + timing.velocity * 0.38),
    options.startTime + 0.62,
  );
  vibrato.connect(vibratoDepth);
  nodes.push(vibratoDepth);

  for (const { definition, amplitude } of partials) {
    const partialFrequency = frequency * definition.ratio;
    if (partialFrequency >= context.sampleRate * 0.45) continue;
    const oscillator = context.createOscillator();
    const partialGain = context.createGain();
    const velocityTilt = calibratedBrightness(definition.ratio, timing.velocity, profile.register === "brass" ? 1.65 : 0.62);
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(partialFrequency, options.startTime);
    oscillator.detune.setValueAtTime(profile.attackBendCents, options.startTime);
    oscillator.detune.linearRampToValueAtTime(
      0,
      options.startTime + Math.max(0.025, timing.attackSeconds * 0.85),
    );
    vibratoDepth.connect(oscillator.detune);
    scheduleGainEnvelope(
      partialGain.gain,
      options.startTime,
      energy * amplitude * velocityTilt,
      timing,
      definition.attackScale,
      definition.decayScale,
      definition.sustainScale,
      "linear",
    );
    oscillator.connect(partialGain);
    partialGain.connect(body.input);
    oscillator.start(options.startTime);
    oscillator.stop(timing.endTime);
    sources.push(oscillator);
    nodes.push(partialGain);
  }

  const breath = context.createBufferSource();
  const breathFilter = context.createBiquadFilter();
  const breathGain = context.createGain();
  breath.buffer = sharedNoiseBuffer(context);
  breath.loop = true;
  breathFilter.type = profile.noiseType;
  breathFilter.frequency.value = Math.min(context.sampleRate * 0.42, profile.noiseFrequency + frequency * 0.18);
  breathFilter.Q.value = profile.noiseQ;
  scheduleGainEnvelope(
    breathGain.gain,
    options.startTime,
    profile.noiseLevel * (0.28 + timing.velocity * 0.72) * timing.outputGain,
    timing,
    0.31,
    0.54,
    profile.register === "flute" ? 0.58 : 0.28,
    "linear",
  );
  breath.connect(breathFilter);
  breathFilter.connect(breathGain);
  breathGain.connect(body.input);
  breath.start(options.startTime, (options.pitch * 0.007 + options.startTime * 0.117) % breath.buffer.duration);
  breath.stop(timing.endTime);
  vibrato.start(options.startTime);
  vibrato.stop(timing.endTime);
  sources.push(breath, vibrato);
  nodes.push(breathFilter, breathGain);

  return {
    sources,
    nodes,
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}

export function scheduleOrchestralInstrumentVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  presetId: OrchestralPresetId,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice {
  switch (presetId) {
    case "string-ensemble": return scheduleBowedVoice(context, destination, options, BOWED_PROFILES[presetId]);
    case "violin":
    case "cello": return scheduleBowedVoice(context, destination, options, BOWED_PROFILES[presetId], ORCHESTRAL_SPECTRA[presetId]);
    case "brass":
    case "flute":
    case "clarinet": return scheduleWindVoice(context, destination, options, WIND_PROFILES[presetId]);
  }
}
