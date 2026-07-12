import { TimelineCanvas } from "./TimelineCanvas";
import { useEditorStore } from "./editor-store";

const tracks = [
  { id: "track-drums", name: "Drums", color: "#f38ba8" },
  { id: "track-bass", name: "Bass", color: "#8bd5ca" },
  { id: "track-keys", name: "Keys", color: "#c6a0f6" },
] as const;

export function App() {
  const { bpm, isPlaying, selectedTrackId, selectTrack, togglePlayback } = useEditorStore();

  return (
    <main className="daw-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">W</span><strong>WDAW</strong></div>
        <nav aria-label="Project menu"><button>File</button><button>Edit</button><button>View</button></nav>
        <div className="project-title">Untitled Project <span>Local</span></div>
        <button className="export-button">Export</button>
      </header>

      <section className="transport" aria-label="Transport controls">
        <button aria-label="Go to start">|◀</button>
        <button className="play-button" aria-label={isPlaying ? "Pause" : "Play"} onClick={togglePlayback}>
          {isPlaying ? "Ⅱ" : "▶"}
        </button>
        <button aria-label="Stop">■</button>
        <div className="counter"><span>001</span><b>02</b><span>240</span></div>
        <label>BPM <output>{bpm.toFixed(1)}</output></label>
        <label>Time <output>4 / 4</output></label>
        <div className="transport-spacer" />
        <button className="active-tool">Pointer</button><button>Split</button><button>Draw</button>
      </section>

      <section className="workspace">
        <aside className="browser-panel">
          <h2>Browser</h2>
          <input aria-label="Search library" placeholder="Search sounds" />
          <details open><summary>Project</summary><button>Audio files</button><button>Patterns</button></details>
          <details open><summary>Library</summary><button>Drums</button><button>Instruments</button><button>Effects</button></details>
          <p className="empty-hint">Drop audio files here to begin.</p>
        </aside>

        <section className="arrangement">
          <div className="track-headers">
            <div className="ruler-spacer">Tracks</div>
            {tracks.map((track) => (
              <button
                key={track.id}
                className={selectedTrackId === track.id ? "track selected" : "track"}
                onClick={() => selectTrack(track.id)}
              >
                <span className="track-dot" style={{ background: track.color }} />
                <strong>{track.name}</strong><small>M&nbsp;&nbsp; S</small>
              </button>
            ))}
          </div>
          <div className="canvas-frame"><TimelineCanvas /></div>
        </section>

        <aside className="inspector-panel">
          <h2>Inspector</h2>
          <div className="inspector-section"><span>Track</span><strong>{tracks.find((track) => track.id === selectedTrackId)?.name}</strong></div>
          <label>Volume <input type="range" min="-60" max="6" defaultValue="0" /><output>0.0 dB</output></label>
          <label>Pan <input type="range" min="-100" max="100" defaultValue="0" /><output>C</output></label>
          <button className="add-effect">+ Add effect</button>
        </aside>
      </section>

      <footer><span>44.1 kHz</span><span>Buffer: —</span><span className="ready">● Audio engine ready for initialization</span></footer>
    </main>
  );
}
