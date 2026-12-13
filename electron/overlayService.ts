import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, screen, type Display } from 'electron';
import { getSettings } from './storageService';
import { stripWindowCaptionAndFrame } from './winInput';

export type OverlayMode = 'none' | 'watching' | 'acting';

export interface OverlayTargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
  appName: string;
  windowTitle: string;
}

export interface OverlayStatePayload {
  mode: OverlayMode;
  watching: boolean;
  acting: boolean;
  fullScreenHighlight: boolean;
  assistantName?: string;
  monitorLabel: string;
  monitorResolution: string;
  actionSummary?: string;
  targetApp?: OverlayTargetRect | null;
}

interface RawForegroundWindowInfo {
  visible?: boolean;
  pid?: number;
  process?: string;
  className?: string;
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

const IGNORED_WINDOW_CLASSES = new Set([
  'progman',
  'workerw',
  'shell_traywnd',
  'shell_secondarytraywnd',
  'notifyiconoverflowwindow',
  'multitaskingviewframe',
]);

const TRACKER_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class CortanaOverlayTrack {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [DllImport("user32.dll")]
  public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("dwmapi.dll")]
  public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
"@
try { [CortanaOverlayTrack]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output 'READY'
while ($null -ne ($line = [Console]::ReadLine())) {
  if ($line -eq 'EXIT') { break }
  $h = [CortanaOverlayTrack]::GetForegroundWindow()
  if ($h -eq [IntPtr]::Zero) { Write-Output '{"visible":false}'; continue }
  if ((-not [CortanaOverlayTrack]::IsWindowVisible($h)) -or [CortanaOverlayTrack]::IsIconic($h)) {
    Write-Output '{"visible":false}'
    continue
  }

  $rect = New-Object CortanaOverlayTrack+RECT
  $dwmHr = [CortanaOverlayTrack]::DwmGetWindowAttribute($h, 9, [ref]$rect, [System.Runtime.InteropServices.Marshal]::SizeOf($rect))
  if ($dwmHr -ne 0) {
    [CortanaOverlayTrack]::GetWindowRect($h, [ref]$rect) | Out-Null
  }

  $sb = New-Object System.Text.StringBuilder 256
  [CortanaOverlayTrack]::GetWindowText($h, $sb, 256) | Out-Null
  $sbClass = New-Object System.Text.StringBuilder 128
  [CortanaOverlayTrack]::GetClassName($h, $sbClass, 128) | Out-Null
  [uint32]$wpid = 0
  [CortanaOverlayTrack]::GetWindowThreadProcessId($h, [ref]$wpid) | Out-Null

  $pname = ''
  try {
    $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
    if ($proc) { $pname = $proc.ProcessName }
  } catch {}

  $obj = [PSCustomObject]@{
    visible = $true
    pid = $wpid
    process = $pname
    className = $sbClass.ToString()
    title = $sb.ToString()
    x = $rect.Left
    y = $rect.Top
    width = ($rect.Right - $rect.Left)
    height = ($rect.Bottom - $rect.Top)
  }
  Write-Output ($obj | ConvertTo-Json -Compress)
}
`;

let overlayWindow: BrowserWindow | null = null;
let overlayLoaded = false;
let pendingPayload: OverlayStatePayload | null = null;

let isWatching = false;
let isActing = false;
let watchingFullScreen = false;
let actingFullScreen = false;
let actingSummary = '';
let actingUsePrimaryDisplay = false;
let lastAnchorWindow: BrowserWindow | null = null;

let currentDisplay: Display | null = null;
let currentTargetApp: OverlayTargetRect | null = null;

let trackerProc: ChildProcessWithoutNullStreams | null = null;
let trackerReady = false;
let trackerStdoutBuf = '';
let pollTimer: NodeJS.Timeout | null = null;
let pollInFlight = false;

function resolveTargetDisplay(
  usePrimary: boolean,
  anchorWindow?: BrowserWindow | null,
): Display {
  if (usePrimary) {
    return screen.getPrimaryDisplay();
  }
  const win = anchorWindow ?? lastAnchorWindow;
  if (win && !win.isDestroyed()) {
    const bounds = win.getBounds();
    return screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  }
  return screen.getPrimaryDisplay();
}

function getMonitorMetadata(display: Display): { label: string; resolution: string } {
  const all = screen.getAllDisplays();
  const idx = all.findIndex((d) => d.id === display.id);
  const num = idx >= 0 ? idx + 1 : 1;
  const primaryId = screen.getPrimaryDisplay().id;
  const isPrimary = display.id === primaryId;
  const label = isPrimary ? `Monitor ${num} (Principal)` : `Monitor ${num}`;
  const scale = display.scaleFactor || 1;
  const physW = Math.round(display.size.width * scale);
  const physH = Math.round(display.size.height * scale);
  return {
    label,
    resolution: `${physW}×${physH}`,
  };
}

function getOverlayIconPath(): string | undefined {
  const candidates = [
    path.resolve(__dirname, '..', 'build', 'icon.ico'),
    path.join(process.resourcesPath ?? '', 'icon.ico'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function ensureOverlayWindow(): BrowserWindow {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return overlayWindow;
  }

  overlayLoaded = false;
  const display = currentDisplay ?? screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    autoHideMenuBar: true,
    icon: getOverlayIconPath(),
    focusable: false,
    resizable: false,
    movable: false,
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
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true);
  win.setContentProtection(true);
  void stripWindowCaptionAndFrame(win.getNativeWindowHandle()).catch(() => {});

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('app://cortana/')) {
      event.preventDefault();
    }
  });

  win.webContents.on('did-finish-load', () => {
    overlayLoaded = true;
    if (pendingPayload && !win.isDestroyed()) {
      win.webContents.send('cortana:overlay-state', pendingPayload);
      if (pendingPayload.mode !== 'none') {
        win.showInactive();
      }
      pendingPayload = null;
    }
  });

  win.on('closed', () => {
    overlayWindow = null;
    overlayLoaded = false;
  });

  overlayWindow = win;
  void win.loadURL('app://cortana/index.html#overlay');
  return win;
}

function buildPayload(): OverlayStatePayload {
  const mode: OverlayMode = isActing ? 'acting' : isWatching ? 'watching' : 'none';
  const display = currentDisplay ?? screen.getPrimaryDisplay();
  const meta = getMonitorMetadata(display);
  const fullScreenHighlight =
    (isActing && actingFullScreen) || (isWatching && watchingFullScreen);

  return {
    mode,
    watching: isWatching,
    acting: isActing,
    fullScreenHighlight,
    assistantName: getSettings().assistantName,
    monitorLabel: meta.label,
    monitorResolution: meta.resolution,
    actionSummary: isActing && actingSummary ? actingSummary : undefined,
    targetApp: mode === 'none' ? null : currentTargetApp,
  };
}

function syncOverlayWindow(): void {
  const mode: OverlayMode = isActing ? 'acting' : isWatching ? 'watching' : 'none';
  if (mode === 'none') {
    currentTargetApp = null;
    pendingPayload = null;
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      if (overlayLoaded) {
        overlayWindow.webContents.send('cortana:overlay-state', buildPayload());
      }
      overlayWindow.hide();
    }
    return;
  }

  const targetDisplay = resolveTargetDisplay(isActing && actingUsePrimaryDisplay);
  currentDisplay = targetDisplay;

  const win = ensureOverlayWindow();
  const curBounds = win.getBounds();
  if (
    curBounds.x !== targetDisplay.bounds.x ||
    curBounds.y !== targetDisplay.bounds.y ||
    curBounds.width !== targetDisplay.bounds.width ||
    curBounds.height !== targetDisplay.bounds.height
  ) {
    win.setBounds(targetDisplay.bounds);
  }
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setContentProtection(true);

  const payload = buildPayload();
  if (overlayLoaded && !win.isDestroyed()) {
    win.webContents.send('cortana:overlay-state', payload);
    if (!win.isVisible()) {
      win.showInactive();
    }
  } else {
    pendingPayload = payload;
  }
}

function handleForegroundSample(raw: RawForegroundWindowInfo): void {
  if (!isWatching && !isActing) return;
  if (
    !raw ||
    raw.visible === false ||
    typeof raw.width !== 'number' ||
    typeof raw.height !== 'number' ||
    raw.width < 40 ||
    raw.height < 40
  ) {
    if (currentTargetApp !== null) {
      currentTargetApp = null;
      syncOverlayWindow();
    }
    return;
  }

  const classLower = (raw.className ?? '').trim().toLowerCase();
  if (IGNORED_WINDOW_CLASSES.has(classLower)) {
    if (currentTargetApp !== null) {
      currentTargetApp = null;
      syncOverlayWindow();
    }
    return;
  }

  const procLower = (raw.process ?? '').trim().toLowerCase();
  if (
    raw.pid === process.pid ||
    procLower === 'cortana' ||
    procLower === 'electron' ||
    procLower === 'shellexperiencehost'
  ) {
    return;
  }

  const display = currentDisplay ?? screen.getPrimaryDisplay();
  let dipRect: Electron.Rectangle;
  try {
    dipRect = screen.screenToDipRect(null, {
      x: Math.round(raw.x ?? 0),
      y: Math.round(raw.y ?? 0),
      width: Math.round(raw.width),
      height: Math.round(raw.height),
    });
  } catch {
    dipRect = {
      x: Math.round(raw.x ?? 0),
      y: Math.round(raw.y ?? 0),
      width: Math.round(raw.width),
      height: Math.round(raw.height),
    };
  }

  // Verifica se a janela intercepta o monitor exibido pelo overlay
  const db = display.bounds;
  const overlapLeft = Math.max(db.x, dipRect.x);
  const overlapTop = Math.max(db.y, dipRect.y);
  const overlapRight = Math.min(db.x + db.width, dipRect.x + dipRect.width);
  const overlapBottom = Math.min(db.y + db.height, dipRect.y + dipRect.height);

  if (overlapRight - overlapLeft < 40 || overlapBottom - overlapTop < 40) {
    if (currentTargetApp !== null) {
      currentTargetApp = null;
      syncOverlayWindow();
    }
    return;
  }

  const relX = Math.max(0, overlapLeft - db.x);
  const relY = Math.max(0, overlapTop - db.y);
  const relW = Math.min(db.width - relX, overlapRight - overlapLeft);
  const relH = Math.min(db.height - relY, overlapBottom - overlapTop);

  const appName = (raw.process || 'Aplicativo').trim();
  const windowTitle = (raw.title || '').trim();

  const next: OverlayTargetRect = {
    x: Math.round(relX),
    y: Math.round(relY),
    width: Math.round(relW),
    height: Math.round(relH),
    appName,
    windowTitle,
  };

  const prev = currentTargetApp;
  const changed =
    !prev ||
    Math.abs(prev.x - next.x) > 3 ||
    Math.abs(prev.y - next.y) > 3 ||
    Math.abs(prev.width - next.width) > 3 ||
    Math.abs(prev.height - next.height) > 3 ||
    prev.appName !== next.appName ||
    prev.windowTitle !== next.windowTitle;

  if (changed) {
    currentTargetApp = next;
    syncOverlayWindow();
  }
}

function startTrackerWorker(): void {
  if (trackerProc) return;

  const encoded = Buffer.from(TRACKER_SCRIPT, 'utf16le').toString('base64');
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { windowsHide: true },
  );

  trackerProc = child;
  trackerReady = false;
  trackerStdoutBuf = '';
  pollInFlight = false;

  child.stdout.on('data', (chunk: Buffer) => {
    trackerStdoutBuf += chunk.toString('utf-8');
    const lines = trackerStdoutBuf.split(/\r?\n/);
    trackerStdoutBuf = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed === 'READY') {
        trackerReady = true;
        pollInFlight = false;
        requestForegroundSample();
        continue;
      }
      pollInFlight = false;
      try {
        const parsed = JSON.parse(trimmed) as RawForegroundWindowInfo;
        handleForegroundSample(parsed);
      } catch {
        // Ignora linha malformada
      }
    }
  });

  child.stderr.on('data', () => {
    // Ignora progresso XML do PowerShell
  });

  child.on('exit', () => {
    if (trackerProc === child) {
      trackerProc = null;
      trackerReady = false;
      pollInFlight = false;
    }
  });

  if (!pollTimer) {
    pollTimer = setInterval(() => {
      requestForegroundSample();
    }, 350);
  }
}

function requestForegroundSample(): void {
  if ((!isWatching && !isActing) || !trackerProc || !trackerReady || pollInFlight) {
    return;
  }
  try {
    pollInFlight = true;
    trackerProc.stdin.write('POLL\n');
  } catch {
    pollInFlight = false;
  }
}

function stopTrackerWorker(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  pollInFlight = false;
  trackerReady = false;

  if (trackerProc) {
    const child = trackerProc;
    trackerProc = null;
    try {
      child.stdin.write('EXIT\n');
      child.stdin.end();
    } catch {
      // Ignora
    }
    setTimeout(() => {
      try {
        if (!child.killed) child.kill();
      } catch {
        // Ignora
      }
    }, 400);
  }
}

function updateTrackerLifecycle(): void {
  if (isWatching || isActing) {
    startTrackerWorker();
    requestForegroundSample();
  } else {
    stopTrackerWorker();
  }
}

export function setOverlayWatching(
  enabled: boolean,
  anchorWindow?: BrowserWindow | null,
  fullScreen = false,
): void {
  if (anchorWindow !== undefined) {
    lastAnchorWindow = anchorWindow;
  }
  isWatching = enabled;
  watchingFullScreen = enabled ? Boolean(fullScreen) : false;
  syncOverlayWindow();
  updateTrackerLifecycle();
}

export function setOverlayActing(
  active: boolean,
  summary = '',
  usePrimaryDisplay = false,
  anchorWindow?: BrowserWindow | null,
  fullScreen = false,
): void {
  if (anchorWindow !== undefined) {
    lastAnchorWindow = anchorWindow;
  }
  isActing = active;
  actingSummary = active ? summary : '';
  actingUsePrimaryDisplay = active ? usePrimaryDisplay : false;
  actingFullScreen = active ? Boolean(fullScreen) : false;
  syncOverlayWindow();
  updateTrackerLifecycle();
}

export function refreshOverlayDisplay(anchorWindow?: BrowserWindow | null): void {
  if (anchorWindow !== undefined) {
    lastAnchorWindow = anchorWindow;
  }
  if (!isWatching && !isActing) return;
  syncOverlayWindow();
}

export function disposeOverlayService(): void {
  isWatching = false;
  isActing = false;
  watchingFullScreen = false;
  actingFullScreen = false;
  actingSummary = '';
  currentTargetApp = null;
  stopTrackerWorker();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  }
  overlayWindow = null;
  overlayLoaded = false;
}
