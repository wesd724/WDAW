import { INSTRUMENT_CATALOG, INSTRUMENT_CATEGORIES } from "./instrument-catalog";
import { useEditorStore } from "./editor-store";

export function InstrumentBrowser() {
  const createPattern = useEditorStore((state) => state.createPattern);

  return (
    <section className="instrument-browser" aria-label="악기 및 음색">
      <h2>악기·음색</h2>
      <p>악기를 선택하고 첫 노트나 히트를 입력하면 패턴이 저장됩니다.</p>
      {INSTRUMENT_CATEGORIES.map((category, index) => {
        const instruments = INSTRUMENT_CATALOG.filter((instrument) => instrument.category === category);
        return (
          <details key={category} open={index === 0 || category === "타악기"}>
            <summary>{category}<span>{instruments.length}</span></summary>
            <div>
              {instruments.map((instrument) => (
                <button
                  className="instrument-catalog-item"
                  key={instrument.id}
                  title={`${instrument.name} · ${instrument.description}`}
                  onClick={() => createPattern(instrument.id)}
                >
                  <strong>{instrument.name}</strong>
                  <small>{instrument.description}</small>
                  <b>＋</b>
                </button>
              ))}
            </div>
          </details>
        );
      })}
    </section>
  );
}
