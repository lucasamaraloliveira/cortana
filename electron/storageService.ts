import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { formatBrasiliaDateTime } from './brasiliaTime';

export interface MemoryItem {
  id: string;
  content: string;
  createdAt: string;
}

export interface SourceCitation {
  title: string;
  uri: string;
}

export interface HistoryItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sources?: SourceCitation[];
  timestamp: string;
  brasiliaDateTime?: string;
}

export interface MemorySearchMatch {
  kind: 'memory' | 'conversation';
  id: string;
  role?: 'user' | 'assistant';
  text: string;
  brasiliaDateTime: string;
  contextBefore?: string;
  contextAfter?: string;
}

export interface MemorySearchResult {
  ok: true;
  query: string;
  totalMemories: number;
  totalHistoryItems: number;
  matches: MemorySearchMatch[];
}

export type ActionStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'waiting_confirmation'
  | 'cancelled';

export interface ActionLogItem {
  id: string;
  tool: string;
  summary: string;
  detail?: string;
  status: ActionStatus;
  timestamp: string;
}

export type OrbColorTheme = 'cyan' | 'violet' | 'emerald' | 'amber';
export type OrbSizeOption = 'small' | 'medium' | 'large';

export interface CortanaSettings {
  assistantName: string;
  userName: string;
  voiceName: string;
  orbColor: OrbColorTheme;
  orbSize: OrbSizeOption;
  showCaptions: boolean;
  startWithWindows: boolean;
  wakeWordEnabled: boolean;
  updateSource: string;
  onboardingCompleted: boolean;
}

export interface WorkModeItem {
  id: string;
  name: string;
  apps: string[];
  urls: string[];
  folders: string[];
  minimizeOthers: boolean;
  muteAudio: boolean;
}

const DEFAULT_SETTINGS: CortanaSettings = {
  assistantName: 'Cortana',
  userName: '',
  voiceName: 'Aoede',
  orbColor: 'cyan',
  orbSize: 'medium',
  showCaptions: false,
  startWithWindows: false,
  wakeWordEnabled: false,
  updateSource: '',
  onboardingCompleted: false,
};

const DEFAULT_WORK_MODES: WorkModeItem[] = [
  {
    id: 'modo-trabalho',
    name: 'Modo Trabalho',
    apps: ['chrome', 'vscode'],
    urls: [],
    folders: [],
    minimizeOthers: false,
    muteAudio: false,
  },
  {
    id: 'modo-foco',
    name: 'Modo Foco',
    apps: [],
    urls: [],
    folders: [],
    minimizeOthers: true,
    muteAudio: true,
  },
  {
    id: 'modo-dev',
    name: 'Modo Dev',
    apps: ['vscode', 'terminal'],
    urls: ['https://github.com'],
    folders: [],
    minimizeOthers: false,
    muteAudio: false,
  },
];

const VALID_COLORS = new Set<OrbColorTheme>(['cyan', 'violet', 'emerald', 'amber']);
const VALID_SIZES = new Set<OrbSizeOption>(['small', 'medium', 'large']);
const VALID_VOICES = new Set([
  'Aoede',
  'Kore',
  'Leda',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
  'Orus',
]);

function sanitizeAssistantName(raw: unknown, fallback = 'Cortana'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function sanitizeUserName(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned;
}

function sanitizeVoiceName(raw: unknown, fallback = 'Aoede'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return VALID_VOICES.has(trimmed) ? trimmed : fallback;
}

const MAX_ACTION_ITEMS = 500;

const SEARCH_STOPWORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'que',
  'com',
  'para',
  'por',
  'uma',
  'uns',
  'umas',
  'sobre',
  'como',
  'qual',
  'quais',
  'foi',
  'era',
  'ser',
  'tem',
  'ter',
  'isso',
  'isto',
  'aquele',
  'aquela',
  'voce',
  'cortana',
]);

function normalizeSearchText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getMemoriesPath(): string {
  return path.join(app.getPath('userData'), 'memories.json');
}

function getHistoryPath(): string {
  return path.join(app.getPath('userData'), 'history.json');
}

function getActionsPath(): string {
  return path.join(app.getPath('userData'), 'actions.json');
}

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function readJsonArray<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (err) {
    console.error(`[cortana] Erro ao ler ${path.basename(filePath)}:`, err);
    return [];
  }
}

function writeJsonArray<T>(filePath: string, items: T[]): void {
  const serialized = JSON.stringify(items, null, 2);
  const tmpPath = `${filePath}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.writeFileSync(filePath, serialized, 'utf-8');
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Ignora falha ao remover temporario
        }
      }
    }
  } catch (err) {
    console.error(`[cortana] Erro ao salvar ${path.basename(filePath)}:`, err);
  }
}

export function getMemories(): MemoryItem[] {
  return readJsonArray<MemoryItem>(getMemoriesPath()).filter(
    (item) => typeof item?.id === 'string' && typeof item?.content === 'string',
  );
}

export function addMemory(content: string): { item: MemoryItem; list: MemoryItem[] } {
  const cleaned = content.trim();
  const list = getMemories();
  const existing = list.find((m) => m.content.trim().toLowerCase() === cleaned.toLowerCase());
  if (existing) {
    return { item: existing, list };
  }

  const item: MemoryItem = {
    id: crypto.randomUUID(),
    content: cleaned,
    createdAt: new Date().toISOString(),
  };
  const updated = [item, ...list];
  writeJsonArray(getMemoriesPath(), updated);
  return { item, list: updated };
}

export function deleteMemory(id: string): MemoryItem[] {
  const list = getMemories();
  const updated = list.filter((item) => item.id !== id);
  writeJsonArray(getMemoriesPath(), updated);
  return updated;
}

export function getHistory(): HistoryItem[] {
  return readJsonArray<HistoryItem>(getHistoryPath()).filter(
    (item) =>
      typeof item?.id === 'string' &&
      (item?.role === 'user' || item?.role === 'assistant') &&
      typeof item?.text === 'string',
  );
}

export function appendHistory(
  entry: Omit<HistoryItem, 'id' | 'timestamp'>,
): { item: HistoryItem; list: HistoryItem[] } {
  const text = entry.text.trim();
  const list = getHistory();
  if (!text) {
    const fallback: HistoryItem = list[list.length - 1] ?? {
      id: crypto.randomUUID(),
      role: entry.role,
      text: '',
      timestamp: new Date().toISOString(),
      brasiliaDateTime: formatBrasiliaDateTime(new Date()),
    };
    return { item: fallback, list };
  }

  const now = new Date();
  const last = list[list.length - 1];
  if (last && last.role === entry.role && last.text.trim() === text) {
    const lastMs = new Date(last.timestamp).getTime();
    if (Number.isFinite(lastMs) && Math.abs(now.getTime() - lastMs) < 1500) {
      return { item: last, list };
    }
  }

  const item: HistoryItem = {
    id: crypto.randomUUID(),
    role: entry.role,
    text,
    sources: entry.sources && entry.sources.length > 0 ? entry.sources : undefined,
    timestamp: now.toISOString(),
    brasiliaDateTime: formatBrasiliaDateTime(now),
  };

  // Mantem todo o historico de conversas salvo permanentemente em disco
  const updated = [...list, item];
  writeJsonArray(getHistoryPath(), updated);
  return { item, list: updated };
}

function formatContextTurn(item?: HistoryItem, assistantLabel = 'Cortana'): string | undefined {
  if (!item) return undefined;
  const label = item.role === 'user' ? 'Usuário' : assistantLabel;
  const snippet = item.text.length > 220 ? `${item.text.slice(0, 217)}...` : item.text;
  return `[${label}]: ${snippet}`;
}

export function searchPermanentMemory(query?: string, limit = 20): MemorySearchResult {
  const memories = getMemories();
  const history = getHistory();
  const assistantLabel = getSettings().assistantName;
  const safeLimit = Math.max(1, Math.min(60, Math.round(limit || 20)));
  const trimmedQuery = (query ?? '').trim();

  if (!trimmedQuery) {
    const memCap = Math.min(safeLimit, 15);
    const histCap = Math.max(1, safeLimit - Math.min(memories.length, memCap));
    const recentMemories: MemorySearchMatch[] = memories.slice(0, memCap).map((m) => ({
      kind: 'memory',
      id: m.id,
      text: m.content,
      brasiliaDateTime: formatBrasiliaDateTime(m.createdAt),
    }));

    const startIdx = Math.max(0, history.length - histCap);
    const recentHistory: MemorySearchMatch[] = [];
    for (let i = history.length - 1; i >= startIdx; i -= 1) {
      const h = history[i];
      recentHistory.push({
        kind: 'conversation',
        id: h.id,
        role: h.role,
        text: h.text,
        brasiliaDateTime: h.brasiliaDateTime ?? formatBrasiliaDateTime(h.timestamp),
        contextBefore: formatContextTurn(history[i - 1], assistantLabel),
        contextAfter: formatContextTurn(history[i + 1], assistantLabel),
      });
    }

    return {
      ok: true,
      query: trimmedQuery,
      totalMemories: memories.length,
      totalHistoryItems: history.length,
      matches: [...recentMemories, ...recentHistory].slice(0, safeLimit),
    };
  }

  const normQuery = normalizeSearchText(trimmedQuery);
  const rawTokens = normQuery
    .split(/[^a-z0-9/:.-]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const filteredTokens = rawTokens.filter((t) => !SEARCH_STOPWORDS.has(t));
  const tokens = filteredTokens.length > 0 ? filteredTokens : rawTokens;

  const scored: Array<{ score: number; order: number; match: MemorySearchMatch }> = [];

  memories.forEach((m, idx) => {
    const dt = formatBrasiliaDateTime(m.createdAt);
    const haystack = normalizeSearchText(`${m.content} ${dt}`);
    let score = 0;
    if (normQuery && haystack.includes(normQuery)) {
      score += 10;
    }
    for (const token of tokens) {
      if (haystack.includes(token)) {
        score += 3;
      }
    }
    if (score > 0) {
      scored.push({
        score: score + 1.5,
        order: memories.length - idx,
        match: {
          kind: 'memory',
          id: m.id,
          text: m.content,
          brasiliaDateTime: dt,
        },
      });
    }
  });

  history.forEach((h, idx) => {
    const dt = h.brasiliaDateTime ?? formatBrasiliaDateTime(h.timestamp);
    const haystack = normalizeSearchText(`${h.text} ${dt}`);
    let score = 0;
    if (normQuery && haystack.includes(normQuery)) {
      score += 10;
    }
    for (const token of tokens) {
      if (haystack.includes(token)) {
        score += 3;
      }
    }
    if (score > 0) {
      scored.push({
        score,
        order: idx,
        match: {
          kind: 'conversation',
          id: h.id,
          role: h.role,
          text: h.text,
          brasiliaDateTime: dt,
          contextBefore: formatContextTurn(history[idx - 1], assistantLabel),
          contextAfter: formatContextTurn(history[idx + 1], assistantLabel),
        },
      });
    }
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.order - a.order;
  });

  return {
    ok: true,
    query: trimmedQuery,
    totalMemories: memories.length,
    totalHistoryItems: history.length,
    matches: scored.slice(0, safeLimit).map((s) => s.match),
  };
}

export function clearHistory(): HistoryItem[] {
  writeJsonArray(getHistoryPath(), []);
  return [];
}

export function getActions(): ActionLogItem[] {
  return readJsonArray<ActionLogItem>(getActionsPath()).filter(
    (item) =>
      typeof item?.id === 'string' &&
      typeof item?.tool === 'string' &&
      typeof item?.summary === 'string',
  );
}

export function addAction(
  entry: Omit<ActionLogItem, 'id' | 'timestamp'>,
): { item: ActionLogItem; list: ActionLogItem[] } {
  const list = getActions();
  const item: ActionLogItem = {
    id: crypto.randomUUID(),
    tool: entry.tool,
    summary: entry.summary,
    detail: entry.detail,
    status: entry.status,
    timestamp: new Date().toISOString(),
  };

  const combined = [item, ...list];
  const updated =
    combined.length > MAX_ACTION_ITEMS ? combined.slice(0, MAX_ACTION_ITEMS) : combined;

  writeJsonArray(getActionsPath(), updated);
  return { item, list: updated };
}

export function updateAction(
  id: string,
  patch: Partial<Pick<ActionLogItem, 'status' | 'summary' | 'detail'>>,
): ActionLogItem[] {
  const list = getActions();
  const updated = list.map((item) => (item.id === id ? { ...item, ...patch } : item));
  writeJsonArray(getActionsPath(), updated);
  return updated;
}

export function clearActions(): ActionLogItem[] {
  writeJsonArray(getActionsPath(), []);
  return [];
}

export function getSettings(): CortanaSettings {
  try {
    const filePath = getSettingsPath();
    if (!fs.existsSync(filePath)) {
      return { ...DEFAULT_SETTINGS };
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<CortanaSettings>;
    return {
      assistantName: sanitizeAssistantName(raw.assistantName, DEFAULT_SETTINGS.assistantName),
      userName: sanitizeUserName(raw.userName, DEFAULT_SETTINGS.userName),
      voiceName: sanitizeVoiceName(raw.voiceName, DEFAULT_SETTINGS.voiceName),
      orbColor: raw.orbColor && VALID_COLORS.has(raw.orbColor) ? raw.orbColor : DEFAULT_SETTINGS.orbColor,
      orbSize: raw.orbSize && VALID_SIZES.has(raw.orbSize) ? raw.orbSize : DEFAULT_SETTINGS.orbSize,
      showCaptions:
        typeof raw.showCaptions === 'boolean' ? raw.showCaptions : DEFAULT_SETTINGS.showCaptions,
      startWithWindows:
        typeof raw.startWithWindows === 'boolean'
          ? raw.startWithWindows
          : DEFAULT_SETTINGS.startWithWindows,
      wakeWordEnabled:
        typeof raw.wakeWordEnabled === 'boolean'
          ? raw.wakeWordEnabled
          : DEFAULT_SETTINGS.wakeWordEnabled,
      updateSource:
        typeof raw.updateSource === 'string'
          ? raw.updateSource.trim().slice(0, 300)
          : DEFAULT_SETTINGS.updateSource,
      onboardingCompleted:
        typeof raw.onboardingCompleted === 'boolean'
          ? raw.onboardingCompleted
          : DEFAULT_SETTINGS.onboardingCompleted,
    };
  } catch (err) {
    console.error('[cortana] Erro ao ler settings.json:', err);
    return { ...DEFAULT_SETTINGS };
  }
}

export function updateSettings(patch: Partial<CortanaSettings>): CortanaSettings {
  const current = getSettings();
  const next: CortanaSettings = {
    assistantName:
      patch.assistantName !== undefined
        ? sanitizeAssistantName(patch.assistantName, current.assistantName)
        : current.assistantName,
    userName:
      patch.userName !== undefined
        ? sanitizeUserName(patch.userName, current.userName)
        : current.userName,
    voiceName:
      patch.voiceName !== undefined
        ? sanitizeVoiceName(patch.voiceName, current.voiceName)
        : current.voiceName,
    orbColor:
      patch.orbColor && VALID_COLORS.has(patch.orbColor) ? patch.orbColor : current.orbColor,
    orbSize:
      patch.orbSize && VALID_SIZES.has(patch.orbSize) ? patch.orbSize : current.orbSize,
    showCaptions:
      typeof patch.showCaptions === 'boolean' ? patch.showCaptions : current.showCaptions,
    startWithWindows:
      typeof patch.startWithWindows === 'boolean'
        ? patch.startWithWindows
        : current.startWithWindows,
    wakeWordEnabled:
      typeof patch.wakeWordEnabled === 'boolean'
        ? patch.wakeWordEnabled
        : current.wakeWordEnabled,
    updateSource:
      typeof patch.updateSource === 'string'
        ? patch.updateSource.trim().slice(0, 300)
        : current.updateSource,
    onboardingCompleted:
      typeof patch.onboardingCompleted === 'boolean'
        ? patch.onboardingCompleted
        : current.onboardingCompleted,
  };

  try {
    const filePath = getSettingsPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar settings.json:', err);
  }
  return next;
}

function getWorkModesPath(): string {
  return path.join(app.getPath('userData'), 'workModes.json');
}

function sanitizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0)
    .slice(0, 20);
}

export function getWorkModes(): WorkModeItem[] {
  const filePath = getWorkModesPath();
  if (!fs.existsSync(filePath)) {
    writeJsonArray(filePath, DEFAULT_WORK_MODES);
    return DEFAULT_WORK_MODES.map((m) => ({ ...m }));
  }
  const raw = readJsonArray<WorkModeItem>(filePath);
  return raw
    .filter((item) => typeof item?.id === 'string' && typeof item?.name === 'string')
    .map((item) => ({
      id: item.id,
      name: item.name.trim(),
      apps: sanitizeStringList(item.apps),
      urls: sanitizeStringList(item.urls),
      folders: sanitizeStringList(item.folders),
      minimizeOthers: Boolean(item.minimizeOthers),
      muteAudio: Boolean(item.muteAudio),
    }));
}

export function saveWorkMode(
  input: Omit<WorkModeItem, 'id'> & { id?: string },
): WorkModeItem[] {
  const list = getWorkModes();
  const name = (input.name ?? '').trim().slice(0, 50) || 'Novo Modo';
  const id =
    (input.id ?? '').trim() ||
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    crypto.randomUUID();

  const item: WorkModeItem = {
    id,
    name,
    apps: sanitizeStringList(input.apps),
    urls: sanitizeStringList(input.urls),
    folders: sanitizeStringList(input.folders),
    minimizeOthers: Boolean(input.minimizeOthers),
    muteAudio: Boolean(input.muteAudio),
  };

  const idx = list.findIndex((m) => m.id === id);
  const updated = idx >= 0 ? list.map((m, i) => (i === idx ? item : m)) : [...list, item];
  writeJsonArray(getWorkModesPath(), updated);
  return updated;
}

export function deleteWorkMode(id: string): WorkModeItem[] {
  const list = getWorkModes();
  const updated = list.filter((m) => m.id !== id);
  writeJsonArray(getWorkModesPath(), updated);
  return updated;
}
