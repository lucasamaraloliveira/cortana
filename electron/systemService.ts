import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { app, clipboard, shell } from 'electron';
import { requireConfirmation } from './safetyGate';
import {
  focusWindowByName,
  moveWindowToPrimaryDisplay,
  winKeyCombination,
  winTapVirtualKey,
} from './winInput';

interface ProgramEntry {
  command: string;
  args?: string[];
  hints: string[];
  knownPaths?: string[];
  externalUri?: string;
}

interface StartAppEntry {
  Name: string;
  AppID: string;
}

const PROGRAM_ALIASES: Record<string, ProgramEntry> = {
  // Navegadores
  chrome: {
    command: 'chrome.exe',
    hints: ['chrome', 'google chrome'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
  },
  'google chrome': {
    command: 'chrome.exe',
    hints: ['chrome', 'google chrome'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
  },
  edge: {
    command: 'msedge.exe',
    hints: ['msedge', 'edge'],
    knownPaths: [
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
  },
  'microsoft edge': {
    command: 'msedge.exe',
    hints: ['msedge', 'edge'],
    knownPaths: [
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
  },
  firefox: {
    command: 'firefox.exe',
    hints: ['firefox'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Mozilla Firefox', 'firefox.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Mozilla Firefox', 'firefox.exe'),
    ],
  },
  mozilla: {
    command: 'firefox.exe',
    hints: ['firefox'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Mozilla Firefox', 'firefox.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Mozilla Firefox', 'firefox.exe'),
    ],
  },
  'mozilla firefox': {
    command: 'firefox.exe',
    hints: ['firefox'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Mozilla Firefox', 'firefox.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Mozilla Firefox', 'firefox.exe'),
    ],
  },
  brave: {
    command: 'brave.exe',
    hints: ['brave'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ],
  },
  'brave browser': {
    command: 'brave.exe',
    hints: ['brave'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ],
  },
  opera: {
    command: 'opera.exe',
    hints: ['opera'],
    knownPaths: [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Opera', 'opera.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Opera GX', 'opera.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Opera', 'opera.exe'),
    ],
  },
  'opera gx': {
    command: 'opera.exe',
    hints: ['opera'],
    knownPaths: [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Opera GX', 'opera.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Opera', 'opera.exe'),
    ],
  },
  navegador: { command: '', hints: [], externalUri: 'https://www.google.com' },
  'navegador padrao': { command: '', hints: [], externalUri: 'https://www.google.com' },
  browser: { command: '', hints: [], externalUri: 'https://www.google.com' },

  // IDEs e ferramentas dev
  'visual studio': {
    command: 'devenv.exe',
    hints: ['devenv', 'visual studio'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft Visual Studio', '2022', 'Community', 'Common7', 'IDE', 'devenv.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft Visual Studio', '2022', 'Professional', 'Common7', 'IDE', 'devenv.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft Visual Studio', '2022', 'Enterprise', 'Common7', 'IDE', 'devenv.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', '2019', 'Community', 'Common7', 'IDE', 'devenv.exe'),
    ],
  },
  vs: {
    command: 'devenv.exe',
    hints: ['devenv', 'visual studio'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft Visual Studio', '2022', 'Community', 'Common7', 'IDE', 'devenv.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft Visual Studio', '2022', 'Professional', 'Common7', 'IDE', 'devenv.exe'),
    ],
  },
  vscode: {
    command: 'code',
    hints: ['code', 'visual studio code'],
    knownPaths: [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
    ],
  },
  'vs code': {
    command: 'code',
    hints: ['code', 'visual studio code'],
    knownPaths: [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
    ],
  },
  'visual studio code': {
    command: 'code',
    hints: ['code', 'visual studio code'],
    knownPaths: [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
    ],
  },
  code: {
    command: 'code',
    hints: ['code', 'visual studio code'],
    knownPaths: [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
    ],
  },
  cursor: {
    command: 'cursor',
    hints: ['cursor'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'cursor', 'Cursor.exe')],
  },
  antigravity: {
    command: 'antigravity',
    hints: ['antigravity'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Antigravity', 'Antigravity.exe')],
  },
  docker: {
    command: 'Docker Desktop.exe',
    hints: ['docker'],
    knownPaths: [path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe')],
  },
  'docker desktop': {
    command: 'Docker Desktop.exe',
    hints: ['docker'],
    knownPaths: [path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe')],
  },
  postman: {
    command: 'Postman.exe',
    hints: ['postman'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Postman', 'Postman.exe')],
  },
  insomnia: {
    command: 'Insomnia.exe',
    hints: ['insomnia'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'insomnia', 'Insomnia.exe')],
  },
  dbeaver: {
    command: 'dbeaver.exe',
    hints: ['dbeaver'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'DBeaver', 'dbeaver.exe')],
  },
  pgadmin: { command: 'pgAdmin4.exe', hints: ['pgadmin'] },
  'git bash': {
    command: 'git-bash.exe',
    hints: ['mintty', 'git-bash'],
    knownPaths: [path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Git', 'git-bash.exe')],
  },
  wsl: { command: 'wsl.exe', hints: ['wsl'] },
  powershell: { command: 'powershell.exe', hints: ['powershell'] },
  cmd: { command: 'cmd.exe', hints: ['cmd'] },
  'prompt de comando': { command: 'cmd.exe', hints: ['cmd'] },
  terminal: { command: 'wt.exe', hints: ['windowsterminal', 'terminal'] },
  'windows terminal': { command: 'wt.exe', hints: ['windowsterminal', 'terminal'] },

  // Produtividade, comunicacao e midia
  word: { command: 'winword.exe', hints: ['winword', 'word'] },
  excel: { command: 'excel.exe', hints: ['excel'] },
  powerpoint: { command: 'powerpnt.exe', hints: ['powerpnt', 'powerpoint'] },
  outlook: { command: 'outlook.exe', hints: ['outlook'] },
  teams: { command: 'ms-teams.exe', hints: ['teams', 'ms-teams'] },
  'microsoft teams': { command: 'ms-teams.exe', hints: ['teams', 'ms-teams'] },
  onenote: { command: 'onenote.exe', hints: ['onenote'] },
  discord: {
    command: 'Discord.exe',
    hints: ['discord'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Discord', 'Update.exe')],
  },
  whatsapp: { command: 'WhatsApp.exe', hints: ['whatsapp'] },
  telegram: {
    command: 'Telegram.exe',
    hints: ['telegram'],
    knownPaths: [path.join(process.env.APPDATA ?? '', 'Telegram Desktop', 'Telegram.exe')],
  },
  slack: {
    command: 'slack.exe',
    hints: ['slack'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'slack', 'slack.exe')],
  },
  zoom: {
    command: 'Zoom.exe',
    hints: ['zoom'],
    knownPaths: [path.join(process.env.APPDATA ?? '', 'Zoom', 'bin', 'Zoom.exe')],
  },
  spotify: {
    command: 'Spotify.exe',
    hints: ['spotify'],
    knownPaths: [path.join(process.env.APPDATA ?? '', 'Spotify', 'Spotify.exe')],
  },
  obs: {
    command: 'obs64.exe',
    hints: ['obs'],
    knownPaths: [path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'obs-studio', 'bin', '64bit', 'obs64.exe')],
  },
  'obs studio': {
    command: 'obs64.exe',
    hints: ['obs'],
    knownPaths: [path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'obs-studio', 'bin', '64bit', 'obs64.exe')],
  },
  vlc: {
    command: 'vlc.exe',
    hints: ['vlc'],
    knownPaths: [
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'VideoLAN', 'VLC', 'vlc.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'VideoLAN', 'VLC', 'vlc.exe'),
    ],
  },
  steam: {
    command: 'steam.exe',
    hints: ['steam'],
    knownPaths: [path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Steam', 'steam.exe')],
  },
  notion: {
    command: 'Notion.exe',
    hints: ['notion'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Notion', 'Notion.exe')],
  },
  obsidian: {
    command: 'Obsidian.exe',
    hints: ['obsidian'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Obsidian', 'Obsidian.exe')],
  },
  figma: {
    command: 'Figma.exe',
    hints: ['figma'],
    knownPaths: [path.join(process.env.LOCALAPPDATA ?? '', 'Figma', 'Figma.exe')],
  },

  // Utilitarios Windows
  'bloco de notas': { command: 'notepad.exe', hints: ['notepad', 'bloco de notas'] },
  notepad: { command: 'notepad.exe', hints: ['notepad', 'bloco de notas'] },
  calculadora: { command: 'calc.exe', hints: ['calc', 'calculadora', 'calculator'] },
  calc: { command: 'calc.exe', hints: ['calc', 'calculadora', 'calculator'] },
  paint: { command: 'mspaint.exe', hints: ['mspaint', 'paint'] },
  explorador: { command: 'explorer.exe', hints: ['explorer'] },
  'explorador de arquivos': { command: 'explorer.exe', hints: ['explorer'] },
  'gerenciador de tarefas': { command: 'taskmgr.exe', hints: ['taskmgr'] },
  configuracoes: { command: '', hints: [], externalUri: 'ms-settings:' },
  settings: { command: '', hints: [], externalUri: 'ms-settings:' },
  'painel de controle': { command: 'control.exe', hints: ['control'] },
  'captura de tela': { command: 'SnippingTool.exe', hints: ['snippingtool'] },
  'ferramenta de captura': { command: 'SnippingTool.exe', hints: ['snippingtool'] },
  lixeira: { command: 'explorer.exe', args: ['shell:RecycleBinFolder'], hints: ['explorer'] },
};

const BROWSER_KEY_ALIASES: Record<string, string> = {
  chrome: 'chrome',
  'google chrome': 'chrome',
  edge: 'edge',
  'microsoft edge': 'edge',
  firefox: 'firefox',
  mozilla: 'firefox',
  'mozilla firefox': 'firefox',
  brave: 'brave',
  'brave browser': 'brave',
  opera: 'opera',
  'opera gx': 'opera',
};

let startAppsCache: { fetchedAt: number; items: StartAppEntry[] } | null = null;

const SAFE_DESKTOP_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.log',
  '.xml',
  '.yaml',
  '.yml',
  '.html',
  '.css',
]);

const SENSITIVE_SHELL_OR_LOLBIN = new Set([
  'cmd',
  'powershell',
  'pwsh',
  'wsl',
  'prompt de comando',
  'wscript',
  'cscript',
  'mshta',
  'rundll32',
  'regsvr32',
  'certutil',
  'bitsadmin',
  'msiexec',
  'reg',
  'net',
  'sc',
  'schtasks',
  'wmic',
]);

const DANGEROUS_EXEC_EXTENSIONS = new Set([
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.hta',
  '.scr',
  '.com',
  '.pif',
  '.msi',
  '.reg',
]);

function isUncPath(rawPath: string): boolean {
  return /^(?:\\\\|\/\/)/.test(rawPath.trim());
}

export function normalizeSearchText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function resolveFolderPath(rawFolder: string): string {
  const key = normalizeSearchText(rawFolder);
  if (key === 'downloads' || key === 'transferencias') {
    return app.getPath('downloads');
  }
  if (key === 'area de trabalho' || key === 'desktop') {
    return app.getPath('desktop');
  }
  if (key === 'documentos' || key === 'documents') {
    return app.getPath('documents');
  }
  if (key === 'imagens' || key === 'fotos' || key === 'pictures') {
    return app.getPath('pictures');
  }
  if (key === 'musicas' || key === 'music') {
    return app.getPath('music');
  }
  if (key === 'videos') {
    return app.getPath('videos');
  }
  if (key === 'usuario' || key === 'home') {
    return app.getPath('home');
  }

  return path.resolve(rawFolder);
}

export async function abrirPasta(
  pasta: string,
  onStep?: (stepText: string) => void,
): Promise<Record<string, unknown>> {
  onStep?.(`Localizando pasta "${pasta}"...`);
  if (isUncPath(pasta)) {
    return {
      ok: false,
      erro: 'Caminhos de rede UNC não são permitidos ao abrir pastas.',
    };
  }

  const target = resolveFolderPath(pasta);
  if (isUncPath(target)) {
    return {
      ok: false,
      erro: 'Caminhos de rede UNC não são permitidos ao abrir pastas.',
    };
  }

  if (!fs.existsSync(target)) {
    return {
      ok: false,
      erro: `A pasta "${pasta}" (${target}) não foi encontrada neste computador.`,
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    return {
      ok: false,
      erro: `Não consegui acessar a pasta "${target}".`,
    };
  }

  if (!stat.isDirectory()) {
    return {
      ok: false,
      erro: 'O caminho informado não é uma pasta.',
    };
  }

  onStep?.(`Abrindo "${path.basename(target) || target}" no Explorador...`);
  const openError = await shell.openPath(target);
  if (openError) {
    return {
      ok: false,
      erro: `Não consegui abrir a pasta "${target}": ${openError}`,
    };
  }

  return {
    ok: true,
    pasta: target,
  };
}

function whereCommand(commandName: string): Promise<string | null> {
  return new Promise((resolve) => {
    const clean = commandName.trim().replace(/[<>:"/|?*&\r\n]/g, '');
    if (!clean) {
      resolve(null);
      return;
    }
    execFile('where.exe', [clean], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve(null);
        return;
      }
      const firstLine = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0 && fs.existsSync(line));
      resolve(firstLine ?? null);
    });
  });
}

async function resolveExecutablePath(entry: ProgramEntry): Promise<string | null> {
  if (entry.knownPaths) {
    for (const candidate of entry.knownPaths) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  if (entry.command) {
    return whereCommand(entry.command);
  }
  return null;
}

function collectShortcutsRecursive(dir: string, depth: number, results: Array<{ name: string; fullPath: string }>): void {
  if (depth > 4 || !dir || !fs.existsSync(dir)) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectShortcutsRecursive(fullPath, depth + 1, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
      results.push({
        name: normalizeSearchText(entry.name.replace(/\.lnk$/i, '')),
        fullPath,
      });
    }
  }
}

let shortcutsCache: {
  fetchedAt: number;
  items: Array<{ name: string; fullPath: string }>;
} | null = null;

function getCachedShortcuts(): Array<{ name: string; fullPath: string }> {
  if (shortcutsCache && Date.now() - shortcutsCache.fetchedAt < 60_000) {
    return shortcutsCache.items;
  }

  const roots = [
    path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    app.getPath('desktop'),
    path.join(process.env.PUBLIC ?? 'C:\\Users\\Public', 'Desktop'),
  ];

  const shortcuts: Array<{ name: string; fullPath: string }> = [];
  for (const root of roots) {
    collectShortcutsRecursive(root, 0, shortcuts);
  }

  shortcutsCache = { fetchedAt: Date.now(), items: shortcuts };
  return shortcuts;
}

function findStartMenuShortcut(query: string): string | null {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return null;

  const shortcuts = getCachedShortcuts();

  const exact = shortcuts.find((s) => s.name === normalizedQuery);
  if (exact) return exact.fullPath;

  const starts = shortcuts.find((s) => s.name.startsWith(normalizedQuery));
  if (starts) return starts.fullPath;

  const includes = shortcuts.find((s) => s.name.includes(normalizedQuery));
  return includes?.fullPath ?? null;
}

export function warmSystemCaches(): void {
  try {
    getCachedShortcuts();
  } catch {
    // Ignora falha ao pré-aquecer atalhos
  }
  void getInstalledStartApps().catch(() => {
    // Ignora falha ao pré-aquecer StartApps
  });
}

function getInstalledStartApps(): Promise<StartAppEntry[]> {
  if (startAppsCache && Date.now() - startAppsCache.fetchedAt < 60_000) {
    return Promise.resolve(startAppsCache.items);
  }

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Get-StartApps | ConvertTo-Json -Compress'],
      { windowsHide: true, timeout: 6000, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as StartAppEntry | StartAppEntry[];
          const items = (Array.isArray(parsed) ? parsed : [parsed]).filter(
            (item) => typeof item?.Name === 'string' && typeof item?.AppID === 'string',
          );
          startAppsCache = { fetchedAt: Date.now(), items };
          resolve(items);
        } catch {
          resolve([]);
        }
      },
    );
  });
}

async function findStartAppMatch(query: string): Promise<StartAppEntry | null> {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return null;

  const items = await getInstalledStartApps();
  const normalized = items.map((item) => ({
    item,
    normName: normalizeSearchText(item.Name),
  }));

  return (
    normalized.find((x) => x.normName === normalizedQuery)?.item ??
    normalized.find((x) => x.normName.startsWith(normalizedQuery))?.item ??
    normalized.find((x) => x.normName.includes(normalizedQuery))?.item ??
    null
  );
}

export async function abrirNoNavegadorPadrao(
  rawUrl: string,
  navegador?: string,
): Promise<Record<string, unknown>> {
  let normalized = rawUrl.trim();
  if (!normalized) {
    return { ok: false, erro: 'Informe um endereço para abrir no navegador.' };
  }
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { ok: false, erro: `Endereço inválido: "${rawUrl}".` };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, erro: 'Apenas endereços http ou https são permitidos.' };
  }

  const browserNorm = navegador ? normalizeSearchText(navegador) : '';
  if (!browserNorm || browserNorm === 'padrao' || browserNorm === 'navegador' || browserNorm === 'browser') {
    await shell.openExternal(parsed.toString());
    return {
      ok: true,
      url: parsed.toString(),
    };
  }

  const canonicalKey = BROWSER_KEY_ALIASES[browserNorm] ?? browserNorm;
  const entry = PROGRAM_ALIASES[canonicalKey];
  if (!entry) {
    return {
      ok: false,
      erro: `Navegador "${navegador}" não reconhecido. Tente Chrome, Edge, Firefox, Brave ou Opera.`,
    };
  }

  const exePath = await resolveExecutablePath(entry);
  if (!exePath) {
    return {
      ok: false,
      erro: `Não encontrei o navegador "${navegador}" instalado neste computador.`,
    };
  }

  const child = spawn(exePath, [parsed.toString()], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  return {
    ok: true,
    url: parsed.toString(),
    navegador: canonicalKey,
  };
}

export async function salvarArquivoDesktop(
  nomeArquivo: string,
  conteudo: string,
): Promise<Record<string, unknown>> {
  const base = path.basename(nomeArquivo.trim() || 'nota-cortana.txt');
  const sanitized = base.replace(/[<>:"/\\|?*]/g, '_').trim() || 'nota-cortana.txt';
  const ext = path.extname(sanitized).toLowerCase();
  const finalName = !ext || !SAFE_DESKTOP_EXTENSIONS.has(ext) ? `${sanitized}.txt` : sanitized;
  const targetPath = path.join(app.getPath('desktop'), finalName);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, conteudo ?? '', 'utf-8');

  return {
    ok: true,
    nomeArquivo: finalName,
    caminho: targetPath,
    bytes: Buffer.byteLength(conteudo ?? '', 'utf-8'),
  };
}

export async function listPidsByProcessName(processName: string): Promise<number[]> {
  return new Promise((resolve) => {
    const clean = processName.replace(/\.exe$/i, '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!clean) {
      resolve([]);
      return;
    }
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-Process -Name '${clean}' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) -join ','`,
      ],
      { windowsHide: true, timeout: 6000 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        const ids = stdout
          .trim()
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
        resolve(ids);
      },
    );
  });
}

async function spawnExecutableAndFocus(
  exePath: string,
  args: string[],
  programa: string,
  hints: string[],
): Promise<Record<string, unknown>> {
  const needsShell = /\.(cmd|bat)$/i.test(exePath);
  const child = spawn(exePath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    shell: needsShell,
  });
  child.unref();

  // Move janela para a tela principal em segundo plano sem travar a resposta da IA
  setTimeout(() => {
    void moveWindowToPrimaryDisplay(child.pid, hints).catch(() => {});
  }, 450);

  return {
    ok: true,
    programa,
    executavel: exePath,
    pid: child.pid,
  };
}

export async function abrirPrograma(
  programa: string,
  onStep?: (stepText: string) => void,
): Promise<Record<string, unknown>> {
  const raw = programa.trim();
  if (!raw) {
    return { ok: false, erro: 'Nome do programa não informado.' };
  }

  if (isUncPath(raw)) {
    return { ok: false, erro: 'Caminhos de rede UNC não são permitidos.' };
  }

  // 1. Caminho direto existente em disco -> exige confirmacao para evitar execucao silenciosa
  if ((raw.includes('\\') || raw.includes('/') || /^[a-zA-Z]:/.test(raw)) && fs.existsSync(raw)) {
    const ext = path.extname(raw).toLowerCase();
    const baseName = path.basename(raw);
    if (ext === '.exe' || ext === '.lnk' || ext === '.appref-ms') {
      const appQuery = path.basename(raw, ext);
      if (await focusWindowByName(appQuery)) {
        onStep?.(`Focando "${appQuery}" que já está aberto...`);
        return { ok: true, programa: appQuery, jaEstavaAberto: true };
      }
    }
    const label = DANGEROUS_EXEC_EXTENSIONS.has(ext)
      ? `Executar arquivo "${baseName}"`
      : `Abrir arquivo "${baseName}"`;

    return requireConfirmation(label, async () => {
      const openError = await shell.openPath(raw);
      if (openError) {
        return { ok: false, erro: `Não consegui abrir "${raw}": ${openError}` };
      }
      return { ok: true, programa: raw, executavel: raw };
    });
  }

  const normalized = normalizeSearchText(raw);
  const normalizedWithoutExe = normalized.replace(/\.exe$/i, '');
  const alias = PROGRAM_ALIASES[normalized];

  const executeProgramLookup = async (): Promise<Record<string, unknown>> => {
    // 1.5. Se o aplicativo ja estiver aberto em execucao no Windows, apenas foca a janela existente
    onStep?.(`Verificando se "${raw}" já está aberto...`);
    const extraHints = [normalizedWithoutExe, ...(alias?.hints ?? [])].filter((c) => c.trim().length > 0);
    if (await focusWindowByName(raw, extraHints)) {
      onStep?.(`Focando "${raw}" que já está aberto...`);
      return { ok: true, programa: raw, jaEstavaAberto: true };
    }
    // 2. Alias com URI especial (ex: navegador padrao, configuracoes)
    if (alias?.externalUri) {
      await shell.openExternal(alias.externalUri);
      return { ok: true, programa: raw, uri: alias.externalUri };
    }

    // 3. Alias resolvido em caminhos conhecidos ou PATH
    if (alias) {
      onStep?.(`Localizando executável de "${raw}"...`);
      const resolvedAliasExe = await resolveExecutablePath(alias);
      if (resolvedAliasExe) {
        onStep?.(`Iniciando "${raw}"...`);
        try {
          return await spawnExecutableAndFocus(
            resolvedAliasExe,
            alias.args ?? [],
            raw,
            alias.hints,
          );
        } catch (err) {
          return {
            ok: false,
            erro: `Não consegui abrir "${raw}": ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }
    }

    // 4. Atalho .lnk no Menu Iniciar ou Area de Trabalho
    onStep?.(`Buscando "${raw}" nos atalhos do Windows...`);
    const shortcutPath = findStartMenuShortcut(raw);
    if (shortcutPath) {
      onStep?.(`Abrindo atalho de "${raw}"...`);
      const openError = await shell.openPath(shortcutPath);
      if (!openError) {
        return { ok: true, programa: raw, executavel: shortcutPath };
      }
    }

    // 5. App instalado via Microsoft Store / UWP (Get-StartApps)
    onStep?.(`Procurando "${raw}" nos aplicativos instalados...`);
    const startApp = await findStartAppMatch(raw);
    if (startApp) {
      onStep?.(`Iniciando "${startApp.Name}"...`);
      const child = spawn('explorer.exe', [`shell:AppsFolder\\${startApp.AppID}`], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return { ok: true, programa: startApp.Name, appId: startApp.AppID };
    }

    // 6. Tentativa direta no PATH via where.exe (sem falso positivo)
    onStep?.(`Verificando "${raw}" no PATH do sistema...`);
    const directExe = await whereCommand(raw);
    if (directExe) {
      onStep?.(`Executando "${raw}"...`);
      try {
        return await spawnExecutableAndFocus(directExe, [], raw, [normalizedWithoutExe]);
      } catch (err) {
        return {
          ok: false,
          erro: `Não consegui abrir "${raw}": ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    return {
      ok: false,
      erro: `Não encontrei o programa "${raw}" instalado neste computador.`,
    };
  };

  if (SENSITIVE_SHELL_OR_LOLBIN.has(normalizedWithoutExe)) {
    return requireConfirmation(
      `Abrir terminal/ferramenta de sistema "${raw}"`,
      executeProgramLookup,
    );
  }

  return executeProgramLookup();
}

const IGNORED_SOLUTION_DIRS = new Set([
  'node_modules',
  '.git',
  'bin',
  'obj',
  'dist',
  'dist-electron',
  'release',
  '.vs',
  'packages',
  '.next',
  'build',
]);

const SOLUTION_EXTENSIONS = ['.sln', '.slnx', '.code-workspace'];
const PROJECT_MARKERS = new Set([
  'package.json',
  'cargo.toml',
  'pyproject.toml',
  'go.mod',
  'pom.xml',
  '.git',
]);

interface SolutionCandidate {
  kind: 'solution' | 'project';
  name: string;
  normName: string;
  fullPath: string;
  solutionFileInDir?: string;
}

function scanSolutionsInDir(
  dir: string,
  depth: number,
  candidates: SolutionCandidate[],
): void {
  if (depth > 3 || !dir || !fs.existsSync(dir)) return;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  let firstSolutionInDir: string | undefined;
  let looksLikeProject = false;

  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (entry.isFile() && SOLUTION_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      const fullPath = path.join(dir, entry.name);
      if (!firstSolutionInDir) firstSolutionInDir = fullPath;
      const baseName = entry.name.replace(/\.(sln|slnx|code-workspace)$/i, '');
      candidates.push({
        kind: 'solution',
        name: entry.name,
        normName: normalizeSearchText(baseName),
        fullPath,
      });
    } else if (PROJECT_MARKERS.has(lower) || lower.endsWith('.csproj')) {
      looksLikeProject = true;
    }
  }

  if (depth >= 1 && (looksLikeProject || firstSolutionInDir)) {
    const base = path.basename(dir);
    candidates.push({
      kind: 'project',
      name: base,
      normName: normalizeSearchText(base),
      fullPath: dir,
      solutionFileInDir: firstSolutionInDir,
    });
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (IGNORED_SOLUTION_DIRS.has(entry.name.toLowerCase())) continue;
    if (entry.name.startsWith('.') && entry.name !== '.git') continue;
    scanSolutionsInDir(path.join(dir, entry.name), depth + 1, candidates);
  }
}

async function openProjectFolder(dirPath: string, solutionFileInDir?: string): Promise<Record<string, unknown>> {
  if (solutionFileInDir && fs.existsSync(solutionFileInDir)) {
    const openError = await shell.openPath(solutionFileInDir);
    if (!openError) {
      return {
        ok: true,
        tipo: 'solucao',
        nome: path.basename(solutionFileInDir),
        caminho: solutionFileInDir,
      };
    }
  }

  const vscodeExe = await resolveExecutablePath(PROGRAM_ALIASES.vscode);
  if (vscodeExe) {
    await spawnExecutableAndFocus(vscodeExe, [dirPath], path.basename(dirPath), ['code', 'visual studio code']);
    return {
      ok: true,
      tipo: 'projeto',
      nome: path.basename(dirPath),
      caminho: dirPath,
    };
  }

  const openError = await shell.openPath(dirPath);
  if (openError) {
    return { ok: false, erro: `Não consegui abrir "${dirPath}": ${openError}` };
  }
  return {
    ok: true,
    tipo: 'projeto',
    nome: path.basename(dirPath),
    caminho: dirPath,
  };
}

export async function abrirSolucao(alvo: string): Promise<Record<string, unknown>> {
  const raw = alvo.trim();
  if (!raw) {
    return { ok: false, erro: 'Informe o nome ou caminho da solução ou projeto.' };
  }

  // 1. Caminho direto para arquivo ou pasta existente
  if (isUncPath(raw)) {
    return { ok: false, erro: 'Caminhos de rede UNC não são permitidos.' };
  }
  const directCandidate =
    fs.existsSync(raw) ? raw : path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
  if ((raw.includes('\\') || raw.includes('/') || raw.includes('.')) && fs.existsSync(directCandidate)) {
    const stat = fs.statSync(directCandidate);
    if (stat.isFile()) {
      const lowerFile = directCandidate.toLowerCase();
      if (!SOLUTION_EXTENSIONS.some((ext) => lowerFile.endsWith(ext))) {
        return {
          ok: false,
          erro: 'Apenas arquivos de solução (.sln, .slnx, .code-workspace) podem ser abertos diretamente.',
        };
      }
      const openError = await shell.openPath(directCandidate);
      if (openError) {
        return { ok: false, erro: `Não consegui abrir "${directCandidate}": ${openError}` };
      }
      return {
        ok: true,
        tipo: 'solucao',
        nome: path.basename(directCandidate),
        caminho: directCandidate,
      };
    }
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(directCandidate, { withFileTypes: true });
      const slnEntry = entries.find(
        (e) => e.isFile() && SOLUTION_EXTENSIONS.some((ext) => e.name.toLowerCase().endsWith(ext)),
      );
      return openProjectFolder(
        directCandidate,
        slnEntry ? path.join(directCandidate, slnEntry.name) : undefined,
      );
    }
  }

  // 2. Busca em raizes comuns de desenvolvimento
  const home = app.getPath('home');
  const roots = Array.from(
    new Set([
      process.cwd(),
      path.dirname(process.cwd()),
      path.join(process.cwd(), 'projects'),
      path.join(home, 'source', 'repos'),
      path.join(home, 'Projects'),
      path.join(home, 'Projetos'),
      app.getPath('documents'),
      app.getPath('desktop'),
    ]),
  ).filter((r) => r && fs.existsSync(r));

  const candidates: SolutionCandidate[] = [];
  for (const root of roots) {
    scanSolutionsInDir(root, 0, candidates);
  }

  const normTarget = normalizeSearchText(
    raw.replace(/\.(sln|slnx|code-workspace)$/i, ''),
  );

  const pickBest = (kind: 'solution' | 'project'): SolutionCandidate | undefined => {
    const subset = candidates.filter((c) => c.kind === kind);
    return (
      subset.find((c) => c.normName === normTarget) ??
      subset.find((c) => c.normName.startsWith(normTarget)) ??
      subset.find((c) => c.normName.includes(normTarget))
    );
  };

  const bestSolution = pickBest('solution');
  if (bestSolution) {
    const openError = await shell.openPath(bestSolution.fullPath);
    if (openError) {
      return { ok: false, erro: `Não consegui abrir "${bestSolution.fullPath}": ${openError}` };
    }
    return {
      ok: true,
      tipo: 'solucao',
      nome: bestSolution.name,
      caminho: bestSolution.fullPath,
    };
  }

  const bestProject = pickBest('project');
  if (bestProject) {
    return openProjectFolder(bestProject.fullPath, bestProject.solutionFileInDir);
  }

  // 3. Caso o usuario tenha chamado um programa/ferramenta de "solucao"
  const programAttempt = await abrirPrograma(raw);
  if (programAttempt.ok) {
    return {
      ...programAttempt,
      tipo: 'programa',
      nome: raw,
    };
  }

  return {
    ok: false,
    erro: `Não encontrei nenhuma solução, projeto ou programa chamado "${raw}".`,
  };
}

export type MediaControlAction = 'play_pause' | 'proxima' | 'anterior' | 'parar';

export async function controlarMidia(acao: MediaControlAction): Promise<Record<string, unknown>> {
  const vkMap: Record<MediaControlAction, number> = {
    play_pause: 0xb3,
    proxima: 0xb0,
    anterior: 0xb1,
    parar: 0xb2,
  };
  const vk = vkMap[acao] ?? 0xb3;
  await winTapVirtualKey(vk, 1);
  return { ok: true, acao };
}

export type VolumeControlAction = 'aumentar' | 'diminuir' | 'mutar';

export async function ajustarVolume(
  acao: VolumeControlAction,
  passos = 3,
): Promise<Record<string, unknown>> {
  if (acao === 'mutar') {
    await winTapVirtualKey(0xad, 1);
    return { ok: true, acao: 'mutar' };
  }
  const count = Math.max(1, Math.min(15, Math.round(passos)));
  const vk = acao === 'aumentar' ? 0xaf : 0xae;
  await winTapVirtualKey(vk, count);
  return { ok: true, acao, passos: count };
}

export function lerClipboard(): Record<string, unknown> {
  const texto = clipboard.readText() ?? '';
  if (!texto.trim()) {
    return { ok: true, vazio: true, texto: '' };
  }
  return {
    ok: true,
    vazio: false,
    texto: texto.slice(0, 8000),
    tamanho: texto.length,
  };
}

export function copiarParaClipboard(texto: string): Record<string, unknown> {
  const clean = String(texto ?? '');
  if (!clean) {
    return { ok: false, erro: 'Texto vazio para copiar.' };
  }
  clipboard.writeText(clean);
  return { ok: true, tamanho: clean.length };
}

export async function minimizarTudo(): Promise<Record<string, unknown>> {
  await winKeyCombination(['WIN', 'D']);
  return { ok: true, acao: 'minimizar_tudo' };
}

export async function lerTextoSelecionado(): Promise<Record<string, unknown>> {
  await winKeyCombination(['CTRL', 'C']);
  await new Promise((r) => setTimeout(r, 120));
  const texto = clipboard.readText() ?? '';
  if (!texto.trim()) {
    return { ok: true, vazio: true, texto: '' };
  }
  return {
    ok: true,
    vazio: false,
    texto: texto.slice(0, 8000),
    tamanho: texto.length,
  };
}
