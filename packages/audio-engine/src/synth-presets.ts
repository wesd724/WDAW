export type SynthPresetId =
  | "grand-piano"
  | "soft-piano"
  | "bright-piano"
  | "electric-piano"
  | "organ"
  | "harpsichord"
  | "celesta"
  | "acoustic-bass"
  | "synth-bass"
  | "plucked-string"
  | "string-ensemble"
  | "violin"
  | "cello"
  | "brass"
  | "flute"
  | "clarinet"
  | "analog-lead"
  | "warm-pad"
  | "bell";

interface SynthPartial {
  readonly ratio: number;
  readonly level: number;
  readonly waveform: OscillatorType;
}

export interface SynthPreset {
  readonly id: SynthPresetId;
  readonly attackSeconds: number;
  readonly releaseSeconds: number;
  readonly decayLevel: number;
  readonly masterGain: number;
  readonly sustainMinimumSeconds: number;
  readonly sustainMaximumSeconds: number;
  readonly partials: readonly SynthPartial[];
}

export interface SynthEnvelopeSettings {
  readonly attackSeconds: number;
  readonly decaySeconds: number;
  readonly sustainLevel: number;
  readonly releaseSeconds: number;
}

const sine = (ratio: number, level: number): SynthPartial => ({ ratio, level, waveform: "sine" });
const triangle = (ratio: number, level: number): SynthPartial => ({ ratio, level, waveform: "triangle" });
const square = (ratio: number, level: number): SynthPartial => ({ ratio, level, waveform: "square" });
const saw = (ratio: number, level: number): SynthPartial => ({ ratio, level, waveform: "sawtooth" });

export const SYNTH_PRESETS: Readonly<Record<SynthPresetId, SynthPreset>> = {
  "grand-piano": { id: "grand-piano", attackSeconds: 0.004, releaseSeconds: 0.68, decayLevel: 0.32, masterGain: 0.16, sustainMinimumSeconds: 1.8, sustainMaximumSeconds: 4.5, partials: [sine(1, 1)] },
  "soft-piano": { id: "soft-piano", attackSeconds: 0.012, releaseSeconds: 0.72, decayLevel: 0.22, masterGain: 0.2, sustainMinimumSeconds: 1.35, sustainMaximumSeconds: 3.2, partials: [sine(1, 1), sine(2.003, 0.16), sine(3.009, 0.045), sine(4.018, 0.018)] },
  "bright-piano": { id: "bright-piano", attackSeconds: 0.0015, releaseSeconds: 0.24, decayLevel: 0.12, masterGain: 0.17, sustainMinimumSeconds: 0.8, sustainMaximumSeconds: 2, partials: [triangle(1, 1), sine(2.01, 0.28), sine(3.02, 0.12), sine(5.04, 0.045)] },
  "electric-piano": { id: "electric-piano", attackSeconds: 0.009, releaseSeconds: 0.3, decayLevel: 0.34, masterGain: 0.17, sustainMinimumSeconds: 1.2, sustainMaximumSeconds: 3, partials: [sine(1, 1), sine(2, 0.18), sine(3.99, 0.11), sine(7.01, 0.025)] },
  organ: { id: "organ", attackSeconds: 0.018, releaseSeconds: 0.18, decayLevel: 0.92, masterGain: 0.105, sustainMinimumSeconds: 0.5, sustainMaximumSeconds: 1.4, partials: [sine(1, 1), sine(2, 0.5), sine(3, 0.24), sine(4, 0.14)] },
  harpsichord: { id: "harpsichord", attackSeconds: 0.002, releaseSeconds: 0.06, decayLevel: 0.07, masterGain: 0.13, sustainMinimumSeconds: 0.25, sustainMaximumSeconds: 0.8, partials: [triangle(1, 1), square(2, 0.12), triangle(3, 0.3), triangle(5, 0.13)] },
  celesta: { id: "celesta", attackSeconds: 0.004, releaseSeconds: 0.45, decayLevel: 0.12, masterGain: 0.15, sustainMinimumSeconds: 1.4, sustainMaximumSeconds: 3.2, partials: [sine(1, 1), sine(2.5, 0.28), sine(4.02, 0.16), sine(6.7, 0.06)] },
  "acoustic-bass": { id: "acoustic-bass", attackSeconds: 0.012, releaseSeconds: 0.16, decayLevel: 0.28, masterGain: 0.18, sustainMinimumSeconds: 0.55, sustainMaximumSeconds: 1.2, partials: [triangle(1, 1), sine(2, 0.3), sine(3, 0.1)] },
  "synth-bass": { id: "synth-bass", attackSeconds: 0.008, releaseSeconds: 0.12, decayLevel: 0.68, masterGain: 0.1, sustainMinimumSeconds: 0.35, sustainMaximumSeconds: 0.9, partials: [saw(1, 1), square(0.5, 0.22), sine(2, 0.12)] },
  "plucked-string": { id: "plucked-string", attackSeconds: 0.002, releaseSeconds: 0.09, decayLevel: 0.06, masterGain: 0.12, sustainMinimumSeconds: 0.4, sustainMaximumSeconds: 1.1, partials: [triangle(1, 1), triangle(2, 0.45), triangle(3, 0.2), sine(5, 0.08)] },
  "string-ensemble": { id: "string-ensemble", attackSeconds: 0.19, releaseSeconds: 0.7, decayLevel: 0.78, masterGain: 0.075, sustainMinimumSeconds: 1.2, sustainMaximumSeconds: 3.5, partials: [saw(0.997, 0.45), saw(1.003, 0.45), triangle(2, 0.18)] },
  violin: { id: "violin", attackSeconds: 0.11, releaseSeconds: 0.34, decayLevel: 0.82, masterGain: 0.085, sustainMinimumSeconds: 0.8, sustainMaximumSeconds: 2.5, partials: [saw(1, 0.75), triangle(2, 0.28), sine(3, 0.13)] },
  cello: { id: "cello", attackSeconds: 0.14, releaseSeconds: 0.42, decayLevel: 0.84, masterGain: 0.09, sustainMinimumSeconds: 1, sustainMaximumSeconds: 2.8, partials: [saw(1, 0.68), triangle(2, 0.32), sine(3, 0.12)] },
  brass: { id: "brass", attackSeconds: 0.065, releaseSeconds: 0.25, decayLevel: 0.78, masterGain: 0.08, sustainMinimumSeconds: 0.5, sustainMaximumSeconds: 1.8, partials: [saw(1, 0.65), square(1, 0.22), saw(2, 0.18)] },
  flute: { id: "flute", attackSeconds: 0.075, releaseSeconds: 0.28, decayLevel: 0.88, masterGain: 0.16, sustainMinimumSeconds: 0.7, sustainMaximumSeconds: 2.1, partials: [sine(1, 1), sine(2, 0.08), sine(3, 0.025)] },
  clarinet: { id: "clarinet", attackSeconds: 0.055, releaseSeconds: 0.23, decayLevel: 0.86, masterGain: 0.105, sustainMinimumSeconds: 0.65, sustainMaximumSeconds: 2, partials: [square(1, 0.72), sine(3, 0.18), sine(5, 0.07)] },
  "analog-lead": { id: "analog-lead", attackSeconds: 0.018, releaseSeconds: 0.16, decayLevel: 0.76, masterGain: 0.075, sustainMinimumSeconds: 0.35, sustainMaximumSeconds: 1.4, partials: [saw(1, 0.7), square(1.004, 0.27), sine(2, 0.09)] },
  "warm-pad": { id: "warm-pad", attackSeconds: 0.42, releaseSeconds: 1.1, decayLevel: 0.86, masterGain: 0.065, sustainMinimumSeconds: 1.5, sustainMaximumSeconds: 4, partials: [triangle(0.997, 0.55), triangle(1.003, 0.55), sine(2, 0.18)] },
  bell: { id: "bell", attackSeconds: 0.003, releaseSeconds: 0.8, decayLevel: 0.08, masterGain: 0.14, sustainMinimumSeconds: 1.5, sustainMaximumSeconds: 3.8, partials: [sine(1, 0.8), sine(2.71, 0.42), sine(4.08, 0.25), sine(6.8, 0.12)] },
};

export function synthPreset(id: SynthPresetId): SynthPreset {
  return SYNTH_PRESETS[id];
}

export function defaultSynthEnvelope(id: SynthPresetId): SynthEnvelopeSettings {
  const preset = synthPreset(id);
  switch (id) {
    case "grand-piano": return { attackSeconds: 0.004, decaySeconds: 1.7, sustainLevel: 0.32, releaseSeconds: 0.68 };
    case "soft-piano": return { attackSeconds: 0.012, decaySeconds: 1.1, sustainLevel: 0.22, releaseSeconds: 0.72 };
    case "bright-piano": return { attackSeconds: 0.0015, decaySeconds: 0.52, sustainLevel: 0.12, releaseSeconds: 0.24 };
    case "electric-piano": return { attackSeconds: 0.009, decaySeconds: 0.9, sustainLevel: 0.34, releaseSeconds: 0.42 };
    case "harpsichord": return { attackSeconds: 0.002, decaySeconds: 0.32, sustainLevel: 0.08, releaseSeconds: 0.12 };
    case "celesta": return { attackSeconds: 0.004, decaySeconds: 0.8, sustainLevel: 0.1, releaseSeconds: 0.65 };
    case "acoustic-bass": return { attackSeconds: 0.012, decaySeconds: 0.45, sustainLevel: 0.22, releaseSeconds: 0.2 };
    case "plucked-string": return { attackSeconds: 0.002, decaySeconds: 0.42, sustainLevel: 0.08, releaseSeconds: 0.16 };
    case "bell": return { attackSeconds: 0.003, decaySeconds: 1.2, sustainLevel: 0.06, releaseSeconds: 0.9 };
    default: break;
  }
  return {
    attackSeconds: preset.attackSeconds,
    decaySeconds: preset.attackSeconds >= 0.1 ? 0.48 : preset.attackSeconds >= 0.05 ? 0.3 : 0.18,
    sustainLevel: preset.decayLevel,
    releaseSeconds: preset.releaseSeconds,
  };
}
