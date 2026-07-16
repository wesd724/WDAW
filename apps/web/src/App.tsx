import { useCallback, useEffect, useRef, useState } from "react";
import {
  WebAudioDrumSynth,
  WebAudioMasterBus,
  WebAudioSynth,
  type DrumSound,
} from "@wdaw/audio-engine";
import { isProjectDocument, midiNoteName } from "@wdaw/daw-model";
import { IndexedDbProjectRepository } from "@wdaw/project-storage";
import { DrumSequencer } from "./DrumSequencer";
import { MasterEffectsInspector } from "./MasterEffectsInspector";
import { MusicGlossaryDialog } from "./MusicGlossary";
import { PatternSoundControls } from "./PatternSoundControls";
import { PianoRollCanvas } from "./PianoRollCanvas";
import { PlaylistEditor } from "./PlaylistEditor";
import {
  MAX_BARS,
  MAX_PITCH,
  MIN_PITCH,
  PPQ,
  editorViewForPattern,
  editorStateToProject,
  synthEnvelopeForPattern,
  ticksForDivision,
  type SnapDivision,
  useEditorStore,
} from "./editor-store";
import { patternPlaybackMaterial, playlistPlaybackMaterial } from "./playback-material";
import { instrumentForId } from "./instrument-catalog";
import { SidebarBrowser } from "./SidebarBrowser";

const masterBus = new WebAudioMasterBus();
const synths = new Map<string, WebAudioSynth>();
const drumSynths = new Map<string, WebAudioDrumSynth>();
const projectRepository = new IndexedDbProjectRepository();

function synthForPattern(patternId: string, instrumentId: string): WebAudioSynth {
  const existing = synths.get(patternId);
  if (existing) return existing;
  const instrument = instrumentForId(instrumentId);
  const synth = new WebAudioSynth(instrument.presetId ?? "soft-piano", masterBus, `synth:${patternId}`);
  synths.set(patternId, synth);
  return synth;
}

function drumSynthForPattern(patternId: string): WebAudioDrumSynth {
  const existing = drumSynths.get(patternId);
  if (existing) return existing;
  const synth = new WebAudioDrumSynth(masterBus, `drums:${patternId}`);
  drumSynths.set(patternId, synth);
  return synth;
}

function stopAllSynths(): void {
  for (const synth of synths.values()) synth.stop();
  for (const synth of drumSynths.values()) synth.stop();
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopAllSynths();
    for (const synth of synths.values()) synth.dispose();
    for (const synth of drumSynths.values()) synth.dispose();
    synths.clear();
    drumSynths.clear();
    masterBus.dispose();
  });
}

type SaveStatus = "불러오는 중" | "저장 중" | "저장됨" | "저장 오류";

function formatNoteLength(durationTick: number): string {
  const wholeNoteTicks = PPQ * 4;
  const gcd = (left: number, right: number): number => right === 0 ? left : gcd(right, left % right);
  const divisor = gcd(durationTick, wholeNoteTicks);
  const numerator = durationTick / divisor;
  const denominator = wholeNoteTicks / divisor;
  return numerator === 1 ? `1/${denominator}` : `${numerator}/${denominator}`;
}

function isTextEditingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}

export function App() {
  const state = useEditorStore();
  const {
    projectName,
    patterns,
    masterEffects,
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
    pianoRollSnapDivision,
    playlistSnapDivision,
    clearAllNotes: clearAllNotesInStore,
    clearSustainEvents,
    deletePattern,
    setProjectName,
    setEditorView,
    setInputPitch,
    setInputVelocity,
    setPitchGain,
    setBpm,
    setTotalBars,
    setPianoRollSnapDivision,
    setPlaying,
  } = state;
  const activePattern = patterns.find((pattern) => pattern.id === activePatternId);
  const activeInstrument = activePattern ? instrumentForId(activePattern.instrumentId) : undefined;
  const [audioStatus, setAudioStatus] = useState("소리를 들으려면 화면을 클릭하세요.");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("불러오는 중");
  const [bpmDraft, setBpmDraft] = useState(String(bpm));
  const [barsDraft, setBarsDraft] = useState(String(totalBars));
  const [pitchDraft, setPitchDraft] = useState(String(inputPitch));
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const playbackTimer = useRef<number | undefined>(undefined);
  const glossaryButtonRef = useRef<HTMLButtonElement>(null);
  const selectedNotes = notes.filter((note) => selectedNoteIds.includes(note.id));
  const selectedNote = selectedNotes.length === 1 ? selectedNotes[0] : undefined;
  const hasMultipleSelection = selectedNotes.length > 1;
  const closeGlossary = useCallback(() => {
    setGlossaryOpen(false);
    window.requestAnimationFrame(() => glossaryButtonRef.current?.focus());
  }, []);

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
      stopAllSynths();
    };
  }, []);

  useEffect(() => setBpmDraft(String(bpm)), [bpm]);
  useEffect(() => setBarsDraft(String(totalBars)), [totalBars]);
  useEffect(() => setPitchDraft(String(inputPitch)), [inputPitch]);
  useEffect(() => masterBus.setSettings(masterEffects), [masterEffects]);
  useEffect(() => {
    const handleHistoryShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTextEditingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      const shouldRedo = key === "y" || (key === "z" && event.shiftKey);
      if (key !== "z" && key !== "y") return;
      const current = useEditorStore.getState();
      if (current.editorView === "playlist") return;
      event.preventDefault();
      if (shouldRedo) current.redoPatternEdit();
      else current.undoPatternEdit();
    };
    window.addEventListener("keydown", handleHistoryShortcut);
    return () => window.removeEventListener("keydown", handleHistoryShortcut);
  }, []);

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
      stopAllSynths();
      useEditorStore.getState().loadProject(project);
      setSaveStatus("저장됨");
    } catch {
      setSaveStatus("저장 오류");
    }
  };

  const previewNote = (pitch: number, velocity: number) => {
    if (!activePattern) return;
    const gain = activePattern.pitchGains?.[String(pitch)] ?? 1;
    if (gain <= 0) {
      setAudioStatus(`현재 패턴의 ${midiNoteName(pitch)} 음정 게인이 0%입니다.`);
      return;
    }
    const synth = synthForPattern(activePattern.id, activePattern.instrumentId);
    synth.setSynthesisEngine(activePattern.synthesisEngine ?? "reference");
    synth.setReverbSend(activePattern.reverbSend ?? 0.12);
    void synth.preview(
      pitch,
      velocity,
      0.22,
      synthEnvelopeForPattern(activePattern),
      gain,
    )
      .then(() => setAudioStatus(`${midiNoteName(pitch)} 미리듣기`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다."));
  };

  const triggerDrum = (sound: DrumSound, label: string, pitch: number) => {
    const gain = activePattern?.drumVoiceGains?.[String(pitch)] ?? 1;
    const scaledVelocity = Math.round(inputVelocity * gain);
    if (scaledVelocity <= 0) {
      setAudioStatus(`${label} 채널 볼륨이 0%입니다.`);
      return;
    }
    if (!activePattern) return;
    const synth = drumSynthForPattern(activePattern.id);
    synth.setReverbSend(activePattern.reverbSend ?? 0.08);
    void synth.trigger(sound, scaledVelocity)
      .then(() => setAudioStatus(`${label} 절차적 합성`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다."));
  };

  const stopPlayback = () => {
    stopAllSynths();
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
      : { pitched: [], drums: [] };
    const pitchedNoteCount = material.pitched.reduce((count, part) => count + part.notes.length, 0);
    const drumHitCount = material.drums.reduce((count, part) => count + part.hits.length, 0);
    const eventCount = pitchedNoteCount + drumHitCount;
    if (eventCount === 0) {
      setAudioStatus(editorView === "playlist" ? "플레이리스트에 연주가 든 패턴을 배치하세요." : "먼저 스텝이나 노트를 추가하세요.");
      return;
    }
    const playbackTasks: Promise<number>[] = [];
    for (const part of material.pitched) {
      if (part.notes.length > 0) {
        const synth = synthForPattern(part.playbackId, part.instrumentId);
        synth.setSynthesisEngine(part.synthesisEngine);
        synth.setReverbSend(part.reverbSend);
        playbackTasks.push(synth.play(part.notes, PPQ, bpm, part.controls, part.envelope));
      }
    }
    for (const part of material.drums) {
      if (part.hits.length > 0) {
        const synth = drumSynthForPattern(part.playbackId);
        synth.setReverbSend(part.reverbSend);
        playbackTasks.push(synth.play(part.hits, PPQ, bpm));
      }
    }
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
  const currentPitchGain = activePattern?.pitchGains?.[String(inputPitch)] ?? 1;

  const deleteActivePattern = () => {
    if (!activePattern || patterns.length <= 1) return;
    if (!window.confirm(`'${activePattern.name}'과 배치된 클립을 삭제할까요?`)) return;
    stopPlayback();
    deletePattern(activePattern.id);
  };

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

  const updatePitchDraft = (value: string) => {
    setPitchDraft(value);
    const parsed = Number(value);
    if (value.trim() !== "" && Number.isInteger(parsed) && parsed >= MIN_PITCH && parsed <= MAX_PITCH) {
      setInputPitch(parsed);
    }
  };

  return (
    <main className="daw-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">W</span><strong>WDAW</strong></div>
        <nav aria-label="주요 메뉴">
          <button onClick={() => void saveNow()}>저장</button>
          <button onClick={() => void loadNow()}>불러오기</button>
          <button
            ref={glossaryButtonRef}
            aria-haspopup="dialog"
            aria-expanded={glossaryOpen}
            onClick={() => setGlossaryOpen(true)}
          >
            용어
          </button>
        </nav>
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
        <span className="tool-hint">
          {editorView === "playlist"
            ? `플레이리스트 1/${playlistSnapDivision} 스냅`
            : editorView === "drum-sequencer"
              ? "드럼 1/16 스텝"
              : `피아노 롤 1/${pianoRollSnapDivision} 스냅`} · 서버 없이 로컬 자동 저장
        </span>
      </section>

      <section className="workspace">
        <SidebarBrowser />

        {editorView === "playlist" ? <PlaylistEditor /> : editorView === "drum-sequencer" ? (
          <DrumSequencer
            canDeletePattern={patterns.length > 1}
            onDeletePattern={deleteActivePattern}
            onPreview={triggerDrum}
          />
        ) : (
          <section className="piano-workspace">
            <header className="editor-header">
              <div><strong>피아노 롤 · {activePattern?.name}</strong><span>{activeInstrument?.name} · 1/{pianoRollSnapDivision} 스냅 · 상하좌우 스크롤</span></div>
              <div className="editor-controls">
                <label>스냅<select value={pianoRollSnapDivision} onChange={(event) => setPianoRollSnapDivision(Number(event.currentTarget.value) as SnapDivision)}><option value="4">1/4</option><option value="8">1/8</option><option value="16">1/16</option><option value="32">1/32</option></select></label>
                <label>마디<input type="number" min="1" max={MAX_BARS} value={barsDraft} onChange={(event) => updateBarsDraft(event.currentTarget.value)} onBlur={() => setBarsDraft(String(totalBars))} /></label>
                <span>{notes.length} notes</span>
                <button
                  disabled={notes.length === 0}
                  onClick={() => {
                    if (window.confirm(`현재 패턴의 노트 ${notes.length}개를 모두 지울까요?`)) clearAllNotesInStore();
                  }}
                >
                  노트 모두 지우기
                </button>
                <button disabled={patterns.length <= 1} onClick={deleteActivePattern}>패턴 삭제</button>
              </div>
            </header>
            <div className="canvas-frame"><PianoRollCanvas previewNote={previewNote} /></div>
          </section>
        )}

        <aside className="inspector-panel">
          {editorView === "playlist" ? (
            <MasterEffectsInspector />
          ) : editorView === "drum-sequencer" ? (
            <>
              <h2>드럼 스텝 속성</h2>
              <div className="selection-state"><span>현재 패턴</span><strong>{activePattern?.name}</strong></div>
              <label>새 스텝 Velocity<output>{inputVelocity}</output><input type="range" min="1" max="127" value={inputVelocity} onChange={(event) => setInputVelocity(event.currentTarget.valueAsNumber)} /></label>
              {activePattern && <PatternSoundControls pattern={activePattern} />}
              <div className="note-meta"><span>입력 단위</span><strong>1/16 · 마디당 16스텝</strong></div>
              <p className="inspector-help">스텝을 누를 때 설정된 Velocity가 저장됩니다. 채널 이름을 누르면 해당 절차적 드럼 소리를 미리 들을 수 있습니다.</p>
            </>
          ) : (
            <>
              <h2>노트 속성</h2>
              <div className="selection-state"><span>{hasMultipleSelection ? `${selectedNotes.length}개 노트 선택` : selectedNote ? "선택한 노트" : "다음 노트"}</span><strong>{hasMultipleSelection ? "여러 음정" : midiNoteName(inputPitch)}</strong></div>
              <label>MIDI 음정<input type="number" min={MIN_PITCH} max={MAX_PITCH} step="1" value={pitchDraft} disabled={hasMultipleSelection} onChange={(event) => updatePitchDraft(event.currentTarget.value)} onBlur={() => setPitchDraft(String(inputPitch))} /></label>
              <button className="preview-button" disabled={hasMultipleSelection} onClick={() => previewNote(inputPitch, inputVelocity)}>음정 미리듣기</button>
              <button className="clear-sustain" disabled={sustainEvents.length === 0} onClick={() => { if (window.confirm(`서스테인 이벤트 ${sustainEvents.length}개를 모두 지울까요?`)) clearSustainEvents(); }}>서스테인 이벤트 모두 지우기</button>
              <label>Velocity<output>{inputVelocity}</output><input type="range" min="1" max="127" value={inputVelocity} onChange={(event) => setInputVelocity(event.currentTarget.valueAsNumber)} /></label>
              <label>
                현재 패턴 · {midiNoteName(inputPitch)} 음정 게인
                <output>{Math.round(currentPitchGain * 100)}%</output>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round(currentPitchGain * 100)}
                  disabled={hasMultipleSelection}
                  onChange={(event) => setPitchGain(inputPitch, event.currentTarget.valueAsNumber / 100)}
                />
              </label>
              <p className="inspector-help">이 값은 전역 설정이 아니라 현재 패턴에서 같은 음정의 노트에만 곱해집니다. 개별 노트의 세기는 Velocity로 조절합니다.</p>
              {activePattern && <PatternSoundControls pattern={activePattern} showEnvelope />}
              <div className="note-meta"><span>길이</span><strong>{hasMultipleSelection ? "여러 길이" : formatNoteLength(selectedNote?.durationTick ?? ticksForDivision(pianoRollSnapDivision))}</strong></div>
            </>
          )}
        </aside>
      </section>

      <footer><span>Web Audio 절차적 악기 엔진</span><span>음역 {midiNoteName(MIN_PITCH)}–{midiNoteName(MAX_PITCH)}</span><span className="ready">● {audioStatus}</span></footer>
      {glossaryOpen && <MusicGlossaryDialog onClose={closeGlossary} />}
    </main>
  );
}
