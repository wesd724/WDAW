export type DrumSound = "kick" | "snare" | "closed-hat" | "tom" | "clap" | "cymbal";

export class WebAudioDrumSynth {
  #context: AudioContext | undefined;
  #output: GainNode | undefined;

  async trigger(sound: DrumSound, velocity = 110): Promise<void> {
    const context = await this.#readyContext();
    const startTime = context.currentTime;
    const strength = Math.max(0.05, Math.min(1, velocity / 127));

    switch (sound) {
      case "kick": this.#kick(context, startTime, strength); break;
      case "snare": this.#snare(context, startTime, strength); break;
      case "closed-hat": this.#closedHat(context, startTime, strength); break;
      case "tom": this.#tom(context, startTime, strength); break;
      case "clap": this.#clap(context, startTime, strength); break;
      case "cymbal": this.#cymbal(context, startTime, strength); break;
    }
  }

  async #readyContext(): Promise<AudioContext> {
    const context = this.#context ?? new AudioContext({ latencyHint: "interactive" });
    this.#context = context;

    if (!this.#output) {
      const output = context.createGain();
      const compressor = context.createDynamicsCompressor();
      output.gain.value = 0.72;
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.002;
      compressor.release.value = 0.12;
      output.connect(compressor);
      compressor.connect(context.destination);
      this.#output = output;
    }

    if (context.state === "suspended") await context.resume();
    return context;
  }

  #kick(context: AudioContext, startTime: number, strength: number): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(155, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(47, startTime + 0.11);
    gain.gain.setValueAtTime(Math.max(0.0001, 0.95 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.48);
    oscillator.connect(gain);
    gain.connect(this.#destination(context));
    oscillator.start(startTime);
    oscillator.stop(startTime + 0.5);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  #snare(context: AudioContext, startTime: number, strength: number): void {
    const noise = context.createBufferSource();
    const noiseFilter = context.createBiquadFilter();
    const noiseGain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, 0.28);
    noiseFilter.type = "highpass";
    noiseFilter.frequency.value = 1_300;
    noiseFilter.Q.value = 0.7;
    noiseGain.gain.setValueAtTime(Math.max(0.0001, 0.55 * strength), startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(this.#destination(context));

    const body = context.createOscillator();
    const bodyGain = context.createGain();
    body.type = "triangle";
    body.frequency.setValueAtTime(205, startTime);
    body.frequency.exponentialRampToValueAtTime(145, startTime + 0.12);
    bodyGain.gain.setValueAtTime(Math.max(0.0001, 0.32 * strength), startTime);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);
    body.connect(bodyGain);
    bodyGain.connect(this.#destination(context));

    noise.start(startTime);
    body.start(startTime);
    body.stop(startTime + 0.2);
    noise.onended = () => { noise.disconnect(); noiseFilter.disconnect(); noiseGain.disconnect(); };
    body.onended = () => { body.disconnect(); bodyGain.disconnect(); };
  }

  #closedHat(context: AudioContext, startTime: number, strength: number): void {
    const noise = context.createBufferSource();
    const highpass = context.createBiquadFilter();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, 0.1);
    highpass.type = "highpass";
    highpass.frequency.value = 6_800;
    bandpass.type = "bandpass";
    bandpass.frequency.value = 9_700;
    bandpass.Q.value = 0.75;
    gain.gain.setValueAtTime(Math.max(0.0001, 0.34 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.075);
    noise.connect(highpass);
    highpass.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); highpass.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #tom(context: AudioContext, startTime: number, strength: number): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(235, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(105, startTime + 0.3);
    gain.gain.setValueAtTime(Math.max(0.0001, 0.72 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.42);
    oscillator.connect(gain);
    gain.connect(this.#destination(context));
    oscillator.start(startTime);
    oscillator.stop(startTime + 0.44);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  #clap(context: AudioContext, startTime: number, strength: number): void {
    const noise = context.createBufferSource();
    const bandpass = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = this.#noiseBuffer(context, 0.38);
    bandpass.type = "bandpass";
    bandpass.frequency.value = 1_650;
    bandpass.Q.value = 0.65;
    gain.gain.setValueAtTime(0.0001, startTime);
    for (const offset of [0, 0.027, 0.054]) {
      gain.gain.setValueAtTime(Math.max(0.0001, 0.48 * strength), startTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + offset + 0.014);
    }
    gain.gain.setValueAtTime(Math.max(0.0001, 0.3 * strength), startTime + 0.072);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.32);
    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.#destination(context));
    noise.start(startTime);
    noise.onended = () => { noise.disconnect(); bandpass.disconnect(); gain.disconnect(); };
  }

  #cymbal(context: AudioContext, startTime: number, strength: number): void {
    const highpass = context.createBiquadFilter();
    const gain = context.createGain();
    highpass.type = "highpass";
    highpass.frequency.value = 3_900;
    gain.gain.setValueAtTime(Math.max(0.0001, 0.2 * strength), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 1.35);
    highpass.connect(gain);
    gain.connect(this.#destination(context));

    const oscillators = [421, 587, 743, 1_093, 1_447, 1_829].map((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.type = index % 2 === 0 ? "square" : "triangle";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index * 7 - 16;
      oscillator.connect(highpass);
      oscillator.start(startTime);
      oscillator.stop(startTime + 1.4);
      return oscillator;
    });
    oscillators[0]?.addEventListener("ended", () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      highpass.disconnect();
      gain.disconnect();
    });
  }

  #noiseBuffer(context: AudioContext, durationSeconds: number): AudioBuffer {
    const frameCount = Math.ceil(context.sampleRate * durationSeconds);
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const channel = buffer.getChannelData(0);
    let previous = 0;
    for (let index = 0; index < frameCount; index += 1) {
      const white = Math.random() * 2 - 1;
      previous = previous * 0.18 + white * 0.82;
      channel[index] = previous;
    }
    return buffer;
  }

  #destination(context: AudioContext): AudioNode {
    return this.#output ?? context.destination;
  }
}
