import {
  PHYSICAL_MODEL_MAX_VOICES,
  PHYSICAL_MODEL_PROCESSOR_NAME,
  type PhysicalModelKind,
  type PhysicalModelMessage,
  type PhysicalScheduleMessage,
} from "./physical-model-contract";

declare const sampleRate: number;
declare const currentFrame: number;

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  abstract process(
    inputs: readonly (readonly Float32Array[])[],
    outputs: readonly (readonly Float32Array[])[],
    parameters: Readonly<Record<string, Float32Array>>,
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor,
): void;

const MAX_DELAY_FRAMES = 8_192;
const MAX_EVENTS = 4_096;
const TWO_PI = Math.PI * 2;

const enum ModelCode {
  Piano = 1,
  BowedString = 2,
  Reed = 3,
  LipReed = 4,
  AirJet = 5,
  PluckedString = 6,
}

function modelCode(kind: PhysicalModelKind): ModelCode {
  switch (kind) {
    case "piano": return ModelCode.Piano;
    case "bowed-string": return ModelCode.BowedString;
    case "reed": return ModelCode.Reed;
    case "lip-reed": return ModelCode.LipReed;
    case "air-jet": return ModelCode.AirJet;
    case "plucked-string": return ModelCode.PluckedString;
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function midiFrequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

class FixedEventQueue {
  readonly #startFrames = new Float64Array(MAX_EVENTS);
  readonly #releaseFrames = new Float64Array(MAX_EVENTS);
  readonly #endFrames = new Float64Array(MAX_EVENTS);
  readonly #attackFrames = new Float64Array(MAX_EVENTS);
  readonly #decayFrames = new Float64Array(MAX_EVENTS);
  readonly #releaseDurations = new Float64Array(MAX_EVENTS);
  readonly #pitches = new Uint8Array(MAX_EVENTS);
  readonly #velocities = new Float32Array(MAX_EVENTS);
  readonly #models = new Uint8Array(MAX_EVENTS);
  readonly #variants = new Uint8Array(MAX_EVENTS);
  readonly #sustainLevels = new Float32Array(MAX_EVENTS);
  readonly #gains = new Float32Array(MAX_EVENTS);
  readonly #pedals = new Uint8Array(MAX_EVENTS);
  #head = 0;
  #tail = 0;

  clear(): void {
    this.#head = 0;
    this.#tail = 0;
  }

  enqueue(event: PhysicalScheduleMessage): void {
    if (this.#tail >= MAX_EVENTS && this.#head > 0) this.#compact();
    if (this.#tail >= MAX_EVENTS) return;

    let index = this.#tail;
    while (index > this.#head && this.#startFrames[index - 1]! > event.startFrame) {
      this.#copy(index - 1, index);
      index -= 1;
    }
    this.#startFrames[index] = event.startFrame;
    this.#releaseFrames[index] = event.releaseFrame;
    this.#endFrames[index] = event.endFrame;
    this.#attackFrames[index] = event.attackFrames;
    this.#decayFrames[index] = event.decayFrames;
    this.#releaseDurations[index] = event.releaseFrames;
    this.#pitches[index] = event.pitch;
    this.#velocities[index] = event.velocity;
    this.#models[index] = modelCode(event.descriptor.kind);
    this.#variants[index] = event.descriptor.variant;
    this.#sustainLevels[index] = event.sustainLevel;
    this.#gains[index] = event.gain;
    this.#pedals[index] = event.pedalHeld ? 1 : 0;
    this.#tail += 1;
  }

  hasDue(frame: number): boolean {
    return this.#head < this.#tail && this.#startFrames[this.#head]! <= frame;
  }

  activateNext(voice: PhysicalVoice): void {
    const index = this.#head;
    voice.activate(
      this.#models[index] as ModelCode,
      this.#variants[index]!,
      this.#pitches[index]!,
      this.#velocities[index]!,
      this.#startFrames[index]!,
      this.#releaseFrames[index]!,
      this.#endFrames[index]!,
      this.#attackFrames[index]!,
      this.#decayFrames[index]!,
      this.#sustainLevels[index]!,
      this.#releaseDurations[index]!,
      this.#gains[index]!,
      this.#pedals[index] === 1,
    );
    this.#head += 1;
    if (this.#head === this.#tail) this.clear();
  }

  #copy(source: number, destination: number): void {
    this.#startFrames[destination] = this.#startFrames[source]!;
    this.#releaseFrames[destination] = this.#releaseFrames[source]!;
    this.#endFrames[destination] = this.#endFrames[source]!;
    this.#attackFrames[destination] = this.#attackFrames[source]!;
    this.#decayFrames[destination] = this.#decayFrames[source]!;
    this.#releaseDurations[destination] = this.#releaseDurations[source]!;
    this.#pitches[destination] = this.#pitches[source]!;
    this.#velocities[destination] = this.#velocities[source]!;
    this.#models[destination] = this.#models[source]!;
    this.#variants[destination] = this.#variants[source]!;
    this.#sustainLevels[destination] = this.#sustainLevels[source]!;
    this.#gains[destination] = this.#gains[source]!;
    this.#pedals[destination] = this.#pedals[source]!;
  }

  #compact(): void {
    const remaining = this.#tail - this.#head;
    this.#startFrames.copyWithin(0, this.#head, this.#tail);
    this.#releaseFrames.copyWithin(0, this.#head, this.#tail);
    this.#endFrames.copyWithin(0, this.#head, this.#tail);
    this.#attackFrames.copyWithin(0, this.#head, this.#tail);
    this.#decayFrames.copyWithin(0, this.#head, this.#tail);
    this.#releaseDurations.copyWithin(0, this.#head, this.#tail);
    this.#pitches.copyWithin(0, this.#head, this.#tail);
    this.#velocities.copyWithin(0, this.#head, this.#tail);
    this.#models.copyWithin(0, this.#head, this.#tail);
    this.#variants.copyWithin(0, this.#head, this.#tail);
    this.#sustainLevels.copyWithin(0, this.#head, this.#tail);
    this.#gains.copyWithin(0, this.#head, this.#tail);
    this.#pedals.copyWithin(0, this.#head, this.#tail);
    this.#head = 0;
    this.#tail = remaining;
  }
}

class ResonatorBank {
  readonly #coefficientA: Float64Array;
  readonly #coefficientB: Float64Array;
  readonly #inputGains: Float64Array;
  readonly #outputGains: Float64Array;
  readonly #state1: Float64Array;
  readonly #state2: Float64Array;

  constructor(
    frequencies: readonly number[],
    decays: readonly number[],
    gains: readonly number[],
  ) {
    const length = frequencies.length;
    this.#coefficientA = new Float64Array(length);
    this.#coefficientB = new Float64Array(length);
    this.#inputGains = new Float64Array(length);
    this.#outputGains = new Float64Array(length);
    this.#state1 = new Float64Array(length);
    this.#state2 = new Float64Array(length);
    for (let index = 0; index < length; index += 1) {
      const radius = Math.exp(-1 / (Math.max(0.03, decays[index]!) * sampleRate));
      this.#coefficientA[index] = 2 * radius * Math.cos(TWO_PI * frequencies[index]! / sampleRate);
      this.#coefficientB[index] = -(radius * radius);
      this.#inputGains[index] = Math.max(0.000_001, 1 - radius);
      this.#outputGains[index] = gains[index]!;
    }
  }

  process(input: number): number {
    let output = 0;
    for (let index = 0; index < this.#state1.length; index += 1) {
      const value = input * this.#inputGains[index]!
        + this.#coefficientA[index]! * this.#state1[index]!
        + this.#coefficientB[index]! * this.#state2[index]!;
      this.#state2[index] = this.#state1[index]!;
      this.#state1[index] = value;
      output += value * this.#outputGains[index]!;
    }
    return output;
  }

  reset(): void {
    this.#state1.fill(0);
    this.#state2.fill(0);
  }
}

class PhysicalVoice {
  active = false;
  model = ModelCode.Piano;
  variant = 0;
  pitch = 60;
  velocity = 0.8;
  frequency = 261.625_565;
  startFrame = 0;
  releaseFrame = 0;
  endFrame = 0;
  attackFrames = 1;
  decayFrames = 1;
  sustainLevel = 0.5;
  releaseFrames = 1;
  releaseLevel = 0.5;
  gain = 1;
  pedalHeld = false;
  ageSequence = 0;
  pan = 0;

  readonly #delayA = new Float32Array(MAX_DELAY_FRAMES);
  readonly #delayB = new Float32Array(MAX_DELAY_FRAMES);
  readonly #delayC = new Float32Array(MAX_DELAY_FRAMES);
  readonly #tagA = new Uint32Array(MAX_DELAY_FRAMES);
  readonly #tagB = new Uint32Array(MAX_DELAY_FRAMES);
  readonly #tagC = new Uint32Array(MAX_DELAY_FRAMES);
  #generation = 1;
  #writeA = 0;
  #writeB = 0;
  #writeC = 0;
  #lengthA = 100;
  #lengthB = 100;
  #lengthC = 100;
  #lossA = 0;
  #lossB = 0;
  #lossC = 0;
  #dispersionA = 0;
  #dispersionB = 0;
  #dispersionC = 0;
  #excitationState = 0;
  #previousInput = 0;
  #dcState = 0;
  #nonlinearPreviousInput = 0;
  #nonlinearDcState = 0;
  #phase = 0;
  #secondaryPhase = 0;
  #lipPosition = 0;
  #lipVelocity = 0;
  #seed = 1;

  activate(
    model: ModelCode,
    variant: number,
    pitch: number,
    velocity: number,
    startFrame: number,
    releaseFrame: number,
    endFrame: number,
    attackFrames: number,
    decayFrames: number,
    sustainLevel: number,
    releaseFrames: number,
    gain: number,
    pedalHeld: boolean,
  ): void {
    this.active = true;
    this.model = model;
    this.variant = variant;
    this.pitch = pitch;
    this.velocity = clamp(velocity / 127, 0.001, 1);
    this.frequency = midiFrequency(pitch);
    this.startFrame = startFrame;
    this.releaseFrame = releaseFrame;
    this.endFrame = endFrame;
    this.attackFrames = Math.max(1, attackFrames);
    this.decayFrames = Math.max(1, decayFrames);
    this.sustainLevel = clamp(sustainLevel, 0, 1);
    this.releaseFrames = Math.max(1, releaseFrames);
    this.releaseLevel = this.#preReleaseEnvelope(releaseFrame);
    this.gain = clamp(gain, 0, 1);
    this.pedalHeld = pedalHeld;
    this.ageSequence += 1;
    this.pan = clamp((pitch - 60) / 120 + (this.ageSequence % 2 === 0 ? -0.025 : 0.025), -0.42, 0.42);
    this.#nextGeneration();
    this.#writeA = 0;
    this.#writeB = 0;
    this.#writeC = 0;
    this.#lossA = 0;
    this.#lossB = 0;
    this.#lossC = 0;
    this.#dispersionA = 0;
    this.#dispersionB = 0;
    this.#dispersionC = 0;
    this.#excitationState = 0;
    this.#previousInput = 0;
    this.#dcState = 0;
    this.#nonlinearPreviousInput = 0;
    this.#nonlinearDcState = 0;
    this.#phase = 0;
    this.#secondaryPhase = 0;
    this.#lipPosition = 0.18;
    this.#lipVelocity = 0;
    this.#seed = ((pitch + 1) * 2_654_435_761 + this.ageSequence * 1_013_904_223) >>> 0;
    this.#configureDelays();
  }

  deactivate(): void {
    this.active = false;
  }

  envelope(frame: number): number {
    if (frame >= this.endFrame) {
      this.active = false;
      return 0;
    }
    if (frame >= this.releaseFrame) {
      const progress = clamp((frame - this.releaseFrame) / this.releaseFrames, 0, 1);
      const remaining = 1 - progress;
      return this.releaseLevel * remaining * remaining;
    }
    return this.#preReleaseEnvelope(frame);
  }

  render(frame: number, bridgeFeedback: number): number {
    const envelope = this.envelope(frame);
    if (!this.active || envelope <= 0) return 0;
    let sample = 0;
    switch (this.model) {
      case ModelCode.Piano: sample = this.#renderPiano(frame, bridgeFeedback); break;
      case ModelCode.BowedString: sample = this.#renderBowedString(frame); break;
      case ModelCode.Reed: sample = this.#renderReed(frame); break;
      case ModelCode.LipReed: sample = this.#renderLipReed(frame); break;
      case ModelCode.AirJet: sample = this.#renderAirJet(frame); break;
      case ModelCode.PluckedString: sample = this.#renderPluckedString(frame); break;
    }
    const amplitude = (0.12 + this.velocity ** 1.35 * 0.88) * this.gain * envelope;
    return clamp(sample * amplitude, -1.5, 1.5);
  }

  #configureDelays(): void {
    const period = sampleRate / this.frequency;
    switch (this.model) {
      case ModelCode.Piano: {
        const spread = this.variant === 1 ? 0.32 : this.variant === 2 ? 1.15 : 0.72;
        const lossBlend = this.#pianoLossBlend();
        const dispersion = clamp(0.12 + this.frequency / 16_000, 0.12, 0.42);
        const phaseCompensation = (1 - lossBlend) / lossBlend + (1 + dispersion) / (1 - dispersion);
        this.#lengthA = this.#boundedDelay(period * 2 ** (spread / 1_200) - phaseCompensation);
        this.#lengthB = this.#boundedDelay(period - phaseCompensation);
        this.#lengthC = this.#boundedDelay(period * 2 ** (-spread / 1_200) - phaseCompensation);
        break;
      }
      case ModelCode.BowedString: {
        const bowPosition = this.variant === 1 ? 0.145 : 0.127;
        this.#lengthA = this.#boundedDelay(period * bowPosition);
        this.#lengthB = this.#boundedDelay(period * (1 - bowPosition) - 1.2);
        break;
      }
      case ModelCode.Reed:
        this.#lengthA = this.#boundedDelay(period * 0.5 - 0.3);
        break;
      case ModelCode.LipReed:
        this.#lengthA = this.#boundedDelay(period - 0.4);
        this.#lengthB = this.#boundedDelay(period * 0.5 - 0.2);
        break;
      case ModelCode.AirJet:
        this.#lengthA = this.#boundedDelay(period * 1.5 - 2.2);
        this.#lengthB = this.#boundedDelay(this.#lengthA * 0.32);
        break;
      case ModelCode.PluckedString: {
        const lossBlend = this.variant === 1 ? 0.24 : this.variant === 2 ? 0.38 : 0.42;
        const phaseCompensation = (1 - lossBlend) / lossBlend;
        this.#lengthA = this.#boundedDelay(period - phaseCompensation);
        this.#lengthB = this.#boundedDelay(period * 0.5 - 0.2);
        break;
      }
    }
  }

  #renderPiano(frame: number, bridgeFeedback: number): number {
    const age = frame - this.startFrame;
    const contactSeconds = (this.variant === 1 ? 0.007 : this.variant === 2 ? 0.0028 : 0.0045)
      * (1.08 - this.velocity * 0.32);
    const contactFrames = Math.max(2, contactSeconds * sampleRate);
    let hammer = 0;
    if (age < contactFrames) {
      const white = this.#noise();
      const brightness = this.variant === 1 ? 0.11 : this.variant === 2 ? 0.42 : 0.24;
      this.#excitationState += brightness * (white - this.#excitationState);
      const position = age / contactFrames;
      const contactWindow = Math.sin(Math.PI * position) ** 2;
      const hardComponent = white - this.#excitationState;
      hammer = (this.#excitationState + hardComponent * (0.12 + this.velocity * 0.32))
        * contactWindow * (0.085 + this.velocity ** 1.7 * 0.16);
    }

    const readA = this.#read(this.#delayA, this.#tagA, this.#writeA, this.#lengthA);
    const readB = this.#read(this.#delayB, this.#tagB, this.#writeB, this.#lengthB);
    const readC = this.#read(this.#delayC, this.#tagC, this.#writeC, this.#lengthC);
    const lossBlend = this.#pianoLossBlend();
    this.#lossA += lossBlend * (readA - this.#lossA);
    this.#lossB += lossBlend * (readB - this.#lossB);
    this.#lossC += lossBlend * (readC - this.#lossC);
    const dispersion = clamp(0.12 + this.frequency / 16_000, 0.12, 0.42);
    const dispersedA = -dispersion * this.#lossA + this.#dispersionA;
    const dispersedB = -dispersion * this.#lossB + this.#dispersionB;
    const dispersedC = -dispersion * this.#lossC + this.#dispersionC;
    this.#dispersionA = this.#lossA + dispersion * dispersedA;
    this.#dispersionB = this.#lossB + dispersion * dispersedB;
    this.#dispersionC = this.#lossC + dispersion * dispersedC;
    const feedback = clamp(0.999_72 - this.frequency * 0.000_000_38, 0.997_8, 0.999_7);
    const coupling = bridgeFeedback * (this.pedalHeld ? 0.0018 : 0.00035);
    this.#write(this.#delayA, this.#tagA, this.#writeA, dispersedA * feedback + hammer * 0.96 + coupling);
    this.#write(this.#delayB, this.#tagB, this.#writeB, dispersedB * feedback + hammer + coupling);
    this.#write(this.#delayC, this.#tagC, this.#writeC, dispersedC * feedback + hammer * 0.94 + coupling);
    this.#writeA = (this.#writeA + 1) % MAX_DELAY_FRAMES;
    this.#writeB = (this.#writeB + 1) % MAX_DELAY_FRAMES;
    this.#writeC = (this.#writeC + 1) % MAX_DELAY_FRAMES;
    return (readA + readB + readC) * 1.28;
  }

  #renderBowedString(frame: number): number {
    const ageSeconds = (frame - this.startFrame) / sampleRate;
    this.#phase += TWO_PI * (this.variant === 1 ? 4.8 : 5.45) / sampleRate;
    if (this.#phase > TWO_PI) this.#phase -= TWO_PI;
    const vibratoRamp = clamp((ageSeconds - 0.18) / 0.45, 0, 1);
    const vibrato = Math.sin(this.#phase) * vibratoRamp * (this.variant === 1 ? 0.0018 : 0.0025);
    const bridgeArrival = this.#read(this.#delayA, this.#tagA, this.#writeA, this.#lengthA * (1 + vibrato));
    const nutArrival = this.#read(this.#delayB, this.#tagB, this.#writeB, this.#lengthB * (1 - vibrato * 0.18));
    const bowRamp = clamp(ageSeconds / Math.max(0.025, this.attackFrames / sampleRate), 0, 1);
    const bowVelocity = (0.085 + this.velocity * 0.12) * bowRamp;
    this.#lossA += (this.variant === 1 ? 0.24 : 0.32) * (bridgeArrival - this.#lossA);
    const bridgeReflection = -this.#lossA * (this.variant === 1 ? 0.9974 : 0.9981);
    const nutReflection = -nutArrival * 0.9992;
    const stringVelocity = bridgeReflection + nutReflection;
    const velocityDifference = bowVelocity - stringVelocity;
    const bowSlope = 3.4 + this.velocity * 3.8 + (this.variant === 1 ? 0.7 : 0);
    const friction = clamp((Math.abs(velocityDifference) * bowSlope + 0.75) ** -4, 0.02, 1);
    const newVelocity = velocityDifference * friction;
    const bowNoise = this.#noise() * 0.00018 * bowRamp;
    this.#write(
      this.#delayA,
      this.#tagA,
      this.#writeA,
      clamp(nutReflection + newVelocity + bowNoise, -1, 1),
    );
    this.#write(
      this.#delayB,
      this.#tagB,
      this.#writeB,
      clamp(bridgeReflection + newVelocity + bowNoise, -1, 1),
    );
    this.#writeA = (this.#writeA + 1) % MAX_DELAY_FRAMES;
    this.#writeB = (this.#writeB + 1) % MAX_DELAY_FRAMES;
    return this.#dcBlock(bridgeArrival) * (this.variant === 1 ? 2.55 : 2.35);
  }

  #renderReed(frame: number): number {
    const ageSeconds = (frame - this.startFrame) / sampleRate;
    const read = this.#read(this.#delayA, this.#tagA, this.#writeA, this.#lengthA);
    const breathRamp = clamp(ageSeconds / Math.max(0.018, this.attackFrames / sampleRate), 0, 1);
    const vibrato = Math.sin(ageSeconds * TWO_PI * 5.735)
      * clamp((ageSeconds - 0.25) / 0.5, 0, 1) * 0.018;
    const breathBase = (0.55 + this.velocity * 0.3) * breathRamp;
    const breathPressure = breathBase
      + breathBase * (vibrato + this.#noise() * 0.018);
    const filteredReflection = (read + this.#lossA) * 0.5;
    this.#lossA = read;
    const reflectedPressure = -filteredReflection * 0.95;
    const pressureDifference = reflectedPressure - breathPressure;
    const reedResponse = clamp(0.7 - pressureDifference * (0.26 + this.velocity * 0.08), -1, 1);
    const junction = clamp(
      breathPressure + pressureDifference * reedResponse,
      -0.9,
      0.9,
    );
    this.#write(this.#delayA, this.#tagA, this.#writeA, junction);
    this.#writeA = (this.#writeA + 1) % MAX_DELAY_FRAMES;
    return this.#dcBlock(read);
  }

  #renderLipReed(frame: number): number {
    const ageSeconds = (frame - this.startFrame) / sampleRate;
    const bore = this.#read(this.#delayA, this.#tagA, this.#writeA, this.#lengthA);
    const ramp = clamp(ageSeconds / Math.max(0.035, this.attackFrames / sampleRate), 0, 1);
    const mouthPressure = (0.3 + this.velocity * 0.42) * ramp;
    const normalizedFrequency = TWO_PI * this.frequency / sampleRate;
    const pressureDifference = mouthPressure - bore * 0.56;
    const equilibrium = 0.12 - pressureDifference * 0.045;
    const acceleration = normalizedFrequency * normalizedFrequency * (equilibrium - this.#lipPosition)
      - normalizedFrequency * 0.09 * this.#lipVelocity;
    this.#lipVelocity += acceleration;
    this.#lipPosition += this.#lipVelocity;
    const opening = Math.max(0, this.#lipPosition);
    const flow = opening * Math.sign(pressureDifference) * Math.sqrt(Math.abs(pressureDifference));
    const buzz = Math.tanh((flow + Math.sin(this.#secondaryPhase) * 0.01) * (5 + this.velocity * 4));
    this.#secondaryPhase += normalizedFrequency;
    if (this.#secondaryPhase > TWO_PI) this.#secondaryPhase -= TWO_PI;
    const junction = clamp(bore * 0.969 + buzz * 0.026, -0.9, 0.9);
    this.#lossA += 0.14 * (junction - this.#lossA);
    this.#write(this.#delayA, this.#tagA, this.#writeA, this.#lossA);
    this.#writeA = (this.#writeA + 1) % MAX_DELAY_FRAMES;
    return this.#dcBlock(bore) * 16;
  }

  #renderAirJet(frame: number): number {
    const ageSeconds = (frame - this.startFrame) / sampleRate;
    const bore = this.#read(this.#delayA, this.#tagA, this.#writeA, this.#lengthA);
    const jetDelay = this.#read(this.#delayB, this.#tagB, this.#writeB, this.#lengthB);
    const ramp = clamp(ageSeconds / Math.max(0.04, this.attackFrames / sampleRate), 0, 1);
    const vibrato = Math.sin(ageSeconds * TWO_PI * 5.925)
      * clamp((ageSeconds - 0.2) / 0.5, 0, 1) * 0.035;
    const maximumPressure = 0.9 + this.velocity * 0.28;
    const breathBase = maximumPressure * ramp;
    const breath = breathBase + breathBase * (this.#noise() * 0.12 + vibrato);
    this.#lossA = 0.3 * bore + 0.7 * this.#lossA;
    const reflected = -this.#lossA;
    const jetInput = breath - reflected * 0.5;
    const jetNonlinearity = clamp(jetDelay * (jetDelay * jetDelay - 1), -1, 1);
    const dcBlockedJet = this.#nonlinearDcBlock(jetNonlinearity);
    const boreInput = clamp(dcBlockedJet + reflected * 0.5, -1, 1);
    this.#write(this.#delayA, this.#tagA, this.#writeA, boreInput);
    this.#write(this.#delayB, this.#tagB, this.#writeB, jetInput);
    this.#writeA = (this.#writeA + 1) % MAX_DELAY_FRAMES;
    this.#writeB = (this.#writeB + 1) % MAX_DELAY_FRAMES;
    return this.#dcBlock(bore) * 0.4;
  }

  #renderPluckedString(frame: number): number {
    const age = frame - this.startFrame;
    const read = this.#read(this.#delayA, this.#tagA, this.#writeA, this.#lengthA);
    const excitationFrames = Math.max(4, sampleRate * (this.variant === 1 ? 0.012 : 0.005));
    let excitation = 0;
    if (age < excitationFrames) {
      const white = this.#noise();
      const smoothing = this.variant === 1 ? 0.08 : this.variant === 2 ? 0.35 : 0.2;
      this.#excitationState += smoothing * (white - this.#excitationState);
      excitation = this.#excitationState * Math.sin(Math.PI * age / excitationFrames)
        * (0.08 + this.velocity * 0.13);
    }
    const lossBlend = this.variant === 1 ? 0.24 : this.variant === 2 ? 0.38 : 0.42;
    this.#lossA += lossBlend * (read - this.#lossA);
    const feedback = this.variant === 1 ? 0.9994 : this.variant === 2 ? 0.9972 : 0.9991;
    this.#write(this.#delayA, this.#tagA, this.#writeA, this.#lossA * feedback + excitation);
    this.#writeA = (this.#writeA + 1) % MAX_DELAY_FRAMES;
    return this.#dcBlock(read) * (this.variant === 1 ? 3.4 : 2.8);
  }

  #preReleaseEnvelope(frame: number): number {
    const elapsed = Math.max(0, frame - this.startFrame);
    if (elapsed < this.attackFrames) return elapsed / this.attackFrames;
    const decayElapsed = elapsed - this.attackFrames;
    if (decayElapsed < this.decayFrames) {
      return 1 - (1 - this.sustainLevel) * decayElapsed / this.decayFrames;
    }
    return this.sustainLevel;
  }

  #pianoLossBlend(): number {
    const base = this.variant === 1 ? 0.18 : this.variant === 2 ? 0.48 : 0.32;
    return clamp(base + this.frequency / 50_000, 0.18, 0.56);
  }

  #dcBlock(input: number): number {
    const output = input - this.#previousInput + 0.995 * this.#dcState;
    this.#previousInput = input;
    this.#dcState = output;
    return output;
  }

  #nonlinearDcBlock(input: number): number {
    const output = input - this.#nonlinearPreviousInput + 0.995 * this.#nonlinearDcState;
    this.#nonlinearPreviousInput = input;
    this.#nonlinearDcState = output;
    return output;
  }

  #noise(): number {
    this.#seed = (Math.imul(this.#seed, 1_664_525) + 1_013_904_223) >>> 0;
    return this.#seed / 0xffff_ffff * 2 - 1;
  }

  #boundedDelay(value: number): number {
    return clamp(value, 2, MAX_DELAY_FRAMES - 2);
  }

  #read(buffer: Float32Array, tags: Uint32Array, writeIndex: number, delay: number): number {
    let position = writeIndex - delay;
    while (position < 0) position += MAX_DELAY_FRAMES;
    const firstIndex = Math.floor(position) % MAX_DELAY_FRAMES;
    const secondIndex = (firstIndex + 1) % MAX_DELAY_FRAMES;
    const fraction = position - Math.floor(position);
    const first = tags[firstIndex] === this.#generation ? buffer[firstIndex]! : 0;
    const second = tags[secondIndex] === this.#generation ? buffer[secondIndex]! : 0;
    return first + (second - first) * fraction;
  }

  #write(buffer: Float32Array, tags: Uint32Array, index: number, value: number): void {
    buffer[index] = Number.isFinite(value) ? value : 0;
    tags[index] = this.#generation;
  }

  #nextGeneration(): void {
    this.#generation = (this.#generation + 1) >>> 0;
    if (this.#generation !== 0) return;
    this.#tagA.fill(0);
    this.#tagB.fill(0);
    this.#tagC.fill(0);
    this.#generation = 1;
  }
}

class PhysicalModelProcessor extends AudioWorkletProcessor {
  readonly #events = new FixedEventQueue();
  readonly #voices: readonly PhysicalVoice[];
  readonly #pianoBody = new ResonatorBank(
    [92, 128, 186, 276, 412, 618, 925, 1_385, 2_180],
    [2.4, 2.1, 1.9, 1.65, 1.4, 1.15, 0.9, 0.68, 0.48],
    [0.8, 0.72, 0.68, 0.58, 0.5, 0.41, 0.32, 0.24, 0.17],
  );
  readonly #stringBody = new ResonatorBank(
    [260, 520, 790, 1_180, 2_450, 3_400],
    [0.42, 0.36, 0.31, 0.26, 0.18, 0.13],
    [0.62, 0.72, 0.58, 0.5, 0.35, 0.22],
  );
  readonly #windBody = new ResonatorBank(
    [310, 720, 1_180, 1_760, 2_650, 3_800],
    [0.22, 0.19, 0.16, 0.14, 0.11, 0.08],
    [0.42, 0.66, 0.58, 0.48, 0.34, 0.2],
  );
  #bridgeFeedback = 0;

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    const voices: PhysicalVoice[] = [];
    for (let index = 0; index < PHYSICAL_MODEL_MAX_VOICES; index += 1) voices.push(new PhysicalVoice());
    this.#voices = voices;
    this.port.onmessage = (event: MessageEvent<PhysicalModelMessage>) => {
      if (event.data.type === "schedule") this.#events.enqueue(event.data);
      else this.#reset();
    };
  }

  override process(
    _inputs: readonly (readonly Float32Array[])[],
    outputs: readonly (readonly Float32Array[])[],
    _parameters: Readonly<Record<string, Float32Array>>,
  ): boolean {
    const output = outputs[0];
    const left = output?.[0];
    const right = output?.[1] ?? left;
    if (!left || !right) return true;

    for (let index = 0; index < left.length; index += 1) {
      const frame = currentFrame + index;
      while (this.#events.hasDue(frame)) this.#events.activateNext(this.#voiceForActivation());

      let leftMix = 0;
      let rightMix = 0;
      let pianoInput = 0;
      let stringInput = 0;
      let windInput = 0;
      for (let voiceIndex = 0; voiceIndex < this.#voices.length; voiceIndex += 1) {
        const voice = this.#voices[voiceIndex]!;
        if (!voice.active) continue;
        const voiceSample = voice.render(frame, this.#bridgeFeedback);
        if (!voice.active) continue;
        const leftGain = Math.sqrt((1 - voice.pan) * 0.5);
        const rightGain = Math.sqrt((1 + voice.pan) * 0.5);
        leftMix += voiceSample * leftGain;
        rightMix += voiceSample * rightGain;
        if (voice.model === ModelCode.Piano) pianoInput += voiceSample;
        else if (voice.model === ModelCode.BowedString || voice.model === ModelCode.PluckedString) stringInput += voiceSample;
        else windInput += voiceSample;
      }

      const pianoBody = this.#pianoBody.process(pianoInput * 0.16);
      const stringBody = this.#stringBody.process(stringInput * 0.14);
      const windBody = this.#windBody.process(windInput * 0.12);
      this.#bridgeFeedback = Math.tanh(pianoBody * 0.03 + stringBody * 0.02);
      const bodyMix = pianoBody * 0.025 + stringBody * 0.2 + windBody * 0.16;
      leftMix += bodyMix;
      rightMix += bodyMix;
      left[index] = Math.tanh(leftMix * 0.72);
      right[index] = Math.tanh(rightMix * 0.72);
    }
    return true;
  }

  #voiceForActivation(): PhysicalVoice {
    for (let index = 0; index < this.#voices.length; index += 1) {
      const voice = this.#voices[index]!;
      if (!voice.active) return voice;
    }
    let candidate = this.#voices[0]!;
    let oldestStartFrame = candidate.startFrame;
    for (let index = 1; index < this.#voices.length; index += 1) {
      const voice = this.#voices[index]!;
      if (voice.startFrame < oldestStartFrame) {
        candidate = voice;
        oldestStartFrame = voice.startFrame;
      }
    }
    return candidate;
  }

  #reset(): void {
    this.#events.clear();
    for (const voice of this.#voices) voice.deactivate();
    this.#pianoBody.reset();
    this.#stringBody.reset();
    this.#windBody.reset();
    this.#bridgeFeedback = 0;
  }
}

registerProcessor(PHYSICAL_MODEL_PROCESSOR_NAME, PhysicalModelProcessor);
