import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { screen } from 'electron';

function normalizeWindowQuery(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function escapePsSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

interface PendingPsTask {
  id: string;
  script: string;
  resolve: (value: string) => void;
  reject: (err: Error) => void;
  timeoutId: NodeJS.Timeout;
}

let psWorker: ChildProcessWithoutNullStreams | null = null;
let psStdoutBuffer = '';
let psQueue: PendingPsTask[] = [];
let psActiveTask: PendingPsTask | null = null;
let psTaskSeq = 0;

function resetPsWorker(reason: string): void {
  if (psActiveTask) {
    clearTimeout(psActiveTask.timeoutId);
    psActiveTask.reject(new Error(reason));
    psActiveTask = null;
  }
  while (psQueue.length > 0) {
    const task = psQueue.shift()!;
    clearTimeout(task.timeoutId);
    task.reject(new Error(reason));
  }
  if (psWorker) {
    try {
      psWorker.kill();
    } catch {
      // Ignora
    }
    psWorker = null;
  }
  psStdoutBuffer = '';
}

function dispatchNextPsTask(): void {
  if (psActiveTask || psQueue.length === 0) return;
  const worker = ensurePsWorker();
  const next = psQueue.shift()!;
  psActiveTask = next;

  const okMarker = `__CORTANA_OK_${next.id}__`;
  const errMarker = `__CORTANA_ERR_${next.id}__:`;
  const wrapped = `
try {
  $__out = & {
${next.script}
  } | Out-String
  if ($__out) { [Console]::Out.Write($__out) }
  [Console]::Out.WriteLine('${okMarker}')
} catch {
  $__msg = ($_.Exception.Message -replace "[\\r\\n]+", " ")
  [Console]::Out.WriteLine('${errMarker}' + $__msg)
}
`;
  const b64 = Buffer.from(wrapped, 'utf16le').toString('base64');
  const cmdLine = `& ([scriptblock]::Create([System.Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${b64}'))))\n`;
  worker.stdin.write(cmdLine);
}

function handlePsStdoutChunk(chunk: Buffer): void {
  psStdoutBuffer += chunk.toString('utf8');
  if (!psActiveTask) {
    // Descarta ruido antes da primeira tarefa
    if (psStdoutBuffer.length > 65536) psStdoutBuffer = '';
    return;
  }

  const okMarker = `__CORTANA_OK_${psActiveTask.id}__`;
  const errMarker = `__CORTANA_ERR_${psActiveTask.id}__:`;

  const okIdx = psStdoutBuffer.indexOf(okMarker);
  if (okIdx !== -1) {
    const output = psStdoutBuffer.slice(0, okIdx).trim();
    const afterIdx = okIdx + okMarker.length;
    psStdoutBuffer = psStdoutBuffer.slice(afterIdx).replace(/^\r?\n/, '');
    const done = psActiveTask;
    psActiveTask = null;
    clearTimeout(done.timeoutId);
    done.resolve(output);
    dispatchNextPsTask();
    return;
  }

  const errIdx = psStdoutBuffer.indexOf(errMarker);
  if (errIdx !== -1) {
    const lineEnd = psStdoutBuffer.indexOf('\n', errIdx);
    if (lineEnd === -1) return; // Aguarda fim da linha de erro
    const errMsg = psStdoutBuffer
      .slice(errIdx + errMarker.length, lineEnd)
      .trim();
    psStdoutBuffer = psStdoutBuffer.slice(lineEnd + 1);
    const done = psActiveTask;
    psActiveTask = null;
    clearTimeout(done.timeoutId);
    done.reject(new Error(errMsg || 'Falha ao executar comando Win32.'));
    dispatchNextPsTask();
  }
}

function ensurePsWorker(): ChildProcessWithoutNullStreams {
  if (psWorker && !psWorker.killed && psWorker.exitCode === null) {
    return psWorker;
  }

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-NoExit', '-Command', '-'],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  psWorker = child;
  psStdoutBuffer = '';

  child.stdout.on('data', (chunk: Buffer) => {
    handlePsStdoutChunk(chunk);
  });

  child.stderr.on('data', () => {
    // Erros são capturados pelo try/catch do wrapper e enviados via stdout
  });

  child.on('exit', () => {
    if (psWorker === child) {
      resetPsWorker('Worker PowerShell encerrado inesperadamente.');
    }
  });

  // Compila WIN32_CSHARP uma única vez nesta sessão persistente
  const initId = `init_${++psTaskSeq}`;
  const initWrapped = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
${WIN32_CSHARP}
[Console]::Out.WriteLine('__CORTANA_OK_${initId}__')
`;
  const initTask: PendingPsTask = {
    id: initId,
    script: initWrapped,
    resolve: () => {},
    reject: () => {},
    timeoutId: setTimeout(() => {
      if (psActiveTask?.id === initId) {
        resetPsWorker('Timeout ao inicializar worker PowerShell.');
      }
    }, 15_000),
  };
  psActiveTask = initTask;
  const b64 = Buffer.from(initWrapped, 'utf16le').toString('base64');
  child.stdin.write(
    `& ([scriptblock]::Create([System.Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${b64}'))))\n`,
  );

  return child;
}

function runPowerShell(script: string, _sta = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = String(++psTaskSeq);
    const timeoutId = setTimeout(() => {
      if (psActiveTask?.id === id) {
        resetPsWorker('Tempo esgotado no comando Win32.');
      } else {
        psQueue = psQueue.filter((t) => t.id !== id);
        reject(new Error('Tempo esgotado na fila Win32.'));
      }
    }, 15_000);

    psQueue.push({ id, script, resolve, reject, timeoutId });
    dispatchNextPsTask();
  });
}

export function warmWinInputWorker(): void {
  try {
    ensurePsWorker();
  } catch {
    // Ignora falha ao pré-aquecer
  }
}

export function disposeWinInputWorker(): void {
  resetPsWorker('Worker encerrado.');
}

const WIN32_CSHARP = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class CortanaWin32 {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  public class WindowEntry {
    public IntPtr Handle;
    public uint Pid;
    public string ProcessName;
    public string Title;
  }

  [DllImport("user32.dll")]
  public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

  [DllImport("user32.dll")]
  public static extern bool SetCursorPos(int X, int Y);

  [DllImport("user32.dll")]
  public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);

  [DllImport("user32.dll")]
  public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

  [DllImport("user32.dll")]
  public static extern short VkKeyScan(char ch);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool BringWindowToTop(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  public static extern int GetWindowTextLength(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
  public static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

  [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
  public static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
  public static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
  public static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

  [DllImport("dwmapi.dll")]
  public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

  public static void EnsureDpiAware() {
    try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch {}
  }

  public static bool IsOwnOrCortanaWindow(IntPtr hWnd, uint ownPid) {
    if (hWnd == IntPtr.Zero) return false;
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    if (ownPid > 0 && pid == ownPid) return true;
    try {
      var proc = Process.GetProcessById((int)pid);
      var pname = (proc.ProcessName ?? "").ToLowerInvariant();
      if (pname == "cortana" || pname == "electron") return true;
    } catch {}
    return false;
  }

  public static void StripCaptionAndFrame(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return;
    const int GWL_STYLE = -16;
    const uint MASK_REMOVE = 0x00CF0000u;
    const uint WS_POPUP = 0x80000000u;
    if (IntPtr.Size == 8) {
      long cur = GetWindowLongPtr64(hWnd, GWL_STYLE).ToInt64();
      ulong ucur = unchecked((ulong)cur);
      uint lower = (uint)(ucur & 0xFFFFFFFFUL);
      uint nextLower = (lower & ~MASK_REMOVE) | WS_POPUP;
      ulong next = (ucur & ~0xFFFFFFFFUL) | (ulong)nextLower;
      SetWindowLongPtr64(hWnd, GWL_STYLE, new IntPtr(unchecked((long)next)));
    } else {
      int cur = GetWindowLong32(hWnd, GWL_STYLE);
      uint lower = unchecked((uint)cur);
      uint nextLower = (lower & ~MASK_REMOVE) | WS_POPUP;
      SetWindowLong32(hWnd, GWL_STYLE, unchecked((int)nextLower));
    }
    int cornerPref = 1; // DWMWCP_DONOTROUND
    try { DwmSetWindowAttribute(hWnd, 33, ref cornerPref, sizeof(int)); } catch {}
    SetWindowPos(hWnd, IntPtr.Zero, 0, 0, 0, 0, 0x0037);
  }

  public static List<WindowEntry> ListVisibleTopWindows(uint ownPid) {
    var list = new List<WindowEntry>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (ownPid > 0 && pid == ownPid) return true;
      string pname = "";
      try {
        var proc = Process.GetProcessById((int)pid);
        pname = proc.ProcessName ?? "";
      } catch {}
      string lowerProc = pname.ToLowerInvariant();
      if (lowerProc == "cortana" || lowerProc == "electron") return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;
      list.Add(new WindowEntry {
        Handle = hWnd,
        Pid = pid,
        ProcessName = pname,
        Title = title
      });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
[CortanaWin32]::EnsureDpiAware()
`;

const VK_MAP: Record<string, number> = {
  ENTER: 0x0d,
  RETURN: 0x0d,
  TAB: 0x09,
  ESCAPE: 0x1b,
  ESC: 0x1b,
  BACKSPACE: 0x08,
  DELETE: 0x2e,
  DEL: 0x2e,
  SPACE: 0x20,
  LEFT: 0x25,
  ARROWLEFT: 0x25,
  UP: 0x26,
  ARROWUP: 0x26,
  RIGHT: 0x27,
  ARROWRIGHT: 0x27,
  DOWN: 0x28,
  ARROWDOWN: 0x28,
  HOME: 0x24,
  END: 0x23,
  PAGEUP: 0x21,
  PAGEDOWN: 0x22,
  CONTROL: 0x11,
  CTRL: 0x11,
  ALT: 0x12,
  SHIFT: 0x10,
  WIN: 0x5b,
  LWIN: 0x5b,
  META: 0x5b,
  VOLUME_MUTE: 0xad,
  VOLUME_DOWN: 0xae,
  VOLUME_UP: 0xaf,
  MEDIA_NEXT: 0xb0,
  MEDIA_PREV: 0xb1,
  MEDIA_STOP: 0xb2,
  MEDIA_PLAY_PAUSE: 0xb3,
  F1: 0x70,
  F2: 0x71,
  F3: 0x72,
  F4: 0x73,
  F5: 0x74,
  F6: 0x75,
  F7: 0x76,
  F8: 0x77,
  F9: 0x78,
  F10: 0x79,
  F11: 0x7a,
  F12: 0x7b,
};

function resolveVkCode(keyName: string): number {
  const upper = keyName.trim().toUpperCase();
  if (VK_MAP[upper] !== undefined) {
    return VK_MAP[upper];
  }
  if (upper.length === 1) {
    return upper.charCodeAt(0);
  }
  return 0;
}

export function getPrimaryPhysicalBounds(): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const primary = screen.getPrimaryDisplay();
  const scale = primary.scaleFactor || 1;
  return {
    x: Math.round(primary.bounds.x * scale),
    y: Math.round(primary.bounds.y * scale),
    width: Math.round(primary.bounds.width * scale),
    height: Math.round(primary.bounds.height * scale),
  };
}

export async function stripWindowCaptionAndFrame(hwndBuffer: Buffer): Promise<void> {
  if (process.platform !== 'win32' || !hwndBuffer || hwndBuffer.length < 4) {
    return;
  }
  const hwndNum =
    hwndBuffer.length >= 8 ? hwndBuffer.readBigInt64LE(0) : BigInt(hwndBuffer.readInt32LE(0));
  if (hwndNum === 0n) {
    return;
  }

  try {
    await runPowerShell(`
[CortanaWin32]::StripCaptionAndFrame([IntPtr](${hwndNum.toString()}))
`);
  } catch (err) {
    console.warn('[cortana] Não foi possível limpar estilo de moldura da janela:', err);
  }
}

export async function moveWindowToPrimaryDisplay(
  pid?: number,
  titleHints: string[] = [],
): Promise<boolean> {
  const primary = screen.getPrimaryDisplay();
  const scale = primary.scaleFactor || 1;
  const waX = Math.round(primary.workArea.x * scale);
  const waY = Math.round(primary.workArea.y * scale);
  const waW = Math.round(primary.workArea.width * scale);
  const waH = Math.round(primary.workArea.height * scale);

  const hintsLiteral = titleHints
    .map((h) => `'${escapePsSingleQuoted(h)}'`)
    .join(', ');

  const script = `
$ownPid = ${process.pid}
$targetHwnd = [IntPtr]::Zero
$targetPid = ${pid && Number.isFinite(pid) ? pid : 0}
if ($targetPid -gt 0 -and $targetPid -ne $ownPid) {
  for ($i = 0; $i -lt 15; $i++) {
    $p = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero -and -not [CortanaWin32]::IsOwnOrCortanaWindow($p.MainWindowHandle, $ownPid)) {
      $targetHwnd = $p.MainWindowHandle
      break
    }
    Start-Sleep -Milliseconds 150
  }
}

$hints = @(${hintsLiteral})
if ($targetHwnd -eq [IntPtr]::Zero -and $hints.Count -gt 0) {
  $procs = Get-Process | Where-Object {
    $_.MainWindowHandle -ne [IntPtr]::Zero -and
    $_.Id -ne $ownPid -and
    $_.ProcessName -notmatch '^(cortana|electron)$'
  }
  foreach ($hint in $hints) {
    $match = $procs | Where-Object { $_.MainWindowTitle -like "*$hint*" -or $_.ProcessName -like "*$hint*" } | Select-Object -First 1
    if ($match) {
      $targetHwnd = $match.MainWindowHandle
      break
    }
  }
}

if ($targetHwnd -eq [IntPtr]::Zero) {
  $fg = [CortanaWin32]::GetForegroundWindow()
  if ($fg -ne [IntPtr]::Zero -and -not [CortanaWin32]::IsOwnOrCortanaWindow($fg, $ownPid)) {
    $targetHwnd = $fg
  }
}

if ($targetHwnd -ne [IntPtr]::Zero -and -not [CortanaWin32]::IsOwnOrCortanaWindow($targetHwnd, $ownPid)) {
  [CortanaWin32]::ShowWindow($targetHwnd, 9) | Out-Null
  $rect = New-Object CortanaWin32+RECT
  [CortanaWin32]::GetWindowRect($targetHwnd, [ref]$rect) | Out-Null
  $w = [Math]::Max(360, [Math]::Min($rect.Right - $rect.Left, ${waW} - 40))
  $h = [Math]::Max(280, [Math]::Min($rect.Bottom - $rect.Top, ${waH} - 40))
  $x = ${waX} + [Math]::Round((${waW} - $w) / 2)
  $y = ${waY} + [Math]::Round((${waH} - $h) / 2)
  [CortanaWin32]::SetWindowPos($targetHwnd, [IntPtr]::Zero, $x, $y, $w, $h, 0x0040) | Out-Null
  [CortanaWin32]::SetForegroundWindow($targetHwnd) | Out-Null
  Write-Output "MOVED"
}
`;

  try {
    const out = await runPowerShell(script);
    return out.includes('MOVED');
  } catch (err) {
    console.warn('[cortana] Não foi possível mover janela para o monitor principal:', err);
    return false;
  }
}

const WINDOW_QUERY_ALIASES: Record<string, string[]> = {
  'seguranca do windows': ['seguranca do windows', 'windows security', 'sechealthui'],
  'windows security': ['windows security', 'seguranca do windows', 'sechealthui'],
  'bloco de notas': ['bloco de notas', 'notepad'],
  'notepad': ['notepad', 'bloco de notas'],
  'calculadora': ['calculadora', 'calculator', 'calc'],
  'explorador': ['explorador', 'explorer'],
  'explorador de arquivos': ['explorador de arquivos', 'file explorer', 'explorer'],
  'configuracoes': ['configuracoes', 'settings', 'systemsettings'],
  'gerenciador de tarefas': ['gerenciador de tarefas', 'task manager', 'taskmgr'],
  'vscode': ['visual studio code', 'vscode', 'code'],
  'vs code': ['visual studio code', 'vscode', 'code'],
  'visual studio code': ['visual studio code', 'vscode', 'code'],
  'code': ['visual studio code', 'code'],
  'visual studio': ['visual studio', 'devenv'],
  'cursor': ['cursor'],
  'antigravity': ['antigravity'],
  'chrome': ['google chrome', 'chrome'],
  'google chrome': ['google chrome', 'chrome'],
  'edge': ['microsoft edge', 'msedge', 'edge'],
  'microsoft edge': ['microsoft edge', 'msedge', 'edge'],
  'firefox': ['firefox', 'mozilla firefox'],
  'mozilla': ['firefox', 'mozilla firefox'],
  'brave': ['brave'],
  'opera': ['opera'],
  'whatsapp': ['whatsapp'],
  'discord': ['discord'],
  'telegram': ['telegram'],
  'teams': ['microsoft teams', 'teams', 'ms-teams'],
  'microsoft teams': ['microsoft teams', 'teams', 'ms-teams'],
  'slack': ['slack'],
  'spotify': ['spotify'],
  'word': ['microsoft word', 'word', 'winword'],
  'excel': ['microsoft excel', 'excel'],
  'powerpoint': ['microsoft powerpoint', 'powerpoint', 'powerpnt'],
  'outlook': ['outlook', 'olk'],
  'paint': ['paint', 'mspaint'],
  'terminal': ['terminal', 'windowsterminal', 'wt'],
  'windows terminal': ['terminal', 'windowsterminal', 'wt'],
  'powershell': ['powershell', 'pwsh'],
  'cmd': ['prompt de comando', 'command prompt', 'cmd'],
  'obs': ['obs', 'obs64'],
  'steam': ['steam'],
  'figma': ['figma'],
  'notion': ['notion'],
  'postman': ['postman'],
  'android studio': ['android studio', 'studio64'],
};

function expandWindowSearchTerms(query: string, extraHints: string[] = []): string[] {
  const norm = normalizeWindowQuery(query);
  if (!norm && extraHints.length === 0) return [];
  const terms = new Set<string>();
  if (norm) terms.add(norm);
  for (const hint of extraHints) {
    const nh = normalizeWindowQuery(hint);
    if (nh) terms.add(nh);
  }
  for (const [aliasKey, extras] of Object.entries(WINDOW_QUERY_ALIASES)) {
    if (norm && (norm === aliasKey || norm.includes(aliasKey) || aliasKey.includes(norm))) {
      for (const extra of extras) terms.add(extra);
    }
  }
  return Array.from(terms);
}

export interface VisibleWindowInfo {
  handle: string;
  pid: number;
  processName: string;
  title: string;
}

export async function listVisibleWindows(): Promise<VisibleWindowInfo[]> {
  const out = await runPowerShell(`
$entries = [CortanaWin32]::ListVisibleTopWindows(${process.pid})
$items = $entries | ForEach-Object {
  [PSCustomObject]@{
    handle = $_.Handle.ToInt64().ToString()
    pid = $_.Pid
    processName = $_.ProcessName
    title = $_.Title
  }
}
@($items) | ConvertTo-Json -Compress
`);
  if (!out) return [];
  try {
    const parsed = JSON.parse(out) as VisibleWindowInfo | VisibleWindowInfo[];
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(
      (item) => typeof item?.handle === 'string' && item.handle !== '0',
    );
  } catch {
    return [];
  }
}

function findBestWindowMatch(
  windows: VisibleWindowInfo[],
  query: string,
  extraHints: string[] = [],
): VisibleWindowInfo | null {
  const terms = expandWindowSearchTerms(query, extraHints);
  if (terms.length === 0) return null;

  const normalized = windows.map((w) => ({
    w,
    normTitle: normalizeWindowQuery(w.title || ''),
    normProc: normalizeWindowQuery(w.processName || ''),
  }));

  for (const term of terms) {
    const exact = normalized.find((x) => x.normTitle === term || x.normProc === term);
    if (exact) return exact.w;
  }
  for (const term of terms) {
    const starts = normalized.find(
      (x) => x.normTitle.startsWith(term) || x.normProc.startsWith(term),
    );
    if (starts) return starts.w;
  }
  for (const term of terms) {
    const contains = normalized.find(
      (x) => x.normTitle.includes(term) || x.normProc.includes(term),
    );
    if (contains) return contains.w;
  }
  return null;
}

export type WindowControlAction = 'minimizar' | 'maximizar' | 'restaurar' | 'focar';

export async function controlWindowByName(
  janela: string,
  acao: WindowControlAction,
  extraHints: string[] = [],
): Promise<{ ok: boolean; janela?: string; erro?: string }> {
  const query = janela.trim();
  if (!query) {
    return { ok: false, erro: 'Informe o nome da janela.' };
  }

  try {
    const windows = await listVisibleWindows();
    const match = findBestWindowMatch(windows, query, extraHints);
    if (!match) {
      return {
        ok: false,
        erro: `Não encontrei nenhuma janela aberta correspondente a "${query}".`,
      };
    }

    const shouldFocus = acao !== 'minimizar';
    const showCmd =
      acao === 'minimizar'
        ? '[CortanaWin32]::ShowWindow($h, 6) | Out-Null'
        : acao === 'maximizar'
          ? '[CortanaWin32]::ShowWindow($h, 3) | Out-Null'
          : acao === 'restaurar'
            ? '[CortanaWin32]::ShowWindow($h, 9) | Out-Null'
            : 'if ([CortanaWin32]::IsIconic($h)) { [CortanaWin32]::ShowWindow($h, 9) | Out-Null }';

    await runPowerShell(`
$h = [IntPtr](${match.handle})
${showCmd}
${shouldFocus ? '[CortanaWin32]::BringWindowToTop($h) | Out-Null\n[CortanaWin32]::SetForegroundWindow($h) | Out-Null' : ''}
`);

    return {
      ok: true,
      janela: match.title || match.processName,
    };
  } catch (err) {
    return {
      ok: false,
      erro: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function focusWindowByName(
  query: string,
  extraHints: string[] = [],
): Promise<boolean> {
  const res = await controlWindowByName(query, 'focar', extraHints);
  return res.ok;
}

export async function winClickAt(x: number, y: number, doubleClick = false): Promise<void> {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const clickSnippet = doubleClick
    ? `
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
`
    : `
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
`;

  await runPowerShell(`
[CortanaWin32]::SetCursorPos(${rx}, ${ry}) | Out-Null
Start-Sleep -Milliseconds 40
${clickSnippet}
`);
}

export async function winRightClickAt(x: number, y: number): Promise<void> {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await runPowerShell(`
[CortanaWin32]::SetCursorPos(${rx}, ${ry}) | Out-Null
Start-Sleep -Milliseconds 40
[CortanaWin32]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
[CortanaWin32]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
`);
}

export async function winHoverAt(x: number, y: number): Promise<void> {
  await runPowerShell(`
[CortanaWin32]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null
`);
}

function buildTypeTextScript(
  text: string,
  pressEnter: boolean,
  clearBeforeTyping: boolean,
  clickCoords?: { x: number; y: number },
): string {
  const b64Text = Buffer.from(text, 'utf-8').toString('base64');
  const clickSnippet = clickCoords
    ? `
[CortanaWin32]::SetCursorPos(${Math.round(clickCoords.x)}, ${Math.round(clickCoords.y)}) | Out-Null
Start-Sleep -Milliseconds 40
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 80
`
    : '';

  return `
Add-Type -AssemblyName System.Windows.Forms
${clickSnippet}
if (${clearBeforeTyping ? '$true' : '$false'}) {
  [CortanaWin32]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x41, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x41, 0, 2, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [CortanaWin32]::keybd_event(0x08, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x08, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
}

$decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64Text}'))
if ($decoded.Length -gt 0) {
  $hadClipText = $false
  $prevClip = $null
  try {
    $hadClipText = [System.Windows.Forms.Clipboard]::ContainsText()
    if ($hadClipText) {
      $prevClip = [System.Windows.Forms.Clipboard]::GetText()
    }
  } catch {}
  [System.Windows.Forms.Clipboard]::SetText($decoded)
  Start-Sleep -Milliseconds 40
  [CortanaWin32]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x56, 0, 2, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  try {
    if ($hadClipText -and $null -ne $prevClip) {
      [System.Windows.Forms.Clipboard]::SetText($prevClip)
    } else {
      [System.Windows.Forms.Clipboard]::Clear()
    }
  } catch {}
}

if (${pressEnter ? '$true' : '$false'}) {
  [CortanaWin32]::keybd_event(0x0D, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x0D, 0, 2, [UIntPtr]::Zero)
}
`;
}

export async function winTypeTextAt(
  x: number,
  y: number,
  text: string,
  pressEnter = false,
  clearBeforeTyping = false,
): Promise<void> {
  await runPowerShell(buildTypeTextScript(text, pressEnter, clearBeforeTyping, { x, y }), true);
}

export async function winTypeTextFocused(
  text: string,
  pressEnter = false,
  clearBeforeTyping = false,
): Promise<void> {
  await runPowerShell(buildTypeTextScript(text, pressEnter, clearBeforeTyping), true);
}

export async function winTapVirtualKey(vkCode: number, repeat = 1): Promise<void> {
  const count = Math.max(1, Math.min(20, Math.round(repeat)));
  await runPowerShell(`
for ($i = 0; $i -lt ${count}; $i++) {
  [CortanaWin32]::keybd_event([byte]${vkCode}, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event([byte]${vkCode}, 0, 2, [UIntPtr]::Zero)
}
`);
}

export async function winKeyCombination(keys: string[]): Promise<void> {
  const vkList = keys.map(resolveVkCode).filter((vk) => vk > 0);
  if (vkList.length === 0) return;

  const downLines = vkList
    .map((vk) => `[CortanaWin32]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero)`)
    .join('\n');
  const upLines = [...vkList]
    .reverse()
    .map((vk) => `[CortanaWin32]::keybd_event(${vk}, 0, 2, [UIntPtr]::Zero)`)
    .join('\n');

  await runPowerShell(`
${downLines}
Start-Sleep -Milliseconds 40
${upLines}
`);
}

export async function winScrollAt(
  x: number,
  y: number,
  direction: 'up' | 'down',
  magnitude = 400,
): Promise<void> {
  const delta = direction === 'up' ? Math.abs(magnitude) : -Math.abs(magnitude);
  await runPowerShell(`
[CortanaWin32]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null
Start-Sleep -Milliseconds 30
[CortanaWin32]::mouse_event(0x0800, 0, 0, ${Math.round(delta)}, [UIntPtr]::Zero)
`);
}

export async function winDragAndDrop(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Promise<void> {
  await runPowerShell(`
[CortanaWin32]::SetCursorPos(${Math.round(x1)}, ${Math.round(y1)}) | Out-Null
Start-Sleep -Milliseconds 50
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[CortanaWin32]::SetCursorPos(${Math.round(x2)}, ${Math.round(y2)}) | Out-Null
Start-Sleep -Milliseconds 60
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
`);
}
