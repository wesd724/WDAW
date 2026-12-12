import type { SynthEnvelopeSettings } from "./synth-presets";

export interface ModeledInstrumentVoiceOptions {
  readonly pitch: number;
  readonly velocity: number;
  readonly startTime: number;
  readonly durationSeconds: number;
  readonly pedalHoldSeconds: number;
  readonly envelope: SynthEnvelopeSettings;
  readonly gain?: number;
}

export interface BodyFilterDefinition {
  readonly frequency: number;
  readonly gain: number;
  readonly q: number;
}

export interface VoiceTiming {
  readonly velocity: number;
  readonly outputGain: number;
  readonly attackSeconds: number;
  readonly decaySeconds: number;
  readonly sustainLevel: number;
  readonly releaseSeconds: number;
  readonly releaseStart: number;
  readonly endTime: number;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function frequencyForPitch(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

export function voiceTiming(options: ModeledInstrumentVoiceOptions): VoiceTiming {
  const releaseSeconds = clamp(options.envelope.releaseSeconds, 0.02, 10);
  const releaseStart = options.startTime
    + Math.max(0.04, options.durationSeconds)
    + Math.max(0, options.pedalHoldSeconds);
  return {
    velocity: clamp(options.velocity / 127, 0.001, 1),
    outputGain: clamp(options.gain ?? 1, 0, 1),
    attackSeconds: clamp(options.envelope.attackSeconds, 0.001, 5),
    decaySeconds: clamp(options.envelope.decaySeconds, 0.02, 10),
    sustainLevel: clamp(options.envelope.sustainLevel, 0.0001, 1),
    releaseSeconds,
    releaseStart,
    endTime: releaseStart + releaseSeconds,
  };
}

export function sharedNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  const cached = noiseBuffers.get(context);
  if (cached) return cached;

  const frameCount = Math.ceil(context.sampleRate * 2);
  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let seed = 0x5f37_59df;
  for (let index = 0; index < frameCount; index += 1) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    channel[index] = seed / 0xffff_ffff * 2 - 1;
  }
  noiseBuffers.set(context, buffer);
  return buffer;
}

export function connectBody(
  context: BaseAudioContext,
  destination: AudioNode,
  lowpassFrequency: number,
  bodyFilters: readonly BodyFilterDefinition[],
): {
  readonly input: GainNode;
  readonly lowpass: BiquadFilterNode;
  readonly filters: readonly BiquadFilterNode[];
  readonly output: AudioNode;
  readonly nodes: readonly AudioNode[];
} {
  const input = context.createGain();
  const lowpass = context.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = Math.min(context.sampleRate * 0.45, lowpassFrequency);
  lowpass.Q.value = 0.45;
  input.connect(lowpass);

  const nodes: AudioNode[] = [input, lowpass];
  const filters = [lowpass];
  let output: AudioNode = lowpass;
  for (const definition of bodyFilters) {
    const filter = context.createBiquadFilter();
    filter.type = "peaking";
    filter.frequency.value = definition.frequency;
    filter.gain.value = definition.gain;
    filter.Q.value = definition.q;
    output.connect(filter);
    output = filter;
    nodes.push(filter);
    filters.push(filter);
  }
  output.connect(destination);
  return { input, lowpass, filters, output, nodes };
}

export function scheduleGainEnvelope(
  parameter: AudioParam,
  startTime: number,
  peak: number,
  timing: VoiceTiming,
  attackScale = 1,
  decayScale = 1,
  sustainScale = 1,
  attackShape: "exponential" | "linear" = "exponential",
): void {
  const silence = 0.000001;
  const safePeak = Math.max(silence, peak);
  const attackSeconds = Math.max(0.001, timing.attackSeconds * attackScale);
  const decaySeconds = Math.max(0.02, timing.decaySeconds * decayScale);
  const attackEnd = startTime + attackSeconds;
  const decayEnd = attackEnd + decaySeconds;
  const sustain = Math.max(silence, safePeak * timing.sustainLevel * sustainScale);
  parameter.setValueAtTime(silence, startTime);
  const rampAttack = (level: number, end: number) => {
    if (attackShape === "linear") parameter.linearRampToValueAtTime(level, end);
    else parameter.exponentialRampToValueAtTime(level, end);
  };

  if (timing.releaseStart <= attackEnd) {
    const progress = clamp((timing.releaseStart - startTime) / attackSeconds, 0, 1);
    const releaseLevel = attackShape === "linear"
      ? silence + (safePeak - silence) * progress
      : silence * (safePeak / silence) ** progress;
    rampAttack(Math.max(silence, releaseLevel), timing.releaseStart);
  } else {
    rampAttack(safePeak, attackEnd);
    if (timing.releaseStart <= decayEnd) {
      const progress = clamp((timing.releaseStart - attackEnd) / decaySeconds, 0, 1);
      const releaseLevel = safePeak * (sustain / safePeak) ** progress;
      parameter.exponentialRampToValueAtTime(Math.max(silence, releaseLevel), timing.releaseStart);
    } else {
      parameter.exponentialRampToValueAtTime(sustain, decayEnd);
      parameter.setValueAtTime(sustain, timing.releaseStart);
    }
  }
  parameter.exponentialRampToValueAtTime(silence, timing.endTime);
}
