"use client";

// Real-time audio for Gemini Live:
//  • mic → AudioWorklet → 16 kHz mono PCM16 (base64) chunks every 100 ms
//  • model audio (PCM16 @ 24 kHz) → gapless scheduled playback, interruptible
// Built for iOS Safari: the AudioContext is created inside the tap handler.

function int16ToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

function base64ToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const len = bin.length >> 1;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
    if (v >= 0x8000) v -= 0x10000;
    out[i] = v / 0x8000;
  }
  return out;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly inAnalyser: AnalyserNode;
  readonly outAnalyser: AnalyserNode;
  private outGain: GainNode;
  private mic?: MediaStream;
  private src?: MediaStreamAudioSourceNode;
  private node?: AudioWorkletNode;
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  muted = false;

  /** Call synchronously inside a user gesture (iOS requirement). */
  constructor() {
    const AC: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC({ latencyHint: "interactive" });
    void this.ctx.resume();
    this.inAnalyser = this.ctx.createAnalyser();
    this.inAnalyser.fftSize = 512;
    this.outAnalyser = this.ctx.createAnalyser();
    this.outAnalyser.fftSize = 512;
    this.outGain = this.ctx.createGain();
    this.outGain.connect(this.outAnalyser);
    this.outAnalyser.connect(this.ctx.destination);
  }

  async startMic(onChunk: (base64Pcm16: string) => void): Promise<void> {
    // iOS 17+: route playback to the speaker at full volume while recording.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = "play-and-record";

    this.mic = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    await this.ctx.audioWorklet.addModule("/worklets/pcm-recorder.js");
    this.src = this.ctx.createMediaStreamSource(this.mic);
    this.node = new AudioWorkletNode(this.ctx, "pcm-recorder", { processorOptions: { targetRate: 16000, chunkMs: 100 } });
    this.node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (!this.muted) onChunk(int16ToBase64(e.data));
    };
    this.src.connect(this.inAnalyser);
    this.src.connect(this.node);
    // Worklets only run when pulled by the graph: route through a silent gain.
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.node.connect(sink).connect(this.ctx.destination);
    await this.ctx.resume();
  }

  /** Queue a PCM16 chunk from the model (mimeType like "audio/pcm;rate=24000"). */
  play(base64: string, mimeType = "audio/pcm;rate=24000") {
    const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? 24000);
    const samples = base64ToFloat32(base64);
    if (!samples.length) return;
    const buffer = this.ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outGain);
    const startAt = Math.max(this.ctx.currentTime + 0.03, this.nextTime);
    src.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  /** Barge-in: the user started talking — stop the mentor immediately. */
  interrupt() {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  get speaking(): boolean {
    return this.nextTime > this.ctx.currentTime;
  }

  static level(an: AnalyserNode, scratch: Uint8Array<ArrayBuffer>): number {
    an.getByteTimeDomainData(scratch);
    let sum = 0;
    for (let i = 0; i < scratch.length; i++) {
      const v = (scratch[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / scratch.length) * 3.2);
  }

  async close() {
    this.interrupt();
    this.mic?.getTracks().forEach((t) => t.stop());
    try {
      this.node?.disconnect();
      this.src?.disconnect();
    } catch {
      /* graph already torn down */
    }
    if (this.ctx.state !== "closed") await this.ctx.close();
  }
}
