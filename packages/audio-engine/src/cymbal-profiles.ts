import type { DrumSound } from "./drum-types";

type CymbalSound = Extract<DrumSound,
  "crash-1" | "crash-2" | "china-cymbal" | "splash-cymbal" | "ride-1" | "ride-2" | "ride-bell">;

type CymbalBands = readonly [number, number, number, number, number, number];

export interface CymbalProfile {
  readonly levelsDb: CymbalBands;
  readonly decaySeconds: CymbalBands;
  readonly modes: readonly number[];
  readonly modeLevel: number;
  readonly level: number;
  readonly duration: number;
}

/** 녹음의 대역별 상대 크기와 시간 상수입니다. 앱에서 녹음을 불러오지는 않습니다. */
export const CYMBAL_BANDS = [
  [350, 770], [770, 1_700], [1_700, 3_300], [3_300, 6_100], [6_100, 10_500], [10_500, 19_000],
] as const;

export const CYMBAL_PROFILES: Readonly<Record<CymbalSound, CymbalProfile>> = {
  "crash-1": {
    levelsDb: [-8, -9, -3, -3, -2, 0], decaySeconds: [0.66, 1.45, 0.72, 0.62, 0.27, 0.15],
    modes: [585, 973, 2_870, 4_210, 5_630], modeLevel: 0.015, level: 0.26, duration: 4.8,
  },
  "crash-2": {
    levelsDb: [-7, -12, -5, -2, -1, 0], decaySeconds: [0.78, 1.42, 0.92, 0.67, 0.26, 0.16],
    modes: [491, 896, 2_630, 3_890, 5_370], modeLevel: 0.016, level: 0.27, duration: 4.7,
  },
  "china-cymbal": {
    levelsDb: [-12, -1, -1, 0, -5, -10], decaySeconds: [0.82, 0.66, 0.53, 0.4, 0.17, 0.11],
    modes: [672, 1_270, 1_850, 2_860, 4_210], modeLevel: 0.026, level: 0.24, duration: 3.3,
  },
  "splash-cymbal": {
    levelsDb: [-29, -7, -6, -1, 0, -5], decaySeconds: [0.43, 0.4, 0.35, 0.28, 0.17, 0.16],
    modes: [1_420, 3_900, 5_600, 7_600], modeLevel: 0.01, level: 0.19, duration: 1.7,
  },
  "ride-1": {
    levelsDb: [-2, -7, -5, -1, 0, -3], decaySeconds: [1.36, 1.74, 0.68, 0.51, 0.23, 0.13],
    modes: [520, 1_065, 2_450, 3_690, 5_220], modeLevel: 0.026, level: 0.2, duration: 5.7,
  },
  "ride-2": {
    levelsDb: [-3, -8, -4, 0, -1, -5], decaySeconds: [1.5, 1.74, 0.74, 0.55, 0.21, 0.12],
    modes: [462, 1_216, 2_720, 4_030, 5_680], modeLevel: 0.032, level: 0.2, duration: 5.9,
  },
  "ride-bell": {
    levelsDb: [-11, -9, 0, 0, -5, -13], decaySeconds: [0.68, 0.84, 0.43, 0.33, 0.17, 0.13],
    modes: [920, 1_471, 2_231, 3_886, 5_012], modeLevel: 0.067, level: 0.21, duration: 3.55,
  },
};
