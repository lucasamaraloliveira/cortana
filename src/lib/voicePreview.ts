function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function speakWithBrowserTts(text: string): void {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'pt-BR';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignora falha de TTS nativo
  }
}

export async function playVoicePreview(
  voiceName: string,
  assistantName = 'Cortana',
  userName = '',
): Promise<{ usedGemini: boolean; message?: string }> {
  const fallbackSample = userName.trim()
    ? `Olá, ${userName.trim()}! Eu sou ${assistantName.trim() || 'Cortana'}, e esta é uma prévia da minha voz.`
    : `Olá! Eu sou ${assistantName.trim() || 'Cortana'}, e esta é uma prévia da minha voz.`;

  try {
    const res = await window.cortana.previewVoice(voiceName, assistantName, userName);
    if (!res.ok || !res.audioBase64) {
      speakWithBrowserTts(res.fallbackText || fallbackSample);
      return {
        usedGemini: false,
        message: res.erro
          ? 'Sem áudio Gemini no momento — reproduzindo prévia com voz do navegador.'
          : undefined,
      };
    }

    const bytes = base64ToUint8Array(res.audioBase64);
    const mime = (res.mimeType || '').toLowerCase();
    const ctx = new AudioContext();

    if (mime.includes('l16') || mime.includes('pcm')) {
      const sampleRate = res.sampleRate || 24000;
      const sampleCount = Math.floor(bytes.byteLength / 2);
      const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
      const channel = buffer.getChannelData(0);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < sampleCount; i += 1) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      await new Promise<void>((resolve) => {
        source.onended = () => {
          void ctx.close().catch(() => {});
          resolve();
        };
        source.start();
      });
      return { usedGemini: true };
    }

    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const decoded = await ctx.decodeAudioData(copy.buffer);
    const source = ctx.createBufferSource();
    source.buffer = decoded;
    source.connect(ctx.destination);
    await new Promise<void>((resolve) => {
      source.onended = () => {
        void ctx.close().catch(() => {});
        resolve();
      };
      source.start();
    });
    return { usedGemini: true };
  } catch {
    speakWithBrowserTts(fallbackSample);
    return { usedGemini: false };
  }
}
