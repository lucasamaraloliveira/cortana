import { execFile } from 'node:child_process';
import { screen } from 'electron';

function runPowerShell(script: string, sta = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const args = ['-NoProfile', '-NonInteractive'];
    if (sta) {
      args.push('-STA');
    }
    args.push('-EncodedCommand', encoded);

    execFile(
      'powershell.exe',
      args,
      { windowsHide: true, timeout: 15_000 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr?.trim() || error.message));
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}

const WIN32_CSHARP = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class CortanaWin32 {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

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
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
"@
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
  META: 0x5b,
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
    .map((h) => `'${h.replace(/'/g, "''")}'`)
    .join(', ');

  const script = `
${WIN32_CSHARP}
$targetHwnd = [IntPtr]::Zero
$targetPid = ${pid && Number.isFinite(pid) ? pid : 0}
if ($targetPid -gt 0) {
  for ($i = 0; $i -lt 15; $i++) {
    $p = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
      $targetHwnd = $p.MainWindowHandle
      break
    }
    Start-Sleep -Milliseconds 150
  }
}

$hints = @(${hintsLiteral})
if ($targetHwnd -eq [IntPtr]::Zero -and $hints.Count -gt 0) {
  $procs = Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }
  foreach ($hint in $hints) {
    $match = $procs | Where-Object { $_.MainWindowTitle -like "*$hint*" -or $_.ProcessName -like "*$hint*" } | Select-Object -First 1
    if ($match) {
      $targetHwnd = $match.MainWindowHandle
      break
    }
  }
}

if ($targetHwnd -eq [IntPtr]::Zero) {
  $targetHwnd = [CortanaWin32]::GetForegroundWindow()
}

if ($targetHwnd -ne [IntPtr]::Zero) {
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
${WIN32_CSHARP}
[CortanaWin32]::SetCursorPos(${rx}, ${ry}) | Out-Null
Start-Sleep -Milliseconds 40
${clickSnippet}
`);
}

export async function winHoverAt(x: number, y: number): Promise<void> {
  await runPowerShell(`
${WIN32_CSHARP}
[CortanaWin32]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null
`);
}

export async function winTypeTextAt(
  x: number,
  y: number,
  text: string,
  pressEnter = false,
  clearBeforeTyping = false,
): Promise<void> {
  const b64Text = Buffer.from(text, 'utf-8').toString('base64');
  await runPowerShell(
    `
Add-Type -AssemblyName System.Windows.Forms
${WIN32_CSHARP}
[CortanaWin32]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null
Start-Sleep -Milliseconds 40
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 80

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
  [System.Windows.Forms.Clipboard]::SetText($decoded)
  Start-Sleep -Milliseconds 40
  [CortanaWin32]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x56, 0, 2, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 60
}

if (${pressEnter ? '$true' : '$false'}) {
  [CortanaWin32]::keybd_event(0x0D, 0, 0, [UIntPtr]::Zero)
  [CortanaWin32]::keybd_event(0x0D, 0, 2, [UIntPtr]::Zero)
}
`,
    true,
  );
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
${WIN32_CSHARP}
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
${WIN32_CSHARP}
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
${WIN32_CSHARP}
[CortanaWin32]::SetCursorPos(${Math.round(x1)}, ${Math.round(y1)}) | Out-Null
Start-Sleep -Milliseconds 50
[CortanaWin32]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[CortanaWin32]::SetCursorPos(${Math.round(x2)}, ${Math.round(y2)}) | Out-Null
Start-Sleep -Milliseconds 60
[CortanaWin32]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
`);
}
