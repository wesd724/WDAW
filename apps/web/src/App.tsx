import { useEffect, useRef, useState } from "react";
import { WebAudioDrumSynth, WebAudioSynth, type DrumSound } from "@wdaw/audio-engine";
import { midiNoteName } from "@wdaw/daw-model";
import { DrumPads } from "./DrumPads";
import { PianoRollCanvas } from "./PianoRollCanvas";
import {
  MAX_BARS,
  MAX_PITCH,
  MIN_PITCH,
  PPQ,
  ticksForDivision,
  type SnapDivision,
  useEditorStore,
} from "./editor-store";

const synth = new WebAudioSynth();
const drumSynth = new WebAudioDrumSynth();

function formatNoteLength(durationTick: number): string {
  const wholeNoteTicks = PPQ * 4;
  const gcd = (left: number, right: number): number => right === 0 ? left : gcd(right, left % right);
  const divisor = gcd(durationTick, wholeNoteTicks);
  const numerator = durationTick / divisor;
  const denominator = wholeNoteTicks / divisor;
  return numerator === 1 ? `1/${denominator}` : `${numerator}/${denominator}`;
}

export function App() {
  const {
    notes,
    sustainEvents,
    selectedNoteIds,
    inputPitch,
    inputVelocity,
    isPlaying,
    bpm,
    totalBars,
    snapDivision,
    sustainEnabled,
    clearAllNotes: clearAllNotesInStore,
    clearSustainEvents,
    deleteSelectedNote,
    setInputPitch,
    setInputVelocity,
    setBpm,
    setTotalBars,
    setSnapDivision,
    setSustainEnabled,
    setPlaying,
  } = useEditorStore();
  const [audioStatus, setAudioStatus] = useState("소리를 내려면 화면을 클릭하세요");
  const [bpmDraft, setBpmDraft] = useState(String(bpm));
  const [barsDraft, setBarsDraft] = useState(String(totalBars));
  const playbackTimer = useRef<number | undefined>(undefined);
  const selectedNotes = notes.filter((note) => selectedNoteIds.includes(note.id));
  const selectedNote = selectedNotes.length === 1 ? selectedNotes[0] : undefined;
  const hasMultipleSelection = selectedNotes.length > 1;

  useEffect(() => () => {
    if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
    synth.stop();
  }, []);

  useEffect(() => setBpmDraft(String(bpm)), [bpm]);
  useEffect(() => setBarsDraft(String(totalBars)), [totalBars]);

  const updateBpmDraft = (value: string) => {
    setBpmDraft(value);
    const parsed = Number(value);
    if (value.trim() !== "" && Number.isFinite(parsed) && parsed >= 30 && parsed <= 300) setBpm(parsed);
  };

  const updateBarsDraft = (value: string) => {
    setBarsDraft(value);
    const parsed = Number(value);
    if (value.trim() !== "" && Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_BARS) setTotalBars(parsed);
  };

  const previewNote = (pitch: number, velocity: number) => {
    void synth.preview(pitch, velocity, 0.22, sustainEnabled)
      .then(() => setAudioStatus(`${midiNoteName(pitch)} 미리듣기`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다"));
  };

  const triggerDrum = (sound: DrumSound, label: string) => {
    void drumSynth.trigger(sound, inputVelocity)
      .then(() => setAudioStatus(`${label} 절차적 합성`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다"));
  };

  const stopPlayback = () => {
    synth.stop();
    setPlaying(false);
    if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
    playbackTimer.current = undefined;
    setAudioStatus("재생 정지");
  };

  const togglePlayback = () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (notes.length === 0) {
      setAudioStatus("먼저 피아노 롤에 노트를 추가하세요");
      return;
    }

    void synth.play(notes, PPQ, bpm, sustainEvents)
      .then((duration) => {
        setPlaying(true);
        setAudioStatus(`${notes.length}개 노트 재생 중`);
        playbackTimer.current = window.setTimeout(() => {
          setPlaying(false);
          setAudioStatus("재생 완료");
          playbackTimer.current = undefined;
        }, Math.ceil((duration + 0.08) * 1000));
      })
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다"));
  };

  const handleClearAllNotes = () => {
    if (notes.length === 0) return;
    if (!window.confirm(`현재 패턴의 노트 ${notes.length}개를 모두 지울까요?`)) return;
    synth.stop();
    if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
    playbackTimer.current = undefined;
    setPlaying(false);
    clearAllNotesInStore();
    setAudioStatus("모든 노트를 지웠습니다");
  };

  return (
    <main className="daw-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">W</span><strong>WDAW</strong></div>
        <nav aria-label="프로젝트 메뉴"><button>파일</button><button>편집</button><button>보기</button></nav>
        <div className="project-title">새 프로젝트 <span>로컬</span></div>
        <div className="phase-badge">첫 기능 · 피아노 롤</div>
      </header>

      <section className="transport" aria-label="재생 컨트롤">
        <button className="play-button" aria-label={isPlaying ? "일시정지" : "재생"} onClick={togglePlayback}>
          {isPlaying ? "Ⅱ" : "▶"}
        </button>
        <button aria-label="정지" onClick={stopPlayback}>■</button>
        <div className="counter"><span>마디</span><b>1</b><span>박자 1</span></div>
        <label className="bpm-control">
          BPM
          <input
            className="bpm-input"
            type="number"
            min="30"
            max="300"
            value={bpmDraft}
            onChange={(event) => updateBpmDraft(event.currentTarget.value)}
            onBlur={() => setBpmDraft(String(bpm))}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setBpmDraft(String(bpm));
                event.currentTarget.blur();
              }
            }}
          />
        </label>
        <div className="transport-spacer" />
        <span className="tool-hint">노트 드래그: 이동 · 오른쪽 끝 드래그: 길이 · Ctrl/Cmd+드래그: 복사</span>
      </section>

      <section className="workspace">
        <aside className="browser-panel">
          <h2>악기</h2>
          <button className="instrument-card active"><span>◉</span><strong>소프트 키</strong><small>부드러운 배음 음색</small></button>
          <DrumPads onTrigger={triggerDrum} />
          <h2 className="section-title">패턴</h2>
          <div className="pattern-card"><strong>패턴 1</strong><span>{notes.length}개 노트</span></div>
          <p className="empty-hint">피아노 롤의 빈 칸을 클릭하면 16분음표 길이의 노트가 추가됩니다.</p>
        </aside>

        <section className="piano-workspace">
          <header className="editor-header">
            <div><strong>피아노 롤</strong><span>패턴 1 · 1/{snapDivision} 스냅 · 상하좌우 스크롤</span></div>
            <div className="editor-controls">
              <label>
                스냅
                <select
                  value={snapDivision}
                  onChange={(event) => setSnapDivision(Number(event.currentTarget.value) as SnapDivision)}
                >
                  <option value="4">1/4</option>
                  <option value="8">1/8</option>
                  <option value="16">1/16</option>
                  <option value="32">1/32</option>
                </select>
              </label>
              <label>
                마디
                <input
                  type="number"
                  min="1"
                  max={MAX_BARS}
                  value={barsDraft}
                  onChange={(event) => updateBarsDraft(event.currentTarget.value)}
                  onBlur={() => setBarsDraft(String(totalBars))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                      setBarsDraft(String(totalBars));
                      event.currentTarget.blur();
                    }
                  }}
                />
              </label>
              <span>{notes.length} notes</span>
            </div>
          </header>
          <div className="canvas-frame"><PianoRollCanvas previewNote={previewNote} /></div>
        </section>

        <aside className="inspector-panel">
          <h2>노트 속성</h2>
          <div className="selection-state">
            <span>{hasMultipleSelection ? `${selectedNotes.length}개 노트 선택` : selectedNote ? "선택한 노트" : "다음 노트"}</span>
            <strong>{hasMultipleSelection ? "여러 음정" : midiNoteName(inputPitch)}</strong>
          </div>
          <label>
            MIDI 음정
            <input
              type="number"
              min={MIN_PITCH}
              max={MAX_PITCH}
              value={inputPitch}
              disabled={hasMultipleSelection}
              onChange={(event) => setInputPitch(event.currentTarget.valueAsNumber)}
            />
          </label>
          <button className="preview-button" disabled={hasMultipleSelection} onClick={() => previewNote(inputPitch, inputVelocity)}>▶ 음정 미리듣기</button>
          <button
            className={sustainEnabled ? "sustain-button active" : "sustain-button"}
            aria-pressed={sustainEnabled}
            aria-label={`건반 미리듣기의 모든 음정에 적용하는 서스테인 ${sustainEnabled ? "켜짐" : "꺼짐"}`}
            disabled={isPlaying}
            onClick={() => {
              const enabled = !sustainEnabled;
              setSustainEnabled(enabled);
              setAudioStatus(enabled ? "전체 건반 서스테인 켜짐" : "전체 건반 서스테인 꺼짐");
            }}
          >
            <span>전체 건반 서스테인</span>
            <strong>{sustainEnabled ? "켜짐" : "꺼짐"}</strong>
          </button>
          <button
            className="clear-sustain"
            disabled={sustainEvents.length === 0}
            onClick={() => {
              if (window.confirm(`서스테인 이벤트 ${sustainEvents.length}개를 모두 지울까요?`)) clearSustainEvents();
            }}
          >
            서스테인 이벤트 모두 지우기
          </button>
          <label>
            Velocity
            <output>{inputVelocity}</output>
            <input
              type="range"
              min="1"
              max="127"
              value={inputVelocity}
              onChange={(event) => setInputVelocity(event.currentTarget.valueAsNumber)}
            />
          </label>
          <div className="note-meta">
            <span>길이</span>
            <strong>{hasMultipleSelection ? "여러 길이" : formatNoteLength(selectedNote?.durationTick ?? ticksForDivision(snapDivision))}</strong>
          </div>
          <button className="delete-note" disabled={selectedNotes.length === 0} onClick={deleteSelectedNote}>
            {selectedNotes.length > 1 ? `선택 노트 ${selectedNotes.length}개 삭제` : "선택 노트 삭제"}
          </button>
          <button className="clear-notes" disabled={notes.length === 0} onClick={handleClearAllNotes}>모든 노트 지우기</button>
        </aside>
      </section>

      <footer><span>Web Audio 절차적 악기 엔진</span><span>음역 {midiNoteName(MIN_PITCH)}–{midiNoteName(MAX_PITCH)}</span><span className="ready">● {audioStatus}</span></footer>
    </main>
  );
}
