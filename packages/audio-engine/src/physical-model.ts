import physicalModelWorkletUrl from "./physical-model.worklet.ts?worker&url";
import {
  PHYSICAL_MODEL_PROCESSOR_NAME,
  physicalModelDescriptor,
  type PhysicalModelMessage,
  type PhysicalVoiceSchedule,
} from "./physical-model-contract";
import type { SynthPresetId } from "./synth-presets";

const moduleLoads = new WeakMap<AudioContext, Promise<void>>();

async function ensurePhysicalModelModule(context: AudioContext): Promise<void> {
  const cached = moduleLoads.get(context);
  if (cached) return cached;
  if (!context.audioWorklet) throw new Error("이 브라우저는 AudioWorklet을 지원하지 않습니다.");
  const loading = context.audioWorklet.addModule(physicalModelWorkletUrl);
  moduleLoads.set(context, loading);
  try {
    await loading;
  } catch (error) {
    moduleLoads.delete(context);
    throw error;
  }
}

export class PhysicalModelEngine {
  readonly #node: AudioWorkletNode;
  readonly #context: AudioContext;
  readonly #presetId: SynthPresetId;
  #disposed = false;

  private constructor(context: AudioContext, destination: AudioNode, presetId: SynthPresetId) {
    this.#context = context;
    this.#presetId = presetId;
    this.#node = new AudioWorkletNode(context, PHYSICAL_MODEL_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
    });
    this.#node.connect(destination);
    this.#node.port.start();
  }

  static async create(
    context: AudioContext,
    destination: AudioNode,
    presetId: SynthPresetId,
  ): Promise<PhysicalModelEngine> {
    if (!physicalModelDescriptor(presetId)) {
      throw new Error(`${presetId} 프리셋에는 Physical 모델이 없습니다.`);
    }
    await ensurePhysicalModelModule(context);
    return new PhysicalModelEngine(context, destination, presetId);
  }

  scheduleVoice(options: PhysicalVoiceSchedule): number {
    if (this.#disposed) throw new Error("종료된 Physical 모델 엔진은 재생할 수 없습니다.");
    const descriptor = physicalModelDescriptor(this.#presetId);
    if (!descriptor) throw new Error(`${this.#presetId} 프리셋에는 Physical 모델이 없습니다.`);
    const sampleRate = this.#context.sampleRate;
    const startTime = Math.max(this.#context.currentTime, options.startTime);
    const noteOffTime = startTime + Math.max(0.01, options.durationSeconds);
    const releaseTime = noteOffTime + Math.max(0, options.pedalHoldSeconds);
    const releaseSeconds = Math.max(0.001, Math.min(10, options.envelope.releaseSeconds));
    const endTime = releaseTime + releaseSeconds;
    const message: PhysicalModelMessage = {
      type: "schedule",
      descriptor,
      pitch: Math.max(0, Math.min(127, Math.round(options.pitch))),
      velocity: Math.max(1, Math.min(127, Math.round(options.velocity))),
      startFrame: Math.round(startTime * sampleRate),
      releaseFrame: Math.round(releaseTime * sampleRate),
      endFrame: Math.round(endTime * sampleRate),
      attackFrames: Math.max(1, Math.round(Math.min(5, options.envelope.attackSeconds) * sampleRate)),
      decayFrames: Math.max(1, Math.round(Math.min(10, options.envelope.decaySeconds) * sampleRate)),
      sustainLevel: Math.max(0, Math.min(1, options.envelope.sustainLevel)),
      releaseFrames: Math.max(1, Math.round(releaseSeconds * sampleRate)),
      gain: Math.max(0, Math.min(1, options.gain)),
      pedalHeld: options.pedalHoldSeconds > 0,
    };
    this.#node.port.postMessage(message);
    return Math.max(0, options.pedalHoldSeconds) + releaseSeconds;
  }

  reset(): void {
    if (this.#disposed) return;
    const message: PhysicalModelMessage = { type: "reset" };
    this.#node.port.postMessage(message);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.reset();
    this.#node.port.close();
    this.#node.disconnect();
    this.#disposed = true;
  }
}
