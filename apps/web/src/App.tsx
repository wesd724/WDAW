import { useEffect, useRef, useState } from "react";
import {
  WebAudioDrumSynth,
  WebAudioSynth,
  type DrumSound,
} from "@wdaw/audio-engine";
import { isProjectDocument, midiNoteName } from "@wdaw/daw-model";
import { IndexedDbProjectRepository } from "@wdaw/project-storage";
import { DrumSequencer } from "./DrumSequencer";
import { PatternBrowser } from "./PatternBrowser";
import { PianoRollCanvas } from "./PianoRollCanvas";
import { PlaylistEditor } from "./PlaylistEditor";
import {
  MAX_BARS,
  MAX_PITCH,
  MIN_PITCH,
  PPQ,
  editorViewForPattern,
  editorStateToProject,
  ticksForDivision,
  type SnapDivision,
  useEditorStore,
} from "./editor-store";
import { patternPlaybackMaterial, playlistPlaybackMaterial } from "./playback-material";

const synth = new WebAudioSynth();
const drumSynth = new WebAudioDrumSynth();
const projectRepository = new IndexedDbProjectRepository();

type SaveStatus = "불러오는 중" | "저장 중" | "저장됨" | "저장 오류";

function formatNoteLength(durationTick: number): string {
  const wholeNoteTicks = PPQ * 4;
  const gcd = (left: number, right: number): number => right === 0 ? left : gcd(right, left % right);
  const divisor = gcd(durationTick, wholeNoteTicks);
  const numerator = durationTick / divisor;
  const denominator = wholeNoteTicks / divisor;
  return numerator === 1 ? `1/${denominator}` : `${numerator}/${denominator}`;
}

export function App() {
  const state = useEditorStore();
  const {
    projectName,
    patterns,
    activePatternId,
    editorView,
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
    setProjectName,
    setEditorView,
    setInputPitch,
    setInputVelocity,
    setBpm,
    setTotalBars,
    setSnapDivision,
    setSustainEnabled,
    setPlaying,
  } = state;
  const activePattern = patterns.find((pattern) => pattern.id === activePatternId);
  const [audioStatus, setAudioStatus] = useState("소리를 들으려면 화면을 클릭하세요.");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("불러오는 중");
  const [bpmDraft, setBpmDraft] = useState(String(bpm));
  const [barsDraft, setBarsDraft] = useState(String(totalBars));
  const playbackTimer = useRef<number | undefined>(undefined);
  const selectedNotes = notes.filter((note) => selectedNoteIds.includes(note.id));
  const selectedNote = selectedNotes.length === 1 ? selectedNotes[0] : undefined;
  const hasMultipleSelection = selectedNotes.length > 1;

  useEffect(() => {
    let active = true;
    let hydrated = false;
    let saveTimer: number | undefined;
    const load = async () => {
      try {
        const project = await projectRepository.load("local-project");
        if (isProjectDocument(project)) useEditorStore.getState().loadProject(project);
        else await projectRepository.save(editorStateToProject(useEditorStore.getState()));
        if (active) setSaveStatus("저장됨");
      } catch {
        if (active) setSaveStatus("저장 오류");
      } finally {
        hydrated = true;
      }
    };
    void load();
    const unsubscribe = useEditorStore.subscribe(() => {
      if (!hydrated) return;
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      if (active) setSaveStatus("저장 중");
      saveTimer = window.setTimeout(() => {
        void projectRepository.save(editorStateToProject(useEditorStore.getState()))
          .then(() => { if (active) setSaveStatus("저장됨"); })
          .catch(() => { if (active) setSaveStatus("저장 오류"); });
      }, 450);
    });
    return () => {
      active = false;
      unsubscribe();
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
      synth.stop();
      drumSynth.stop();
    };
  }, []);

  useEffect(() => setBpmDraft(String(bpm)), [bpm]);
  useEffect(() => setBarsDraft(String(totalBars)), [totalBars]);

  const saveNow = async () => {
    setSaveStatus("저장 중");
    try {
      await projectRepository.save(editorStateToProject(useEditorStore.getState()));
      setSaveStatus("저장됨");
    } catch {
      setSaveStatus("저장 오류");
    }
  };

  const loadNow = async () => {
    setSaveStatus("불러오는 중");
    try {
      const project = await projectRepository.load(useEditorStore.getState().projectId);
      if (!isProjectDocument(project)) throw new Error("저장 프로젝트 없음");
      synth.stop();
      drumSynth.stop();
      useEditorStore.getState().loadProject(project);
      setSaveStatus("저장됨");
    } catch {
      setSaveStatus("저장 오류");
    }
  };

  const previewNote = (pitch: number, velocity: number) => {
    void synth.preview(pitch, velocity, 0.22, sustainEnabled)
      .then(() => setAudioStatus(`${midiNoteName(pitch)} 미리듣기`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다."));
  };

  const triggerDrum = (sound: DrumSound, label: string) => {
    void drumSynth.trigger(sound, inputVelocity)
      .then(() => setAudioStatus(`${label} 절차적 합성`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다."));
  };

  const stopPlayback = () => {
    synth.stop();
    drumSynth.stop();
    setPlaying(false);
    if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
    playbackTimer.current = undefined;
    setAudioStatus("재생 정지");
  };

  const togglePlayback = () => {
    if (isPlaying) return stopPlayback();
    const material = editorView === "playlist"
      ? playlistPlaybackMaterial(editorStateToProject(useEditorStore.getState()))
      : activePattern ? patternPlaybackMaterial({ ...activePattern, notes, controlChanges: sustainEvents })
      : { notes: [], controls: [], drums: [] };
    const eventCount = material.notes.length + material.drums.length;
    if (eventCount === 0) {
      setAudioStatus(editorView === "playlist" ? "플레이리스트에 연주가 든 패턴을 배치하세요." : "먼저 스텝이나 노트를 추가하세요.");
      return;
    }
    const playbackTasks: Promise<number>[] = [];
    if (material.notes.length > 0) playbackTasks.push(synth.play(material.notes, PPQ, bpm, material.controls));
    if (material.drums.length > 0) playbackTasks.push(drumSynth.play(material.drums, PPQ, bpm));
    void Promise.all(playbackTasks)
      .then((durations) => {
        const duration = Math.max(...durations);
        setPlaying(true);
        setAudioStatus(`${eventCount}개 이벤트 재생 중`);
        playbackTimer.current = window.setTimeout(() => {
          setPlaying(false);
          setAudioStatus("재생 완료");
          playbackTimer.current = undefined;
        }, Math.ceil((duration + 0.08) * 1000));
      })
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다."));
  };

  const patternEditorView = activePattern ? editorViewForPattern(activePattern) : "piano-roll";
  const isDrumPattern = activePattern?.instrumentId === "instrument-procedural-drums";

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

  return (
    <main className="daw-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">W</span><strong>WDAW</strong></div>
        <nav aria-label="프로젝트 메뉴"><button onClick={() => void saveNow()}>저장</button><button onClick={() => void loadNow()}>불러오기</button></nav>
        <input className="project-title-input" value={projectName} aria-label="프로젝트 이름" onChange={(event) => setProjectName(event.currentTarget.value)} />
        <span className={`save-status ${saveStatus === "저장 오류" ? "error" : ""}`}>{saveStatus}</span>
      </header>

      <section className="transport" aria-label="재생 컨트롤">
        <button className="play-button" aria-label={isPlaying ? "일시정지" : "재생"} onClick={togglePlayback}>{isPlaying ? "Ⅱ" : "▶"}</button>
        <button aria-label="정지" onClick={stopPlayback}>■</button>
        <div className="view-switcher">
          <button className={editorView === "playlist" ? "active" : ""} onClick={() => setEditorView("playlist")}>플레이리스트</button>
          <button className={editorView !== "playlist" ? "active" : ""} onClick={() => setEditorView(patternEditorView)}>
            {isDrumPattern ? "드럼 시퀀서" : "피아노 롤"}
          </button>
        </div>
        <label className="bpm-control">BPM<input className="bpm-input" type="number" min="30" max="300" value={bpmDraft} onChange={(event) => updateBpmDraft(event.currentTarget.value)} onBlur={() => setBpmDraft(String(bpm))} /></label>
        <div className="transport-spacer" />
        <span className="tool-hint">1/{snapDivision} 스냅 · 서버 없이 로컬 자동 저장</span>
      </section>

      <section className="workspace">
        <aside className="browser-panel">
          <h2>악기</h2>
          <button className="instrument-card active"><span>♬</span><strong>소프트 키</strong><small>절차적으로 합성한 건반 음색</small></button>
          <PatternBrowser />
          <p className="empty-hint">선택한 패턴을 플레이리스트의 어느 트랙에든 자유롭게 놓을 수 있습니다.</p>
        </aside>

        {editorView === "playlist" ? <PlaylistEditor /> : editorView === "drum-sequencer" ? (
          <DrumSequencer onPreview={triggerDrum} />
        ) : (
          <section className="piano-workspace">
            <header className="editor-header">
              <div><strong>피아노 롤 · {activePattern?.name}</strong><span>1/{snapDivision} 스냅 · 상하좌우 스크롤</span></div>
              <div className="editor-controls">
                <label>스냅<select value={snapDivision} onChange={(event) => setSnapDivision(Number(event.currentTarget.value) as SnapDivision)}><option value="4">1/4</option><option value="8">1/8</option><option value="16">1/16</option><option value="32">1/32</option></select></label>
                <label>마디<input type="number" min="1" max={MAX_BARS} value={barsDraft} onChange={(event) => updateBarsDraft(event.currentTarget.value)} onBlur={() => setBarsDraft(String(totalBars))} /></label>
                <span>{notes.length} notes</span>
              </div>
            </header>
            <div className="canvas-frame"><PianoRollCanvas previewNote={previewNote} /></div>
          </section>
        )}

        <aside className="inspector-panel">
          {editorView === "drum-sequencer" ? (
            <>
              <h2>드럼 스텝 속성</h2>
              <div className="selection-state"><span>현재 패턴</span><strong>{activePattern?.name}</strong></div>
              <label>새 스텝 Velocity<output>{inputVelocity}</output><input type="range" min="1" max="127" value={inputVelocity} onChange={(event) => setInputVelocity(event.currentTarget.valueAsNumber)} /></label>
              <div className="note-meta"><span>입력 단위</span><strong>1/16 · 마디당 16스텝</strong></div>
              <p className="inspector-help">스텝을 누를 때 설정된 Velocity가 저장됩니다. 채널 이름을 누르면 해당 절차적 드럼 소리를 미리 들을 수 있습니다.</p>
            </>
          ) : (
            <>
              <h2>노트 속성</h2>
              <div className="selection-state"><span>{hasMultipleSelection ? `${selectedNotes.length}개 노트 선택` : selectedNote ? "선택한 노트" : "다음 노트"}</span><strong>{hasMultipleSelection ? "여러 음정" : midiNoteName(inputPitch)}</strong></div>
              <label>MIDI 음정<input type="number" min={MIN_PITCH} max={MAX_PITCH} value={inputPitch} disabled={hasMultipleSelection} onChange={(event) => setInputPitch(event.currentTarget.valueAsNumber)} /></label>
              <button className="preview-button" disabled={hasMultipleSelection} onClick={() => previewNote(inputPitch, inputVelocity)}>음정 미리듣기</button>
              <button className={sustainEnabled ? "sustain-button active" : "sustain-button"} aria-pressed={sustainEnabled} disabled={isPlaying} onClick={() => setSustainEnabled(!sustainEnabled)}><span>전체 건반 서스테인</span><strong>{sustainEnabled ? "켜짐" : "꺼짐"}</strong></button>
              <button className="clear-sustain" disabled={sustainEvents.length === 0} onClick={() => { if (window.confirm(`서스테인 이벤트 ${sustainEvents.length}개를 모두 지울까요?`)) clearSustainEvents(); }}>서스테인 이벤트 모두 지우기</button>
              <label>Velocity<output>{inputVelocity}</output><input type="range" min="1" max="127" value={inputVelocity} onChange={(event) => setInputVelocity(event.currentTarget.valueAsNumber)} /></label>
              <div className="note-meta"><span>길이</span><strong>{hasMultipleSelection ? "여러 길이" : formatNoteLength(selectedNote?.durationTick ?? ticksForDivision(snapDivision))}</strong></div>
              <button className="delete-note" disabled={selectedNotes.length === 0} onClick={deleteSelectedNote}>선택 노트 삭제</button>
              <button className="clear-notes" disabled={notes.length === 0} onClick={() => { if (window.confirm(`현재 패턴의 노트 ${notes.length}개를 모두 지울까요?`)) clearAllNotesInStore(); }}>현재 패턴 노트 모두 지우기</button>
            </>
          )}
        </aside>
      </section>

      <footer><span>Web Audio 절차적 악기 엔진</span><span>음역 {midiNoteName(MIN_PITCH)}–{midiNoteName(MAX_PITCH)}</span><span className="ready">● {audioStatus}</span></footer>
    </main>
  );
}
