import { useRef, useState, type MouseEvent } from "react";
import { committedPatterns, editorViewForPattern, useEditorStore } from "./editor-store";
import { instrumentForId } from "./instrument-catalog";

interface PatternBrowserProps {
  readonly onDeletePatterns: (patternIds: readonly string[]) => boolean;
  readonly onEmpty: () => void;
}

export function PatternBrowser({ onDeletePatterns, onEmpty }: PatternBrowserProps) {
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
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(() => new Set());
  const anchorId = useRef<string | undefined>(undefined);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const savedPatterns = committedPatterns(patterns, draftPatternId);
  const activeSavedPattern = savedPatterns.find((pattern) => pattern.id === activePatternId);
  const selectedIds = savedPatterns.filter((pattern) => checkedIds.has(pattern.id)).map((pattern) => pattern.id);
  const allSelected = savedPatterns.length > 0 && savedPatterns.length === selectedIds.length;

  const togglePattern = (patternId: string, range: boolean) => {
    const anchorIndex = savedPatterns.findIndex((pattern) => pattern.id === anchorId.current);
    const targetIndex = savedPatterns.findIndex((pattern) => pattern.id === patternId);
    const hasRange = range && anchorIndex >= 0 && targetIndex >= 0;
    const rangeIds = hasRange
      ? savedPatterns.slice(Math.min(anchorIndex, targetIndex), Math.max(anchorIndex, targetIndex) + 1)
        .map((pattern) => pattern.id)
      : [patternId];
    if (!hasRange) anchorId.current = patternId;
    setCheckedIds((current) => {
      const next = new Set(current);
      if (!hasRange && next.has(patternId)) next.delete(patternId);
      else for (const id of rangeIds) next.add(id);
      return next;
    });
  };

  const selectRow = (event: MouseEvent<HTMLButtonElement>, patternId: string) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      togglePattern(patternId, event.shiftKey);
      return;
    }
    anchorId.current = patternId;
    selectPattern(patternId);
  };

  const deleteSelection = () => {
    if (!onDeletePatterns(selectedIds)) return;
    setCheckedIds(new Set());
    anchorId.current = undefined;
    if (allSelected) onEmpty();
    else selectAllRef.current?.focus();
  };

  const editPattern = (patternId: string) => {
    const pattern = savedPatterns.find((candidate) => candidate.id === patternId);
    if (!pattern) return;
    selectPattern(pattern.id);
    setEditorView(editorViewForPattern(pattern));
  };

  return (
    <section className="pattern-browser" aria-label="패턴 목록">
      <div className="pattern-actions">
        <label className="pattern-select-all">
          <input
            ref={(element) => {
              selectAllRef.current = element;
              if (element) element.indeterminate = selectedIds.length > 0 && !allSelected;
            }}
            type="checkbox"
            checked={allSelected}
            onChange={(event) => {
              setCheckedIds(new Set(event.currentTarget.checked ? savedPatterns.map((pattern) => pattern.id) : []));
              anchorId.current = undefined;
            }}
          />
          전체 선택
        </label>
        <button type="button" disabled={selectedIds.length === 0} onClick={deleteSelection}>
          {selectedIds.length > 0 ? `${selectedIds.length}개 삭제` : "선택 삭제"}
        </button>
      </div>
      <div className="pattern-list">
        {savedPatterns.map((pattern) => {
          const active = pattern.id === activePatternId;
          const checked = checkedIds.has(pattern.id);
          const noteCount = active ? notes.length : pattern.notes.length;
          const instrument = instrumentForId(pattern.instrumentId);
          return (
            <div
              key={pattern.id}
              className={`pattern-card${active ? " active" : ""}${checked ? " checked" : ""}`}
              style={{ borderLeftColor: pattern.color }}
            >
              <label className="pattern-card-check" title="삭제할 패턴 선택">
                <input
                  type="checkbox"
                  aria-label={`삭제할 패턴 선택 · ${pattern.name}`}
                  checked={checked}
                  onChange={() => togglePattern(pattern.id, false)}
                />
              </label>
              <button
                className="pattern-card-select"
                aria-pressed={active}
                title={editorView === "playlist"
                  ? "플레이리스트에 배치할 패턴으로 선택 · 더블클릭으로 편집 열기"
                  : "패턴 선택"}
                onClick={(event) => selectRow(event, pattern.id)}
                onDoubleClick={(event) => {
                  if (!event.ctrlKey && !event.metaKey && !event.shiftKey) editPattern(pattern.id);
                }}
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
