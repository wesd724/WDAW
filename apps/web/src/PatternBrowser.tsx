import { editorViewForPattern, useEditorStore } from "./editor-store";

export function PatternBrowser() {
  const {
    patterns,
    activePatternId,
    notes,
    createPattern,
    selectPattern,
    renamePattern,
    deletePattern,
    setEditorView,
  } = useEditorStore();
  const activePattern = patterns.find((pattern) => pattern.id === activePatternId);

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
        <div className="pattern-create-actions">
          <button onClick={() => createPattern("soft-keys")} title="새 건반 패턴 만들기">＋ 건반</button>
          <button onClick={() => createPattern("procedural-drums")} title="새 드럼 패턴 만들기">＋ 드럼</button>
        </div>
      </div>
      <div className="pattern-list">
        {patterns.map((pattern) => {
          const active = pattern.id === activePatternId;
          const noteCount = active ? notes.length : pattern.notes.length;
          return (
            <button
              key={pattern.id}
              className={active ? "pattern-card active" : "pattern-card"}
              style={{ borderLeftColor: pattern.color }}
              onClick={() => selectPattern(pattern.id)}
              onDoubleClick={() => editPattern(pattern.id)}
            >
              <span className="pattern-card-copy">
                <strong>{pattern.name}</strong>
                <small>{pattern.instrumentId === "instrument-procedural-drums" ? "드럼" : "건반"}</small>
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
      <div className="pattern-actions">
        <button onClick={() => activePattern && editPattern(activePattern.id)}>
          {activePattern?.instrumentId === "instrument-procedural-drums" ? "드럼 시퀀서 편집" : "피아노 롤 편집"}
        </button>
        <button
          disabled={patterns.length <= 1}
          onClick={() => {
            const pattern = patterns.find((candidate) => candidate.id === activePatternId);
            if (pattern && window.confirm(`'${pattern.name}'과 배치된 클립을 삭제할까요?`)) {
              deletePattern(activePatternId);
            }
          }}
        >
          삭제
        </button>
      </div>
    </section>
  );
}
