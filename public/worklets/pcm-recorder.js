// AudioWorklet: downsample the mic stream to 16 kHz mono PCM16 and post
// fixed-size chunks to the main thread. Box-filter decimation doubles as a
// cheap anti-alias low-pass, which is plenty for speech recognition.

class PcmRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetRate || 16000;
    this.ratio = sampleRate / this.targetRate; // `sampleRate` is a worklet global
    const chunkMs = opts.chunkMs || 100;
    this.chunk = new Int16Array(Math.round((this.targetRate * chunkMs) / 1000));
    this.len = 0;
    this.acc = 0;
    this.sum = 0;
    this.n = 0;
  }

  push(v) {
    const s = Math.max(-1, Math.min(1, v));
    this.chunk[this.len++] = s < 0 ? s * 0x8000 : s * 0x7fff;
    if (this.len === this.chunk.length) {
      const out = this.chunk.slice(0);
      this.port.postMessage(out.buffer, [out.buffer]);
      this.len = 0;
    }
  }

  process(inputs) {
    const input = inputs[0];
    const ch = input && input[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i];
      this.n++;
      this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        this.push(this.sum / this.n);
        this.sum = 0;
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-recorder", PcmRecorder);
