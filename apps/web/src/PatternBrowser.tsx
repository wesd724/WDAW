import { useEditorStore } from "./editor-store";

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

  return (
    <section className="pattern-browser" aria-label="패턴 목록">
      <div className="panel-heading">
        <h2>패턴</h2>
        <button onClick={createPattern} title="새 패턴 만들기">＋</button>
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
              onDoubleClick={() => setEditorView("piano-roll")}
            >
              <strong>{pattern.name}</strong>
              <span>{noteCount}개 노트</span>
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
        <button onClick={() => setEditorView("piano-roll")}>피아노 롤 편집</button>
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
