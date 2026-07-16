import type { DrumSound } from "@wdaw/audio-engine";
import type { PatternDocument } from "@wdaw/daw-model";

export type DrumVoiceCategory = "기본 드럼" | "탐" | "하이햇" | "심벌" | "라틴·월드" | "효과·퍼커션";

export const DRUM_VOICE_CATEGORIES: readonly DrumVoiceCategory[] = [
  "기본 드럼",
  "탐",
  "하이햇",
  "심벌",
  "라틴·월드",
  "효과·퍼커션",
];

export interface DrumVoiceDefinition {
  readonly pitch: number;
  readonly sound: DrumSound;
  readonly label: string;
  readonly category: DrumVoiceCategory;
  readonly color: string;
}

export const DEFAULT_DRUM_VOICE_PITCHES = [36, 39, 42, 38] as const;

/** General MIDI 타악기 음정 35–81을 WDAW의 절차적 합성 음색에 대응시킵니다. */
export const DRUM_VOICES: readonly DrumVoiceDefinition[] = [
  { pitch: 35, sound: "acoustic-bass-drum", label: "어쿠스틱 베이스 드럼", category: "기본 드럼", color: "#ed8796" },
  { pitch: 36, sound: "kick", label: "킥", category: "기본 드럼", color: "#f38ba8" },
  { pitch: 37, sound: "side-stick", label: "사이드 스틱", category: "기본 드럼", color: "#f5a97f" },
  { pitch: 38, sound: "snare", label: "스네어", category: "기본 드럼", color: "#89b4fa" },
  { pitch: 39, sound: "clap", label: "클랩", category: "기본 드럼", color: "#fab387" },
  { pitch: 40, sound: "electric-snare", label: "일렉트릭 스네어", category: "기본 드럼", color: "#8aadf4" },
  { pitch: 41, sound: "low-floor-tom", label: "낮은 플로어 탐", category: "탐", color: "#b7bdf8" },
  { pitch: 42, sound: "closed-hat", label: "하이햇 (닫힘)", category: "하이햇", color: "#f9e2af" },
  { pitch: 43, sound: "high-floor-tom", label: "높은 플로어 탐", category: "탐", color: "#c6a0f6" },
  { pitch: 44, sound: "pedal-hat", label: "하이햇 (페달)", category: "하이햇", color: "#eed49f" },
  { pitch: 45, sound: "low-tom", label: "낮은 탐", category: "탐", color: "#cba6f7" },
  { pitch: 46, sound: "open-hat", label: "하이햇 (열림)", category: "하이햇", color: "#f5e0a3" },
  { pitch: 47, sound: "low-mid-tom", label: "낮은 미드 탐", category: "탐", color: "#b4befe" },
  { pitch: 48, sound: "high-mid-tom", label: "높은 미드 탐", category: "탐", color: "#c6a0f6" },
  { pitch: 49, sound: "crash-1", label: "크래시 심벌 1", category: "심벌", color: "#8bd5ca" },
  { pitch: 50, sound: "high-tom", label: "높은 탐", category: "탐", color: "#b7bdf8" },
  { pitch: 51, sound: "ride-1", label: "라이드 심벌 1", category: "심벌", color: "#94e2d5" },
  { pitch: 52, sound: "china-cymbal", label: "차이나 심벌", category: "심벌", color: "#91d7e3" },
  { pitch: 53, sound: "ride-bell", label: "라이드 벨", category: "심벌", color: "#7dc4e4" },
  { pitch: 54, sound: "tambourine", label: "탬버린", category: "효과·퍼커션", color: "#a6da95" },
  { pitch: 55, sound: "splash-cymbal", label: "스플래시 심벌", category: "심벌", color: "#8bd5ca" },
  { pitch: 56, sound: "cowbell", label: "카우벨", category: "효과·퍼커션", color: "#f5bde6" },
  { pitch: 57, sound: "crash-2", label: "크래시 심벌 2", category: "심벌", color: "#91d7e3" },
  { pitch: 58, sound: "vibraslap", label: "비브라슬랩", category: "효과·퍼커션", color: "#f0c6c6" },
  { pitch: 59, sound: "ride-2", label: "라이드 심벌 2", category: "심벌", color: "#7dc4e4" },
  { pitch: 60, sound: "high-bongo", label: "높은 봉고", category: "라틴·월드", color: "#f5a97f" },
  { pitch: 61, sound: "low-bongo", label: "낮은 봉고", category: "라틴·월드", color: "#ee99a0" },
  { pitch: 62, sound: "mute-high-conga", label: "뮤트 높은 콩가", category: "라틴·월드", color: "#ed8796" },
  { pitch: 63, sound: "open-high-conga", label: "오픈 높은 콩가", category: "라틴·월드", color: "#f5a97f" },
  { pitch: 64, sound: "low-conga", label: "낮은 콩가", category: "라틴·월드", color: "#ee99a0" },
  { pitch: 65, sound: "high-timbale", label: "높은 팀발레", category: "라틴·월드", color: "#eed49f" },
  { pitch: 66, sound: "low-timbale", label: "낮은 팀발레", category: "라틴·월드", color: "#e5c890" },
  { pitch: 67, sound: "high-agogo", label: "높은 아고고", category: "라틴·월드", color: "#a6da95" },
  { pitch: 68, sound: "low-agogo", label: "낮은 아고고", category: "라틴·월드", color: "#8bd5ca" },
  { pitch: 69, sound: "cabasa", label: "카바사", category: "효과·퍼커션", color: "#c6a0f6" },
  { pitch: 70, sound: "maracas", label: "마라카스", category: "효과·퍼커션", color: "#b7bdf8" },
  { pitch: 71, sound: "short-whistle", label: "짧은 휘슬", category: "효과·퍼커션", color: "#8aadf4" },
  { pitch: 72, sound: "long-whistle", label: "긴 휘슬", category: "효과·퍼커션", color: "#7dc4e4" },
  { pitch: 73, sound: "short-guiro", label: "짧은 귀로", category: "라틴·월드", color: "#f5a97f" },
  { pitch: 74, sound: "long-guiro", label: "긴 귀로", category: "라틴·월드", color: "#ee99a0" },
  { pitch: 75, sound: "claves", label: "클라베", category: "라틴·월드", color: "#ed8796" },
  { pitch: 76, sound: "high-wood-block", label: "높은 우드블록", category: "효과·퍼커션", color: "#f5bde6" },
  { pitch: 77, sound: "low-wood-block", label: "낮은 우드블록", category: "효과·퍼커션", color: "#c6a0f6" },
  { pitch: 78, sound: "mute-cuica", label: "뮤트 쿠이카", category: "라틴·월드", color: "#a6da95" },
  { pitch: 79, sound: "open-cuica", label: "오픈 쿠이카", category: "라틴·월드", color: "#8bd5ca" },
  { pitch: 80, sound: "mute-triangle", label: "뮤트 트라이앵글", category: "효과·퍼커션", color: "#91d7e3" },
  { pitch: 81, sound: "open-triangle", label: "오픈 트라이앵글", category: "효과·퍼커션", color: "#7dc4e4" },
];

const VOICE_BY_PITCH = new Map(DRUM_VOICES.map((voice) => [voice.pitch, voice]));

export function drumVoiceForPitch(pitch: number): DrumVoiceDefinition | undefined {
  return VOICE_BY_PITCH.get(pitch);
}

export function drumVoicePitchesForPattern(pattern: PatternDocument): readonly number[] {
  const configured = pattern.drumVoicePitches ?? DEFAULT_DRUM_VOICE_PITCHES;
  const usedPitches = pattern.notes
    .map((note) => note.pitch)
    .filter((pitch) => VOICE_BY_PITCH.has(pitch));
  return [...new Set([...configured, ...usedPitches])];
}
