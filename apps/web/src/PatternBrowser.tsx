import { editorViewForPattern, useEditorStore } from "./editor-store";
import { instrumentForId } from "./instrument-catalog";

export function PatternBrowser() {
  const {
    patterns,
    activePatternId,
    notes,
    selectPattern,
    renamePattern,
    setEditorView,
  } = useEditorStore();

  const editPattern = (patternId: string) => {
    const pattern = patterns.find((candidate) => candidate.id === patternId);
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
        {patterns.map((pattern) => {
          const active = pattern.id === activePatternId;
          const noteCount = active ? notes.length : pattern.notes.length;
          const instrument = instrumentForId(pattern.instrumentId);
          return (
            <button
              key={pattern.id}
              className={active ? "pattern-card active" : "pattern-card"}
              style={{ borderLeftColor: pattern.color }}
              onClick={() => editPattern(pattern.id)}
            >
              <span className="pattern-card-copy">
                <strong>{pattern.name}</strong>
                <small>{instrument.name}</small>
              </span>
              <span>{noteCount}{pattern.instrumentId === "instrument-procedural-drums" ? "개 히트" : "개 노트"}</span>
            </button>
          );
        })}
      </div>
      <label className="pattern-name-editor">
        선택한 패턴 이름
        <input
          value={patterns.find((pattern) => pattern.id === activePatternId)?.name ?? ""}
          onChange={(event) => renamePattern(activePatternId, event.currentTarget.value)}
        />
      </label>
    </section>
  );
}
