import { committedPatterns, editorViewForPattern, useEditorStore } from "./editor-store";
import { instrumentForId } from "./instrument-catalog";

export function PatternBrowser() {
  const {
    patterns,
    activePatternId,
    draftPatternId,
    editorView,
    notes,
    selectPattern,
    renamePattern,
    setEditorView,
  } = useEditorStore();
  const savedPatterns = committedPatterns(patterns, draftPatternId);
  const activeSavedPattern = savedPatterns.find((pattern) => pattern.id === activePatternId);

  const editPattern = (patternId: string) => {
    const pattern = savedPatterns.find((candidate) => candidate.id === patternId);
    if (!pattern) return;
    selectPattern(pattern.id);
    setEditorView(editorViewForPattern(pattern));
  };

  return (
    <section className="pattern-browser" aria-label="패턴 목록">
      <div className="panel-heading">
        <h2>패턴</h2>
      </div>
      <div className="pattern-list">
        {savedPatterns.map((pattern) => {
          const active = pattern.id === activePatternId;
          const noteCount = active ? notes.length : pattern.notes.length;
          const instrument = instrumentForId(pattern.instrumentId);
          return (
            <div
              key={pattern.id}
              className={active ? "pattern-card active" : "pattern-card"}
              style={{ borderLeftColor: pattern.color }}
            >
              <button
                className="pattern-card-select"
                aria-pressed={active}
                title={editorView === "playlist"
                  ? "플레이리스트에 배치할 패턴으로 선택 · 더블클릭으로 편집 열기"
                  : "패턴 선택"}
                onClick={() => selectPattern(pattern.id)}
                onDoubleClick={() => editPattern(pattern.id)}
              >
                <span className="pattern-card-copy">
                  <strong>{pattern.name}</strong>
                  <small>{instrument.name}</small>
                </span>
                <span className="pattern-card-count">
                  {noteCount}{pattern.instrumentId === "instrument-procedural-drums" ? "개 히트" : "개 노트"}
                </span>
              </button>
              <button
                className="pattern-card-edit"
                aria-label={`${pattern.name} 편집 열기`}
                title="패턴 편집 열기"
                onClick={() => editPattern(pattern.id)}
              >
                열기
              </button>
            </div>
          );
        })}
      </div>
      <label className="pattern-name-editor">
        선택한 패턴 이름
        <input
          value={activeSavedPattern?.name ?? ""}
          disabled={!activeSavedPattern}
          onChange={(event) => renamePattern(activePatternId, event.currentTarget.value)}
        />
      </label>
    </section>
  );
}
