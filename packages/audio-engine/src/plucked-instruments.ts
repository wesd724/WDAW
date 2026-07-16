import type { ScheduledInstrumentVoice } from "./scheduled-voice";
import type { SynthPresetId } from "./synth-presets";
import {
  connectBody,
  frequencyForPitch,
  scheduleGainEnvelope,
  voiceTiming,
  type BodyFilterDefinition,
  type ModeledInstrumentVoiceOptions,
} from "./modeled-voice";

type PluckedPresetId = Extract<SynthPresetId, "harpsichord" | "acoustic-bass" | "plucked-string">;

interface PluckedProfile {
  readonly gain: number;
  readonly courseDetunes: readonly number[];
  readonly loopFeedback: number;
  readonly loopCutoff: number;
  readonly excitationBrightness: number;
  readonly pickPosition: number;
  readonly pickupHighpass: number;
  readonly bodyCutoff: number;
  readonly bodyFilters: readonly BodyFilterDefinition[];
  readonly attackScale: number;
  readonly decayScale: number;
  readonly sustainScale: number;
}

const PROFILES: Readonly<Record<PluckedPresetId, PluckedProfile>> = {
  harpsichord: {
    gain: 0.13,
    courseDetunes: [-1.2, 1.2],
    loopFeedback: 0.995,
    loopCutoff: 15_000,
    excitationBrightness: 0.92,
    pickPosition: 0.14,
    pickupHighpass: 120,
    bodyCutoff: 13_500,
    bodyFilters: [
      { frequency: 430, gain: 3.5, q: 0.8 },
      { frequency: 1_650, gain: 2.8, q: 0.92 },
      { frequency: 4_200, gain: 2.2, q: 0.75 },
    ],
    attackScale: 0.45,
    decayScale: 0.74,
    sustainScale: 2.2,
  },
  "acoustic-bass": {
    gain: 0.18,
    courseDetunes: [0],
    loopFeedback: 0.998,
    loopCutoff: 9_000,
    excitationBrightness: 0.34,
    pickPosition: 0.2,
    pickupHighpass: 28,
    bodyCutoff: 5_200,
    bodyFilters: [
      { frequency: 92, gain: 4.6, q: 0.84 },
      { frequency: 210, gain: 3.5, q: 0.92 },
      { frequency: 610, gain: 2.2, q: 0.78 },
      { frequency: 1_600, gain: -2.8, q: 0.7 },
    ],
    attackScale: 0.72,
    decayScale: 1.22,
    sustainScale: 1.8,
  },
  "plucked-string": {
    gain: 0.145,
    courseDetunes: [0],
    loopFeedback: 0.9965,
    loopCutoff: 12_000,
    excitationBrightness: 0.68,
    pickPosition: 0.17,
    pickupHighpass: 72,
    bodyCutoff: 9_200,
    bodyFilters: [
      { frequency: 205, gain: 3.2, q: 0.75 },
      { frequency: 780, gain: 2.1, q: 0.82 },
      { frequency: 2_450, gain: 1.6, q: 0.88 },
    ],
    attackScale: 0.45,
    decayScale: 0.92,
    sustainScale: 1.8,
  },
};

const bufferCaches = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

function presetSeed(presetId: PluckedPresetId): number {
  switch (presetId) {
    case "harpsichord": return 0xa321_9857;
    case "acoustic-bass": return 0x67d4_21af;
    case "plucked-string": return 0xd85b_40c3;
  }
}

function stringBuffer(
  context: BaseAudioContext,
  presetId: PluckedPresetId,
  profile: PluckedProfile,
  pitch: number,
  velocity: number,
  courseIndex: number,
  frequency: number,
  durationSeconds: number,
): AudioBuffer {
  const durationBucket = Math.ceil(Math.max(0.5, durationSeconds) * 2) / 2;
  const velocityBucket = Math.round(velocity * 7);
  const key = `${presetId}:${pitch}:${velocityBucket}:${courseIndex}:${durationBucket}`;
  let cache = bufferCaches.get(context);
  if (!cache) {
    cache = new Map();
    bufferCaches.set(context, cache);
  }
  const cached = cache.get(key);
  if (cached) return cached;

  const frameCount = Math.ceil(durationBucket * context.sampleRate);
  const delayLength = Math.max(3, Math.round(context.sampleRate / frequency - 0.5));
  const ring = new Float32Array(delayLength);
  const raw = new Float32Array(delayLength);
  let seed = (presetSeed(presetId)
    ^ Math.imul(pitch + 1, 0x45d9_f3b)
    ^ Math.imul(courseIndex + 1, 0x27d4_eb2d)
    ^ Math.imul(velocityBucket + 1, 0x1656_67b1)) >>> 0;
  let excitationState = 0;
  for (let index = 0; index < delayLength; index += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const noise = (seed >>> 0) / 0xffff_ffff * 2 - 1;
    excitationState += profile.excitationBrightness * (noise - excitationState);
    raw[index] = excitationState;
  }
  const pickOffset = Math.max(1, Math.round(delayLength * profile.pickPosition));
  for (let index = 0; index < delayLength; index += 1) {
    const combed = raw[index]! - raw[(index + pickOffset) % delayLength]! * 0.72;
    ring[index] = combed * (0.38 + velocity ** 1.25 * 0.62);
  }

  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const output = buffer.getChannelData(0);
  const loopCoefficient = 1 - Math.exp(-2 * Math.PI * profile.loopCutoff / context.sampleRate);
  const feedback = Math.max(
    0.94,
    profile.loopFeedback - Math.max(0, pitch - 60) * 0.00004,
  );
  let filterState = 0;
  let ringIndex = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const current = ring[ringIndex]!;
    const next = ring[(ringIndex + 1) % delayLength]!;
    const averaged = (current + next) * 0.5;
    filterState += loopCoefficient * (averaged - filterState);
    ring[ringIndex] = filterState * feedback;
    output[frame] = current;
    ringIndex = (ringIndex + 1) % delayLength;
  }
  cache.set(key, buffer);
  if (cache.size > 32) {
    const oldestKey = cache.keys().next().value;
    if (typeof oldestKey === "string") cache.delete(oldestKey);
  }
  return buffer;
}

/** 녹음 샘플 대신 안정된 Karplus–Strong 지연선으로 현의 왕복 반사와 감쇠를 계산합니다. */
export function schedulePluckedInstrumentVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  presetId: PluckedPresetId,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice {
  const profile = PROFILES[presetId];
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const outputEnvelope = context.createGain();
  const body = connectBody(
    context,
    outputEnvelope,
    profile.bodyCutoff * (0.72 + timing.velocity * 0.36),
    profile.bodyFilters,
  );
  outputEnvelope.connect(destination);
  scheduleGainEnvelope(
    outputEnvelope.gain,
    options.startTime,
    profile.gain * (0.18 + timing.velocity ** 1.3 * 0.82) * timing.outputGain,
    timing,
    profile.attackScale,
    profile.decayScale,
    profile.sustainScale,
  );

  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [outputEnvelope, ...body.nodes];
  const courseNormalization = 1 / Math.sqrt(profile.courseDetunes.length);
  const renderDuration = timing.endTime - options.startTime + 0.05;

  for (const [courseIndex, detune] of profile.courseDetunes.entries()) {
    const courseFrequency = frequency * 2 ** (detune / 1_200);
    const source = context.createBufferSource();
    const pickup = context.createBiquadFilter();
    const courseGain = context.createGain();
    source.buffer = stringBuffer(
      context,
      presetId,
      profile,
      options.pitch,
      timing.velocity,
      courseIndex,
      courseFrequency,
      renderDuration,
    );
    pickup.type = "highpass";
    pickup.frequency.value = profile.pickupHighpass;
    pickup.Q.value = 0.4;
    courseGain.gain.value = courseNormalization;
    source.connect(pickup);
    pickup.connect(courseGain);
    courseGain.connect(body.input);
    source.start(options.startTime);
    source.stop(timing.endTime);
    sources.push(source);
    nodes.push(pickup, courseGain);
  }

  return {
    sources,
    nodes,
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}
