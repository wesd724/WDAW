import type { SynthEnvelopeSettings, SynthPresetId } from "./synth-presets";

export const PHYSICAL_MODEL_PROCESSOR_NAME = "wdaw-physical-model";
export const PHYSICAL_MODEL_MAX_VOICES = 48;

export type SynthesisEngineMode = "reference" | "physical";

export type PhysicalModelKind =
  | "piano"
  | "bowed-string"
  | "reed"
  | "lip-reed"
  | "air-jet"
  | "plucked-string";

export interface PhysicalModelDescriptor {
  readonly kind: PhysicalModelKind;
  readonly variant: number;
}

export interface PhysicalVoiceSchedule {
  readonly pitch: number;
  readonly velocity: number;
  readonly startTime: number;
  readonly durationSeconds: number;
  readonly pedalHoldSeconds: number;
  readonly envelope: SynthEnvelopeSettings;
  readonly gain: number;
}

export interface PhysicalScheduleMessage {
  readonly type: "schedule";
  readonly descriptor: PhysicalModelDescriptor;
  readonly pitch: number;
  readonly velocity: number;
  readonly startFrame: number;
  readonly releaseFrame: number;
  readonly endFrame: number;
  readonly attackFrames: number;
  readonly decayFrames: number;
  readonly sustainLevel: number;
  readonly releaseFrames: number;
  readonly gain: number;
  readonly pedalHeld: boolean;
}

export interface PhysicalResetMessage {
  readonly type: "reset";
}

export type PhysicalModelMessage = PhysicalScheduleMessage | PhysicalResetMessage;

export function physicalModelDescriptor(presetId: SynthPresetId): PhysicalModelDescriptor | undefined {
  switch (presetId) {
    case "grand-piano": return { kind: "piano", variant: 0 };
    case "soft-piano": return { kind: "piano", variant: 1 };
    case "bright-piano": return { kind: "piano", variant: 2 };
    case "violin": return { kind: "bowed-string", variant: 0 };
    case "cello": return { kind: "bowed-string", variant: 1 };
    case "string-ensemble": return { kind: "bowed-string", variant: 2 };
    case "clarinet": return { kind: "reed", variant: 0 };
    case "brass": return { kind: "lip-reed", variant: 0 };
    case "flute": return { kind: "air-jet", variant: 0 };
    case "plucked-string": return { kind: "plucked-string", variant: 0 };
    case "acoustic-bass": return { kind: "plucked-string", variant: 1 };
    case "harpsichord": return { kind: "plucked-string", variant: 2 };
    case "electric-piano":
    case "organ":
    case "celesta":
    case "synth-bass":
    case "analog-lead":
    case "warm-pad":
    case "bell": return undefined;
  }
}

export function supportsPhysicalModel(presetId: SynthPresetId): boolean {
  return physicalModelDescriptor(presetId) !== undefined;
}
