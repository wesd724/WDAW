import type { DrumSound } from "@wdaw/audio-engine";

export interface DrumVoiceDefinition {
  readonly pitch: number;
  readonly sound: DrumSound;
  readonly label: string;
  readonly color: string;
}

/** General MIDI 음정 번호를 WDAW의 절차적 드럼 음색에 대응시킵니다. */
export const DRUM_VOICES: readonly DrumVoiceDefinition[] = [
  { pitch: 36, sound: "kick", label: "킥", color: "#f38ba8" },
  { pitch: 39, sound: "clap", label: "클랩", color: "#fab387" },
  { pitch: 42, sound: "closed-hat", label: "하이햇", color: "#f9e2af" },
  { pitch: 38, sound: "snare", label: "스네어", color: "#89b4fa" },
  { pitch: 45, sound: "tom", label: "탐", color: "#c6a0f6" },
  { pitch: 49, sound: "cymbal", label: "심벌", color: "#8bd5ca" },
];

const VOICE_BY_PITCH = new Map(DRUM_VOICES.map((voice) => [voice.pitch, voice]));

export function drumVoiceForPitch(pitch: number): DrumVoiceDefinition | undefined {
  return VOICE_BY_PITCH.get(pitch);
}
