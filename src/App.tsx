import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Captions } from './components/Captions';
import { ContextMenu } from './components/ContextMenu';
import { CortanaOrb } from './components/CortanaOrb';
import { LocalChatPanel } from './components/LocalChatPanel';
import { CortanaLiveClient } from './lib/geminiLive';
import { executeLocalCommand, type LocalChatMessage } from './lib/localFallback';
import type {
  CortanaSettings,
  CortanaState,
  LiveActionStatus,
  TranscriptState,
} from './types';

export default function App() {
  const [state, setState] = useState<CortanaState>('idle');
  const [visionEnabled, setVisionEnabled] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveAction, setLiveAction] = useState<LiveActionStatus | null>(null);
  const [localMode, setLocalMode] = useState(false);
  const [localInput, setLocalInput] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [localMessages, setLocalMessages] = useState<LocalChatMessage[]>([]);
  const [settings, setSettings] = useState<CortanaSettings>({
    voiceName: 'Aoede',
    orbColor: 'cyan',
    orbSize: 'medium',
  });
  const [transcript, setTranscript] = useState<TranscriptState>({
    userText: '',
    assistantText: '',
    sources: [],
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [menuState, setMenuState] = useState<{ open: boolean; x: number; y: number }>({
    open: false,
    x: 0,
    y: 0,
  });

  const inputLevelRef = useRef(0);
  const clientRef = useRef<CortanaLiveClient | null>(null);
  const isDraggingRef = useRef(false);
  const menuOpenRef = useRef(false);
  const lastIgnoreRef = useRef<boolean | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const localModeRef = useRef(false);

  menuOpenRef.current = menuState.open;
  localModeRef.current = localMode;

  const updateIgnoreMouseEvents = useCallback((ignore: boolean) => {
    if (lastIgnoreRef.current === ignore) return;
    lastIgnoreRef.current = ignore;
    window.cortana?.setIgnoreMouseEvents(ignore);
  }, []);

  const appendLocalMessage = useCallback((role: 'user' | 'assistant', text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const msg: LocalChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      role,
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    setLocalMessages((prev) => [...prev.slice(-39), msg]);
    void window.cortana?.appendHistory({ role, text: trimmed });
  }, []);

  const showTemporaryNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    void window.cortana?.getSettings().then((loaded) => {
      if (loaded) setSettings(loaded);
    });

    const unsubSettings = window.cortana?.onSettingsUpdated((updated) => {
      setSettings(updated);
    });

    const client = new CortanaLiveClient({
      onStateChange: (nextState) => {
        setState(nextState);
        if (nextState !== 'error') {
          setErrorMessage(null);
        }
      },
      onTranscriptChange: (nextTranscript) => {
        setTranscript(nextTranscript);
      },
      onError: (message) => {
        setErrorMessage(message);
      },
      onInputLevel: (level) => {
        inputLevelRef.current = level;
      },
      onReconnectingChange: (flag) => {
        setReconnecting(flag);
      },
      onNotice: (text) => {
        showTemporaryNotice(text);
      },
      onQuotaExhausted: () => {
        setLocalMode(true);
        setErrorMessage(null);
        setState('idle');
        const fallbackMsg =
          'A cota do Gemini acabou. Ativei o Modo Texto Local: podemos conversar por texto e eu abro soluções, programas, sites, navegadores e notas sem usar IA.';
        setLocalMessages((prev) => {
          if (prev.length > 0 && prev[prev.length - 1]?.text === fallbackMsg) return prev;
          return [
            ...prev.slice(-39),
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              role: 'assistant',
              text: fallbackMsg,
              timestamp: new Date().toISOString(),
            },
          ];
        });
        showTemporaryNotice('Modo Texto ativo');
      },
    });

    clientRef.current = client;
    window.cortana?.notifyReady();

    return () => {
      unsubSettings?.();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      void client.stop();
      clientRef.current = null;
    };
  }, [showTemporaryNotice]);

  const toggleConversation = useCallback(() => {
    const client = clientRef.current;
    if (!client) return;

    if (localModeRef.current) {
      setLocalMode(false);
      setErrorMessage(null);
      void client.start();
      return;
    }

    const current = client.getState();
    if (current === 'idle' || current === 'error') {
      setErrorMessage(null);
      void client.start();
    } else {
      void client.stop();
    }
  }, []);

  const toggleVision = useCallback(() => {
    setVisionEnabled((prev) => {
      const next = !prev;
      const client = clientRef.current;
      if (client) {
        client.setVisionEnabled(next);
        if (next && !localModeRef.current) {
          const current = client.getState();
          if (current === 'idle' || current === 'error') {
            setErrorMessage(null);
            void client.start();
          }
        }
      }
      showTemporaryNotice(next ? 'Visão ligada' : 'Visão desligada');
      return next;
    });
  }, [showTemporaryNotice]);

  useEffect(() => {
    if (!window.cortana?.onToggleConversation) return;
    return window.cortana.onToggleConversation(() => {
      toggleConversation();
    });
  }, [toggleConversation]);

  useEffect(() => {
    if (!window.cortana?.onToggleVision) return;
    return window.cortana.onToggleVision(() => {
      toggleVision();
    });
  }, [toggleVision]);

  useEffect(() => {
    if (!window.cortana?.onCurrentAction) return;
    return window.cortana.onCurrentAction((live) => {
      setLiveAction(live);
    });
  }, []);

  useEffect(() => {
    if (!window.cortana?.onEmergencyStop) return;
    return window.cortana.onEmergencyStop(() => {
      clientRef.current?.interruptPlayback();
      showTemporaryNotice('Parado (Ctrl+Alt+P)');
    });
  }, [showTemporaryNotice]);

  useEffect(() => {
    if (!window.cortana?.onClaudeCodeDone) return;
    return window.cortana.onClaudeCodeDone((payload) => {
      showTemporaryNotice(
        payload.ok ? `Site "${payload.projeto}" pronto!` : `Erro no Claude Code`,
      );
      if (localModeRef.current) {
        const msg = payload.ok
          ? `O site ${payload.projeto} ficou pronto e já abri no Chrome.`
          : `O Claude Code encontrou um erro: ${payload.erro ?? 'falha'}.`;
        appendLocalMessage('assistant', msg);
      } else {
        void clientRef.current?.notifyClaudeCodeDone(payload);
      }
    });
  }, [appendLocalMessage, showTemporaryNotice]);

  useEffect(() => {
    if (!window.cortana?.onRunRoutine) return;
    return window.cortana.onRunRoutine((payload) => {
      window.cortana.ackRoutine(payload.routine.id);
      showTemporaryNotice(`Rotina: ${payload.routine.title}`);
      if (!payload.verifyOnly) {
        if (localModeRef.current) {
          const noteSnippet = payload.noteContent
            ? ` | Nota (${payload.routine.noteName ?? 'anexada'}): ${payload.noteContent.trim()}`
            : '';
          appendLocalMessage(
            'assistant',
            `Rotina "${payload.routine.title}" (${payload.routine.time}): ${payload.routine.prompt}${noteSnippet}`,
          );
        } else {
          void clientRef.current?.runRoutine(payload);
        }
      }
    });
  }, [appendLocalMessage, showTemporaryNotice]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (isDraggingRef.current || menuOpenRef.current) {
        updateIgnoreMouseEvents(false);
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const isInteractive = Boolean(el?.closest('[data-interactive="true"]'));
      updateIgnoreMouseEvents(!isInteractive);
    };

    const handlePointerLeave = () => {
      if (!isDraggingRef.current && !menuOpenRef.current) {
        updateIgnoreMouseEvents(true);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('mouseleave', handlePointerLeave);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, [updateIgnoreMouseEvents]);

  const handleDragStateChange = useCallback(
    (dragging: boolean) => {
      isDraggingRef.current = dragging;
      if (dragging) {
        updateIgnoreMouseEvents(false);
      }
    },
    [updateIgnoreMouseEvents],
  );

  const handleOpenContextMenu = useCallback(
    (x: number, y: number) => {
      updateIgnoreMouseEvents(false);
      setMenuState({ open: true, x, y });
    },
    [updateIgnoreMouseEvents],
  );

  const handleCloseContextMenu = useCallback(() => {
    setMenuState((prev) => (prev.open ? { ...prev, open: false } : prev));
  }, []);

  const handleLocalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cmd = localInput.trim();
    if (!cmd || localBusy) return;

    setLocalBusy(true);
    setLocalInput('');
    appendLocalMessage('user', cmd);
    try {
      const result = await executeLocalCommand(cmd);
      appendLocalMessage('assistant', result.reply);
      setState('idle');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLocalMessage('assistant', `Erro ao executar comando local: ${msg}`);
      setState('idle');
    } finally {
      setLocalBusy(false);
    }
  };

  const handleToggleLocalMode = useCallback(() => {
    if (localModeRef.current) {
      setLocalMode(false);
      setErrorMessage(null);
      return;
    }

    void clientRef.current?.stop();
    setLocalMode(true);
    setErrorMessage(null);
    setState('idle');
    setLocalMessages((prev) => {
      if (prev.length > 0) return prev;
      return [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          role: 'assistant',
          text: 'Modo Texto Local ativo (sem uso de IA). Diga em texto o que quer abrir ou executar.',
          timestamp: new Date().toISOString(),
        },
      ];
    });
  }, []);

  const handleRetryGemini = async () => {
    await window.cortana.resetKeyCooldowns();
    setLocalMode(false);
    setErrorMessage(null);
    void clientRef.current?.start();
  };

  const getInputLevel = useCallback(() => inputLevelRef.current, []);
  const getOutputLevel = useCallback(() => clientRef.current?.getOutputLevel() ?? 0, []);

  return (
    <main className="flex h-screen w-screen flex-col items-center justify-start pt-2 px-3">
      <CortanaOrb
        state={state}
        visionEnabled={visionEnabled}
        orbColor={settings.orbColor}
        orbSize={settings.orbSize}
        getInputLevel={getInputLevel}
        getOutputLevel={getOutputLevel}
        onToggleConversation={toggleConversation}
        onDragStateChange={handleDragStateChange}
        onOpenContextMenu={handleOpenContextMenu}
      />

      {!localMode && (
        <Captions
          state={state}
          visionEnabled={visionEnabled}
          reconnecting={reconnecting}
          transcript={transcript}
          errorMessage={errorMessage}
          notice={notice}
        />
      )}

      {localMode && (
        <LocalChatPanel
          messages={localMessages}
          inputValue={localInput}
          busy={localBusy}
          onInputChange={setLocalInput}
          onSubmit={(e) => void handleLocalSubmit(e)}
          onClearMessages={() => setLocalMessages([])}
          onRetryGemini={() => void handleRetryGemini()}
          onOpenPanel={() => window.cortana?.openPanel()}
        />
      )}

      {liveAction && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none mt-1.5 flex w-full max-w-[310px] items-center gap-2 rounded-full border border-white/12 bg-slate-950/86 px-3 py-1 text-[11px] text-slate-200 shadow-lg backdrop-blur-md"
        >
          <span
            className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
              liveAction.status === 'running'
                ? 'bg-cyan-400 animate-ping'
                : liveAction.status === 'waiting_confirmation'
                  ? 'bg-amber-400 animate-pulse'
                  : liveAction.status === 'success'
                    ? 'bg-emerald-400'
                    : liveAction.status === 'cancelled'
                      ? 'bg-slate-400'
                      : 'bg-red-400'
            }`}
          />
          <span className="truncate">{liveAction.summary}</span>
        </div>
      )}

      <ContextMenu
        open={menuState.open}
        x={menuState.x}
        y={menuState.y}
        localMode={localMode}
        onClose={handleCloseContextMenu}
        onToggleLocalMode={handleToggleLocalMode}
        onOpenPanel={() => window.cortana?.openPanel()}
        onQuit={() => window.cortana?.quit()}
      />
    </main>
  );
}
