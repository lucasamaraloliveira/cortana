process.env.TZ = 'America/Sao_Paulo';

import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  protocol,
  screen,
  session,
  Tray,
} from 'electron';
import { GoogleGenAI } from '@google/genai';
import { getBrasiliaClock } from './brasiliaTime';
import {
  chromeAbrir,
  chromeClicar,
  chromeEscrever,
  chromeLer,
  chromeRolar,
  chromeTecla,
  chromeVoltar,
  closeCortanaChrome,
  openCortanaChrome,
} from './chromeService';
import {
  ensureProjectsDir,
  getClaudeCodeStatus,
  startClaudeCodeTask,
  stopActiveClaudeCode,
} from './claudeCodeService';
import {
  addUserApiKey,
  listMaskedKeys,
  markKeyCooldown,
  onKeyPoolChanged,
  removeUserApiKey,
  resetAllKeyCooldowns,
  resetKeyUsageStats,
  setKeyDailyLimit,
  setPreferredApiKey,
  type CooldownKind,
} from './keyPoolService';
import { analisarTela, extrairTextoTela, operarPrograma, tirarPrint } from './computerUseService';
import {
  controlWindowByName,
  disposeWinInputWorker,
  stripWindowCaptionAndFrame,
  warmWinInputWorker,
  type WindowControlAction,
} from './winInput';
import {
  disposeOverlayService,
  refreshOverlayDisplay,
  setOverlayActing,
  setOverlayWatching,
} from './overlayService';
import { closeAllProjectServers } from './projectServer';
import {
  buildRoutineExecutionPayload,
  createRoutine,
  deleteRoutine,
  formatLocalDate,
  formatLocalTime,
  getRoutineById,
  listRoutines,
  markRoutineManualRun,
  startRoutineScheduler,
  toggleRoutine,
  updateRoutine,
  type CreateRoutineInput,
  type RoutineExecutionPayload,
  type RoutineItem,
} from './routineService';
import {
  cancelPendingConfirmation,
  evaluateUserVoiceTranscript,
  executePendingConfirmation,
  getAbortSignal,
  resetAbortSignal,
  triggerEmergencyStop,
} from './safetyGate';
import { runCortanaSelfTest } from './selfTest';
import {
  ensureDefaultSkillsAndNotes,
  listNotes,
  listSkills,
  openNotesFolder,
  openSkillsFolder,
  readNote,
  readSkill,
  saveNote,
  saveSkill,
  deleteSkill,
} from './skillsNotesService';
import {
  addAction,
  addMemory,
  appendHistory,
  clearActions,
  clearHistory,
  deleteMemory,
  deleteWorkMode,
  getActions,
  getHistory,
  getMemories,
  getSettings,
  getWorkModes,
  saveWorkMode,
  searchPermanentMemory,
  updateAction,
  updateSettings,
  type ActionStatus,
  type CortanaSettings,
  type SourceCitation,
  type WorkModeItem,
} from './storageService';
import {
  abrirNoNavegadorPadrao,
  abrirPasta,
  abrirPrograma,
  abrirSolucao,
  ajustarVolume,
  controlarMidia,
  copiarParaClipboard,
  lerClipboard,
  lerTextoSelecionado,
  minimizarTudo,
  salvarArquivoDesktop,
  warmSystemCaches,
  type MediaControlAction,
  type VolumeControlAction,
} from './systemService';
import {
  agendaCriarEvento,
  agendaListarEventos,
  agendaRemoverEvento,
  cancelGoogleConnect,
  connectGoogleAccount,
  connectGoogleViaBrowser,
  disconnectGoogleAccount,
  getGoogleIntegrationStatus,
  gmailEnviarEmail,
  gmailListarEmails,
  meetCriarReuniao,
  saveGoogleOAuthCredentials,
  setGoogleAppToggle,
  type GoogleAppKey,
} from './googleIntegrationService';
import { createEphemeralToken, resolveGeminiApiKey } from './tokenService';
import { runTextAgent } from './textAgentService';
import { applyAppUpdate, checkForAppUpdate, type UpdateCheckResult } from './updaterService';
import { pesquisarWeb } from './webSearchService';

const WINDOW_WIDTH = 340;
const WINDOW_HEIGHT = 490;
const DIAGRAM_WIDTH = 410;
const DIAGRAM_HEIGHT = 330;
const DEFAULT_BOTTOM_OFFSET_Y = 5; // + 8px (pb-2) = 13px entre a base da esfera e a barra de tarefas

interface WindowPosition {
  x: number;
  y: number;
}

interface DiagramPayload {
  titulo: string;
  svg: string;
  legenda?: string;
}

export interface LiveActionStatus {
  summary: string;
  status: ActionStatus;
}

let mainWindow: BrowserWindow | null = null;
let diagramWindow: BrowserWindow | null = null;
let panelWindow: BrowserWindow | null = null;
let onboardingWindow: BrowserWindow | null = null;
let onboardingCompletedViaSubmit = false;
let appIsQuitting = false;
let diagramLoaded = false;
let pendingDiagramPayload: DiagramPayload | null = null;
let dragOrigin: WindowPosition | null = null;
let hasCustomSessionPosition = false;
let clearCurrentActionTimer: NodeJS.Timeout | null = null;
let stopScheduler: (() => void) | null = null;
let rendererLoaded = false;
let startupGreetingDispatched = false;
const pendingRoutineQueue: Array<RoutineExecutionPayload & { verifyOnly?: boolean }> = [];
const routineAckListeners = new Set<(routineId: string) => void>();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function isPositionVisible(pos: WindowPosition): boolean {
  const displays = screen.getAllDisplays();
  const minVisible = 64;
  const orbRegionTop = pos.y + WINDOW_HEIGHT - 200;
  const orbRegionBottom = pos.y + WINDOW_HEIGHT;
  return displays.some((display) => {
    const wa = display.workArea;
    const overlapX = Math.min(pos.x + WINDOW_WIDTH, wa.x + wa.width) - Math.max(pos.x, wa.x);
    const overlapY = Math.min(orbRegionBottom, wa.y + wa.height) - Math.max(orbRegionTop, wa.y);
    return overlapX >= minVisible && overlapY >= minVisible;
  });
}

function getBottomCenterPosition(display = screen.getPrimaryDisplay()): WindowPosition {
  const { workArea } = display;
  return {
    x: Math.round(workArea.x + (workArea.width - WINDOW_WIDTH) / 2),
    y: Math.round(workArea.y + workArea.height - WINDOW_HEIGHT - DEFAULT_BOTTOM_OFFSET_Y),
  };
}

function syncWindowPositionForDisplayChange(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const anchorPoint = {
    x: bounds.x + Math.round(WINDOW_WIDTH / 2),
    y: bounds.y + WINDOW_HEIGHT - 60,
  };
  const targetDisplay = screen.getDisplayNearestPoint(anchorPoint);

  if (!hasCustomSessionPosition || !isPositionVisible({ x: bounds.x, y: bounds.y })) {
    const nextPos = getBottomCenterPosition(targetDisplay);
    hasCustomSessionPosition = false;
    mainWindow.setPosition(nextPos.x, nextPos.y, false);
  }
  if (diagramWindow && !diagramWindow.isDestroyed() && diagramWindow.isVisible()) {
    positionDiagramBesideOrb();
  }
  refreshOverlayDisplay(mainWindow);
}

const PROTOCOL_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

let tray: Tray | null = null;
const isAutostartLaunch = process.argv.includes('--autostart');
let pendingAvailableUpdate: UpdateCheckResult | null = null;

function applyStartWithWindows(enabled: boolean): void {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: ['--autostart'],
    });
  } catch (err) {
    console.warn('[cortana] Não foi possível atualizar inicialização automática:', err);
  }
}

async function executeWorkMode(nameOrId: string): Promise<Record<string, unknown>> {
  const query = nameOrId.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const modes = getWorkModes();
  const mode =
    modes.find((m) => m.id.toLowerCase() === query) ??
    modes.find((m) =>
      m.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === query,
    ) ??
    modes.find((m) =>
      m.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(query),
    );

  if (!mode) {
    return {
      ok: false,
      erro: `Modo "${nameOrId}" não encontrado. Modos disponíveis: ${modes.map((m) => m.name).join(', ')}.`,
    };
  }

  const executed: string[] = [];
  if (mode.minimizeOthers) {
    await minimizarTudo();
    executed.push('janelas minimizadas');
  }
  if (mode.muteAudio) {
    await ajustarVolume('mutar', 1);
    executed.push('áudio alternado');
  }
  for (const appName of mode.apps) {
    const res = await abrirPrograma(appName);
    if (res.ok) executed.push(`app: ${appName}`);
  }
  for (const url of mode.urls) {
    const res = await abrirNoNavegadorPadrao(url);
    if (res.ok) executed.push(`site: ${url}`);
  }
  for (const folder of mode.folders) {
    const res = await abrirPasta(folder);
    if (res.ok) executed.push(`pasta: ${folder}`);
  }

  return {
    ok: true,
    modo: mode.name,
    acoesExecutadas: executed,
  };
}

function refreshSystemTray(): void {
  if (!tray || tray.isDestroyed()) return;
  const assistantName = getSettings().assistantName || 'Cortana';
  const modes = getWorkModes();
  const modeSubmenu: Electron.MenuItemConstructorOptions[] =
    modes.length > 0
      ? modes.map((mode) => ({
          label: mode.name,
          click: () => {
            void runTrackedTool('ativar_modo', `Ativando ${mode.name}`, () =>
              executeWorkMode(mode.id),
            );
          },
        }))
      : [{ label: 'Nenhum modo configurado', enabled: false }];

  tray.setToolTip(`${assistantName} — Assistente de Voz`);
  const menu = Menu.buildFromTemplate([
    {
      label: `Ativar / Pausar voz (${assistantName})`,
      accelerator: 'Ctrl+Alt+Space',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (!mainWindow.isVisible()) {
          mainWindow.showInactive();
        }
        mainWindow.webContents.send('cortana:toggle-conversation');
      },
    },
    {
      label: 'Mostrar / Ocultar esfera',
      accelerator: 'Ctrl+Alt+H',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isVisible()) {
          mainWindow.hide();
          if (diagramWindow && !diagramWindow.isDestroyed() && diagramWindow.isVisible()) {
            diagramWindow.hide();
          }
        } else {
          mainWindow.showInactive();
        }
      },
    },
    {
      label: 'Modos rápidos',
      submenu: modeSubmenu,
    },
    {
      label: 'Abrir Painel',
      click: () => {
        openPanelWindow();
      },
    },
    ...(pendingAvailableUpdate?.available && pendingAvailableUpdate.installerPath
      ? [
          {
            label: 'Atualizar Cortana agora',
            click: () => {
              if (pendingAvailableUpdate?.installerPath) {
                applyAppUpdate(pendingAvailableUpdate.installerPath, true);
              }
            },
          } as Electron.MenuItemConstructorOptions,
        ]
      : []),
    { type: 'separator' },
    {
      label: `Sair de ${assistantName}`,
      click: () => {
        appIsQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createSystemTray(): void {
  if (tray && !tray.isDestroyed()) return;
  const iconPath = getAppIconPath();
  const icon = iconPath
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
    } else {
      mainWindow.focus();
    }
  });
  tray.on('double-click', () => {
    openPanelWindow();
  });
  refreshSystemTray();
}

function getAppIconPath(): string | undefined {
  const candidates = [
    path.resolve(__dirname, '..', 'build', 'icon.ico'),
    path.join(process.resourcesPath ?? '', 'icon.ico'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

const APP_CSP =
  "default-src 'self' app:; script-src 'self' app:; style-src 'self' app: 'unsafe-inline'; img-src 'self' app: data: blob:; media-src 'self' app: data: blob:; worker-src 'self' app: blob:; connect-src 'self' app: https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

function isPathInsideDir(baseDir: string, targetPath: string): boolean {
  const rel = path.relative(baseDir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function hardenWindowWebContents(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('app://cortana/')) {
      event.preventDefault();
    }
  });
}

function registerAppProtocol(): void {
  const distDir = path.resolve(__dirname, '..', 'dist');

  protocol.handle('app', (request) => {
    const requestUrl = new URL(request.url);
    let relativePath: string;
    try {
      relativePath = decodeURIComponent(requestUrl.pathname);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    if (relativePath === '/' || relativePath === '') {
      relativePath = '/index.html';
    }

    const normalized = path.normalize(relativePath).replace(/^(\.\.[/\\])+/, '');
    const targetPath = path.resolve(distDir, `.${path.sep}${normalized}`);

    if (!isPathInsideDir(distDir, targetPath)) {
      return new Response('Forbidden', { status: 403 });
    }

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = PROTOCOL_MIME_TYPES[ext] ?? 'application/octet-stream';
    const data = fs.readFileSync(targetPath);
    const headers: Record<string, string> = { 'Content-Type': contentType };
    if (ext === '.html') {
      headers['Content-Security-Policy'] = APP_CSP;
    }
    return new Response(data, {
      status: 200,
      headers,
    });
  });
}

function setupMediaPermissions(): void {
  const allowedPermissions = new Set(['media', 'audioCapture']);

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });
}

function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of [mainWindow, panelWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function setLiveCurrentAction(live: LiveActionStatus | null, autoClearMs = 0): void {
  if (clearCurrentActionTimer) {
    clearTimeout(clearCurrentActionTimer);
    clearCurrentActionTimer = null;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('cortana:current-action', live);
  }

  if (live && autoClearMs > 0) {
    clearCurrentActionTimer = setTimeout(() => {
      clearCurrentActionTimer = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('cortana:current-action', null);
      }
    }, autoClearMs);
  }
}

function dispatchRoutineExecution(routine: RoutineItem, trigger: 'scheduled' | 'manual'): void {
  const payload: RoutineExecutionPayload & { verifyOnly?: boolean } = {
    ...buildRoutineExecutionPayload(routine, trigger),
    verifyOnly: process.env.CORTANA_VERIFY_ROUTINES === '1',
  };

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
    }
  }

  const { list } = addAction({
    tool: 'rotina',
    summary: `Rotina disparada: ${routine.title}`,
    detail: `Horário ${routine.time}${routine.skillName ? ` · Skill: ${routine.skillName}` : ''}${routine.noteName ? ` · Nota: ${routine.noteName}` : ''}`,
    status: 'success',
  });
  broadcastToWindows('cortana:actions-updated', list);
  setLiveCurrentAction({ summary: `Rotina: ${routine.title}`, status: 'running' }, 4500);

  if (mainWindow && !mainWindow.isDestroyed() && rendererLoaded) {
    mainWindow.webContents.send('cortana:run-routine', payload);
  } else {
    pendingRoutineQueue.push(payload);
  }
}

const VISUAL_ACTING_TOOLS = new Set([
  'operar_programa',
  'chrome_cortana',
  'chrome_abrir',
  'chrome_ler',
  'chrome_clicar',
  'chrome_escrever',
  'chrome_tecla',
  'chrome_rolar',
  'chrome_voltar',
]);

async function runTrackedTool(
  toolName: string,
  summary: string,
  fn: (updateSummary: (stepText: string) => void) => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  resetAbortSignal();
  const created = addAction({
    tool: toolName,
    summary,
    status: 'running',
  });
  broadcastToWindows('cortana:actions-updated', created.list);
  setLiveCurrentAction({ summary, status: 'running' });

  const isVisualActingTool = VISUAL_ACTING_TOOLS.has(toolName);
  const usePrimary = toolName === 'operar_programa';
  if (isVisualActingTool) {
    setOverlayActing(true, summary, usePrimary, mainWindow);
  }

  const updateStep = (stepText: string) => {
    const list = updateAction(created.item.id, { detail: stepText });
    broadcastToWindows('cortana:actions-updated', list);
    setLiveCurrentAction({ summary: stepText, status: 'running' });
    if (isVisualActingTool) {
      setOverlayActing(true, stepText, usePrimary, mainWindow);
    }
  };

  try {
    const result = await fn(updateStep);

    if (getAbortSignal().aborted) {
      const list = updateAction(created.item.id, {
        status: 'cancelled',
        detail: 'Interrompido pelo atalho Ctrl+Alt+P.',
      });
      broadcastToWindows('cortana:actions-updated', list);
      setLiveCurrentAction({ summary: 'Tarefa interrompida', status: 'cancelled' }, 3000);
      return { ok: false, aborted: true, erro: 'Ação interrompida pelo usuário (Ctrl+Alt+P).' };
    }

    if (result.blockedBySafetyGate) {
      const pendingText = String(result.acaoPendente ?? summary);
      const list = updateAction(created.item.id, {
        status: 'waiting_confirmation',
        detail: `Aguardando "sim" por voz: ${pendingText}`,
      });
      broadcastToWindows('cortana:actions-updated', list);
      setLiveCurrentAction({
        summary: `Aguardando confirmação: ${pendingText}`,
        status: 'waiting_confirmation',
      });
      return result;
    }

    const ok = result.ok !== false;
    const detail = ok
      ? String(result.resultado ?? result.url ?? result.caminho ?? result.pasta ?? 'Concluído')
      : String(result.erro ?? result.motivo ?? 'Falha ao executar');

    const status: ActionStatus = ok ? 'success' : 'error';
    const list = updateAction(created.item.id, { status, detail });
    broadcastToWindows('cortana:actions-updated', list);
    setLiveCurrentAction({ summary: ok ? summary : detail, status }, 3500);
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isEmergency = msg === 'EMERGENCY_STOP' || getAbortSignal().aborted;
    const status: ActionStatus = isEmergency ? 'cancelled' : 'error';
    const detail = isEmergency ? 'Parado imediatamente via Ctrl+Alt+P.' : msg;

    const list = updateAction(created.item.id, { status, detail });
    broadcastToWindows('cortana:actions-updated', list);
    setLiveCurrentAction(
      { summary: isEmergency ? 'Tarefa interrompida' : `Erro: ${detail}`, status },
      3500,
    );

    return {
      ok: false,
      aborted: isEmergency,
      erro: detail,
    };
  } finally {
    if (isVisualActingTool) {
      setOverlayActing(false);
    }
  }
}

function createWindow(): BrowserWindow {
  hasCustomSessionPosition = false;
  const initialPos = getBottomCenterPosition(screen.getPrimaryDisplay());
  const initialSettings = getSettings();
  rendererLoaded = false;

  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    x: initialPos.x,
    y: initialPos.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    autoHideMenuBar: true,
    title: initialSettings.assistantName,
    icon: getAppIconPath(),
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: !isAutostartLaunch,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.removeMenu();
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  hardenWindowWebContents(win);
  void stripWindowCaptionAndFrame(win.getNativeWindowHandle()).catch(() => {});

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      void stripWindowCaptionAndFrame(win.getNativeWindowHandle()).catch(() => {});
    }
  });

  const keepFrameless = () => {
    if (!win.isDestroyed() && win.isMenuBarVisible()) {
      win.setMenuBarVisibility(false);
    }
  };
  win.on('blur', keepFrameless);
  win.on('focus', keepFrameless);

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[cortana] did-fail-load (${errorCode}): ${errorDescription} -> ${validatedURL}`);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[cortana] render-process-gone:', details.reason, details.exitCode);
  });

  win.on('closed', () => {
    mainWindow = null;
    rendererLoaded = false;
    if (diagramWindow && !diagramWindow.isDestroyed()) {
      diagramWindow.close();
    }
    if (panelWindow && !panelWindow.isDestroyed()) {
      panelWindow.close();
    }
    if (onboardingWindow && !onboardingWindow.isDestroyed()) {
      onboardingWindow.close();
    }
    app.quit();
  });

  void win.loadURL('app://cortana/index.html');
  return win;
}

function positionDiagramBesideOrb(): void {
  if (!mainWindow || mainWindow.isDestroyed() || !diagramWindow || diagramWindow.isDestroyed()) {
    return;
  }

  const orbBounds = mainWindow.getBounds();
  const display = screen.getDisplayNearestPoint({ x: orbBounds.x, y: orbBounds.y });
  const wa = display.workArea;

  let x = orbBounds.x - DIAGRAM_WIDTH - 8;
  if (x < wa.x + 8) {
    x = orbBounds.x + WINDOW_WIDTH + 8;
  }
  x = Math.max(wa.x + 8, Math.min(x, wa.x + wa.width - DIAGRAM_WIDTH - 8));

  let y = orbBounds.y + WINDOW_HEIGHT - DIAGRAM_HEIGHT - 8;
  y = Math.max(wa.y + 8, Math.min(y, wa.y + wa.height - DIAGRAM_HEIGHT - 8));

  diagramWindow.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: DIAGRAM_WIDTH,
    height: DIAGRAM_HEIGHT,
  });
}

function ensureDiagramWindow(): BrowserWindow {
  if (diagramWindow && !diagramWindow.isDestroyed()) {
    return diagramWindow;
  }

  diagramLoaded = false;
  const win = new BrowserWindow({
    width: DIAGRAM_WIDTH,
    height: DIAGRAM_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    autoHideMenuBar: true,
    focusable: false,
    icon: getAppIconPath(),
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.removeMenu();
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  hardenWindowWebContents(win);
  void stripWindowCaptionAndFrame(win.getNativeWindowHandle()).catch(() => {});

  win.webContents.on('did-finish-load', () => {
    diagramLoaded = true;
    if (pendingDiagramPayload && !win.isDestroyed()) {
      win.webContents.send('cortana:diagram-data', pendingDiagramPayload);
      positionDiagramBesideOrb();
      win.showInactive();
      pendingDiagramPayload = null;
    }
  });

  win.on('closed', () => {
    diagramWindow = null;
    diagramLoaded = false;
  });

  diagramWindow = win;
  void win.loadURL('app://cortana/index.html#diagram');
  return win;
}

export function openOnboardingWindow(): BrowserWindow {
  if (onboardingWindow && !onboardingWindow.isDestroyed()) {
    if (onboardingWindow.isMinimized()) {
      onboardingWindow.restore();
    }
    onboardingWindow.show();
    onboardingWindow.focus();
    return onboardingWindow;
  }

  onboardingCompletedViaSubmit = false;

  const win = new BrowserWindow({
    width: 520,
    height: 610,
    center: true,
    frame: true,
    transparent: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    title: 'Bem-vindo — Configurar Assistente de IA',
    icon: getAppIconPath(),
    autoHideMenuBar: true,
    backgroundColor: '#090d16',
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.removeMenu();
  win.setMenuBarVisibility(false);
  hardenWindowWebContents(win);

  win.on('closed', () => {
    onboardingWindow = null;
    if (!onboardingCompletedViaSubmit && !appIsQuitting && !isAutomatedTest) {
      const current = getSettings();
      const saved = updateSettings({
        assistantName: current.assistantName || 'Cortana',
        onboardingCompleted: true,
      });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setTitle(saved.assistantName);
      }
      if (panelWindow && !panelWindow.isDestroyed()) {
        panelWindow.setTitle(`${saved.assistantName} — Painel`);
      }
      broadcastToWindows('cortana:settings-updated', saved);
      if (mainWindow && !mainWindow.isDestroyed() && !startupGreetingDispatched) {
        startupGreetingDispatched = true;
        mainWindow.webContents.send('cortana:activate-with-greeting', getBrasiliaClock());
      }
    }
  });

  onboardingWindow = win;
  void win.loadURL('app://cortana/index.html#onboarding');
  return win;
}

export function openPanelWindow(showInactive = false, initialTab?: string): BrowserWindow {
  const currentSettings = getSettings();
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.setTitle(`${currentSettings.assistantName} — Painel`);
    if (panelWindow.isMinimized()) {
      panelWindow.restore();
    }
    if (initialTab) {
      panelWindow.webContents.send('cortana:panel-set-tab', initialTab);
    }
    if (showInactive) {
      panelWindow.showInactive();
    } else {
      panelWindow.show();
      panelWindow.focus();
    }
    return panelWindow;
  }

  const win = new BrowserWindow({
    width: 900,
    height: 620,
    minWidth: 640,
    minHeight: 460,
    frame: true,
    transparent: false,
    resizable: true,
    title: `${currentSettings.assistantName} — Painel`,
    icon: getAppIconPath(),
    autoHideMenuBar: true,
    backgroundColor: '#090d16',
    show: !showInactive,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (showInactive) {
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.showInactive();
    });
  }

  win.removeMenu();
  win.setMenuBarVisibility(false);
  win.on('closed', () => {
    panelWindow = null;
  });
  hardenWindowWebContents(win);

  panelWindow = win;
  const targetUrl = initialTab
    ? `app://cortana/index.html#panel?tab=${encodeURIComponent(initialTab)}`
    : 'app://cortana/index.html#panel';
  void win.loadURL(targetUrl);
  return win;
}

function registerShortcuts(): void {
  const handleToggleVoice = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
    }
    mainWindow.webContents.send('cortana:toggle-conversation');
  };

  const registeredToggle = globalShortcut.register('Control+Alt+J', handleToggleVoice);
  if (!registeredToggle) {
    console.warn('[cortana] Não foi possível registrar o atalho global Ctrl+Alt+J.');
  }

  const registeredSpace = globalShortcut.register('Control+Alt+Space', handleToggleVoice);
  if (!registeredSpace) {
    console.warn('[cortana] Não foi possível registrar o atalho global Ctrl+Alt+Space.');
  }

  const registeredVision = globalShortcut.register('Control+Alt+V', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
    }
    mainWindow.webContents.send('cortana:toggle-vision');
  });

  if (!registeredVision) {
    console.warn('[cortana] Não foi possível registrar o atalho global Ctrl+Alt+V.');
  }

  const registeredVisibility = globalShortcut.register('Control+Alt+H', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
      if (diagramWindow && !diagramWindow.isDestroyed() && diagramWindow.isVisible()) {
        diagramWindow.hide();
      }
    } else {
      mainWindow.showInactive();
    }
  });

  if (!registeredVisibility) {
    console.warn('[cortana] Não foi possível registrar o atalho global Ctrl+Alt+H.');
  }

  const registeredEmergency = globalShortcut.register('Control+Alt+P', () => {
    triggerEmergencyStop();
    setOverlayActing(false);
    const { list } = addAction({
      tool: 'freio_emergencia',
      summary: 'Parada imediata acionada (Ctrl+Alt+P)',
      status: 'cancelled',
    });
    broadcastToWindows('cortana:actions-updated', list);
    setLiveCurrentAction({ summary: 'Tarefa parada (Ctrl+Alt+P)', status: 'cancelled' }, 3500);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('cortana:emergency-stop');
    }
  });

  if (!registeredEmergency) {
    console.warn('[cortana] Não foi possível registrar o atalho global Ctrl+Alt+P.');
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('cortana:create-token', async (_event, preferredKeyId?: string) =>
    createEphemeralToken(
      typeof preferredKeyId === 'string' && preferredKeyId.trim()
        ? preferredKeyId.trim()
        : undefined,
    ),
  );

  ipcMain.handle('cortana:capture-screen', async () => {
    try {
      const targetDisplay =
        mainWindow && !mainWindow.isDestroyed()
          ? screen.getDisplayNearestPoint(mainWindow.getBounds())
          : screen.getPrimaryDisplay();
      const scale = targetDisplay.scaleFactor || 1;
      const physW = Math.max(1, Math.round(targetDisplay.size.width * scale));
      const physH = Math.max(1, Math.round(targetDisplay.size.height * scale));
      const ratio = Math.min(1, 1440 / physW, 900 / physH);
      const thumbW = Math.max(1, Math.round(physW * ratio));
      const thumbH = Math.max(1, Math.round(physH * ratio));

      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: thumbW, height: thumbH },
      });

      if (!sources || sources.length === 0) {
        return { ok: false as const, erro: 'Nenhuma fonte de tela disponível.' };
      }

      const chosen =
        sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];

      const jpegBuffer = chosen.thumbnail.toJPEG(75);
      if (!jpegBuffer || jpegBuffer.length === 0) {
        return { ok: false as const, erro: 'Falha ao codificar captura da tela.' };
      }

      return {
        ok: true as const,
        data: jpegBuffer.toString('base64'),
        mimeType: 'image/jpeg' as const,
      };
    } catch (err) {
      console.error('[cortana] Erro ao capturar tela:', err);
      return {
        ok: false as const,
        erro: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('cortana:get-brasilia-time', () => getBrasiliaClock());

  ipcMain.handle(
    'cortana:search-memory',
    (_event, payload?: { query?: string; limit?: number }) =>
      searchPermanentMemory(payload?.query, payload?.limit),
  );

  ipcMain.handle('cortana:get-memories', () => getMemories());

  ipcMain.handle('cortana:add-memory', (_event, content: string) => {
    const { item, list } = addMemory(String(content ?? ''));
    broadcastToWindows('cortana:memories-updated', list);
    return item;
  });

  ipcMain.handle('cortana:delete-memory', (_event, id: string) => {
    const list = deleteMemory(String(id ?? ''));
    broadcastToWindows('cortana:memories-updated', list);
    return list;
  });

  ipcMain.handle('cortana:get-history', () => getHistory());

  ipcMain.handle(
    'cortana:append-history',
    (
      _event,
      entry: { role: 'user' | 'assistant'; text: string; sources?: SourceCitation[] },
    ) => {
      const { item, list } = appendHistory(entry);
      broadcastToWindows('cortana:history-updated', list);
      return item;
    },
  );

  ipcMain.handle('cortana:clear-history', () => {
    const list = clearHistory();
    broadcastToWindows('cortana:history-updated', list);
    return list;
  });

  ipcMain.handle('cortana:get-actions', () => getActions());

  ipcMain.handle('cortana:clear-actions', () => {
    const list = clearActions();
    broadcastToWindows('cortana:actions-updated', list);
    return list;
  });

  // Skills & Notas
  ipcMain.handle('cortana:list-skills', () => listSkills());

  ipcMain.handle('cortana:read-skill', (_event, name: string) => {
    const doc = readSkill(String(name ?? ''));
    if (!doc) {
      return { ok: false, erro: `Skill "${name}" não encontrada.` };
    }
    return {
      ok: true,
      titulo: doc.title,
      arquivo: doc.filename,
      conteudo: doc.content,
    };
  });

  ipcMain.handle('cortana:open-skills-folder', () => openSkillsFolder());

  ipcMain.handle(
    'cortana:save-skill',
    (_event, payload: { nome: string; conteudo: string }) => {
      const res = saveSkill(String(payload?.nome ?? ''), String(payload?.conteudo ?? ''));
      if (res.ok) {
        broadcastToWindows('cortana:skills-updated', res.list);
      }
      return { ok: res.ok, list: res.list, erro: res.erro };
    },
  );

  ipcMain.handle('cortana:delete-skill', (_event, id: string) => {
    const res = deleteSkill(String(id ?? ''));
    if (res.ok) {
      broadcastToWindows('cortana:skills-updated', res.list);
    }
    return { ok: res.ok, list: res.list, erro: res.erro };
  });

  ipcMain.handle('cortana:list-notes', () => listNotes());

  ipcMain.handle('cortana:read-note', (_event, name: string) => {
    const doc = readNote(String(name ?? ''));
    if (!doc) {
      return {
        ok: false,
        vazia: true,
        erro: `Nota "${name}" não encontrada ou ainda vazia.`,
      };
    }
    return {
      ok: true,
      titulo: doc.title,
      arquivo: doc.filename,
      conteudo: doc.content,
    };
  });

  ipcMain.handle(
    'cortana:save-note',
    (
      _event,
      payload: { nome: string; conteudo: string; modo?: 'substituir' | 'anexar' },
    ) => {
      const doc = saveNote(
        String(payload?.nome ?? 'nota'),
        String(payload?.conteudo ?? ''),
        payload?.modo === 'anexar' ? 'anexar' : 'substituir',
      );
      const list = listNotes();
      broadcastToWindows('cortana:notes-updated', list);
      return {
        ok: true,
        titulo: doc.title,
        arquivo: doc.filename,
        conteudo: doc.content,
      };
    },
  );

  ipcMain.handle('cortana:open-notes-folder', () => openNotesFolder());

  // Rotinas
  ipcMain.handle('cortana:list-routines', () => listRoutines());

  ipcMain.handle('cortana:create-routine', (_event, input: CreateRoutineInput) => {
    const res = createRoutine(input);
    if (res.ok) {
      broadcastToWindows('cortana:routines-updated', res.list);
    }
    return res;
  });

  ipcMain.handle(
    'cortana:update-routine',
    (
      _event,
      payload: {
        id: string;
        patch: {
          title?: string;
          prompt?: string;
          time?: string;
          scheduleType?: 'daily' | 'once';
          skillName?: string;
          noteName?: string;
        };
      },
    ) => {
      const res = updateRoutine(String(payload?.id ?? ''), payload?.patch ?? {});
      if (res.ok) {
        broadcastToWindows('cortana:routines-updated', res.list);
      }
      return { ok: res.ok, list: res.list, erro: res.erro };
    },
  );

  ipcMain.handle(
    'cortana:toggle-routine',
    (_event, payload: { idOrTitle: string; enabled?: boolean }) => {
      const res = toggleRoutine(String(payload?.idOrTitle ?? ''), payload?.enabled);
      if (res.ok) {
        broadcastToWindows('cortana:routines-updated', res.list);
      }
      return res;
    },
  );

  ipcMain.handle('cortana:delete-routine', (_event, idOrTitle: string) => {
    const res = deleteRoutine(String(idOrTitle ?? ''));
    if (res.ok) {
      broadcastToWindows('cortana:routines-updated', res.list);
    }
    return res;
  });

  ipcMain.handle('cortana:test-routine-now', (_event, id: string) => {
    const routine = getRoutineById(String(id ?? ''));
    if (!routine) {
      return { ok: false, erro: 'Rotina não encontrada.' };
    }
    const updatedList = markRoutineManualRun(routine.id);
    broadcastToWindows('cortana:routines-updated', updatedList);
    dispatchRoutineExecution(routine, 'manual');
    return { ok: true, routine };
  });

  ipcMain.on('cortana:routine-ack', (_event, routineId: string) => {
    for (const listener of routineAckListeners) {
      try {
        listener(routineId);
      } catch {
        // Ignora
      }
    }
  });

  // Ajustes
  ipcMain.handle('cortana:get-settings', () => getSettings());

  ipcMain.handle('cortana:update-settings', (_event, patch: Partial<CortanaSettings>) => {
    const updated = updateSettings(patch);
    if (patch.startWithWindows !== undefined) {
      applyStartWithWindows(updated.startWithWindows);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle(updated.assistantName);
    }
    if (panelWindow && !panelWindow.isDestroyed()) {
      panelWindow.setTitle(`${updated.assistantName} — Painel`);
    }
    refreshSystemTray();
    broadcastToWindows('cortana:settings-updated', updated);
    return updated;
  });

  ipcMain.handle(
    'cortana:complete-onboarding',
    (_event, payload: { assistantName?: string; userName?: string; voiceName?: string }) => {
      onboardingCompletedViaSubmit = true;
      const updated = updateSettings({
        assistantName: payload?.assistantName ?? 'Cortana',
        userName: payload?.userName ?? '',
        voiceName: payload?.voiceName ?? 'Aoede',
        onboardingCompleted: true,
      });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setTitle(updated.assistantName);
      }
      if (panelWindow && !panelWindow.isDestroyed()) {
        panelWindow.setTitle(`${updated.assistantName} — Painel`);
      }
      refreshSystemTray();
      broadcastToWindows('cortana:settings-updated', updated);
      if (onboardingWindow && !onboardingWindow.isDestroyed()) {
        onboardingWindow.close();
      }
      if (!isAutomatedTest && mainWindow && !mainWindow.isDestroyed()) {
        startupGreetingDispatched = true;
        mainWindow.webContents.send('cortana:activate-with-greeting', getBrasiliaClock());
      }
      return updated;
    },
  );

  // Claude Code em segundo plano
  ipcMain.handle(
    'cortana:claude-code-start',
    async (_event, payload: { nomeProjeto: string; pedido: string }) => {
      const nomeProjeto = String(payload?.nomeProjeto ?? 'site-cortana');
      const pedido = String(payload?.pedido ?? '');

      const created = addAction({
        tool: 'claude_code',
        summary: `Claude Code: iniciando projeto "${nomeProjeto}"`,
        status: 'running',
      });
      broadcastToWindows('cortana:actions-updated', created.list);
      setLiveCurrentAction(
        { summary: `Claude Code: iniciando "${nomeProjeto}"`, status: 'running' },
      );

      const startRes = await startClaudeCodeTask(nomeProjeto, pedido, {
        onStep: (stepLabel) => {
          const stepAction = addAction({
            tool: 'claude_code',
            summary: stepLabel,
            detail: `Projeto: ${nomeProjeto}`,
            status: 'running',
          });
          broadcastToWindows('cortana:actions-updated', stepAction.list);
          setLiveCurrentAction({ summary: stepLabel, status: 'running' });
        },
        onCancelled: (_jobId, projeto) => {
          const cancelAction = addAction({
            tool: 'claude_code',
            summary: `Claude Code interrompido em "${projeto}"`,
            detail: 'Parado via Ctrl+Alt+P.',
            status: 'cancelled',
          });
          broadcastToWindows('cortana:actions-updated', cancelAction.list);
          setLiveCurrentAction(
            { summary: 'Claude Code parado (Ctrl+Alt+P)', status: 'cancelled' },
            3500,
          );
        },
        onComplete: (donePayload) => {
          const finalAction = addAction({
            tool: 'claude_code',
            summary: donePayload.ok
              ? `Site "${donePayload.projeto}" pronto no Chrome`
              : `Falha no Claude Code (${donePayload.projeto})`,
            detail: donePayload.ok
              ? `${donePayload.url ?? ''} — ${donePayload.resumo ?? ''}`.trim()
              : donePayload.erro,
            status: donePayload.ok ? 'success' : 'error',
          });
          broadcastToWindows('cortana:actions-updated', finalAction.list);
          setLiveCurrentAction(
            {
              summary: donePayload.ok
                ? `Site "${donePayload.projeto}" aberto no Chrome`
                : `Erro no Claude Code: ${donePayload.erro ?? 'falha'}`,
              status: donePayload.ok ? 'success' : 'error',
            },
            5000,
          );

          if (mainWindow && !mainWindow.isDestroyed()) {
            if (!mainWindow.isVisible()) {
              mainWindow.showInactive();
            }
            mainWindow.webContents.send('cortana:claude-code-done', donePayload);
          }
        },
      });

      if (!startRes.ok) {
        const list = updateAction(created.item.id, {
          status: 'error',
          detail: String(startRes.erro ?? 'Não foi possível iniciar o Claude Code.'),
        });
        broadcastToWindows('cortana:actions-updated', list);
        setLiveCurrentAction(
          { summary: String(startRes.erro ?? 'Erro ao iniciar Claude Code'), status: 'error' },
          4000,
        );
      } else {
        const list = updateAction(created.item.id, {
          status: 'success',
          detail: `Executando em segundo plano na pasta ${String(startRes.pasta ?? '')}`,
        });
        broadcastToWindows('cortana:actions-updated', list);
      }

      return startRes;
    },
  );

  ipcMain.handle('cortana:claude-code-status', () => getClaudeCodeStatus());

  // Pool de chaves Gemini
  ipcMain.handle('cortana:list-api-keys', () => listMaskedKeys());

  ipcMain.handle(
    'cortana:add-api-key',
    (_event, payload: { key: string; label?: string }) => {
      const res = addUserApiKey(String(payload?.key ?? ''), payload?.label);
      broadcastToWindows('cortana:api-keys-updated', res.list);
      return res;
    },
  );

  ipcMain.handle('cortana:remove-api-key', (_event, id: string) => {
    const list = removeUserApiKey(String(id ?? ''));
    broadcastToWindows('cortana:api-keys-updated', list);
    return list;
  });

  ipcMain.handle('cortana:reset-key-cooldowns', () => {
    resetAllKeyCooldowns();
    const list = listMaskedKeys();
    broadcastToWindows('cortana:api-keys-updated', list);
    return list;
  });

  ipcMain.handle('cortana:set-preferred-api-key', (_event, id: string) => {
    const list = setPreferredApiKey(String(id ?? ''));
    broadcastToWindows('cortana:api-keys-updated', list);
    return list;
  });

  ipcMain.handle(
    'cortana:set-key-daily-limit',
    (_event, payload: { keyId: string; limit: number | null }) => {
      return setKeyDailyLimit(String(payload?.keyId ?? ''), payload?.limit ?? null);
    },
  );

  ipcMain.handle('cortana:reset-key-usage', (_event, keyId?: string) => {
    return resetKeyUsageStats(typeof keyId === 'string' && keyId.trim() ? keyId.trim() : undefined);
  });

  onKeyPoolChanged((list) => {
    broadcastToWindows('cortana:api-keys-updated', list);
  });

  ipcMain.handle(
    'cortana:report-key-quota',
    (_event, payload: { keyId: string; reason: string; kind?: CooldownKind }) => {
      const kind: CooldownKind = payload?.kind === 'auth' ? 'auth' : 'quota';
      markKeyCooldown(
        String(payload?.keyId ?? ''),
        String(payload?.reason ?? (kind === 'auth' ? 'Chave recusada' : 'Cota excedida')),
        kind,
      );
      broadcastToWindows('cortana:api-keys-updated', listMaskedKeys());
    },
  );

  // Chrome, Computer Use & Sistema
  ipcMain.handle('cortana:open-chrome', async (_event, url?: string) => {
    return runTrackedTool('chrome_cortana', 'Abrindo Chrome da Cortana', () =>
      openCortanaChrome(url),
    );
  });

  ipcMain.handle('cortana:chrome-abrir', async (_event, url: string) => {
    return runTrackedTool('chrome_abrir', `Abrindo ${url} no Chrome`, () => chromeAbrir(url));
  });

  ipcMain.handle('cortana:chrome-ler', async () => {
    return runTrackedTool('chrome_ler', 'Lendo página atual no Chrome', () => chromeLer());
  });

  ipcMain.handle('cortana:chrome-clicar', async (_event, numero: number) => {
    return runTrackedTool('chrome_clicar', `Clicando no item #${numero} no Chrome`, () =>
      chromeClicar(numero),
    );
  });

  ipcMain.handle(
    'cortana:chrome-escrever',
    async (_event, payload: { numero: number; texto: string; enviar?: boolean }) => {
      return runTrackedTool(
        'chrome_escrever',
        `Preenchendo campo #${payload.numero} no Chrome`,
        () => chromeEscrever(payload.numero, payload.texto, Boolean(payload.enviar)),
      );
    },
  );

  ipcMain.handle('cortana:chrome-tecla', async (_event, tecla: string) => {
    return runTrackedTool('chrome_tecla', `Pressionando tecla ${tecla} no Chrome`, () =>
      chromeTecla(tecla),
    );
  });

  ipcMain.handle(
    'cortana:chrome-rolar',
    async (_event, payload: { direcao?: 'baixo' | 'cima'; quantidade?: number }) => {
      const dir = payload?.direcao === 'cima' ? 'cima' : 'baixo';
      return runTrackedTool('chrome_rolar', `Rolando página para ${dir}`, () =>
        chromeRolar(dir, payload?.quantidade),
      );
    },
  );

  ipcMain.handle('cortana:chrome-voltar', async () => {
    return runTrackedTool('chrome_voltar', 'Voltando página no Chrome', () => chromeVoltar());
  });

  ipcMain.handle('cortana:abrir-programa', async (_event, programa: string) => {
    return runTrackedTool('abrir_programa', `Buscando "${programa}"...`, (updateStep) =>
      abrirPrograma(programa, updateStep),
    );
  });

  ipcMain.handle(
    'cortana:operar-programa',
    async (_event, payload: { programa?: string; tarefa: string }) => {
      const targetLabel = payload.programa ? ` em ${payload.programa}` : ' na tela';
      return runTrackedTool(
        'operar_programa',
        `Operando${targetLabel}: ${payload.tarefa.slice(0, 48)}`,
        (updateStep) => operarPrograma(payload.programa, payload.tarefa, updateStep),
      );
    },
  );

  ipcMain.handle('cortana:analisar-tela', async (_event, pergunta?: string) => {
    return runTrackedTool('ver_tela', 'Analisando a tela atual', () =>
      analisarTela(typeof pergunta === 'string' ? pergunta : undefined, mainWindow),
    );
  });

  ipcMain.handle(
    'cortana:controlar-janela',
    async (_event, payload: { janela: string; acao: WindowControlAction }) => {
      const janela = String(payload?.janela ?? '').trim();
      const acao: WindowControlAction =
        payload?.acao === 'minimizar' ||
        payload?.acao === 'maximizar' ||
        payload?.acao === 'restaurar' ||
        payload?.acao === 'focar'
          ? payload.acao
          : 'focar';
      return runTrackedTool('controlar_janela', `${acao} janela ${janela}`, () =>
        controlWindowByName(janela, acao),
      );
    },
  );

  ipcMain.handle('cortana:abrir-pasta', async (_event, pasta: string) => {
    return runTrackedTool('abrir_pasta', `Buscando pasta "${pasta}"...`, (updateStep) =>
      abrirPasta(pasta, updateStep),
    );
  });

  ipcMain.handle(
    'cortana:abrir-navegador-padrao',
    async (_event, payload: string | { url: string; navegador?: string }) => {
      const rawUrl = typeof payload === 'string' ? payload : String(payload?.url ?? '');
      const navegador = typeof payload === 'object' && payload ? payload.navegador : undefined;
      const label = navegador ? `Abrindo ${rawUrl} no ${navegador}` : `Abrindo ${rawUrl} no navegador padrão`;
      return runTrackedTool('abrir_no_navegador_padrao', label, () =>
        abrirNoNavegadorPadrao(rawUrl, navegador),
      );
    },
  );

  ipcMain.handle('cortana:abrir-solucao', async (_event, alvo: string) => {
    return runTrackedTool('abrir_solucao', `Abrindo solução ${alvo}`, () => abrirSolucao(alvo));
  });

  ipcMain.handle('cortana:controlar-midia', async (_event, acao: MediaControlAction) => {
    const safeAction: MediaControlAction =
      acao === 'proxima' || acao === 'anterior' || acao === 'parar' ? acao : 'play_pause';
    return runTrackedTool('controlar_midia', `Mídia: ${safeAction}`, () =>
      controlarMidia(safeAction),
    );
  });

  ipcMain.handle(
    'cortana:ajustar-volume',
    async (_event, payload: { acao: VolumeControlAction; passos?: number }) => {
      const safeAction: VolumeControlAction =
        payload?.acao === 'aumentar' || payload?.acao === 'diminuir' ? payload.acao : 'mutar';
      return runTrackedTool('ajustar_volume', `Volume: ${safeAction}`, () =>
        ajustarVolume(safeAction, payload?.passos),
      );
    },
  );

  ipcMain.handle('cortana:ler-clipboard', async () => {
    return runTrackedTool('ler_clipboard', 'Lendo área de transferência', async () =>
      lerClipboard(),
    );
  });

  ipcMain.handle('cortana:copiar-clipboard', async (_event, texto: string) => {
    return runTrackedTool('copiar_clipboard', 'Copiando para área de transferência', async () =>
      copiarParaClipboard(texto),
    );
  });

  ipcMain.handle('cortana:minimizar-tudo', async () => {
    return runTrackedTool('minimizar_tudo', 'Mostrando área de trabalho', () => minimizarTudo());
  });

  ipcMain.handle('cortana:ler-texto-selecionado', async () => {
    return runTrackedTool('ler_texto_selecionado', 'Lendo texto selecionado', () =>
      lerTextoSelecionado(),
    );
  });

  ipcMain.handle(
    'cortana:tirar-print',
    async (_event, payload: { salvarDesktop?: boolean; copiarClipboard?: boolean }) => {
      return runTrackedTool('tirar_print', 'Capturando print da tela', () =>
        tirarPrint(
          payload?.salvarDesktop !== false,
          payload?.copiarClipboard !== false,
          mainWindow,
        ),
      );
    },
  );

  ipcMain.handle(
    'cortana:extrair-texto-tela',
    async (_event, payload: { alvo?: string; copiarClipboard?: boolean }) => {
      return runTrackedTool('extrair_texto_tela', 'Extraindo texto da tela', () =>
        extrairTextoTela(payload?.alvo, payload?.copiarClipboard !== false, mainWindow),
      );
    },
  );

  ipcMain.handle('cortana:list-work-modes', () => getWorkModes());

  ipcMain.handle(
    'cortana:save-work-mode',
    (_event, mode: Omit<WorkModeItem, 'id'> & { id?: string }) => {
      const list = saveWorkMode(mode);
      refreshSystemTray();
      broadcastToWindows('cortana:work-modes-updated', list);
      return list;
    },
  );

  ipcMain.handle('cortana:delete-work-mode', (_event, id: string) => {
    const list = deleteWorkMode(String(id ?? ''));
    refreshSystemTray();
    broadcastToWindows('cortana:work-modes-updated', list);
    return list;
  });

  ipcMain.handle('cortana:activate-work-mode', async (_event, nameOrId: string) => {
    const target = String(nameOrId ?? '').trim();
    return runTrackedTool('ativar_modo', `Ativando modo ${target}`, () =>
      executeWorkMode(target),
    );
  });

  ipcMain.handle(
    'cortana:preview-voice',
    async (
      _event,
      payload: { voiceName: string; assistantName?: string; userName?: string },
    ) => {
      const voiceName = String(payload?.voiceName || 'Aoede').trim();
      const aiName = String(payload?.assistantName || 'Cortana').trim() || 'Cortana';
      const userName = String(payload?.userName || '').trim();
      const sampleText = userName
        ? `Olá, ${userName}! Eu sou ${aiName}, e esta é uma prévia da minha voz.`
        : `Olá! Eu sou ${aiName}, e esta é uma prévia da minha voz.`;

      const apiKey = resolveGeminiApiKey();
      if (!apiKey) {
        return { ok: false, fallbackText: sampleText, erro: 'Sem chave Gemini configurada.' };
      }

      try {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash-preview-tts',
          contents: [{ role: 'user', parts: [{ text: sampleText }] }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
          },
        });
        const parts = response.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'audio/L16;rate=24000';
            const rateMatch = /rate=(\d+)/i.exec(mime);
            const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
            return {
              ok: true,
              audioBase64: part.inlineData.data,
              mimeType: mime,
              sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24000,
              fallbackText: sampleText,
            };
          }
        }
        return { ok: false, fallbackText: sampleText, erro: 'Sem áudio retornado pelo modelo.' };
      } catch (err) {
        return {
          ok: false,
          fallbackText: sampleText,
          erro: err instanceof Error ? err.message : String(err),
        };
      }
    },
  );

  ipcMain.handle('cortana:pesquisar-web', async (_event, consulta: string) => {
    const cleaned = String(consulta ?? '');
    return runTrackedTool('pesquisar_web', `Pesquisando na web: ${cleaned.slice(0, 48)}`, () =>
      pesquisarWeb(cleaned),
    );
  });

  ipcMain.handle(
    'cortana:run-text-agent',
    async (
      _event,
      payload: {
        prompt: string;
        history: Array<{ role: 'user' | 'assistant'; text: string }>;
      },
    ) => {
      const prompt = String(payload?.prompt ?? '').trim();
      const history = Array.isArray(payload?.history) ? payload.history : [];
      return runTrackedTool(
        'modo_texto_ia',
        `Pensando: ${prompt.slice(0, 48)}`,
        (updateStep) =>
          runTextAgent({
            prompt,
            history,
            onStep: updateStep,
            anchorWindow: mainWindow,
            activateWorkMode: executeWorkMode,
            startClaudeCode: (nomeProjeto, pedido) =>
              startClaudeCodeTask(nomeProjeto, pedido, {
                onStep: (stepLabel, detail) => {
                  const list = addAction({
                    tool: 'claude_code',
                    summary: stepLabel,
                    detail,
                    status: 'running',
                  }).list;
                  broadcastToWindows('cortana:actions-updated', list);
                  setLiveCurrentAction({ summary: stepLabel, status: 'running' });
                },
                onComplete: (donePayload) => {
                  const list = addAction({
                    tool: 'claude_code',
                    summary: donePayload.ok
                      ? `Claude Code concluiu "${donePayload.projeto}"`
                      : `Claude Code falhou em "${donePayload.projeto}"`,
                    detail: donePayload.resumo ?? donePayload.erro,
                    status: donePayload.ok ? 'success' : 'error',
                  }).list;
                  broadcastToWindows('cortana:actions-updated', list);
                  setLiveCurrentAction(
                    {
                      summary: donePayload.ok
                        ? `Site "${donePayload.projeto}" pronto!`
                        : `Erro no Claude Code`,
                      status: donePayload.ok ? 'success' : 'error',
                    },
                    4500,
                  );
                  if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('cortana:claude-code-done', donePayload);
                  }
                },
                onCancelled: (_jobId, projeto) => {
                  setLiveCurrentAction(
                    { summary: `Claude Code cancelado (${projeto})`, status: 'cancelled' },
                    3500,
                  );
                },
              }),
          }) as unknown as Promise<Record<string, unknown>>,
      );
    },
  );

  ipcMain.handle('cortana:check-for-updates', async (_event, updateSource?: string) => {
    const res = await checkForAppUpdate(updateSource);
    pendingAvailableUpdate = res.available ? res : null;
    refreshSystemTray();
    if (res.available) {
      broadcastToWindows('cortana:update-available', res);
    }
    return res;
  });

  ipcMain.handle(
    'cortana:install-update',
    (_event, payload: { installerPath: string; silent?: boolean }) => {
      return applyAppUpdate(
        String(payload?.installerPath ?? ''),
        payload?.silent !== false,
      );
    },
  );

  // Integrações Google (OAuth 2.0 + Gmail, Agenda, Meet)
  ipcMain.handle('cortana:google-status', () => getGoogleIntegrationStatus());

  ipcMain.handle(
    'cortana:google-save-credentials',
    (_event, payload: { clientId: string; clientSecret?: string }) => {
      const res = saveGoogleOAuthCredentials(
        String(payload?.clientId ?? ''),
        payload?.clientSecret,
      );
      broadcastToWindows('cortana:google-integration-updated', res.status);
      return res;
    },
  );

  ipcMain.handle('cortana:google-connect', async () => {
    const res = await connectGoogleAccount();
    broadcastToWindows('cortana:google-integration-updated', res.status);
    return res;
  });

  ipcMain.handle('cortana:google-connect-browser', async () => {
    const res = await connectGoogleViaBrowser();
    broadcastToWindows('cortana:google-integration-updated', res.status);
    if (res.ok && panelWindow && !panelWindow.isDestroyed()) {
      panelWindow.focus();
    }
    return res;
  });

  ipcMain.handle('cortana:google-cancel-connect', () => {
    cancelGoogleConnect();
  });

  ipcMain.handle('cortana:google-disconnect', async () => {
    const res = await disconnectGoogleAccount();
    broadcastToWindows('cortana:google-integration-updated', res.status);
    return res;
  });

  ipcMain.handle(
    'cortana:google-toggle-app',
    (_event, payload: { appKey: GoogleAppKey; enabled: boolean }) => {
      const appKey: GoogleAppKey =
        payload?.appKey === 'gmail' || payload?.appKey === 'calendar' || payload?.appKey === 'meet'
          ? payload.appKey
          : 'gmail';
      const res = setGoogleAppToggle(appKey, Boolean(payload?.enabled));
      broadcastToWindows('cortana:google-integration-updated', res.status);
      return res;
    },
  );

  ipcMain.handle(
    'cortana:gmail-listar-emails',
    async (_event, payload: { consulta?: string; limite?: number }) => {
      return runTrackedTool('gmail_listar_emails', 'Consultando e-mails no Gmail', () =>
        gmailListarEmails(payload?.consulta, payload?.limite),
      );
    },
  );

  ipcMain.handle(
    'cortana:gmail-enviar-email',
    async (_event, payload: { para: string; assunto: string; corpo: string }) => {
      return runTrackedTool(
        'gmail_enviar_email',
        `Preparando e-mail para ${payload?.para ?? ''}`,
        () =>
          gmailEnviarEmail(
            String(payload?.para ?? ''),
            String(payload?.assunto ?? ''),
            String(payload?.corpo ?? ''),
          ),
      );
    },
  );

  ipcMain.handle(
    'cortana:agenda-listar-eventos',
    async (_event, payload: { dias?: number; limite?: number }) => {
      return runTrackedTool('agenda_listar_eventos', 'Consultando Google Agenda', () =>
        agendaListarEventos(payload?.dias, payload?.limite),
      );
    },
  );

  ipcMain.handle(
    'cortana:agenda-criar-evento',
    async (
      _event,
      payload: {
        titulo: string;
        inicioIso: string;
        fimIso?: string;
        descricao?: string;
        criarMeet?: boolean;
      },
    ) => {
      return runTrackedTool(
        'agenda_criar_evento',
        `Agendando "${payload?.titulo ?? 'evento'}" no Google Agenda`,
        () =>
          agendaCriarEvento(
            String(payload?.titulo ?? ''),
            String(payload?.inicioIso ?? ''),
            payload?.fimIso,
            payload?.descricao,
            Boolean(payload?.criarMeet),
          ),
      );
    },
  );

  ipcMain.handle(
    'cortana:agenda-remover-evento',
    async (_event, payload: { tituloOuId: string; data?: string }) => {
      return runTrackedTool(
        'agenda_remover_evento',
        `Removendo "${payload?.tituloOuId ?? 'evento'}" do Google Agenda`,
        () => agendaRemoverEvento(String(payload?.tituloOuId ?? ''), payload?.data),
      );
    },
  );

  ipcMain.handle(
    'cortana:meet-criar-reuniao',
    async (
      _event,
      payload: { titulo?: string; inicioIso?: string; duracaoMinutos?: number },
    ) => {
      return runTrackedTool('meet_criar_reuniao', 'Criando reunião no Google Meet', () =>
        meetCriarReuniao(payload?.titulo, payload?.inicioIso, payload?.duracaoMinutos),
      );
    },
  );

  ipcMain.handle(
    'cortana:salvar-arquivo-desktop',
    async (_event, payload: { nomeArquivo: string; conteudo: string }) => {
      return runTrackedTool(
        'salvar_arquivo_desktop',
        `Salvando ${payload.nomeArquivo} na Área de Trabalho`,
        () => salvarArquivoDesktop(payload.nomeArquivo, payload.conteudo),
      );
    },
  );

  ipcMain.handle('cortana:report-user-speech', (_event, transcript: string) => {
    return evaluateUserVoiceTranscript(String(transcript ?? ''));
  });

  ipcMain.handle('cortana:execute-confirmed-action', async () => {
    return runTrackedTool('executar_acao_confirmada', 'Executando ação confirmada por voz', () =>
      executePendingConfirmation(),
    );
  });

  ipcMain.handle('cortana:cancel-pending-action', () => {
    const res = cancelPendingConfirmation();
    if (res.cancelado) {
      const { list } = addAction({
        tool: 'cancelar_acao_pendente',
        summary: `Ação cancelada: ${res.acao ?? 'ação sensível'}`,
        status: 'cancelled',
      });
      broadcastToWindows('cortana:actions-updated', list);
      setLiveCurrentAction({ summary: 'Ação cancelada', status: 'cancelled' }, 2500);
    }
    return res;
  });

  ipcMain.on('cortana:show-diagram', (_event, payload: DiagramPayload) => {
    const win = ensureDiagramWindow();
    if (diagramLoaded && !win.isDestroyed()) {
      win.webContents.send('cortana:diagram-data', payload);
      positionDiagramBesideOrb();
      win.showInactive();
      pendingDiagramPayload = null;
    } else {
      pendingDiagramPayload = payload;
    }
  });

  ipcMain.on('cortana:hide-diagram', () => {
    if (diagramWindow && !diagramWindow.isDestroyed()) {
      diagramWindow.hide();
    }
  });

  ipcMain.on(
    'cortana:set-vision-state',
    (_event, payload: boolean | { enabled: boolean; fullScreen?: boolean }) => {
      const enabled = typeof payload === 'boolean' ? payload : Boolean(payload?.enabled);
      const fullScreen = typeof payload === 'object' && payload ? Boolean(payload.fullScreen) : false;
      setOverlayWatching(enabled, mainWindow, fullScreen);
    },
  );

  ipcMain.on('cortana:open-panel', (_event, tab?: unknown) => {
    openPanelWindow(false, typeof tab === 'string' ? tab : undefined);
  });

  ipcMain.on('cortana:set-ignore-mouse-events', (event, ignore: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    if (ignore) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else {
      win.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('cortana:drag-start', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds();
    dragOrigin = { x: bounds.x, y: bounds.y };
  });

  ipcMain.on('cortana:drag-move', (event, payload: { dx: number; dy: number }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || !dragOrigin) return;
    const nextX = Math.round(dragOrigin.x + payload.dx);
    const nextY = Math.round(dragOrigin.y + payload.dy);
    win.setPosition(nextX, nextY, false);
    if (diagramWindow && !diagramWindow.isDestroyed() && diagramWindow.isVisible()) {
      positionDiagramBesideOrb();
    }
  });

  ipcMain.on('cortana:drag-end', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    dragOrigin = null;
    if (!win || win.isDestroyed()) return;
    hasCustomSessionPosition = true;
    refreshOverlayDisplay(mainWindow);
  });

  ipcMain.on('cortana:quit', () => {
    app.quit();
  });

  ipcMain.on('cortana:renderer-ready', (event) => {
    const isMainSender =
      mainWindow && !mainWindow.isDestroyed() && event.sender.id === mainWindow.webContents.id;
    if (!isMainSender) {
      return;
    }

    rendererLoaded = true;
    console.log(`[cortana] ready pid=${process.pid}`);
    while (pendingRoutineQueue.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      const next = pendingRoutineQueue.shift();
      if (next) {
        mainWindow.webContents.send('cortana:run-routine', next);
      }
    }

    if (!isAutomatedTest && mainWindow && !mainWindow.isDestroyed()) {
      const currentSettings = getSettings();
      if (!currentSettings.onboardingCompleted) {
        if (!isAutostartLaunch) {
          openOnboardingWindow();
        }
      } else if (!isAutostartLaunch && !startupGreetingDispatched) {
        startupGreetingDispatched = true;
        mainWindow.webContents.send('cortana:activate-with-greeting', getBrasiliaClock());
      }
    }
  });
}

async function runRoutineAndPanelVerification(): Promise<void> {
  const report: Record<string, unknown> = {};
  const panel = openPanelWindow(true);

  await new Promise<void>((resolve) => {
    if (!panel.webContents.isLoading()) {
      resolve();
      return;
    }
    panel.webContents.once('did-finish-load', () => resolve());
  });
  await new Promise((r) => setTimeout(r, 700));

  // Verifica Skills e Nota no DOM real do Painel
  const panelCheck = await panel.webContents.executeJavaScript(`
    (async () => {
      const clickTab = (prefix) => {
        const btn = Array.from(document.querySelectorAll('nav button')).find((b) =>
          (b.textContent || '').trim().startsWith(prefix)
        );
        if (btn) btn.click();
        return Boolean(btn);
      };

      const hasSkillsTab = clickTab('Skills');
      await new Promise((r) => setTimeout(r, 250));
      const skillsText = document.body.innerText || '';

      const hasNotasTab = clickTab('Notas');
      await new Promise((r) => setTimeout(r, 250));
      const notasText = document.body.innerText || '';

      const hasAjustesTab = clickTab('Ajustes');
      await new Promise((r) => setTimeout(r, 200));
      const ajustesText = document.body.innerText || '';

      clickTab('Rotinas');
      await new Promise((r) => setTimeout(r, 200));

      return {
        hasSkillsTab,
        bomDiaVisivel: skillsText.includes('Bom dia'),
        criarSiteVisivel: skillsText.includes('Criar site'),
        responderComentarioVisivel: skillsText.includes('Responder comentário'),
        hasNotasTab,
        agendaVisivel: notasText.includes('Agenda de hoje') && notasText.includes('09:30: gravar vídeo'),
        semTravessao: !notasText.includes('—') && !notasText.includes('–'),
        hasAjustesTab,
        ajustesVisivel: ajustesText.includes('Voz da Cortana') && ajustesText.includes('Tamanho da esfera'),
      };
    })();
  `);
  report.painel = panelCheck;

  // Cria rotina agendada para daqui a 1 minuto (proximo minuto do horario oficial de Brasilia)
  const target = new Date(Date.now() + 60_000);
  const targetTime = formatLocalTime(target);
  const targetDate = formatLocalDate(target);

  const created = createRoutine({
    title: 'Bom dia (teste 1 min)',
    prompt: 'Me fala a previsão do tempo de São Paulo e meus compromissos de hoje',
    time: targetTime,
    scheduleType: 'once',
    onceDate: targetDate,
    skillName: 'bom-dia',
    noteName: 'agenda',
  });
  broadcastToWindows('cortana:routines-updated', created.list);

  const testRoutineId = created.routine?.id;
  if (!testRoutineId) {
    report.rotina = { ok: false, erro: created.erro };
    console.log(`[cortana-routine-verify] ${JSON.stringify(report)}`);
    app.quit();
    return;
  }

  const firedPayload = await new Promise<{ fired: boolean; waitedMs: number }>((resolve) => {
    const startedAt = Date.now();
    const timeout = setTimeout(() => {
      routineAckListeners.delete(onAck);
      resolve({ fired: false, waitedMs: Date.now() - startedAt });
    }, 75_000);

    const onAck = (id: string) => {
      if (id === testRoutineId) {
        clearTimeout(timeout);
        routineAckListeners.delete(onAck);
        resolve({ fired: true, waitedMs: Date.now() - startedAt });
      }
    };

    routineAckListeners.add(onAck);
  });

  const payload = buildRoutineExecutionPayload(created.routine!, 'scheduled');
  report.rotina = {
    agendadaPara: `${targetDate} ${targetTime}`,
    disparouSozinha: firedPayload.fired,
    esperaMs: firedPayload.waitedMs,
    skillCarregada: Boolean(payload.skillContent?.includes('Bom dia')),
    notaCarregada: Boolean(payload.noteContent?.includes('09:30: gravar vídeo')),
  };

  // Limpa a rotina de teste para nao poluir o usuario
  const cleaned = deleteRoutine(testRoutineId);
  broadcastToWindows('cortana:routines-updated', cleaned.list);

  console.log(`[cortana-routine-verify] ${JSON.stringify(report)}`);
  app.quit();
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.alriontech.cortana');
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const isAutomatedTest =
  process.env.CORTANA_SELF_TEST === '1' || process.env.CORTANA_VERIFY_ROUTINES === '1';

const hasSingleInstanceLock = isAutomatedTest ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  if (!isAutomatedTest) {
    app.on('second-instance', () => {
      if (!getSettings().onboardingCompleted) {
        openOnboardingWindow();
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (!mainWindow.isVisible()) {
          mainWindow.showInactive();
        }
        mainWindow.focus();
        mainWindow.webContents.send('cortana:activate-with-greeting', getBrasiliaClock());
      }
    });
  }

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    ensureDefaultSkillsAndNotes();
    ensureProjectsDir();
    listMaskedKeys();
    if (process.platform === 'win32') {
      try {
        const loginState = app.getLoginItemSettings();
        if (loginState.openAtLogin && !getSettings().startWithWindows) {
          updateSettings({ startWithWindows: true });
        }
      } catch {
        // Ignora
      }
    }
    setTimeout(() => {
      warmSystemCaches();
      warmWinInputWorker();
    }, 1200);

    if (process.env.CORTANA_SELF_TEST === '1') {
      await runCortanaSelfTest();
      app.quit();
      return;
    }

    registerAppProtocol();
    setupMediaPermissions();
    registerIpcHandlers();
    mainWindow = createWindow();
    createSystemTray();
    registerShortcuts();

    screen.on('display-metrics-changed', () => syncWindowPositionForDisplayChange());
    screen.on('display-added', () => syncWindowPositionForDisplayChange());
    screen.on('display-removed', () => syncWindowPositionForDisplayChange());

    stopScheduler = startRoutineScheduler((routine, updatedList) => {
      broadcastToWindows('cortana:routines-updated', updatedList);
      dispatchRoutineExecution(routine, 'scheduled');
    });

    if (process.env.CORTANA_VERIFY_ROUTINES === '1') {
      void runRoutineAndPanelVerification();
    } else if (!isAutomatedTest && app.isPackaged) {
      setTimeout(() => {
        void checkForAppUpdate().then((res) => {
          if (res.available) {
            pendingAvailableUpdate = res;
            refreshSystemTray();
            broadcastToWindows('cortana:update-available', res);
          }
        });
      }, 6000);
    }
  });
}

app.on('before-quit', () => {
  appIsQuitting = true;
});

app.on('will-quit', () => {
  cancelGoogleConnect();
  void closeCortanaChrome();
  disposeWinInputWorker();
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }
  disposeOverlayService();
  stopActiveClaudeCode();
  closeAllProjectServers();
  if (stopScheduler) {
    stopScheduler();
    stopScheduler = null;
  }
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  app.quit();
});
