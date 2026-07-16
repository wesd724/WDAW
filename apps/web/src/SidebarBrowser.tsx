import { useState } from "react";
import { InstrumentBrowser } from "./InstrumentBrowser";
import { PatternBrowser } from "./PatternBrowser";

type BrowserTab = "instruments" | "patterns";

export function SidebarBrowser() {
  const [tab, setTab] = useState<BrowserTab>("instruments");

  return (
    <aside className="browser-panel">
      <div className="browser-tabs" role="tablist" aria-label="사이드바 브라우저">
        <button
          role="tab"
          aria-selected={tab === "instruments"}
          className={tab === "instruments" ? "active" : ""}
          onClick={() => setTab("instruments")}
        >
          악기
        </button>
        <button
          role="tab"
          aria-selected={tab === "patterns"}
          className={tab === "patterns" ? "active" : ""}
          onClick={() => setTab("patterns")}
        >
          패턴
        </button>
      </div>
      <div role="tabpanel">
        {tab === "instruments" ? <InstrumentBrowser /> : <PatternBrowser />}
      </div>
      <p className="empty-hint">
        {tab === "instruments"
          ? "음색을 선택해 새 패턴을 만듭니다."
          : "선택한 패턴은 플레이리스트의 어느 트랙에든 자유롭게 놓을 수 있습니다."}
      </p>
    </aside>
  );
}
