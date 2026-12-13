import type { CortanaState, TranscriptState } from '../types';

interface CaptionsProps {
  state: CortanaState;
  visionEnabled: boolean;
  showCaptions: boolean;
  assistantName?: string;
  reconnecting: boolean;
  transcript: TranscriptState;
  errorMessage: string | null;
  notice: string | null;
}

const STATUS_TEXT: Partial<Record<CortanaState, string>> = {
  connecting: 'Conectando...',
  listening: 'Ouvindo...',
  speaking: 'Falando...',
};

export function Captions({
  state,
  visionEnabled,
  showCaptions,
  assistantName = 'Cortana',
  reconnecting,
  transcript,
  errorMessage,
  notice,
}: CaptionsProps) {
  if (errorMessage) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none mb-1.5 max-w-[310px] rounded-2xl border border-amber-400/35 bg-slate-950/88 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100 shadow-2xl backdrop-blur-md"
      >
        <p className="font-medium text-amber-300">Aviso</p>
        <p className="mt-0.5 text-slate-100">{errorMessage}</p>
      </div>
    );
  }

  if (!showCaptions) {
    return null;
  }

  const hasUser = transcript.userText.trim().length > 0;
  const hasAssistant = transcript.assistantText.trim().length > 0;
  const statusLabel = reconnecting ? 'Reconectando...' : STATUS_TEXT[state];

  if (!statusLabel && !hasUser && !hasAssistant && !visionEnabled && !notice) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none mb-1.5 max-w-[310px] w-full rounded-2xl border border-white/12 bg-slate-950/82 px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 shadow-2xl backdrop-blur-md"
    >
      {(statusLabel || visionEnabled || notice) && (
        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium tracking-wide">
          <div className="flex items-center gap-1.5 text-cyan-300/90">
            {statusLabel && (
              <>
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    reconnecting
                      ? 'bg-amber-400 animate-ping'
                      : state === 'speaking'
                        ? 'bg-violet-400 animate-pulse'
                        : state === 'listening'
                          ? 'bg-cyan-400 animate-pulse'
                          : 'bg-sky-300 animate-ping'
                  }`}
                />
                <span>{statusLabel}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {notice && (
              <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] text-cyan-200">
                {notice}
              </span>
            )}
            {visionEnabled && (
              <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                Vendo tela
              </span>
            )}
          </div>
        </div>
      )}

      {hasUser && (
        <p className="line-clamp-2 text-slate-300">
          <span className="font-semibold text-cyan-300">Você: </span>
          {transcript.userText}
        </p>
      )}

      {hasAssistant && (
        <p className={`${hasUser ? 'mt-1' : ''} line-clamp-3 text-slate-50`}>
          <span className="font-semibold text-violet-300">{assistantName}: </span>
          {transcript.assistantText}
        </p>
      )}

      {transcript.sources.length > 0 && (
        <p className="mt-1 truncate text-[10px] text-slate-400">
          <span className="text-sky-300/90">Fontes: </span>
          {transcript.sources.map((s) => s.title).join(' · ')}
        </p>
      )}
    </div>
  );
}
