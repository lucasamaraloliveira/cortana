function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  return new Int16Array(bytes.buffer, bytes.byteOffset, sampleCount);
}

export class MicCaptureEngine {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentGain: GainNode | null = null;

  async start(onPcmChunk: (base64Pcm: string, rms: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('MICROPHONE_UNSUPPORTED');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    this.audioContext = new AudioContext();
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    const workletUrl = new URL('./pcm-capture-worklet.js', window.location.href).href;
    await this.audioContext.audioWorklet.addModule(workletUrl);

    this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
    this.workletNode = new AudioWorkletNode(this.audioContext, 'pcm-capture-processor');
    this.silentGain = this.audioContext.createGain();
    this.silentGain.gain.value = 0;

    this.workletNode.port.onmessage = (event: MessageEvent<{ pcmBuffer: ArrayBuffer; rms: number }>) => {
      const { pcmBuffer, rms } = event.data;
      if (pcmBuffer) {
        onPcmChunk(arrayBufferToBase64(pcmBuffer), rms ?? 0);
      }
    };

    this.sourceNode.connect(this.workletNode);
    this.workletNode.connect(this.silentGain);
    this.silentGain.connect(this.audioContext.destination);
  }

  async stop(): Promise<void> {
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      await ctx.close().catch(() => {});
    }
  }
}

export class PcmPlaybackEngine {
  private audioContext: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private smoothedLevel = 0;
  private onPlaybackChange?: (isPlaying: boolean) => void;

  constructor(onPlaybackChange?: (isPlaying: boolean) => void) {
    this.onPlaybackChange = onPlaybackChange;
  }

  private ensureContext(): AudioContext {
    if (!this.audioContext) {
      this.audioContext = new AudioContext({ sampleRate: 24000 });
      this.gainNode = this.audioContext.createGain();
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.timeData = new Uint8Array(new ArrayBuffer(this.analyserNode.frequencyBinCount));

      this.gainNode.connect(this.analyserNode);
      this.analyserNode.connect(this.audioContext.destination);
    }

    if (this.audioContext.state === 'suspended') {
      void this.audioContext.resume();
    }

    return this.audioContext;
  }

  enqueueBase64Pcm(base64Pcm: string, sampleRate = 24000): void {
    const int16 = base64ToInt16Array(base64Pcm);
    if (int16.length === 0) return;

    const ctx = this.ensureContext();
    const audioBuffer = ctx.createBuffer(1, int16.length, sampleRate);
    const channelData = audioBuffer.getChannelData(0);

    for (let i = 0; i < int16.length; i += 1) {
      channelData[i] = int16[i] / 32768;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode!);

    const wasEmpty = this.activeSources.size === 0;
    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.015) {
      this.nextStartTime = now + 0.025;
    }

    const startAt = this.nextStartTime;
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
      if (this.activeSources.size === 0) {
        this.nextStartTime = 0;
        this.onPlaybackChange?.(false);
      }
    };

    source.start(startAt);
    if (wasEmpty) {
      this.onPlaybackChange?.(true);
    }
  }

  interrupt(): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignora se ja finalizou
      }
      source.disconnect();
    }
    const wasPlaying = this.activeSources.size > 0;
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.smoothedLevel = 0;
    if (wasPlaying) {
      this.onPlaybackChange?.(false);
    }
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  getOutputLevel(): number {
    if (!this.analyserNode || !this.timeData || this.activeSources.size === 0) {
      this.smoothedLevel *= 0.8;
      return this.smoothedLevel;
    }

    this.analyserNode.getByteTimeDomainData(this.timeData);
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i += 1) {
      const normalized = (this.timeData[i] - 128) / 128;
      sum += normalized * normalized;
    }
    const rms = Math.min(1, Math.sqrt(sum / this.timeData.length) * 3.2);
    this.smoothedLevel = this.smoothedLevel * 0.55 + rms * 0.45;
    return this.smoothedLevel;
  }

  async dispose(): Promise<void> {
    this.interrupt();
    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      this.gainNode = null;
      this.analyserNode = null;
      this.timeData = null;
      await ctx.close().catch(() => {});
    }
  }
}
