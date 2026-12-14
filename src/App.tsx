import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Captions } from './components/Captions';
import { ContextMenu } from './components/ContextMenu';
import { CortanaOrb } from './components/CortanaOrb';
import { LocalChatPanel } from './components/LocalChatPanel';
import { CortanaLiveClient } from './lib/geminiLive';
import { getBrasiliaClock } from './lib/brasiliaTime';
import { pickPersonalizedGreeting } from './lib/greetings';
import { executeTextModeCommand, type LocalChatMessage } from './lib/localFallback';
import { WakeWordEngine } from './lib/wakeWord';
import type {
  CortanaSettings,
  CortanaState,
  LiveActionStatus,
  TranscriptState,
} from './types';

export default function App() {
  const [state, setState] = useState<CortanaState>('idle');
  const [visionEnabled, setVisionEnabled] = useState(false);
  const [visionFullScreen, setVisionFullScreen] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveAction, setLiveAction] = useState<LiveActionStatus | null>(null);
  const [localMode, setLocalMode] = useState(false);
  const [localInput, setLocalInput] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [textAiPowered, setTextAiPowered] = useState(true);
  const [localMessages, setLocalMessages] = useState<LocalChatMessage[]>([]);
  const [settings, setSettings] = useState<CortanaSettings>({
    assistantName: 'Cortana',
    userName: '',
    voiceName: 'Aoede',
    orbColor: 'cyan',
    orbSize: 'medium',
    showCaptions: false,
    startWithWindows: false,
    wakeWordEnabled: false,
    updateSource: '',
    onboardingCompleted: true,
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
  const settingsRef = useRef(settings);

  menuOpenRef.current = menuState.open;
  localModeRef.current = localMode;
  settingsRef.current = settings;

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
      void clientRef.current?.applyIdentitySettings(updated);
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
      onVisionChange: (enabled, fullScreen) => {
        setVisionEnabled(enabled);
        setVisionFullScreen(enabled ? Boolean(fullScreen) : false);
      },
      onQuotaExhausted: () => {
        setLocalMode(true);
        setErrorMessage(null);
        setState('idle');
        const greeting = getBrasiliaClock().greeting;
        const userSuffix = settingsRef.current.userName ? `, ${settingsRef.current.userName}` : '';
        const fallbackMsg =
          `${greeting}${userSuffix}! A cota do Gemini acabou. Ativei o Modo Texto Local: podemos conversar por texto e eu abro soluções, programas, sites, navegadores e notas sem usar IA.`;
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

    const unsubActions = window.cortana?.onCurrentAction?.((live) => {
      setLiveAction(live);
    });

    const unsubKeys = window.cortana?.onApiKeysUpdated((items) => {
      if (localModeRef.current && items.some((k) => k.status === 'active')) {
        showTemporaryNotice('Nova chave ativa! Clique em Tentar Gemini');
      }
    });

    clientRef.current = client;
    const handleBeforeUnload = () => {
      clientRef.current?.flushPendingHistory();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.cortana?.notifyReady();

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsubSettings?.();
      unsubActions?.();
      unsubKeys?.();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      void client.stop();
      clientRef.current = null;
    };
  }, [showTemporaryNotice]);

  useEffect(() => {
    if (!settings.wakeWordEnabled || localMode || state !== 'idle') {
      return;
    }
    const engine = new WakeWordEngine({
      onWake: () => {
        setErrorMessage(null);
        void clientRef.current?.start({ greetOnConnect: true });
      },
      onErrorNotice: (msg) => {
        showTemporaryNotice(msg);
      },
    });
    engine.start(settings.assistantName);
    return () => {
      engine.stop();
    };
  }, [settings.wakeWordEnabled, settings.assistantName, localMode, state, showTemporaryNotice]);

  const toggleConversation = useCallback(() => {
    const client = clientRef.current;
    if (!client) return;

    if (localModeRef.current) {
      setLocalMode(false);
      setErrorMessage(null);
      void client.start({ greetOnConnect: true });
      return;
    }

    const current = client.getState();
    if (current === 'idle' || current === 'error') {
      setErrorMessage(null);
      void client.start({ greetOnConnect: true });
    } else {
      void client.stop();
    }
  }, []);

  const toggleVision = useCallback(() => {
    setVisionEnabled((prev) => {
      const next = !prev;
      setVisionFullScreen(false);
      const client = clientRef.current;
      if (client) {
        client.setVisionEnabled(next);
        if (next && !localModeRef.current) {
          const current = client.getState();
          if (current === 'idle' || current === 'error') {
            setErrorMessage(null);
            void client.start({ greetOnConnect: false });
          }
        }
      }
      showTemporaryNotice(next ? 'Visão ligada' : 'Visão desligada');
      return next;
    });
  }, [showTemporaryNotice]);

  useEffect(() => {
    const activeVision =
      visionEnabled && (state === 'listening' || state === 'speaking' || state === 'connecting');
    window.cortana?.setVisionState(activeVision, visionFullScreen);
  }, [visionEnabled, visionFullScreen, state]);

  useEffect(() => {
    if (!window.cortana?.onActivateWithGreeting) return;
    return window.cortana.onActivateWithGreeting((clock) => {
      setLocalMode(false);
      setErrorMessage(null);
      void clientRef.current?.activateWithTimeGreeting(clock);
    });
  }, []);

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

  const localMessagesRef = useRef(settings.assistantName);
  localMessagesRef.current = settings.assistantName;

  const handleLocalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cmd = localInput.trim();
    if (!cmd || localBusy) return;

    setLocalBusy(true);
    setLocalInput('');
    appendLocalMessage('user', cmd);
    try {
      const recentHistory = localMessages
        .slice(-8)
        .map((m) => ({ role: m.role, text: m.text }));
      const result = await executeTextModeCommand(
        cmd,
        recentHistory,
        localMessagesRef.current,
        settingsRef.current.userName,
      );
      setTextAiPowered(result.usedAi);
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
      const clock = getBrasiliaClock();
      const personalized = pickPersonalizedGreeting(
        clock,
        settingsRef.current.userName,
        settingsRef.current.assistantName,
      );
      return [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          role: 'assistant',
          text: `${personalized} (Modo Texto ativo — suporta ações encadeadas como "abre o chrome e seleciona o perfil..."!)`,
          timestamp: new Date().toISOString(),
        },
      ];
    });
  }, []);

  const handleRetryGemini = async () => {
    const keys = await window.cortana.listApiKeys();
    const hasActiveKey = keys.some((k) => k.status === 'active');
    if (!hasActiveKey) {
      await window.cortana.resetKeyCooldowns();
    }
    setLocalMode(false);
    setErrorMessage(null);
    void clientRef.current?.start({ greetOnConnect: true });
  };

  const getInputLevel = useCallback(() => inputLevelRef.current, []);
  const getOutputLevel = useCallback(() => clientRef.current?.getOutputLevel() ?? 0, []);

  return (
    <main className="flex h-screen w-screen flex-col-reverse items-center justify-start pb-2 px-3">
      <CortanaOrb
        state={state}
        visionEnabled={visionEnabled}
        assistantName={settings.assistantName}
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
          showCaptions={settings.showCaptions}
          assistantName={settings.assistantName}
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
          aiPowered={textAiPowered}
          assistantName={settings.assistantName}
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
          className="pointer-events-none mb-1.5 flex w-full max-w-[320px] items-center gap-2 rounded-2xl border border-cyan-400/25 bg-slate-950/88 px-3 py-1.5 text-[11px] text-slate-100 shadow-lg backdrop-blur-md"
        >
          <span
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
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
          <span className="truncate font-medium">
            {liveAction.status === 'running' ? `Pensando: ${liveAction.summary}` : liveAction.summary}
          </span>
        </div>
      )}

      <ContextMenu
        open={menuState.open}
        x={menuState.x}
        y={menuState.y}
        localMode={localMode}
        visionEnabled={visionEnabled}
        assistantName={settings.assistantName}
        onClose={handleCloseContextMenu}
        onToggleVision={toggleVision}
        onToggleLocalMode={handleToggleLocalMode}
        onOpenPanel={() => window.cortana?.openPanel()}
        onOpenSettings={() => window.cortana?.openPanel('settings')}
        onQuit={() => window.cortana?.quit()}
      />
    </main>
  );
}
