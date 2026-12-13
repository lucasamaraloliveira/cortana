import { useEffect, useState } from 'react';
import type { OverlayStatePayload } from '../types';

export function ScreenOverlayApp() {
  const [overlay, setOverlay] = useState<OverlayStatePayload | null>(null);

  useEffect(() => {
    if (!window.cortana?.onOverlayState) return;
    return window.cortana.onOverlayState((payload) => {
      setOverlay(payload);
    });
  }, []);

  if (!overlay || overlay.mode === 'none') {
    return null;
  }

  const isActing = overlay.mode === 'acting';
  const showFullScreen = Boolean(overlay.fullScreenHighlight);
  const target = overlay.targetApp;
  const hasActiveTarget = Boolean(target && target.width >= 40 && target.height >= 40);

  if (!showFullScreen && !hasActiveTarget) {
    return null;
  }

  const assistantLabel = overlay.assistantName?.trim() || 'Cortana';
  const badgeText = isActing
    ? `${assistantLabel} ${overlay.watching ? 'vendo e manipulando' : 'manipulando'}${overlay.actionSummary ? `: ${overlay.actionSummary}` : ''}`
    : `${assistantLabel} vendo ${overlay.monitorLabel} (${overlay.monitorResolution})${target ? ` · ${target.appName}` : ''}`;

  const hintText = isActing ? 'Ctrl+Alt+P para parar' : 'Ctrl+Alt+V desliga';

  return (
    <div className="pointer-events-none fixed inset-0 select-none overflow-hidden">
      {/* Borda ao redor do monitor inteiro apenas quando a tela inteira foi explicitamente solicitada */}
      {showFullScreen && (
        <div
          data-overlay-fullscreen="true"
          className={`absolute inset-0 transition-all duration-200 ${
            isActing
              ? 'border-[4px] border-blue-500/95 shadow-[inset_0_0_32px_rgba(59,130,246,0.52)] animate-pulse'
              : 'border-[3px] border-sky-400/90 shadow-[inset_0_0_24px_rgba(56,189,248,0.36)]'
          }`}
        />
      )}

      {/* Borda azul dedicada apenas a janela ativa em foco / sendo operada */}
      {hasActiveTarget && target && (
        <div
          data-overlay-window-target="true"
          style={{
            left: `${target.x}px`,
            top: `${target.y}px`,
            width: `${target.width}px`,
            height: `${target.height}px`,
          }}
          className={`absolute rounded-lg transition-all duration-150 ${
            isActing
              ? 'border-[3px] border-blue-400 shadow-[0_0_22px_rgba(59,130,246,0.72),inset_0_0_14px_rgba(96,165,250,0.28)]'
              : 'border-[3px] border-cyan-300/95 shadow-[0_0_18px_rgba(34,211,238,0.55),inset_0_0_10px_rgba(56,189,248,0.2)]'
          }`}
        >
          <div
            className={`inline-flex max-w-[min(92%,460px)] items-center gap-1.5 rounded-br-lg rounded-tl-md px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white shadow-md ${
              isActing ? 'bg-blue-600/95' : 'bg-sky-500/95'
            }`}
          >
            <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-white animate-pulse" />
            <span className="truncate">
              {isActing ? 'Manipulando' : 'Vendo'}: {target.appName}
              {target.windowTitle ? ` — ${target.windowTitle}` : ''}
            </span>
            <span className="shrink-0 rounded bg-white/15 px-1 py-0.2 text-[10px] font-normal text-slate-100">
              {hintText}
            </span>
          </div>
        </div>
      )}

      {/* Pilula de monitor inteiro exibida somente quando tela inteira foi explicitamente solicitada */}
      {showFullScreen && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2">
          <div
            className={`flex max-w-[92vw] items-center gap-2 rounded-full border px-3.5 py-1 text-[11px] font-medium shadow-2xl backdrop-blur-md ${
              isActing
                ? 'border-blue-400/75 bg-slate-950/92 text-blue-100'
                : 'border-sky-400/70 bg-slate-950/88 text-sky-100'
            }`}
          >
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                isActing ? 'bg-blue-400 animate-ping' : 'bg-sky-400 animate-pulse'
              }`}
            />
            <span className="truncate">{badgeText}</span>
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-200">
              {hintText}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
