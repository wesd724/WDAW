import { useEffect, useState } from "react";
import { InstrumentBrowser } from "./InstrumentBrowser";
import { PatternBrowser } from "./PatternBrowser";
import { committedPatterns, useEditorStore } from "./editor-store";

type BrowserTab = "instruments" | "patterns";

export function SidebarBrowser() {
  const [tab, setTab] = useState<BrowserTab>("instruments");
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
        {activeTab === "instruments" ? <InstrumentBrowser /> : <PatternBrowser />}
      </div>
      <p className="empty-hint">
        {activeTab === "instruments"
          ? "음색을 선택해 빈 편집기를 열고 첫 노트나 드럼 히트를 입력하면 패턴으로 저장합니다."
          : editorView === "playlist"
            ? "한 번 클릭하면 배치 패턴만 바뀝니다. 열기 버튼이나 더블클릭으로 편집기를 엽니다."
            : "패턴을 선택하면 해당 피아노 롤 또는 드럼 시퀀서가 열립니다."}
      </p>
    </aside>
  );
}
