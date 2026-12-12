import { PIANO_SPECTRA, type SpectrumCurve } from "./acoustic-reference-data";

function interpolate<T extends readonly [number, ...unknown[]]>(
  bands: readonly T[],
  pitch: number,
  value: (band: T) => number,
): number {
  const first = bands[0]!;
  if (pitch <= first[0]) return value(first);
  for (let index = 1; index < bands.length; index += 1) {
    const high = bands[index]!;
    if (pitch <= high[0]) {
      const low = bands[index - 1]!;
      const mix = (pitch - low[0]) / (high[0] - low[0]);
      return value(low) * (1 - mix) + value(high) * mix;
    }
  }
  return value(bands[bands.length - 1]!);
}

function linearAmplitude(db: number): number {
  return 10 ** (db / 20);
}

export function orchestralAmplitude(profile: SpectrumCurve, pitch: number, partialIndex: number): number {
  return interpolate(profile, pitch, (band) => linearAmplitude(band[1][partialIndex] ?? -48));
}

export function pianoAmplitude(pitch: number, velocity: number, partialIndex: number): number {
  const middleVelocity = 80 / 127;
  const soft = velocity <= middleVelocity;
  const mix = soft
    ? Math.max(0, (velocity - 43 / 127) / (37 / 127))
    : Math.min(1, (velocity - middleVelocity) / (37 / 127));
  return interpolate(PIANO_SPECTRA, pitch, (band) => {
    const low = linearAmplitude(band[soft ? 1 : 2][partialIndex] ?? -48);
    const high = linearAmplitude(band[soft ? 2 : 3][partialIndex] ?? -48);
    return low * (1 - mix) + high * mix;
  });
}

export function pianoDecayRate(pitch: number, partialIndex: number): number {
  return interpolate(PIANO_SPECTRA, pitch, (band) => band[4][partialIndex] ?? 11);
}

/** 필터 뒤에서 목표 배음 비율을 얻되, 차단 대역의 과도한 역증폭은 허용하지 않습니다. */
export function partialFilterCompensation(
  sampleRate: number,
  frequencies: readonly number[],
  filters: readonly BiquadFilterNode[],
): readonly number[] {
  const magnitudes = frequencies.map(() => 1);
  const bins = Float32Array.from(frequencies, (frequency) => Math.min(frequency, sampleRate * 0.45));
  const response = new Float32Array(bins.length);
  const phase = new Float32Array(bins.length);
  for (const filter of filters) {
    filter.getFrequencyResponse(bins, response, phase);
    for (let index = 0; index < magnitudes.length; index += 1) {
      magnitudes[index] = magnitudes[index]! * response[index]!;
    }
  }
  return magnitudes.map((value) => 1 / Math.max(0.3, value));
}

export function energyNormalization(amplitudes: readonly number[]): number {
  const sum = amplitudes.reduce((total, amplitude) => total + amplitude * amplitude, 0);
  return 1 / Math.sqrt(Math.max(1, sum));
}
