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
import { EditorGuide } from "./EditorGuide";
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
import { playbackCursorClock, type PlaybackCursorScope } from "./playback-cursor";
import { instrumentForId } from "./instrument-catalog";
import { SidebarBrowser } from "./SidebarBrowser";
import {
  MIN_WORKSPACE_EDITOR_WIDTH,
  WORKSPACE_RESIZE_HANDLE_WIDTH,
  WorkspacePanelResizeHandle,
  useWorkspacePanelSizes,
} from "./WorkspacePanelResizer";

const masterBus = new WebAudioMasterBus();
const synths = new Map<string, WebAudioSynth>();
const drumSynths = new Map<string, WebAudioDrumSynth>();
const projectRepository = new IndexedDbProjectRepository();
let audioInstanceSequence = 0;

function synthForPattern(patternId: string, instrumentId: string): WebAudioSynth {
  const existing = synths.get(patternId);
  if (existing) return existing;
  const instrument = instrumentForId(instrumentId);
  const synth = new WebAudioSynth(
    instrument.presetId ?? "soft-piano",
    masterBus,
    `synth:${patternId}:${++audioInstanceSequence}`,
  );
  synths.set(patternId, synth);
  return synth;
}

function drumSynthForPattern(patternId: string): WebAudioDrumSynth {
  const existing = drumSynths.get(patternId);
  if (existing) return existing;
  const synth = new WebAudioDrumSynth(masterBus, `drums:${patternId}:${++audioInstanceSequence}`);
  drumSynths.set(patternId, synth);
  return synth;
}

function stopAllSynths(): void {
  for (const synth of synths.values()) synth.stop();
  for (const synth of drumSynths.values()) synth.stop();
}

function disposeSynthForPattern(patternId: string): void {
  synths.get(patternId)?.dispose();
  synths.delete(patternId);
  drumSynths.get(patternId)?.dispose();
  drumSynths.delete(patternId);
}

function disposeAllSynths(): void {
  for (const patternId of new Set([...synths.keys(), ...drumSynths.keys()])) {
    disposeSynthForPattern(patternId);
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeAllSynths();
    masterBus.dispose();
  });
}

type SaveStatus = "불러오는 중" | "저장 중" | "저장됨" | "저장 오류";
type LoadFailure = "invalid" | "unavailable" | undefined;

function isVelocityAdjustmentKey(key: string): boolean {
  return key === "ArrowLeft" || key === "ArrowRight"
    || key === "ArrowUp" || key === "ArrowDown"
    || key === "Home" || key === "End"
    || key === "PageUp" || key === "PageDown";
}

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

function readInspectorOpen(): boolean {
  try {
    return window.localStorage.getItem('wdaw:inspector-open') === 'true';
  } catch {
    return false;
  }
}

export function App() {
  const state = useEditorStore();
  const {
    projectName,
    patterns,
    masterEffects,
    activePatternId,
    draftPatternId,
    editorView,
    notes,
    sustainEvents,
    selectedNoteIds,
    inputVelocity,
    isPlaying,
    bpm,
    totalBars,
    pianoRollSnapDivision,
    playlistBars,
    clearAllNotes: clearAllNotesInStore,
    clearSustainEvents,
    deletePattern,
    setProjectName,
    setEditorView,
    setInputVelocity,
    beginPatternEdit,
    endPatternEdit,
    setPitchGain,
    setBpm,
    setTotalBars,
    setPianoRollSnapDivision,
    setPlaying,
  } = state;
  const activePattern = patterns.find((pattern) => pattern.id === activePatternId);
  const activePatternIsDraft = activePatternId === draftPatternId;
  const activeInstrument = activePattern ? instrumentForId(activePattern.instrumentId) : undefined;
  const [audioStatus, setAudioStatus] = useState("소리를 들으려면 화면을 클릭하세요.");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("불러오는 중");
  const [storageReady, setStorageReady] = useState(false);
  const [loadFailure, setLoadFailure] = useState<LoadFailure>(undefined);
  const [unreadableProject, setUnreadableProject] = useState<unknown>(undefined);
  const [backupError, setBackupError] = useState(false);
  const [bpmDraft, setBpmDraft] = useState(String(bpm));
  const [barsDraft, setBarsDraft] = useState(String(totalBars));
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(readInspectorOpen);
  const playbackTimer = useRef<number | undefined>(undefined);
  const autoSaveTimer = useRef<number | undefined>(undefined);
  const persistenceReady = useRef(false);
  const playbackGeneration = useRef(0);
  const playbackStarting = useRef(false);
  const glossaryButtonRef = useRef<HTMLButtonElement>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const {
    browserWidth,
    inspectorWidth,
    browserMinimumWidth,
    browserMaximumWidth,
    inspectorMinimumWidth,
    inspectorMaximumWidth,
    resizePanel,
    resetPanel,
  } = useWorkspacePanelSizes(workspaceRef, inspectorOpen);
  const selectedNotes = notes.filter((note) => selectedNoteIds.includes(note.id));
  const selectedNote = selectedNotes.length === 1 ? selectedNotes[0] : undefined;
  const hasMultipleSelection = selectedNotes.length > 1;
  const closeGlossary = useCallback(() => {
    setGlossaryOpen(false);
    window.requestAnimationFrame(() => glossaryButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const project = await projectRepository.load("local-project");
        if (!active) return;
        if (project === undefined) {
          await projectRepository.save(editorStateToProject(useEditorStore.getState()));
        } else if (isProjectDocument(project)) {
          useEditorStore.getState().loadProject(project);
        } else {
          setUnreadableProject(project);
          setLoadFailure("invalid");
          return;
        }
        if (!active) return;
        persistenceReady.current = true;
        setStorageReady(true);
        setSaveStatus("저장됨");
      } catch {
        if (active) {
          setLoadFailure("unavailable");
          setSaveStatus("저장 오류");
        }
      }
    };
    void load();
    const unsubscribe = useEditorStore.subscribe(() => {
      if (!persistenceReady.current) return;
      if (autoSaveTimer.current !== undefined) window.clearTimeout(autoSaveTimer.current);
      if (active) setSaveStatus("저장 중");
      autoSaveTimer.current = window.setTimeout(() => {
        autoSaveTimer.current = undefined;
        if (!persistenceReady.current) return;
        void projectRepository.save(editorStateToProject(useEditorStore.getState()))
          .then(() => { if (active) setSaveStatus("저장됨"); })
          .catch(() => { if (active) setSaveStatus("저장 오류"); });
      }, 450);
    });
    return () => {
      active = false;
      persistenceReady.current = false;
      unsubscribe();
      if (autoSaveTimer.current !== undefined) window.clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = undefined;
      if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
      playbackCursorClock.stop();
      disposeAllSynths();
    };
  }, []);

  useEffect(() => setBpmDraft(String(bpm)), [bpm]);
  useEffect(() => setBarsDraft(String(totalBars)), [totalBars]);
  useEffect(() => {
    try {
      window.localStorage.setItem('wdaw:inspector-open', String(inspectorOpen));
    } catch {
      // 저장소가 없어도 현재 세션에서는 패널을 여닫을 수 있다.
    }
  }, [inspectorOpen]);
  useEffect(() => masterBus.setSettings(masterEffects), [masterEffects]);
  useEffect(() => {
    const activeIds = new Set(patterns.map((pattern) => pattern.id));
    for (const patternId of new Set([...synths.keys(), ...drumSynths.keys()])) {
      if (!activeIds.has(patternId)) disposeSynthForPattern(patternId);
    }
  }, [patterns]);
  useEffect(() => {
    if (!activePattern) return;
    const outputGain = activePattern.outputGain ?? 1;
    if (activePattern.instrumentId === "instrument-procedural-drums") {
      drumSynths.get(activePattern.id)?.setOutputGain(outputGain);
    } else {
      synths.get(activePattern.id)?.setOutputGain(outputGain);
    }
  }, [activePattern?.id, activePattern?.instrumentId, activePattern?.outputGain]);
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
    if (!persistenceReady.current) return;
    setSaveStatus("저장 중");
    try {
      await projectRepository.save(editorStateToProject(useEditorStore.getState()));
      setSaveStatus("저장됨");
    } catch {
      setSaveStatus("저장 오류");
    }
  };

  const loadNow = async () => {
    if (!persistenceReady.current) return;
    persistenceReady.current = false;
    if (autoSaveTimer.current !== undefined) window.clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = undefined;
    setStorageReady(false);
    setSaveStatus("불러오는 중");
    try {
      const project = await projectRepository.load(useEditorStore.getState().projectId);
      if (project === undefined) {
        persistenceReady.current = true;
        setStorageReady(true);
        setSaveStatus("저장 오류");
        return;
      }
      if (!isProjectDocument(project)) {
        setUnreadableProject(project);
        setLoadFailure("invalid");
        return;
      }
      stopPlayback();
      disposeAllSynths();
      useEditorStore.getState().loadProject(project);
      persistenceReady.current = true;
      setStorageReady(true);
      setSaveStatus("저장됨");
    } catch {
      setLoadFailure("unavailable");
      setSaveStatus("저장 오류");
    }
  };

  const downloadStoredProject = () => {
    try {
      const json = JSON.stringify(unreadableProject, null, 2);
      if (json === undefined) throw new Error("백업할 데이터가 없습니다.");
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "wdaw-recovery-project.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setBackupError(false);
    } catch {
      setBackupError(true);
    }
  };

  const previewNote = (pitch: number, velocity: number) => {
    if (!activePattern) return;
    const outputGain = activePattern.outputGain ?? 1;
    if (outputGain <= 0) {
      setAudioStatus("현재 패턴 볼륨이 0%입니다.");
      return;
    }
    const gain = activePattern.pitchGains?.[String(pitch)] ?? 1;
    if (gain <= 0) {
      setAudioStatus(`현재 패턴의 ${midiNoteName(pitch)} 음정 게인이 0%입니다.`);
      return;
    }
    const synth = synthForPattern(activePattern.id, activePattern.instrumentId);
    synth.setSynthesisEngine(activePattern.synthesisEngine ?? "reference");
    synth.setOutputGain(outputGain);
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
    if (!activePattern) return;
    const outputGain = activePattern.outputGain ?? 1;
    if (outputGain <= 0) {
      setAudioStatus("현재 패턴 볼륨이 0%입니다.");
      return;
    }
    const gain = activePattern?.drumVoiceGains?.[String(pitch)] ?? 1;
    const scaledVelocity = Math.round(inputVelocity * gain);
    if (scaledVelocity <= 0) {
      setAudioStatus(`${label} 채널 볼륨이 0%입니다.`);
      return;
    }
    const synth = drumSynthForPattern(activePattern.id);
    synth.setOutputGain(outputGain);
    synth.setReverbSend(activePattern.reverbSend ?? 0.08);
    void synth.trigger(sound, scaledVelocity)
      .then(() => setAudioStatus(`${label} 절차적 합성`))
      .catch(() => setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다."));
  };

  const stopPlayback = () => {
    playbackGeneration.current += 1;
    playbackStarting.current = false;
    playbackCursorClock.stop();
    stopAllSynths();
    setPlaying(false);
    if (playbackTimer.current !== undefined) window.clearTimeout(playbackTimer.current);
    playbackTimer.current = undefined;
    setAudioStatus("재생 정지");
  };

  const togglePlayback = async () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (playbackStarting.current) return;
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
    const cursorScope: PlaybackCursorScope = editorView === "playlist"
      ? { kind: "playlist" }
      : { kind: "pattern", patternId: activePattern?.id ?? activePatternId };
    const cursorTotalTicks = (editorView === "playlist" ? playlistBars : totalBars) * PPQ * 4;
    const generation = playbackGeneration.current + 1;
    playbackGeneration.current = generation;
    playbackStarting.current = true;

    try {
      const sequenceStartTime = await masterBus.preparePlaybackStart();
      if (generation !== playbackGeneration.current) return;
      const playbackTasks: Promise<number>[] = [];
      for (const part of material.pitched) {
        if (part.notes.length > 0) {
          const synth = synthForPattern(part.playbackId, part.instrumentId);
          synth.setSynthesisEngine(part.synthesisEngine);
          synth.setOutputGain(part.outputGain);
          synth.setReverbSend(part.reverbSend);
          playbackTasks.push(synth.play(
            part.notes,
            PPQ,
            bpm,
            part.controls,
            part.envelope,
            sequenceStartTime,
          ));
        }
      }
      for (const part of material.drums) {
        if (part.hits.length > 0) {
          const synth = drumSynthForPattern(part.playbackId);
          synth.setOutputGain(part.outputGain);
          synth.setReverbSend(part.reverbSend);
          playbackTasks.push(synth.play(part.hits, PPQ, bpm, sequenceStartTime));
        }
      }
      const durations = await Promise.all(playbackTasks);
      if (generation !== playbackGeneration.current) {
        stopAllSynths();
        return;
      }
      const duration = Math.max(...durations);
      playbackCursorClock.start({
        scope: cursorScope,
        startContextTime: sequenceStartTime,
        beatsPerMinute: bpm,
        ppq: PPQ,
        totalTicks: cursorTotalTicks,
        readContextTime: () => masterBus.playbackContextTime(),
      });
      setPlaying(true);
      setAudioStatus(`${eventCount}개 이벤트 재생 중`);
      const currentContextTime = masterBus.playbackContextTime() ?? sequenceStartTime;
      const startDelay = Math.max(0, sequenceStartTime - currentContextTime);
      playbackTimer.current = window.setTimeout(() => {
        if (generation !== playbackGeneration.current) return;
        playbackCursorClock.stop();
        setPlaying(false);
        setAudioStatus("재생 완료");
        playbackTimer.current = undefined;
      }, Math.ceil((startDelay + duration + 0.08) * 1000));
    } catch {
      if (generation === playbackGeneration.current) {
        playbackCursorClock.stop();
        stopAllSynths();
        setPlaying(false);
        setAudioStatus("브라우저에서 오디오를 시작하지 못했습니다.");
      }
    } finally {
      if (generation === playbackGeneration.current) playbackStarting.current = false;
    }
  };

  const patternEditorView = activePattern ? editorViewForPattern(activePattern) : "piano-roll";
  const isDrumPattern = activePattern?.instrumentId === "instrument-procedural-drums";
  const selectedPitchGain = selectedNote
    ? activePattern?.pitchGains?.[String(selectedNote.pitch)] ?? 1
    : undefined;

  const deleteActivePattern = () => {
    if (!activePattern || activePatternIsDraft) return;
    if (!window.confirm(`'${activePattern.name}'과 배치된 클립을 삭제할까요?`)) return;
    stopPlayback();
    deletePattern(activePattern.id);
    disposeSynthForPattern(activePattern.id);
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

  if (!storageReady) {
    return (
      <main className="project-recovery">
        <div className="project-recovery-card">
          <strong>WDAW</strong>
          {loadFailure === undefined ? (
            <p>로컬 프로젝트를 불러오는 중입니다.</p>
          ) : loadFailure === "invalid" ? (
            <>
              <h1>저장된 프로젝트를 읽을 수 없습니다</h1>
              <p>지원하지 않는 버전이거나 데이터가 손상되었습니다. 기존 저장값은 그대로 보존했고 편집과 자동 저장을 멈췄습니다.</p>
              <button onClick={downloadStoredProject}>원본 프로젝트 JSON 백업</button>
              {backupError && <p role="alert">백업 파일을 만들지 못했습니다. 브라우저 저장소를 확인해 주세요.</p>}
            </>
          ) : (
            <>
              <h1>브라우저 저장소에 접근할 수 없습니다</h1>
              <p>기존 프로젝트를 확인할 수 없어 편집과 저장을 멈췄습니다. 저장소 접근 상태를 확인한 뒤 페이지를 새로고침해 주세요.</p>
            </>
          )}
        </div>
      </main>
    );
  }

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
        <button className="play-button" aria-label={isPlaying ? "일시정지" : "재생"} onClick={() => void togglePlayback()}>{isPlaying ? "Ⅱ" : "▶"}</button>
        <button aria-label="정지" onClick={stopPlayback}>■</button>
        <div className="view-switcher">
          <button className={editorView === "playlist" ? "active" : ""} onClick={() => setEditorView("playlist")}>플레이리스트</button>
          <button className={editorView !== "playlist" ? "active" : ""} onClick={() => setEditorView(patternEditorView)}>
            {isDrumPattern ? "드럼 시퀀서" : "피아노 롤"}
          </button>
        </div>
        <label className="bpm-control">BPM<input className="bpm-input" type="number" min="30" max="300" value={bpmDraft} onChange={(event) => updateBpmDraft(event.currentTarget.value)} onBlur={() => setBpmDraft(String(bpm))} /></label>
        <div className="transport-spacer" />
        <button
          className={inspectorOpen ? 'inspector-toggle active' : 'inspector-toggle'}
          aria-expanded={inspectorOpen}
          aria-controls={inspectorOpen ? 'inspector-panel' : undefined}
          onClick={() => setInspectorOpen((open) => !open)}
        >
          {editorView === 'playlist' ? '마스터 효과' : '패턴 속성'}
        </button>
      </section>

      <section
        ref={workspaceRef}
        className={inspectorOpen ? 'workspace inspector-open' : 'workspace'}
        style={{
          gridTemplateColumns: inspectorOpen
            ? `${browserWidth}px ${WORKSPACE_RESIZE_HANDLE_WIDTH}px minmax(${MIN_WORKSPACE_EDITOR_WIDTH}px, 1fr) ${WORKSPACE_RESIZE_HANDLE_WIDTH}px ${inspectorWidth}px`
            : `${browserWidth}px ${WORKSPACE_RESIZE_HANDLE_WIDTH}px minmax(${MIN_WORKSPACE_EDITOR_WIDTH}px, 1fr)`,
        }}
      >
        <SidebarBrowser />
        <WorkspacePanelResizeHandle
          side="browser"
          value={browserWidth}
          minimum={browserMinimumWidth}
          maximum={browserMaximumWidth}
          onChange={(width) => resizePanel("browser", width)}
          onReset={() => resetPanel("browser")}
        />

        {editorView === "playlist" ? <PlaylistEditor /> : editorView === "drum-sequencer" ? (
          <DrumSequencer
            canDeletePattern={!activePatternIsDraft}
            onDeletePattern={deleteActivePattern}
            onPreview={triggerDrum}
          />
        ) : (
          <section className="piano-workspace">
            <header className="editor-header">
              <div className="editor-heading">
                <div className="editor-title-row">
                  <strong>피아노 롤 · {activePattern?.name}</strong>
                  <EditorGuide label="피아노 롤 조작 도움말">
                    클릭으로 노트를 입력하고 드래그로 이동하거나 길이를 조절합니다. Ctrl/Cmd를 누른 채 드래그하면 복사하고, 우클릭으로 삭제합니다. 마디 눈금 위에서 휠을 돌리면 가로 배율이 바뀝니다.
                  </EditorGuide>
                </div>
                <span>{activeInstrument?.name} · 1/{pianoRollSnapDivision} 스냅{activePatternIsDraft ? " · 첫 노트 입력 시 패턴 저장" : ""}</span>
              </div>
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
                <button disabled={activePatternIsDraft} onClick={deleteActivePattern}>패턴 삭제</button>
              </div>
            </header>
            <div className="canvas-frame"><PianoRollCanvas previewNote={previewNote} /></div>
          </section>
        )}

        {inspectorOpen && <WorkspacePanelResizeHandle
          side="inspector"
          value={inspectorWidth}
          minimum={inspectorMinimumWidth}
          maximum={inspectorMaximumWidth}
          onChange={(width) => resizePanel("inspector", width)}
          onReset={() => resetPanel("inspector")}
        />}
        {inspectorOpen && <aside id="inspector-panel" className="inspector-panel">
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
              <h2>노트 Velocity</h2>
              <div className="selection-state">
                <span>
                  {hasMultipleSelection
                    ? `${selectedNotes.length}개 노트 선택`
                    : selectedNote ? "선택한 노트" : "새 노트 기본값"}
                </span>
                <strong>
                  {hasMultipleSelection ? "여러 음정" : selectedNote ? midiNoteName(selectedNote.pitch) : inputVelocity}
                </strong>
              </div>
              <button className="clear-sustain" disabled={sustainEvents.length === 0} onClick={() => { if (window.confirm(`서스테인 이벤트 ${sustainEvents.length}개를 모두 지울까요?`)) clearSustainEvents(); }}>서스테인 이벤트 모두 지우기</button>
              <label>
                {selectedNotes.length > 0 ? "선택 노트 Velocity" : "새 노트 Velocity"}
                <output>{inputVelocity}</output>
                <input
                  type="range"
                  min="1"
                  max="127"
                  value={inputVelocity}
                  onChange={(event) => setInputVelocity(event.currentTarget.valueAsNumber)}
                  onPointerDown={() => { if (selectedNoteIds.length > 0) beginPatternEdit(); }}
                  onPointerUp={endPatternEdit}
                  onPointerCancel={endPatternEdit}
                  onKeyDown={(event) => { if (selectedNoteIds.length > 0 && isVelocityAdjustmentKey(event.key)) beginPatternEdit(); }}
                  onKeyUp={(event) => { if (isVelocityAdjustmentKey(event.key)) endPatternEdit(); }}
                  onBlur={endPatternEdit}
                />
              </label>
              {selectedNote && selectedPitchGain !== undefined ? (
                <label>
                  현재 패턴 · {midiNoteName(selectedNote.pitch)} 음정 게인
                  <output>{Math.round(selectedPitchGain * 100)}%</output>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={Math.round(selectedPitchGain * 100)}
                    onChange={(event) => setPitchGain(selectedNote.pitch, event.currentTarget.valueAsNumber / 100)}
                  />
                </label>
              ) : null}
              <p className="inspector-help">
                건반을 누르면 음정을 미리 들을 수 있습니다. Velocity는 새 노트의 기본 세기이며, 노트를 선택하면 선택 노트의 세기를 바꿉니다. 음정 게인은 노트 하나를 선택했을 때 표시됩니다.
              </p>
              {activePattern && <PatternSoundControls pattern={activePattern} showEnvelope />}
              <div className="note-meta"><span>길이</span><strong>{hasMultipleSelection ? "여러 길이" : formatNoteLength(selectedNote?.durationTick ?? ticksForDivision(pianoRollSnapDivision))}</strong></div>
            </>
          )}
        </aside>}
      </section>

      <footer><span>Web Audio 절차적 악기 엔진</span><span>음역 {midiNoteName(MIN_PITCH)}–{midiNoteName(MAX_PITCH)}</span><span className="ready">● {audioStatus}</span></footer>
      {glossaryOpen && <MusicGlossaryDialog onClose={closeGlossary} />}
    </main>
  );
}
