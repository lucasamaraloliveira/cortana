interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function normalizeSpoken(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ');
}

function matchesWakeWord(transcript: string, assistantName: string): boolean {
  const normText = normalizeSpoken(transcript);
  const normAi = normalizeSpoken(assistantName || 'cortana');
  if (!normText || !normAi) return false;

  const prefixes = ['ei', 'oi', 'ok', 'fala', 'ola', 'hey'];
  for (const prefix of prefixes) {
    if (normText.includes(`${prefix} ${normAi}`)) {
      return true;
    }
  }
  return normText === normAi || normText.endsWith(` ${normAi}`) || normText.startsWith(`${normAi} `);
}

export class WakeWordEngine {
  private recognition: SpeechRecognitionInstanceLike | null = null;
  private running = false;
  private assistantName = 'Cortana';
  private restartTimer: number | null = null;
  private onWake: () => void;
  private onErrorNotice?: (message: string) => void;

  constructor(options: {
    onWake: () => void;
    onErrorNotice?: (message: string) => void;
  }) {
    this.onWake = options.onWake;
    this.onErrorNotice = options.onErrorNotice;
  }

  static isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null;
  }

  start(assistantName: string): void {
    this.assistantName = assistantName.trim() || 'Cortana';
    if (this.running) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    this.running = true;
    this.spawnRecognition(Ctor);
  }

  updateAssistantName(assistantName: string): void {
    this.assistantName = assistantName.trim() || 'Cortana';
  }

  stop(): void {
    this.running = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // Ignora
      }
      this.recognition = null;
    }
  }

  private spawnRecognition(Ctor: SpeechRecognitionCtor): void {
    if (!this.running) return;
    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      if (!this.running) return;
      for (let i = 0; i < event.results.length; i += 1) {
        const chunk = event.results[i]?.[0]?.transcript ?? '';
        if (matchesWakeWord(chunk, this.assistantName)) {
          this.stop();
          this.onWake();
          return;
        }
      }
    };

    rec.onerror = (event) => {
      const code = event?.error ?? '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.running = false;
        this.onErrorNotice?.('Permissão de microfone bloqueada para palavra de ativação.');
      }
    };

    rec.onend = () => {
      this.recognition = null;
      if (!this.running) return;
      this.restartTimer = window.setTimeout(() => {
        this.restartTimer = null;
        if (this.running) {
          this.spawnRecognition(Ctor);
        }
      }, 450);
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.recognition = null;
    }
  }
}
