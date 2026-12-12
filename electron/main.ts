import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  protocol,
  screen,
  session,
} from 'electron';
import {
  chromeAbrir,
  chromeClicar,
  chromeEscrever,
  chromeLer,
  chromeRolar,
  chromeTecla,
  chromeVoltar,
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
  removeUserApiKey,
  resetAllKeyCooldowns,
} from './keyPoolService';
import { operarPrograma } from './computerUseService';
import { closeAllProjectServers } from './projectServer';
import {
  buildRoutineExecutionPayload,
  createRoutine,
  deleteRoutine,
  getRoutineById,
  listRoutines,
  markRoutineManualRun,
  startRoutineScheduler,
  toggleRoutine,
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
} from './skillsNotesService';
import {
  addAction,
  addMemory,
  appendHistory,
  clearActions,
  clearHistory,
  deleteMemory,
  getActions,
  getHistory,
  getMemories,
  getSettings,
  updateAction,
  updateSettings,
  type ActionStatus,
  type CortanaSettings,
  type SourceCitation,
} from './storageService';
import {
  abrirNoNavegadorPadrao,
  abrirPasta,
  abrirPrograma,
  abrirSolucao,
  salvarArquivoDesktop,
} from './systemService';
import { createEphemeralToken } from './tokenService';

const WINDOW_WIDTH = 340;
const WINDOW_HEIGHT = 490;
const DIAGRAM_WIDTH = 410;
const DIAGRAM_HEIGHT = 330;
const DEFAULT_MARGIN_X = 24;
const DEFAULT_MARGIN_Y = 20;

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
let diagramLoaded = false;
let pendingDiagramPayload: DiagramPayload | null = null;
let dragOrigin: WindowPosition | null = null;
let clearCurrentActionTimer: NodeJS.Timeout | null = null;
let stopScheduler: (() => void) | null = null;
let rendererLoaded = false;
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

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function isPositionVisible(pos: WindowPosition): boolean {
  const displays = screen.getAllDisplays();
  const minVisible = 64;
  return displays.some((display) => {
    const wa = display.workArea;
    const overlapX = Math.min(pos.x + WINDOW_WIDTH, wa.x + wa.width) - Math.max(pos.x, wa.x);
    const overlapY = Math.min(pos.y + WINDOW_HEIGHT, wa.y + wa.height) - Math.max(pos.y, wa.y);
    return overlapX >= minVisible && overlapY >= minVisible;
  });
}

function getDefaultPosition(): WindowPosition {
  const { workArea } = screen.getPrimaryDisplay();
  return {
    x: workArea.x + workArea.width - WINDOW_WIDTH - DEFAULT_MARGIN_X,
    y: workArea.y + workArea.height - WINDOW_HEIGHT - DEFAULT_MARGIN_Y,
  };
}

function loadWindowPosition(): WindowPosition {
  try {
    const statePath = getWindowStatePath();
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as Partial<WindowPosition>;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        const candidate = { x: Math.round(parsed.x), y: Math.round(parsed.y) };
        if (isPositionVisible(candidate)) {
          return candidate;
        }
      }
    }
  } catch (err) {
    console.error('[cortana] Erro ao ler posição salva:', err);
  }
  return getDefaultPosition();
}

function saveWindowPosition(pos: WindowPosition): void {
  try {
    const statePath = getWindowStatePath();
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(pos, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar posição da janela:', err);
  }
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

function getAppIconPath(): string | undefined {
  const candidates = [
    path.resolve(__dirname, '..', 'build', 'icon.ico'),
    path.join(process.resourcesPath ?? '', 'icon.ico'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function registerAppProtocol(): void {
  const distDir = path.resolve(__dirname, '..', 'dist');

  protocol.handle('app', (request) => {
    const requestUrl = new URL(request.url);
    let relativePath = decodeURIComponent(requestUrl.pathname);
    if (relativePath === '/' || relativePath === '') {
      relativePath = '/index.html';
    }

    const normalized = path.normalize(relativePath).replace(/^(\.\.[/\\])+/, '');
    const targetPath = path.resolve(distDir, `.${path.sep}${normalized}`);

    if (!targetPath.startsWith(distDir)) {
      return new Response('Forbidden', { status: 403 });
    }

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = PROTOCOL_MIME_TYPES[ext] ?? 'application/octet-stream';
    const data = fs.readFileSync(targetPath);
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': contentType },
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

  const updateStep = (stepText: string) => {
    const list = updateAction(created.item.id, { detail: stepText });
    broadcastToWindows('cortana:actions-updated', list);
    setLiveCurrentAction({ summary: stepText, status: 'running' });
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
  }
}

function createWindow(): BrowserWindow {
  const initialPos = loadWindowPosition();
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
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });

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

  let y = orbBounds.y + Math.round((WINDOW_HEIGHT - DIAGRAM_HEIGHT) / 2) - 20;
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

  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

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

export function openPanelWindow(showInactive = false): BrowserWindow {
  if (panelWindow && !panelWindow.isDestroyed()) {
    if (panelWindow.isMinimized()) {
      panelWindow.restore();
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
    title: 'Cortana — Painel',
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

  win.on('closed', () => {
    panelWindow = null;
  });

  panelWindow = win;
  void win.loadURL('app://cortana/index.html#panel');
  return win;
}

function registerShortcuts(): void {
  const registeredToggle = globalShortcut.register('Control+Alt+J', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
    }
    mainWindow.webContents.send('cortana:toggle-conversation');
  });

  if (!registeredToggle) {
    console.warn('[cortana] Não foi possível registrar o atalho global Ctrl+Alt+J.');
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
  ipcMain.handle('cortana:create-token', async () => createEphemeralToken());

  ipcMain.handle('cortana:capture-screen', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1280, height: 720 },
      });

      if (!sources || sources.length === 0) {
        return { ok: false as const };
      }

      let chosen = sources[0];
      if (mainWindow && !mainWindow.isDestroyed()) {
        const bounds = mainWindow.getBounds();
        const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
        const matched = sources.find((s) => s.display_id === String(display.id));
        if (matched) {
          chosen = matched;
        }
      }

      const jpegBuffer = chosen.thumbnail.toJPEG(72);
      if (!jpegBuffer || jpegBuffer.length === 0) {
        return { ok: false as const };
      }

      return {
        ok: true as const,
        data: jpegBuffer.toString('base64'),
        mimeType: 'image/jpeg' as const,
      };
    } catch (err) {
      console.error('[cortana] Erro ao capturar tela:', err);
      return { ok: false as const };
    }
  });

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
    broadcastToWindows('cortana:settings-updated', updated);
    return updated;
  });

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

  ipcMain.handle(
    'cortana:report-key-quota',
    (_event, payload: { keyId: string; reason: string }) => {
      markKeyCooldown(String(payload?.keyId ?? ''), String(payload?.reason ?? 'Cota excedida'));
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
    return runTrackedTool('abrir_programa', `Abrindo ${programa}`, () => abrirPrograma(programa));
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

  ipcMain.handle('cortana:abrir-pasta', async (_event, pasta: string) => {
    return runTrackedTool('abrir_pasta', `Abrindo pasta ${pasta}`, () => abrirPasta(pasta));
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

  ipcMain.on('cortana:open-panel', () => {
    openPanelWindow(false);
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
    win.setBounds({
      x: nextX,
      y: nextY,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
    });
    if (diagramWindow && !diagramWindow.isDestroyed() && diagramWindow.isVisible()) {
      positionDiagramBesideOrb();
    }
  });

  ipcMain.on('cortana:drag-end', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    dragOrigin = null;
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds();
    saveWindowPosition({ x: bounds.x, y: bounds.y });
  });

  ipcMain.on('cortana:quit', () => {
    app.quit();
  });

  ipcMain.on('cortana:renderer-ready', () => {
    rendererLoaded = true;
    console.log(`[cortana] ready pid=${process.pid}`);
    while (pendingRoutineQueue.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      const next = pendingRoutineQueue.shift();
      if (next) {
        mainWindow.webContents.send('cortana:run-routine', next);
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

  // Cria rotina agendada para daqui a 1 minuto (proximo minuto do relogio local)
  const target = new Date(Date.now() + 60_000);
  const targetTime = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
  const targetDate = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;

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

const isAutomatedTest =
  process.env.CORTANA_SELF_TEST === '1' || process.env.CORTANA_VERIFY_ROUTINES === '1';

const hasSingleInstanceLock = isAutomatedTest ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  if (!isAutomatedTest) {
    app.on('second-instance', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (!mainWindow.isVisible()) {
          mainWindow.showInactive();
        }
        mainWindow.focus();
      }
    });
  }

  app.whenReady().then(async () => {
    ensureDefaultSkillsAndNotes();
    ensureProjectsDir();

    if (process.env.CORTANA_SELF_TEST === '1') {
      await runCortanaSelfTest();
      app.quit();
      return;
    }

    registerAppProtocol();
    setupMediaPermissions();
    registerIpcHandlers();
    mainWindow = createWindow();
    registerShortcuts();

    stopScheduler = startRoutineScheduler((routine, updatedList) => {
      broadcastToWindows('cortana:routines-updated', updatedList);
      dispatchRoutineExecution(routine, 'scheduled');
    });

    if (process.env.CORTANA_VERIFY_ROUTINES === '1') {
      void runRoutineAndPanelVerification();
    }
  });
}

app.on('will-quit', () => {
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
