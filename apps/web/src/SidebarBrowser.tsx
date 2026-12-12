import { useEffect, useRef, useState } from "react";
import { InstrumentBrowser } from "./InstrumentBrowser";
import { PatternBrowser } from "./PatternBrowser";
import { committedPatterns, useEditorStore } from "./editor-store";

type BrowserTab = "instruments" | "patterns";

interface SidebarBrowserProps {
  readonly onDeletePatterns: (patternIds: readonly string[]) => boolean;
}

export function SidebarBrowser({ onDeletePatterns }: SidebarBrowserProps) {
  const [tab, setTab] = useState<BrowserTab>("instruments");
  const instrumentsTab = useRef<HTMLButtonElement>(null);
  const { editorView, patterns, draftPatternId } = useEditorStore();
  const hasCommittedPatterns = committedPatterns(patterns, draftPatternId).length > 0;
  const activeTab = hasCommittedPatterns ? tab : "instruments";

  useEffect(() => {
    if (!hasCommittedPatterns && tab !== "instruments") setTab("instruments");
  }, [hasCommittedPatterns, tab]);

  return (
    <aside id="browser-panel" className="browser-panel">
      <div className="browser-tabs" role="tablist" aria-label="사이드바 브라우저">
        <button
          ref={instrumentsTab}
          role="tab"
          aria-selected={activeTab === "instruments"}
          className={activeTab === "instruments" ? "active" : ""}
          onClick={() => setTab("instruments")}
        >
          악기
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "patterns"}
          className={activeTab === "patterns" ? "active" : ""}
          disabled={!hasCommittedPatterns}
          title={hasCommittedPatterns ? "저장된 패턴 목록" : "첫 노트나 드럼 히트를 입력하면 활성화됩니다."}
          onClick={() => setTab("patterns")}
        >
          패턴
        </button>
      </div>
      <div role="tabpanel">
        {activeTab === "instruments" ? <InstrumentBrowser /> : (
          <PatternBrowser
            onDeletePatterns={onDeletePatterns}
            onEmpty={() => instrumentsTab.current?.focus()}
          />
        )}
      </div>
      {activeTab === "patterns" && <p className="empty-hint">
        {editorView === "playlist"
          ? "클릭: 배치 패턴 선택 · 열기 또는 더블클릭: 편집"
          : "패턴을 누르면 해당 편집기가 열립니다."}
      </p>}
    </aside>
  );
}
