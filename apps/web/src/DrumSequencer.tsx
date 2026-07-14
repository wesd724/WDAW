import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { DrumSound } from "@wdaw/audio-engine";
import { DRUM_VOICES } from "./drum-voices";
import { MAX_BARS, PPQ, useEditorStore } from "./editor-store";

const STEPS_PER_BAR = 16;
const STEP_TICK = PPQ / 4;
const STEP_WIDTH = 32;

interface PaintState {
  readonly enabled: boolean;
  readonly visited: Set<string>;
}

interface DrumSequencerProps {
  readonly onPreview: (sound: DrumSound, label: string) => void;
}

export function DrumSequencer({ onPreview }: DrumSequencerProps) {
  const {
    notes,
    totalBars,
    inputVelocity,
    setTotalBars,
    setDrumStep,
    clearDrumVoice,
    clearAllNotes,
  } = useEditorStore();
  const [barsDraft, setBarsDraft] = useState(String(totalBars));
  const paintState = useRef<PaintState | undefined>(undefined);
  const totalSteps = totalBars * STEPS_PER_BAR;

  useEffect(() => setBarsDraft(String(totalBars)), [totalBars]);
  useEffect(() => {
    const finishPainting = () => { paintState.current = undefined; };
    window.addEventListener("pointerup", finishPainting);
    window.addEventListener("pointercancel", finishPainting);
    return () => {
      window.removeEventListener("pointerup", finishPainting);
      window.removeEventListener("pointercancel", finishPainting);
    };
  }, []);

  const hasHit = (pitch: number, startTick: number) => notes.some(
    (note) => note.pitch === pitch && note.startTick === startTick,
  );

  const applyStep = (pitch: number, stepIndex: number, enabled: boolean, sound: DrumSound, label: string) => {
    const startTick = stepIndex * STEP_TICK;
    setDrumStep(pitch, startTick, enabled);
    if (enabled) onPreview(sound, label);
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
        <div>
          <strong>드럼 스텝 시퀀서</strong>
          <span>클릭 또는 드래그: 스텝 켜기/끄기 · 한 마디 16스텝</span>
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
            disabled={notes.length === 0}
            onClick={() => {
              if (window.confirm(`현재 드럼 패턴의 히트 ${notes.length}개를 모두 지울까요?`)) clearAllNotes();
            }}
          >
            모두 지우기
          </button>
        </div>
      </header>
      <div className="drum-sequencer-scroll">
        <div className="drum-sequencer-grid" style={{ minWidth: 224 + totalSteps * STEP_WIDTH }}>
          <div className="drum-ruler-row">
            <div className="drum-ruler-label">채널</div>
            <div className="drum-ruler-steps" style={{ gridTemplateColumns: `repeat(${totalSteps}, ${STEP_WIDTH}px)` }}>
              {Array.from({ length: totalSteps }, (_, stepIndex) => (
                <span
                  className={stepIndex % STEPS_PER_BAR === 0 ? "measure-start" : stepIndex % 4 === 0 ? "beat-start" : ""}
                  key={stepIndex}
                >
                  {stepIndex % 4 === 0 ? Math.floor(stepIndex / STEPS_PER_BAR) + 1 + "." + (stepIndex % STEPS_PER_BAR / 4 + 1) : ""}
                </span>
              ))}
            </div>
            <div className="drum-row-action-heading">초기화</div>
          </div>
          {DRUM_VOICES.map((voice) => (
            <div
              className="drum-channel-row"
              key={voice.sound}
              style={{ "--voice-color": voice.color } as CSSProperties}
            >
              <button className="drum-channel-name" onClick={() => onPreview(voice.sound, voice.label)}>
                <span className="drum-channel-light" />
                <strong>{voice.label}</strong>
                <small>MIDI {voice.pitch}</small>
              </button>
              <div className="drum-step-row" style={{ gridTemplateColumns: `repeat(${totalSteps}, ${STEP_WIDTH}px)` }}>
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
                disabled={!notes.some((note) => note.pitch === voice.pitch)}
                title={`${voice.label} 스텝 모두 지우기`}
                onClick={() => clearDrumVoice(voice.pitch)}
              >
                ×
              </button>
            </div>
          ))}
          <p className="drum-sequencer-help">
            스텝을 추가할 때 현재 Velocity {inputVelocity}이 적용됩니다. 패턴은 왼쪽 목록에서 선택한 뒤 플레이리스트에 배치할 수 있습니다.
          </p>
        </div>
      </div>
    </section>
  );
}
