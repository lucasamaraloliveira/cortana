import { useEffect, useRef, type FormEvent } from 'react';
import type { LocalChatMessage } from '../lib/localFallback';

interface LocalChatPanelProps {
  messages: LocalChatMessage[];
  inputValue: string;
  busy: boolean;
  assistantName?: string;
  onInputChange: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  onClearMessages: () => void;
  onRetryGemini: () => void;
  onOpenPanel: () => void;
}

export function LocalChatPanel({
  messages,
  inputValue,
  busy,
  assistantName = 'Cortana',
  onInputChange,
  onSubmit,
  onClearMessages,
  onRetryGemini,
  onOpenPanel,
}: LocalChatPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const latestMsgRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    latestMsgRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  return (
    <section
      data-interactive="true"
      aria-label="Conversa em texto local"
      className="mb-1.5 flex w-full max-w-[316px] flex-col rounded-2xl border border-amber-400/35 bg-slate-950/92 p-2.5 shadow-2xl backdrop-blur-md"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
          Modo Texto · Sem IA
        </span>

        {messages.length > 0 && (
          <button
            type="button"
            data-interactive="true"
            onClick={onClearMessages}
            className="rounded px-1.5 py-0.5 text-[10px] text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-200 cursor-pointer"
          >
            Limpar
          </button>
        )}
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-label="Mensagens da conversa local"
        data-interactive="true"
        className="local-chat-scroll select-text flex max-h-[160px] min-h-[72px] flex-col gap-1.5 overflow-y-auto pr-1 text-[11px] leading-relaxed"
      >
        {messages.map((msg, idx) => {
          const isUser = msg.role === 'user';
          const isLatest = idx === messages.length - 1;
          return (
            <div
              key={msg.id}
              ref={isLatest ? latestMsgRef : undefined}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'} ${
                isLatest ? 'local-chat-latest' : ''
              }`}
            >
              <div
                className={`max-w-[88%] rounded-xl border px-2.5 py-1.5 break-words ${
                  isUser
                    ? 'border-cyan-400/30 bg-cyan-500/20 text-cyan-50'
                    : 'border-white/12 bg-slate-900/90 text-slate-100'
                }`}
              >
                <span
                  className={`mr-1 font-semibold ${
                    isUser ? 'text-cyan-300' : 'text-violet-300'
                  }`}
                >
                  {isUser ? 'Você:' : `${assistantName}:`}
                </span>
                <span>{msg.text}</span>
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={onSubmit} className="mt-2 flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          aria-label={`Mensagem para ${assistantName}`}
          data-interactive="true"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder="Ex: abre o chrome, youtube, solução..."
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
        />
        <button
          type="submit"
          data-interactive="true"
          disabled={busy}
          className="rounded-lg bg-cyan-500/25 px-2.5 py-1.5 text-[11px] font-medium text-cyan-100 transition-colors hover:bg-cyan-500/35 disabled:opacity-50 cursor-pointer"
        >
          Enviar
        </button>
      </form>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
        <button
          type="button"
          data-interactive="true"
          onClick={onRetryGemini}
          className="rounded border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-emerald-200 transition-colors hover:bg-emerald-500/25 cursor-pointer"
        >
          Tentar Gemini
        </button>
        <button
          type="button"
          data-interactive="true"
          onClick={onOpenPanel}
          className="rounded border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-amber-200 transition-colors hover:bg-amber-500/25 cursor-pointer"
        >
          Adicionar chave
        </button>
      </div>
    </section>
  );
}
