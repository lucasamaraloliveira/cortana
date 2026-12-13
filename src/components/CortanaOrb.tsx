import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { CortanaState, OrbColorTheme, OrbSizeOption } from '../types';

interface CortanaOrbProps {
  state: CortanaState;
  visionEnabled: boolean;
  assistantName?: string;
  orbColor: OrbColorTheme;
  orbSize: OrbSizeOption;
  getInputLevel: () => number;
  getOutputLevel: () => number;
  onToggleConversation: () => void;
  onDragStateChange: (dragging: boolean) => void;
  onOpenContextMenu: (x: number, y: number) => void;
}

interface Palette {
  core: [number, number, number];
  ring: [number, number, number];
  glow: [number, number, number];
}

const THEME_PALETTES: Record<OrbColorTheme, Record<CortanaState, Palette>> = {
  cyan: {
    idle: { core: [56, 189, 248], ring: [14, 165, 233], glow: [2, 132, 199] },
    connecting: { core: [125, 211, 252], ring: [56, 189, 248], glow: [14, 165, 233] },
    listening: { core: [34, 211, 238], ring: [0, 240, 255], glow: [6, 182, 212] },
    speaking: { core: [167, 139, 250], ring: [129, 140, 248], glow: [192, 132, 252] },
    error: { core: [251, 146, 60], ring: [239, 68, 68], glow: [220, 38, 38] },
  },
  violet: {
    idle: { core: [192, 132, 252], ring: [168, 85, 247], glow: [126, 34, 206] },
    connecting: { core: [216, 180, 254], ring: [192, 132, 252], glow: [147, 51, 234] },
    listening: { core: [232, 121, 249], ring: [217, 70, 239], glow: [162, 28, 175] },
    speaking: { core: [129, 140, 248], ring: [99, 102, 241], glow: [56, 189, 248] },
    error: { core: [251, 146, 60], ring: [239, 68, 68], glow: [220, 38, 38] },
  },
  emerald: {
    idle: { core: [52, 211, 153], ring: [16, 185, 129], glow: [5, 150, 105] },
    connecting: { core: [110, 231, 183], ring: [52, 211, 153], glow: [16, 185, 129] },
    listening: { core: [45, 212, 191], ring: [20, 184, 166], glow: [13, 148, 136] },
    speaking: { core: [56, 189, 248], ring: [34, 211, 238], glow: [16, 185, 129] },
    error: { core: [251, 146, 60], ring: [239, 68, 68], glow: [220, 38, 38] },
  },
  amber: {
    idle: { core: [251, 191, 36], ring: [245, 158, 11], glow: [217, 119, 6] },
    connecting: { core: [253, 224, 71], ring: [251, 191, 36], glow: [245, 158, 11] },
    listening: { core: [251, 146, 60], ring: [249, 115, 22], glow: [234, 88, 12] },
    speaking: { core: [244, 114, 182], ring: [251, 146, 60], glow: [245, 158, 11] },
    error: { core: [248, 113, 113], ring: [239, 68, 68], glow: [185, 28, 28] },
  },
};

const SIZE_CONFIG: Record<OrbSizeOption, { cssSize: number; baseRadius: number }> = {
  small: { cssSize: 118, baseRadius: 25 },
  medium: { cssSize: 156, baseRadius: 35 },
  large: { cssSize: 192, baseRadius: 44 },
};

function getStateLabel(state: CortanaState, name: string): string {
  switch (state) {
    case 'idle':
      return `${name} parada. Clique para iniciar conversa por voz.`;
    case 'connecting':
      return `${name} conectando. Clique para cancelar.`;
    case 'listening':
      return `${name} ouvindo você. Clique para encerrar.`;
    case 'speaking':
      return `${name} falando. Fale para interromper ou clique para encerrar.`;
    case 'error':
      return `Erro em ${name}. Clique para tentar novamente.`;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(
  current: [number, number, number],
  target: [number, number, number],
  t: number,
): [number, number, number] {
  return [
    lerp(current[0], target[0], t),
    lerp(current[1], target[1], t),
    lerp(current[2], target[2], t),
  ];
}

function rgbString(rgb: [number, number, number], alpha = 1): string {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
}

export function CortanaOrb({
  state,
  visionEnabled,
  assistantName = 'Cortana',
  orbColor,
  orbSize,
  getInputLevel,
  getOutputLevel,
  onToggleConversation,
  onDragStateChange,
  onOpenContextMenu,
}: CortanaOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<CortanaState>(state);
  const visionRef = useRef<boolean>(visionEnabled);
  const colorRef = useRef<OrbColorTheme>(orbColor);
  const sizeRef = useRef<OrbSizeOption>(orbSize);

  stateRef.current = state;
  visionRef.current = visionEnabled;
  colorRef.current = orbColor;
  sizeRef.current = orbSize;

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startScreenX: number;
    startScreenY: number;
    moved: boolean;
  } | null>(null);

  const cssSize = SIZE_CONFIG[orbSize].cssSize;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const initialTheme = THEME_PALETTES[colorRef.current][stateRef.current];
    let palette: Palette = {
      core: [...initialTheme.core],
      ring: [...initialTheme.ring],
      glow: [...initialTheme.glow],
    };
    let smoothLevel = 0;
    let visionAlpha = visionRef.current ? 1 : 0;
    let phase = 0;

    const render = (timeMs: number) => {
      const currentSizeCfg = SIZE_CONFIG[sizeRef.current];
      const currentCssSize = currentSizeCfg.cssSize;
      const dpr = window.devicePixelRatio || 1;
      const targetPx = Math.round(currentCssSize * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, currentCssSize, currentCssSize);

      const currentState = stateRef.current;
      const targetPalette = THEME_PALETTES[colorRef.current][currentState];
      palette = {
        core: lerpRgb(palette.core, targetPalette.core, 0.1),
        ring: lerpRgb(palette.ring, targetPalette.ring, 0.1),
        glow: lerpRgb(palette.glow, targetPalette.glow, 0.1),
      };

      visionAlpha = lerp(visionAlpha, visionRef.current ? 1 : 0, 0.12);

      const rawLevel =
        currentState === 'speaking'
          ? Math.max(getOutputLevel(), getInputLevel() * 0.6)
          : currentState === 'listening'
            ? getInputLevel()
            : 0;
      smoothLevel = lerp(smoothLevel, rawLevel, 0.22);

      const t = timeMs * 0.001;
      phase += currentState === 'speaking' ? 0.055 : currentState === 'connecting' ? 0.065 : 0.025;

      const cx = currentCssSize / 2;
      const cy = currentCssSize / 2;
      const sizeScale = currentSizeCfg.baseRadius / 35;

      const breath =
        (currentState === 'idle'
          ? Math.sin(t * 1.8) * 1.6
          : currentState === 'connecting'
            ? Math.sin(t * 4.2) * 2.4
            : Math.sin(t * 3.1) * 1.5) * sizeScale;

      const audioPulse =
        (currentState === 'speaking'
          ? smoothLevel * 12
          : currentState === 'listening'
            ? smoothLevel * 10
            : 0) * sizeScale;

      const baseRadius = currentSizeCfg.baseRadius + breath + audioPulse * 0.45;

      // 1. Halo externo suave
      const outerRadius = baseRadius + 26 * sizeScale + audioPulse * 0.75;
      const outerGlow = ctx.createRadialGradient(cx, cy, baseRadius * 0.35, cx, cy, outerRadius);
      outerGlow.addColorStop(0, rgbString(palette.glow, 0.48 + smoothLevel * 0.25));
      outerGlow.addColorStop(0.55, rgbString(palette.ring, 0.18 + smoothLevel * 0.14));
      outerGlow.addColorStop(1, rgbString(palette.glow, 0));
      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
      ctx.fill();

      // 2. Anéis concêntricos da Cortana
      const outerRingR = baseRadius + 8.5 * sizeScale + Math.sin(phase) * 1.6 + audioPulse * 0.55;
      ctx.save();
      ctx.lineWidth =
        (currentState === 'speaking' ? 2.8 + smoothLevel * 2 : 2.2 + smoothLevel * 1.5) *
        Math.max(0.85, sizeScale);
      ctx.strokeStyle = rgbString(palette.ring, 0.82);
      ctx.shadowColor = rgbString(palette.ring, 0.9);
      ctx.shadowBlur = 14 + smoothLevel * 10;
      ctx.beginPath();
      ctx.arc(cx, cy, outerRingR, 0, Math.PI * 2);
      ctx.stroke();

      if (currentState !== 'idle') {
        const arcStart = phase * 1.5;
        const arcLen = currentState === 'connecting' ? Math.PI * 0.75 : Math.PI * 0.55;
        ctx.lineWidth = 2.4 * Math.max(0.85, sizeScale);
        ctx.strokeStyle = rgbString([255, 255, 255], currentState === 'error' ? 0.45 : 0.78);
        ctx.beginPath();
        ctx.arc(cx, cy, outerRingR + 5 * sizeScale, arcStart, arcStart + arcLen);
        ctx.stroke();
      }

      // Anel de visão de tela
      if (visionAlpha > 0.02) {
        const visionRadius = Math.min(currentCssSize / 2 - 6, outerRingR + 10.5 * sizeScale);
        ctx.save();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = `rgba(52, 211, 153, ${0.88 * visionAlpha})`;
        ctx.shadowColor = `rgba(16, 185, 129, ${0.95 * visionAlpha})`;
        ctx.shadowBlur = 12 * visionAlpha;
        ctx.setLineDash([12, 7]);
        ctx.lineDashOffset = -t * 22;
        ctx.beginPath();
        ctx.arc(cx, cy, visionRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        const dotAngle = t * 1.65;
        const dotX = cx + Math.cos(dotAngle) * visionRadius;
        const dotY = cy + Math.sin(dotAngle) * visionRadius;
        ctx.fillStyle = `rgba(167, 243, 208, ${0.96 * visionAlpha})`;
        ctx.beginPath();
        ctx.arc(dotX, dotY, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const innerRingR =
        baseRadius - 3.5 * sizeScale + Math.cos(phase * 1.3) * 1.3 - audioPulse * 0.2;
      ctx.lineWidth = 3 * Math.max(0.85, sizeScale);
      ctx.strokeStyle = rgbString(palette.core, 0.92);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(8, innerRingR), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 3. Núcleo luminoso 3D
      const coreGrad = ctx.createRadialGradient(
        cx - baseRadius * 0.24,
        cy - baseRadius * 0.24,
        baseRadius * 0.08,
        cx,
        cy,
        baseRadius * 0.85,
      );
      coreGrad.addColorStop(0, 'rgba(240, 249, 255, 0.96)');
      coreGrad.addColorStop(0.38, rgbString(palette.core, 0.88));
      coreGrad.addColorStop(0.78, rgbString(palette.ring, 0.52));
      coreGrad.addColorStop(1, rgbString(palette.glow, 0.12));

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 0.82, 0, Math.PI * 2);
      ctx.fill();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [getInputLevel, getOutputLevel]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startScreenX: e.screenX,
      startScreenY: e.screenY,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.screenX - drag.startScreenX;
    const dy = e.screenY - drag.startScreenY;
    if (!drag.moved && Math.hypot(dx, dy) > 5) {
      drag.moved = true;
      onDragStateChange(true);
      window.cortana.dragStart();
    }
    if (drag.moved) {
      window.cortana.dragMove(dx, dy);
    }
  };

  const finishPointer = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (e.button === 2 && !cancelled) {
      onOpenContextMenu(e.clientX, e.clientY);
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasMoved = drag.moved;
    dragRef.current = null;

    if (wasMoved) {
      window.cortana.dragEnd();
      onDragStateChange(false);
    } else if (!cancelled && e.button === 0) {
      onToggleConversation();
    }
  };

  const baseLabel = getStateLabel(state, assistantName);
  const label = visionEnabled
    ? `${baseLabel} Visão de tela ativada.`
    : baseLabel;

  return (
    <canvas
      ref={canvasRef}
      data-interactive="true"
      role="button"
      tabIndex={0}
      aria-label={label}
      style={{ width: `${cssSize}px`, height: `${cssSize}px` }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggleConversation();
        }
      }}
      className="cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded-full transition-[width,height] duration-200"
    />
  );
}
