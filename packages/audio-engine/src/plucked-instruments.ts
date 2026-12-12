import { BASS_SPECTRA } from "./acoustic-reference-data";
import { energyNormalization, orchestralAmplitude } from "./acoustic-spectrum";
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
const MAX_RENDER_SECONDS = 8;

function presetSeed(presetId: PluckedPresetId): number {
  switch (presetId) {
    case "harpsichord": return 0xa321_9857;
    case "acoustic-bass": return 0x67d4_21af;
    case "plucked-string": return 0xd85b_40c3;
  }
}

function matchBassExcitation(ring: Float32Array, pitch: number, strike: number): void {
  // 피치가 낮은 현도 첫 몇 배음이 충분히 들리도록 초기 변위만 보정합니다.
  // 지연선과 손실 필터가 이후의 조율과 감쇠를 계산합니다.
  const influence = 0.5 * Math.max(0, Math.min(1, (pitch - 21) / 7, (60 - pitch) / 8));
  if (influence === 0) return;
  const amplitudes = Array.from({ length: Math.min(6, Math.floor((ring.length - 1) / 2)) }, (_, index) => {
    const harmonic = index + 1;
    return orchestralAmplitude(BASS_SPECTRA, pitch, index)
      * (0.62 + strike * 0.38) ** Math.log2(harmonic);
  });
  const normalization = energyNormalization(amplitudes);
  for (const [index, target] of amplitudes.entries()) {
    const harmonic = index + 1;
    const angle = 2 * Math.PI * harmonic / ring.length;
    let real = 0;
    let imaginary = 0;
    for (let sample = 0; sample < ring.length; sample += 1) {
      real += ring[sample]! * Math.cos(sample * angle);
      imaginary += ring[sample]! * Math.sin(sample * angle);
    }
    const amplitude = 2 * Math.hypot(real, imaginary) / ring.length;
    const phase = Math.atan2(imaginary, real);
    const delta = influence * (0.43 * target * normalization - amplitude);
    for (let sample = 0; sample < ring.length; sample += 1) {
      ring[sample] = ring[sample]! + delta * Math.cos(sample * angle - phase);
    }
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
  const durationBucket = Math.min(MAX_RENDER_SECONDS, Math.ceil(Math.max(0.5, durationSeconds) * 2) / 2);
  const velocityBucket = Math.round(velocity * 7);
  const strike = velocityBucket / 7;
  const key = `${presetId}:${pitch}:${velocityBucket}:${courseIndex}:${durationBucket}`;
  let cache = bufferCaches.get(context);
  if (!cache) {
    cache = new Map();
    bufferCaches.set(context, cache);
  }
  const cached = cache.get(key);
  if (cached) return cached;

  const frameCount = Math.ceil(durationBucket * context.sampleRate);
  const angularFrequency = 2 * Math.PI * frequency / context.sampleRate;
  // 베이스를 실제 음역보다 높게 연주해도 손실 필터가 기본음까지 지우지 않도록 합니다.
  const loopCutoff = presetId === "acoustic-bass"
    ? Math.min(context.sampleRate * 0.4, Math.max(profile.loopCutoff, frequency * 5))
    : profile.loopCutoff;
  const loopCoefficient = 1 - Math.exp(-2 * Math.PI * loopCutoff / context.sampleRate);
  const pole = 1 - loopCoefficient;
  const filterDelay = Math.atan2(pole * Math.sin(angularFrequency), 1 - pole * Math.cos(angularFrequency)) / angularFrequency;
  const idealDelay = context.sampleRate / frequency - 0.5 - filterDelay;
  const delayLength = Math.max(3, Math.floor(idealDelay));
  // 평균·손실 필터의 위상 지연과 정수 버퍼의 잔여 지연을 기본음에서 보정한다.
  const fractionalDelay = Math.max(0, idealDelay - delayLength);
  const tanRatio = Math.tan(angularFrequency * fractionalDelay / 2) / Math.tan(angularFrequency / 2);
  const allpass = (1 - tanRatio) / (1 + tanRatio);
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
    excitationState += profile.excitationBrightness * (0.57 + 0.43 * strike) * (noise - excitationState);
    raw[index] = excitationState;
  }
  const pickOffset = Math.max(1, Math.round(delayLength * profile.pickPosition));
  const pickPhase = pickOffset / delayLength;
  const displacementMix = presetId === "acoustic-bass" ? 0.74 : presetId === "plucked-string" ? 0.44 : 0.23;
  let mean = 0;
  for (let index = 0; index < delayLength; index += 1) {
    const combed = raw[index]! - raw[(index + pickOffset) % delayLength]! * 0.72;
    const phase = index / delayLength;
    const displacement = phase < pickPhase ? phase / pickPhase : (1 - phase) / (1 - pickPhase);
    ring[index] = (combed * (1 - displacementMix) + (displacement - 0.5) * displacementMix)
      * (0.58 + strike * 0.42);
    mean += ring[index]!;
  }
  for (let index = 0; index < delayLength; index += 1) ring[index] = ring[index]! - mean / delayLength;
  if (presetId === "acoustic-bass") matchBassExcitation(ring, pitch, strike);

  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const output = buffer.getChannelData(0);
  const feedback = Math.max(
    0.94,
    profile.loopFeedback - Math.max(0, pitch - 60) * 0.00004,
  );
  let filterState = 0;
  let ringIndex = 0;
  let previous = ring[delayLength - 1]!;
  let allpassInput = 0;
  let allpassOutput = 0;
  const fadeFrames = Math.ceil(context.sampleRate * 0.15);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const current = ring[ringIndex]!;
    const averaged = (current + previous) * 0.5;
    previous = current;
    filterState += loopCoefficient * (averaged - filterState);
    const corrected = fractionalDelay < 0.0001 ? filterState : allpass * (filterState - allpassOutput) + allpassInput;
    allpassInput = filterState;
    allpassOutput = corrected;
    ring[ringIndex] = corrected * feedback;
    const fade = durationBucket === MAX_RENDER_SECONDS ? Math.min(1, (frameCount - 1 - frame) / fadeFrames) : 1;
    output[frame] = current * fade;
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
