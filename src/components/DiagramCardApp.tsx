import { useEffect, useRef, useState } from 'react';
import { createSanitizedSvgElement } from '../lib/sanitizeSvg';
import type { DiagramPayload } from '../types';

const AUTO_HIDE_MS = 25000;

export function DiagramCardApp() {
  const [diagram, setDiagram] = useState<DiagramPayload | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!window.cortana?.onDiagramData) return;

    return window.cortana.onDiagramData((payload) => {
      setDiagram(payload);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        window.cortana.hideDiagram();
      }, AUTO_HIDE_MS);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const container = svgContainerRef.current;
    if (!container) return;

    if (!diagram?.svg) {
      container.replaceChildren();
      return;
    }

    const svgEl = createSanitizedSvgElement(diagram.svg);
    if (svgEl) {
      container.replaceChildren(svgEl);
    } else {
      container.replaceChildren();
    }
  }, [diagram]);

  const handleClose = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    window.cortana?.hideDiagram();
  };

  if (!diagram) {
    return null;
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center p-2">
      <button
        type="button"
        onClick={handleClose}
        title="Clique para fechar"
        className="flex h-full w-full flex-col justify-between rounded-2xl border border-cyan-400/25 bg-slate-950/92 p-3.5 text-left text-slate-100 shadow-2xl backdrop-blur-xl transition-colors hover:border-cyan-300/45 cursor-pointer focus:outline-none"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-cyan-400" />
            <h1 className="truncate text-xs font-semibold tracking-wide text-cyan-200">
              {diagram.titulo}
            </h1>
          </div>
          <span className="shrink-0 text-[10px] text-slate-400">Clique para fechar</span>
        </div>

        <div
          ref={svgContainerRef}
          className="my-2 flex flex-1 items-center justify-center overflow-hidden rounded-xl bg-slate-900/65 p-2"
        />

        {diagram.legenda && (
          <p className="line-clamp-2 text-[11px] leading-snug text-slate-300">{diagram.legenda}</p>
        )}
      </button>
    </div>
  );
}
