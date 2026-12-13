import { useEffect, useRef } from 'react';

interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  localMode: boolean;
  visionEnabled: boolean;
  assistantName?: string;
  onClose: () => void;
  onToggleVision: () => void;
  onToggleLocalMode: () => void;
  onOpenPanel: () => void;
  onOpenSettings: () => void;
  onQuit: () => void;
}

export function ContextMenu({
  open,
  x,
  y,
  localMode,
  visionEnabled,
  assistantName = 'Cortana',
  onClose,
  onToggleVision,
  onToggleLocalMode,
  onOpenPanel,
  onOpenSettings,
  onQuit,
}: ContextMenuProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    if (open) {
      const menuWidth = popover.offsetWidth || 204;
      const menuHeight = popover.offsetHeight || 156;
      const clampedX = Math.max(10, Math.min(x, window.innerWidth - menuWidth - 10));
      const preferredY = y + menuHeight > window.innerHeight - 10 ? y - menuHeight - 6 : y;
      const clampedY = Math.max(10, Math.min(preferredY, window.innerHeight - menuHeight - 10));
      popover.style.left = `${clampedX}px`;
      popover.style.top = `${clampedY}px`;

      if (!popover.matches(':popover-open')) {
        try {
          popover.showPopover();
        } catch {
          // Fallback caso o popover ja esteja aberto
        }
      }
      requestAnimationFrame(() => firstBtnRef.current?.focus());
    } else if (popover.matches(':popover-open')) {
      try {
        popover.hidePopover();
      } catch {
        // Ignora
      }
    }
  }, [open, x, y]);

  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as ToggleEvent;
      if (toggleEvent.newState === 'closed') {
        onClose();
      }
    };

    const handleBlur = () => {
      onClose();
    };

    popover.addEventListener('toggle', handleToggle);
    window.addEventListener('blur', handleBlur);
    return () => {
      popover.removeEventListener('toggle', handleToggle);
      window.removeEventListener('blur', handleBlur);
    };
  }, [onClose]);

  return (
    <div
      ref={popoverRef}
      id="cortana-context-menu"
      popover="auto"
      data-interactive="true"
      className="cortana-context-popover"
    >
      <div
        role="menu"
        aria-label={`Menu de ${assistantName}`}
        data-interactive="true"
        className="min-w-[140px] rounded-xl border border-white/15 bg-slate-950/95 p-1 shadow-2xl backdrop-blur-md"
      >
        <button
          ref={firstBtnRef}
          type="button"
          role="menuitem"
          data-interactive="true"
          onClick={() => {
            onClose();
            onOpenPanel();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-slate-100 transition-colors hover:bg-cyan-500/20 hover:text-cyan-200 focus:bg-cyan-500/20 focus:text-cyan-200 focus:outline-none cursor-pointer"
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-cyan-400" />
          <span>Abrir painel</span>
        </button>

        <button
          type="button"
          role="menuitem"
          data-interactive="true"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
          className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-slate-100 transition-colors hover:bg-violet-500/20 hover:text-violet-200 focus:bg-violet-500/20 focus:text-violet-200 focus:outline-none cursor-pointer"
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-violet-400" />
          <span>Configurações</span>
        </button>

        <button
          type="button"
          role="menuitem"
          data-interactive="true"
          onClick={() => {
            onClose();
            onToggleVision();
          }}
          className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-slate-100 transition-colors hover:bg-sky-500/20 hover:text-sky-200 focus:bg-sky-500/20 focus:text-sky-200 focus:outline-none cursor-pointer"
        >
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              visionEnabled ? 'bg-sky-400 animate-pulse' : 'bg-slate-400'
            }`}
          />
          <span>{visionEnabled ? 'Desligar visão (Ctrl+Alt+V)' : 'Ver tela (Ctrl+Alt+V)'}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          data-interactive="true"
          onClick={() => {
            onClose();
            onToggleLocalMode();
          }}
          className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-slate-100 transition-colors hover:bg-amber-500/20 hover:text-amber-200 focus:bg-amber-500/20 focus:text-amber-200 focus:outline-none cursor-pointer"
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
          <span>{localMode ? 'Sair do modo texto' : 'Modo texto local'}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          data-interactive="true"
          onClick={() => {
            onClose();
            onQuit();
          }}
          className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-slate-100 transition-colors hover:bg-red-500/20 hover:text-red-200 focus:bg-red-500/20 focus:text-red-200 focus:outline-none cursor-pointer"
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-400" />
          <span>Sair</span>
        </button>
      </div>
    </div>
  );
}
