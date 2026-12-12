import type { SynthPresetId } from "@wdaw/audio-engine";
import type { InstrumentDefinition, InstrumentKind } from "@wdaw/daw-model";

export const INSTRUMENT_CATEGORIES = ["건반", "현악기", "베이스", "관악기", "신시사이저", "타악기"] as const;
export type InstrumentCategory = typeof INSTRUMENT_CATEGORIES[number];

export interface InstrumentCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: InstrumentCategory;
  readonly kind: InstrumentKind;
  readonly presetId?: SynthPresetId;
}

export const INSTRUMENT_CATALOG: readonly InstrumentCatalogEntry[] = [
  { id: "instrument-grand-piano", name: "그랜드 피아노", description: "균형 잡힌 8부분음·다중 현·울림판", category: "건반", kind: "procedural-synth", presetId: "grand-piano" },
  { id: "instrument-soft-keys", name: "소프트 피아노", description: "펠트형 해머 대역과 어두운 5부분음", category: "건반", kind: "soft-keys", presetId: "soft-piano" },
  { id: "instrument-bright-piano", name: "브라이트 피아노", description: "짧고 밝은 해머와 10부분음 공격", category: "건반", kind: "procedural-synth", presetId: "bright-piano" },
  { id: "instrument-electric-piano", name: "일렉트릭 피아노", description: "타인의 밝은 타격과 둥근 감쇠", category: "건반", kind: "procedural-synth", presetId: "electric-piano" },
  { id: "instrument-organ", name: "오르간", description: "9개 드로바·percussion·scanner vibrato", category: "건반", kind: "procedural-synth", presetId: "organ" },
  { id: "instrument-harpsichord", name: "하프시코드", description: "두 코스 Karplus–Strong 발현 현", category: "건반", kind: "procedural-synth", presetId: "harpsichord" },
  { id: "instrument-celesta", name: "첼레스타", description: "금속판의 비정수 공명 모드", category: "건반", kind: "procedural-synth", presetId: "celesta" },
  { id: "instrument-string-ensemble", name: "스트링 앙상블", description: "세 현 레이어·동적 부분음·활 마찰", category: "현악기", kind: "procedural-synth", presetId: "string-ensemble" },
  { id: "instrument-violin", name: "바이올린", description: "고역 몸통 공명과 동적 활 현 부분음", category: "현악기", kind: "procedural-synth", presetId: "violin" },
  { id: "instrument-cello", name: "첼로", description: "중저역 몸통 공명과 동적 활 현 부분음", category: "현악기", kind: "procedural-synth", presetId: "cello" },
  { id: "instrument-plucked-string", name: "플럭 스트링", description: "Karplus–Strong 발현 현과 몸통 공명", category: "현악기", kind: "procedural-synth", presetId: "plucked-string" },
  { id: "instrument-acoustic-bass", name: "어쿠스틱 베이스", description: "어두운 Karplus–Strong 현과 저역 울림통", category: "베이스", kind: "procedural-synth", presetId: "acoustic-bass" },
  { id: "instrument-synth-bass", name: "신스 베이스", description: "서브 발진기와 필터 포락선 저음", category: "베이스", kind: "procedural-synth", presetId: "synth-bass" },
  { id: "instrument-brass", name: "브라스", description: "입술 진동·관 배음·벨 공명 모델", category: "관악기", kind: "procedural-synth", presetId: "brass" },
  { id: "instrument-flute", name: "플루트", description: "공기 제트·호흡 잡음·관 공명 모델", category: "관악기", kind: "procedural-synth", presetId: "flute" },
  { id: "instrument-clarinet", name: "클라리넷", description: "낮은 음역의 홀수 배음과 음역별 리드 음색", category: "관악기", kind: "procedural-synth", presetId: "clarinet" },
  { id: "instrument-analog-lead", name: "아날로그 리드", description: "선명한 단선율용 신스", category: "신시사이저", kind: "procedural-synth", presetId: "analog-lead" },
  { id: "instrument-warm-pad", name: "웜 패드", description: "느린 어택과 긴 릴리스", category: "신시사이저", kind: "procedural-synth", presetId: "warm-pad" },
  { id: "instrument-bell", name: "신스 벨", description: "비정수 금속 공명 모드의 종소리", category: "신시사이저", kind: "procedural-synth", presetId: "bell" },
  { id: "instrument-procedural-drums", name: "절차적 드럼 키트", description: "47종 General MIDI 타악기", category: "타악기", kind: "procedural-drums" },
] as const;

const entriesById = new Map(INSTRUMENT_CATALOG.map((entry) => [entry.id, entry]));

export function instrumentForId(instrumentId: string): InstrumentCatalogEntry {
  return entriesById.get(instrumentId) ?? INSTRUMENT_CATALOG[0]!;
}

export function projectInstrumentDefinitions(): readonly InstrumentDefinition[] {
  return INSTRUMENT_CATALOG.map(({ id, name, kind, presetId }) => ({
    id,
    name,
    kind,
    ...(presetId ? { presetId } : {}),
  }));
}
