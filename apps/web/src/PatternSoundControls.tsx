import type { PatternDocument } from "@wdaw/daw-model";
import { supportsPhysicalModel } from "@wdaw/audio-engine";
import { synthEnvelopeForPattern, useEditorStore } from "./editor-store";
import { instrumentForId } from "./instrument-catalog";

interface PatternSoundControlsProps {
  readonly pattern: PatternDocument;
  readonly showEnvelope?: boolean;
}

export function PatternSoundControls({ pattern, showEnvelope = false }: PatternSoundControlsProps) {
  const {
    setSynthEnvelope,
    setSynthesisEngine,
    setPatternOutputGain,
    setPatternReverbSend,
  } = useEditorStore();
  const envelope = synthEnvelopeForPattern(pattern);
  const outputGain = pattern.outputGain ?? 1;
  const reverbSend = pattern.reverbSend ?? (showEnvelope ? 0.12 : 0.08);
  const instrument = instrumentForId(pattern.instrumentId);
  const presetId = instrument.presetId ?? "soft-piano";
  const canUsePhysicalModel = supportsPhysicalModel(presetId);

  return (
    <section className="effect-section pattern-sound-controls">
      <h3>패턴 출력</h3>
      <label>패턴 볼륨<output>{Math.round(outputGain * 100)}%</output><input type="range" min="0" max="100" value={Math.round(outputGain * 100)} onChange={(event) => setPatternOutputGain(event.currentTarget.valueAsNumber / 100)} /></label>
      <p className="effect-hint">노트 Velocity와 채널별 밸런스를 유지한 채 이 패턴의 원음과 잔향 출력을 함께 조절합니다.</p>
      {showEnvelope && (
        <>
          <h3>합성 엔진</h3>
          <label>
            렌더러
            <select
              value={canUsePhysicalModel ? pattern.synthesisEngine ?? "reference" : "reference"}
              onChange={(event) => setSynthesisEngine(event.currentTarget.value === "physical" ? "physical" : "reference")}
            >
              <option value="reference">참조 음색 (안정)</option>
              {canUsePhysicalModel && <option value="physical">Physical 모델 (실험)</option>}
            </select>
          </label>
          <p className="effect-hint">
            {canUsePhysicalModel
              ? "같은 노트로 안정 음색과 AudioWorklet 물리 모델을 즉시 비교할 수 있습니다."
              : "이 전자·모달 프리셋은 현재 참조 렌더러가 기준입니다."}
          </p>
          <h3>악기 ADSR</h3>
          <label>Attack<output>{envelope.attackSeconds.toFixed(2)}s</output><input type="range" min="0" max="5" step="0.01" value={envelope.attackSeconds} onChange={(event) => setSynthEnvelope({ ...envelope, attackSeconds: event.currentTarget.valueAsNumber })} /></label>
          <label>Decay<output>{envelope.decaySeconds.toFixed(2)}s</output><input type="range" min="0.01" max="5" step="0.01" value={envelope.decaySeconds} onChange={(event) => setSynthEnvelope({ ...envelope, decaySeconds: event.currentTarget.valueAsNumber })} /></label>
          <label>Sustain<output>{Math.round(envelope.sustainLevel * 100)}%</output><input type="range" min="0" max="100" value={Math.round(envelope.sustainLevel * 100)} onChange={(event) => setSynthEnvelope({ ...envelope, sustainLevel: event.currentTarget.valueAsNumber / 100 })} /></label>
          <label>Release<output>{envelope.releaseSeconds.toFixed(2)}s</output><input type="range" min="0.01" max="8" step="0.01" value={envelope.releaseSeconds} onChange={(event) => setSynthEnvelope({ ...envelope, releaseSeconds: event.currentTarget.valueAsNumber })} /></label>
        </>
      )}
      <h3>공간계</h3>
      <label>리버브 Send<output>{Math.round(reverbSend * 100)}%</output><input type="range" min="0" max="100" value={Math.round(reverbSend * 100)} onChange={(event) => setPatternReverbSend(event.currentTarget.valueAsNumber / 100)} /></label>
    </section>
  );
}
