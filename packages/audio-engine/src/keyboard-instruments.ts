import type { ScheduledInstrumentVoice } from "./scheduled-voice";
import type { SynthPresetId } from "./synth-presets";
import {
  clamp,
  connectBody,
  frequencyForPitch,
  scheduleGainEnvelope,
  sharedNoiseBuffer,
  voiceTiming,
  type ModeledInstrumentVoiceOptions,
} from "./modeled-voice";

type KeyboardPresetId = Extract<SynthPresetId, "electric-piano" | "organ" | "synth-bass">;

function scheduleElectricPianoVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice {
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const panner = context.createStereoPanner();
  const outputEnvelope = context.createGain();
  const body = connectBody(context, panner, 10_500, [
    { frequency: 620, gain: 2.8, q: 0.82 },
    { frequency: 2_150, gain: 2.2, q: 0.95 },
    { frequency: 4_800, gain: -1.8, q: 0.72 },
  ]);
  const carrier = context.createOscillator();
  const modulator = context.createOscillator();
  const modulationDepth = context.createGain();
  const tine = context.createOscillator();
  const tineGain = context.createGain();
  const damper = context.createGain();
  const velocityEnergy = 0.13 * (0.16 + timing.velocity ** 1.45 * 0.84) * timing.outputGain;

  panner.pan.value = clamp((options.pitch - 64) / 78, -0.38, 0.38);
  panner.connect(outputEnvelope);
  outputEnvelope.connect(destination);
  scheduleGainEnvelope(
    outputEnvelope.gain,
    options.startTime,
    velocityEnergy,
    timing,
    0.7,
    1.05,
    0.82,
  );

  const register = clamp((options.pitch - 45) / 48, 0, 1);
  const tineFrequency = Math.min(context.sampleRate * 0.42, frequency * (6.98 + register * 0.38));
  carrier.type = "sine";
  carrier.frequency.setValueAtTime(frequency, options.startTime);
  modulator.type = "sine";
  modulator.frequency.setValueAtTime(tineFrequency, options.startTime);
  modulationDepth.gain.setValueAtTime(
    tineFrequency * (0.08 + timing.velocity ** 2 * 0.45) * (1 - register * 0.45),
    options.startTime,
  );
  modulationDepth.gain.exponentialRampToValueAtTime(
    Math.max(0.001, tineFrequency * 0.002),
    options.startTime + 0.15 + timing.velocity * 0.19,
  );
  modulator.connect(modulationDepth);
  modulationDepth.connect(carrier.frequency);
  damper.gain.setValueAtTime(1, options.startTime);
  damper.gain.setTargetAtTime(0.025, options.startTime, 0.6 + (1 - register) * 1.2);
  carrier.connect(damper);
  damper.connect(body.input);

  tine.type = "sine";
  tine.frequency.setValueAtTime(frequency * 2.006, options.startTime);
  tineGain.gain.setValueAtTime(0.1 + timing.velocity * 0.18, options.startTime);
  tineGain.gain.exponentialRampToValueAtTime(0.0001, options.startTime + 0.32 + timing.velocity * 0.25);
  tine.connect(tineGain);
  tineGain.connect(damper);

  carrier.start(options.startTime);
  carrier.stop(timing.endTime);
  modulator.start(options.startTime);
  modulator.stop(timing.endTime);
  tine.start(options.startTime);
  tine.stop(timing.endTime);

  return {
    sources: [carrier, modulator, tine],
    nodes: [panner, outputEnvelope, ...body.nodes, modulationDepth, tineGain, damper],
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}

const ORGAN_DRAWBARS = [
  { ratio: 0.5, level: 0.52 },
  { ratio: 1.5, level: 0.2 },
  { ratio: 1, level: 1 },
  { ratio: 2, level: 0.64 },
  { ratio: 3, level: 0.31 },
  { ratio: 4, level: 0.19 },
  { ratio: 5, level: 0.12 },
  { ratio: 6, level: 0.075 },
  { ratio: 8, level: 0.045 },
] as const;

function scheduleOrganVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice {
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const panner = context.createStereoPanner();
  const outputEnvelope = context.createGain();
  const highpass = context.createBiquadFilter();
  const lowpass = context.createBiquadFilter();
  const scanner = context.createOscillator();
  const scannerDepth = context.createGain();
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [panner, outputEnvelope, highpass, lowpass, scannerDepth];
  const drawbarNormalization = 0.052 * (0.28 + timing.velocity * 0.72) * timing.outputGain;

  panner.pan.value = clamp((options.pitch - 64) / 86, -0.28, 0.28);
  highpass.type = "highpass";
  highpass.frequency.value = 42;
  highpass.Q.value = 0.4;
  lowpass.type = "lowpass";
  lowpass.frequency.value = Math.min(context.sampleRate * 0.45, 5_700 + timing.velocity * 2_300);
  lowpass.Q.value = 0.55;
  highpass.connect(lowpass);
  lowpass.connect(panner);
  panner.connect(outputEnvelope);
  outputEnvelope.connect(destination);
  scheduleGainEnvelope(outputEnvelope.gain, options.startTime, 1, timing, 0.72, 0.72, 1);

  scanner.type = "sine";
  scanner.frequency.setValueAtTime(6.1, options.startTime);
  scannerDepth.gain.value = 2.8;
  scanner.connect(scannerDepth);

  for (const definition of ORGAN_DRAWBARS) {
    if (frequency * definition.ratio >= context.sampleRate * 0.45) continue;
    const oscillator = context.createOscillator();
    const drawbarGain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency * definition.ratio, options.startTime);
    drawbarGain.gain.value = drawbarNormalization * definition.level;
    scannerDepth.connect(oscillator.detune);
    oscillator.connect(drawbarGain);
    drawbarGain.connect(highpass);
    oscillator.start(options.startTime);
    oscillator.stop(timing.endTime);
    sources.push(oscillator);
    nodes.push(drawbarGain);
  }

  const percussion = context.createOscillator();
  const percussionGain = context.createGain();
  percussion.type = "sine";
  percussion.frequency.setValueAtTime(frequency * 3, options.startTime);
  percussionGain.gain.setValueAtTime(drawbarNormalization * 0.46, options.startTime);
  percussionGain.gain.exponentialRampToValueAtTime(0.0001, options.startTime + 0.48);
  percussion.connect(percussionGain);
  percussionGain.connect(highpass);
  percussion.start(options.startTime);
  percussion.stop(timing.endTime);
  sources.push(percussion);
  nodes.push(percussionGain);

  const click = context.createBufferSource();
  const clickFilter = context.createBiquadFilter();
  const clickGain = context.createGain();
  click.buffer = sharedNoiseBuffer(context);
  clickFilter.type = "highpass";
  clickFilter.frequency.value = 3_800;
  clickFilter.Q.value = 0.5;
  clickGain.gain.setValueAtTime(0.012 * timing.velocity * timing.outputGain, options.startTime);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, options.startTime + 0.012);
  click.connect(clickFilter);
  clickFilter.connect(clickGain);
  clickGain.connect(highpass);
  click.start(options.startTime, (options.pitch % 9) * 0.011);
  click.stop(options.startTime + 0.016);
  scanner.start(options.startTime);
  scanner.stop(timing.endTime);
  sources.push(click, scanner);
  nodes.push(clickFilter, clickGain);

  return {
    sources,
    nodes,
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}

function scheduleSynthBassVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice {
  const timing = voiceTiming(options);
  const frequency = frequencyForPitch(options.pitch);
  const panner = context.createStereoPanner();
  const filter = context.createBiquadFilter();
  const outputEnvelope = context.createGain();
  const saw = context.createOscillator();
  const square = context.createOscillator();
  const sub = context.createOscillator();
  const sawGain = context.createGain();
  const squareGain = context.createGain();
  const subGain = context.createGain();
  const peak = 0.075 * (0.18 + timing.velocity ** 1.35 * 0.82) * timing.outputGain;
  const filterPeak = Math.min(context.sampleRate * 0.42, 450 + frequency * 1.7 + timing.velocity ** 1.5 * 2_850);
  const filterSustain = 155 + frequency * 0.75 + timing.velocity * 510;

  panner.pan.value = 0;
  filter.type = "lowpass";
  filter.Q.value = 1.9 + timing.velocity * 2.5;
  filter.frequency.setValueAtTime(120, options.startTime);
  filter.frequency.exponentialRampToValueAtTime(filterPeak, options.startTime + Math.max(0.008, timing.attackSeconds));
  filter.frequency.exponentialRampToValueAtTime(
    filterSustain,
    options.startTime + Math.max(0.08, timing.attackSeconds + timing.decaySeconds),
  );
  saw.connect(sawGain);
  square.connect(squareGain);
  sub.connect(subGain);
  sawGain.connect(filter);
  squareGain.connect(filter);
  subGain.connect(filter);
  filter.connect(panner);
  panner.connect(outputEnvelope);
  outputEnvelope.connect(destination);
  scheduleGainEnvelope(outputEnvelope.gain, options.startTime, peak, timing, 0.8, 0.9, 1);

  saw.type = "sawtooth";
  saw.frequency.setValueAtTime(frequency, options.startTime);
  saw.detune.setValueAtTime(7, options.startTime);
  saw.detune.linearRampToValueAtTime(0, options.startTime + 0.035);
  square.type = "square";
  square.frequency.setValueAtTime(frequency, options.startTime);
  square.detune.value = -5;
  sub.type = "sine";
  sub.frequency.setValueAtTime(frequency * 0.5, options.startTime);
  sawGain.gain.value = 0.55;
  squareGain.gain.value = 0.22;
  subGain.gain.value = 0.72;
  saw.start(options.startTime);
  square.start(options.startTime);
  sub.start(options.startTime);
  saw.stop(timing.endTime);
  square.stop(timing.endTime);
  sub.stop(timing.endTime);

  return {
    sources: [saw, square, sub],
    nodes: [panner, filter, outputEnvelope, sawGain, squareGain, subGain],
    tailSeconds: options.pedalHoldSeconds + timing.releaseSeconds,
  };
}

export function scheduleKeyboardInstrumentVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  presetId: KeyboardPresetId,
  options: ModeledInstrumentVoiceOptions,
): ScheduledInstrumentVoice {
  switch (presetId) {
    case "electric-piano": return scheduleElectricPianoVoice(context, destination, options);
    case "organ": return scheduleOrganVoice(context, destination, options);
    case "synth-bass": return scheduleSynthBassVoice(context, destination, options);
  }
}
