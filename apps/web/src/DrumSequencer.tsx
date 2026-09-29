import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { DrumSound } from "@wdaw/audio-engine";
import {
  DRUM_VOICES,
  DRUM_VOICE_CATEGORIES,
  drumVoiceForPitch,
  drumVoicePitchesForPattern,
} from "./drum-voices";
import { MAX_BARS, PPQ, useEditorStore } from "./editor-store";
import { EditorGuide } from "./EditorGuide";
import { PlaybackPlayhead } from "./PlaybackPlayhead";
import { useTimelineRulerWheelZoom, useTimelineZoom } from "./timeline-zoom";

const STEPS_PER_BAR = 16;
const STEP_TICK = PPQ / 4;
const BASE_STEP_WIDTH = 32;

interface PaintState {
  readonly enabled: boolean;
  readonly visited: Set<string>;
}

interface DrumSequencerProps {
  readonly canDeletePattern: boolean;
  readonly onDeletePattern: () => void;
  readonly onPreview: (sound: DrumSound, label: string, pitch: number) => void;
}

export function DrumSequencer({ canDeletePattern, onDeletePattern, onPreview }: DrumSequencerProps) {
  const {
    patterns,
    activePatternId,
    draftPatternId,
    notes,
    totalBars,
    inputVelocity,
    setTotalBars,
    setDrumStep,
    addDrumVoice,
    removeDrumVoice,
    setDrumVoiceGain,
    clearAllNotes,
    beginPatternEdit,
    endPatternEdit,
  } = useEditorStore();
  const [barsDraft, setBarsDraft] = useState(String(totalBars));
  const [voicePickerOpen, setVoicePickerOpen] = useState(false);
  const [voiceQuery, setVoiceQuery] = useState("");
  const paintState = useRef<PaintState | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const { zoom, zoomPercent, zoomAtPointer } = useTimelineZoom("drum-sequencer");
  const totalSteps = totalBars * STEPS_PER_BAR;
  const stepWidth = BASE_STEP_WIDTH * zoom;
  const timelineWidth = totalSteps * stepWidth;
  useTimelineRulerWheelZoom({ rulerRef, scrollRef, timelineWidth, zoomAtPointer });
  const activePattern = patterns.find((pattern) => pattern.id === activePatternId);
  const activeVoicePitches = activePattern ? drumVoicePitchesForPattern(activePattern) : [];
  const activeVoices = activeVoicePitches.flatMap((pitch) => {
    const voice = drumVoiceForPitch(pitch);
    return voice ? [voice] : [];
  });
  const normalizedQuery = voiceQuery.trim().toLocaleLowerCase("ko-KR");
  const availableVoices = DRUM_VOICES.filter((voice) =>
    !activeVoicePitches.includes(voice.pitch)
    && (normalizedQuery === ""
      || voice.label.toLocaleLowerCase("ko-KR").includes(normalizedQuery)
      || voice.sound.includes(normalizedQuery)
      || String(voice.pitch).includes(normalizedQuery)));

  useEffect(() => setBarsDraft(String(totalBars)), [totalBars]);
  useEffect(() => {
    const finishPainting = () => {
      if (!paintState.current) return;
      paintState.current = undefined;
      endPatternEdit();
    };
    window.addEventListener("pointerup", finishPainting);
    window.addEventListener("pointercancel", finishPainting);
    return () => {
      window.removeEventListener("pointerup", finishPainting);
      window.removeEventListener("pointercancel", finishPainting);
    };
  }, [endPatternEdit]);

  const hasHit = (pitch: number, startTick: number) => notes.some(
    (note) => note.pitch === pitch && note.startTick === startTick,
  );

  const applyStep = (pitch: number, stepIndex: number, enabled: boolean, sound: DrumSound, label: string) => {
    const startTick = stepIndex * STEP_TICK;
    setDrumStep(pitch, startTick, enabled);
    if (enabled) onPreview(sound, label, pitch);
  };

  const beginPainting = (
    event: PointerEvent<HTMLButtonElement>,
    pitch: number,
    stepIndex: number,
    sound: DrumSound,
    label: string,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const key = `${pitch}:${stepIndex}`;
    const enabled = !hasHit(pitch, stepIndex * STEP_TICK);
    beginPatternEdit();
    paintState.current = { enabled, visited: new Set([key]) };
    applyStep(pitch, stepIndex, enabled, sound, label);
  };

  const continuePainting = (
    event: PointerEvent<HTMLButtonElement>,
    pitch: number,
    stepIndex: number,
    sound: DrumSound,
    label: string,
  ) => {
    const painting = paintState.current;
    if (!painting || (event.buttons & 1) === 0) return;
    const key = `${pitch}:${stepIndex}`;
    if (painting.visited.has(key)) return;
    painting.visited.add(key);
    applyStep(pitch, stepIndex, painting.enabled, sound, label);
  };

  const updateBarsDraft = (value: string) => {
    setBarsDraft(value);
    const parsed = Number(value);
    if (value.trim() !== "" && Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_BARS) {
      setTotalBars(parsed);
    }
  };

  return (
    <section className="drum-workspace">
      <header className="editor-header">
        <div className="editor-heading">
          <div className="editor-title-row">
            <strong>드럼 스텝 시퀀서</strong>
            <EditorGuide label="드럼 시퀀서 조작 도움말">
              스텝을 클릭하거나 드래그해 히트를 켜고 끕니다. 채널 이름을 누르면 소리를 미리 들을 수 있고, 마디 눈금 위에서 휠을 돌리면 가로 배율이 바뀝니다.
            </EditorGuide>
          </div>
          <span>한 마디 16스텝{activePatternId === draftPatternId ? " · 첫 히트 입력 시 패턴 저장" : ""}</span>
        </div>
        <div className="editor-controls">
          <label>
            마디
            <input
              type="number"
              min="1"
              max={MAX_BARS}
              value={barsDraft}
              onChange={(event) => updateBarsDraft(event.currentTarget.value)}
              onBlur={() => setBarsDraft(String(totalBars))}
            />
          </label>
          <span>{notes.length}개 히트</span>
          <button
            className="add-drum-voice"
            aria-expanded={voicePickerOpen}
            aria-controls="drum-voice-picker"
            onClick={() => setVoicePickerOpen((open) => !open)}
          >
            ＋ 사운드
          </button>
          <button
            disabled={notes.length === 0}
            onClick={() => {
              if (window.confirm(`현재 드럼 패턴의 히트 ${notes.length}개를 모두 지울까요?`)) clearAllNotes();
            }}
          >
            모두 지우기
          </button>
          <button disabled={!canDeletePattern} onClick={onDeletePattern}>패턴 삭제</button>
        </div>
      </header>
      {voicePickerOpen && (
        <section className="drum-voice-picker" id="drum-voice-picker" aria-label="드럼 사운드 추가">
          <header>
            <div>
              <strong>드럼 사운드 추가</strong>
              <span>General MIDI 35–81 · 녹음 샘플 없는 절차적 합성</span>
            </div>
            <button aria-label="사운드 목록 닫기" onClick={() => setVoicePickerOpen(false)}>×</button>
          </header>
          <input
            autoFocus
            type="search"
            value={voiceQuery}
            placeholder="이름, 영문 식별자 또는 MIDI 번호 검색"
            aria-label="드럼 사운드 검색"
            onChange={(event) => setVoiceQuery(event.currentTarget.value)}
          />
          <div className="drum-voice-picker-list">
            {DRUM_VOICE_CATEGORIES.map((category) => {
              const voices = availableVoices.filter((voice) => voice.category === category);
              if (voices.length === 0) return null;
              return (
                <section key={category}>
                  <h3>{category}</h3>
                  <div>
                    {voices.map((voice) => (
                      <button
                        key={voice.pitch}
                        style={{ "--voice-color": voice.color } as CSSProperties}
                        onClick={() => {
                          addDrumVoice(voice.pitch);
                          onPreview(voice.sound, voice.label, voice.pitch);
                        }}
                      >
                        <span className="drum-channel-light" />
                        <strong>{voice.label}</strong>
                        <small>MIDI {voice.pitch}</small>
                        <b>＋</b>
                      </button>
                    ))}
                  </div>
                </section>
              );
            })}
            {availableVoices.length === 0 && (
              <p>검색 결과가 없거나 모든 사운드가 이미 패턴에 추가되어 있습니다.</p>
            )}
          </div>
        </section>
      )}
      <div ref={scrollRef} className="drum-sequencer-scroll">
        <div
          className="drum-sequencer-grid"
          style={{
            minWidth: 224 + timelineWidth,
            "--drum-step-width": `${stepWidth}px`,
          } as CSSProperties}
        >
          <PlaybackPlayhead
            scope="pattern"
            patternId={activePatternId}
            totalTicks={totalBars * PPQ * 4}
            startX={190}
            timelineWidth={timelineWidth}
          />
          <div className="drum-ruler-row">
            <div className="drum-ruler-label"><span>채널</span><small>{zoomPercent}%</small></div>
            <div
              ref={rulerRef}
              className="drum-ruler-steps timeline-zoom-ruler"
              style={{ gridTemplateColumns: `repeat(${totalSteps}, ${stepWidth}px)` }}
              aria-label={`드럼 마디 눈금, 가로 확대율 ${zoomPercent}%`}
              title="마디 눈금 위에서 휠을 돌려 가로 확대/축소"
            >
              {Array.from({ length: totalSteps }, (_, stepIndex) => (
                <span
                  className={stepIndex % STEPS_PER_BAR === 0 ? "measure-start" : stepIndex % 4 === 0 ? "beat-start" : ""}
                  key={stepIndex}
                >
                  {stepIndex % STEPS_PER_BAR === 0
                    ? Math.floor(stepIndex / STEPS_PER_BAR) + 1
                    : stepWidth >= 8 && stepIndex % 4 === 0
                      ? Math.floor(stepIndex / STEPS_PER_BAR) + 1 + "." + (stepIndex % STEPS_PER_BAR / 4 + 1)
                      : ""}
                </span>
              ))}
            </div>
            <div className="drum-row-action-heading">삭제</div>
          </div>
          {activeVoices.map((voice) => (
            <div
              className="drum-channel-row"
              key={voice.sound}
              style={{ "--voice-color": voice.color } as CSSProperties}
            >
              <div className="drum-channel-controls">
                <button className="drum-channel-name" onClick={() => onPreview(voice.sound, voice.label, voice.pitch)}>
                  <span className="drum-channel-light" />
                  <strong title={voice.label}>{voice.label}</strong>
                  <small>MIDI {voice.pitch}</small>
                </button>
                <label title={`${voice.label} 채널 볼륨`}>
                  <span>VOL</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={Math.round((activePattern?.drumVoiceGains?.[String(voice.pitch)] ?? 1) * 100)}
                    aria-label={`${voice.label} 채널 볼륨`}
                    onChange={(event) => setDrumVoiceGain(voice.pitch, event.currentTarget.valueAsNumber / 100)}
                  />
                  <output>{Math.round((activePattern?.drumVoiceGains?.[String(voice.pitch)] ?? 1) * 100)}</output>
                </label>
              </div>
              <div className="drum-step-row" style={{ gridTemplateColumns: `repeat(${totalSteps}, ${stepWidth}px)` }}>
                {Array.from({ length: totalSteps }, (_, stepIndex) => {
                  const active = hasHit(voice.pitch, stepIndex * STEP_TICK);
                  const boundaryClass = stepIndex % STEPS_PER_BAR === 0
                    ? " measure-start"
                    : stepIndex % 4 === 0 ? " beat-start" : "";
                  return (
                    <button
                      aria-label={`${voice.label} ${stepIndex + 1}번째 스텝 ${active ? "켜짐" : "꺼짐"}`}
                      aria-pressed={active}
                      className={`drum-step${active ? " active" : ""}${boundaryClass}`}
                      key={stepIndex}
                      onPointerDown={(event) => beginPainting(event, voice.pitch, stepIndex, voice.sound, voice.label)}
                      onPointerEnter={(event) => continuePainting(event, voice.pitch, stepIndex, voice.sound, voice.label)}
                      onClick={(event) => {
                        if (event.detail === 0) applyStep(voice.pitch, stepIndex, !active, voice.sound, voice.label);
                      }}
                    >
                      <span />
                    </button>
                  );
                })}
              </div>
              <button
                className="clear-drum-row"
                title={`${voice.label} 채널과 히트 삭제`}
                onClick={() => {
                  const hitCount = notes.filter((note) => note.pitch === voice.pitch).length;
                  const message = hitCount > 0
                    ? `${voice.label} 채널과 입력된 히트 ${hitCount}개를 삭제할까요?`
                    : `${voice.label} 채널을 삭제할까요?`;
                  if (window.confirm(message)) removeDrumVoice(voice.pitch);
                }}
              >
                ×
              </button>
            </div>
          ))}
          {activeVoices.length === 0 && (
            <div className="empty-drum-channels">
              표시할 드럼 채널이 없습니다. 상단의 `＋ 사운드`에서 채널을 추가하세요.
            </div>
          )}
          <p className="drum-sequencer-help">
            스텝을 추가할 때 현재 Velocity {inputVelocity}이 적용됩니다. 패턴은 왼쪽 목록에서 선택한 뒤 플레이리스트에 배치할 수 있습니다.
          </p>
        </div>
      </div>
    </section>
  );
}
