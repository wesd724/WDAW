import { useEditorStore } from "./editor-store";

export function MasterEffectsInspector() {
  const { masterEffects, setMasterReverb, setMasterLimiter } = useEditorStore();
  const { reverb, limiter } = masterEffects;

  return (
    <>
      <h2>마스터 효과</h2>
      <p className="inspector-help">모든 악기의 dry 신호와 공용 리버브 return이 마지막 리미터를 거쳐 출력됩니다.</p>

      <section className="effect-section">
        <label className="effect-toggle">
          <span>리버브 Return</span>
          <input
            type="checkbox"
            checked={reverb.enabled}
            onChange={(event) => setMasterReverb({ ...reverb, enabled: event.currentTarget.checked })}
          />
        </label>
        <label>Return<output>{Math.round(reverb.returnLevel * 100)}%</output><input type="range" min="0" max="100" value={Math.round(reverb.returnLevel * 100)} onChange={(event) => setMasterReverb({ ...reverb, returnLevel: event.currentTarget.valueAsNumber / 100 })} /></label>
        <label>Decay<output>{reverb.decaySeconds.toFixed(1)}s</output><input type="range" min="0.2" max="8" step="0.1" value={reverb.decaySeconds} onChange={(event) => setMasterReverb({ ...reverb, decaySeconds: event.currentTarget.valueAsNumber })} /></label>
        <label>Pre-delay<output>{Math.round(reverb.preDelaySeconds * 1000)}ms</output><input type="range" min="0" max="200" value={Math.round(reverb.preDelaySeconds * 1000)} onChange={(event) => setMasterReverb({ ...reverb, preDelaySeconds: event.currentTarget.valueAsNumber / 1000 })} /></label>
        <label>Damping<output>{Math.round(reverb.dampingFrequency)}Hz</output><input type="range" min="500" max="20000" step="100" value={reverb.dampingFrequency} onChange={(event) => setMasterReverb({ ...reverb, dampingFrequency: event.currentTarget.valueAsNumber })} /></label>
      </section>

      <section className="effect-section">
        <label className="effect-toggle">
          <span>마스터 리미터</span>
          <input
            type="checkbox"
            checked={limiter.enabled}
            onChange={(event) => setMasterLimiter({ ...limiter, enabled: event.currentTarget.checked })}
          />
        </label>
        <label>Threshold<output>{limiter.thresholdDb.toFixed(1)}dB</output><input type="range" min="-24" max="0" step="0.5" value={limiter.thresholdDb} onChange={(event) => setMasterLimiter({ ...limiter, thresholdDb: event.currentTarget.valueAsNumber })} /></label>
        <label>Ceiling<output>{limiter.ceilingDb.toFixed(1)}dB</output><input type="range" min="-12" max="0" step="0.1" value={limiter.ceilingDb} onChange={(event) => setMasterLimiter({ ...limiter, ceilingDb: event.currentTarget.valueAsNumber })} /></label>
        <label>Release<output>{Math.round(limiter.releaseSeconds * 1000)}ms</output><input type="range" min="10" max="1000" step="10" value={Math.round(limiter.releaseSeconds * 1000)} onChange={(event) => setMasterLimiter({ ...limiter, releaseSeconds: event.currentTarget.valueAsNumber / 1000 })} /></label>
      </section>
    </>
  );
}
