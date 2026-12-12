class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSize = 640; // 40ms em 16kHz
    this.outBuffer = new Int16Array(this.chunkSize);
    this.outIndex = 0;
    this.sumSquares = 0;
    this.samplePos = 0;
    this.lastSample = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    const ratio = sampleRate / this.targetRate;
    const len = channel.length;

    // Reamostragem linear da taxa nativa (ex. 48kHz) para 16kHz
    while (this.samplePos < len) {
      const idx = Math.floor(this.samplePos);
      const frac = this.samplePos - idx;
      const s0 = idx === 0 ? this.lastSample : channel[idx - 1];
      const s1 = channel[idx];
      const interpolated = s0 + (s1 - s0) * frac;

      const clamped = Math.max(-1, Math.min(1, interpolated));
      const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      this.outBuffer[this.outIndex++] = int16;
      this.sumSquares += clamped * clamped;

      if (this.outIndex >= this.chunkSize) {
        const rms = Math.min(1, Math.sqrt(this.sumSquares / this.chunkSize) * 3.5);
        const payload = this.outBuffer.slice(0);
        this.port.postMessage({ pcmBuffer: payload.buffer, rms }, [payload.buffer]);
        this.outIndex = 0;
        this.sumSquares = 0;
      }

      this.samplePos += ratio;
    }

    this.samplePos -= len;
    this.lastSample = channel[len - 1];
    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
