import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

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
  voiceName: string;
  orbColor: OrbColorTheme;
  orbSize: OrbSizeOption;
}

const DEFAULT_SETTINGS: CortanaSettings = {
  voiceName: 'Aoede',
  orbColor: 'cyan',
  orbSize: 'medium',
};

const VALID_COLORS = new Set<OrbColorTheme>(['cyan', 'violet', 'emerald', 'amber']);
const VALID_SIZES = new Set<OrbSizeOption>(['small', 'medium', 'large']);

const MAX_HISTORY_ITEMS = 300;
const MAX_ACTION_ITEMS = 300;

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
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf-8');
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
  const item: HistoryItem = {
    id: crypto.randomUUID(),
    role: entry.role,
    text,
    sources: entry.sources && entry.sources.length > 0 ? entry.sources : undefined,
    timestamp: new Date().toISOString(),
  };

  const combined = [...list, item];
  const updated =
    combined.length > MAX_HISTORY_ITEMS
      ? combined.slice(combined.length - MAX_HISTORY_ITEMS)
      : combined;

  writeJsonArray(getHistoryPath(), updated);
  return { item, list: updated };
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
      voiceName:
        typeof raw.voiceName === 'string' && raw.voiceName.trim()
          ? raw.voiceName.trim()
          : DEFAULT_SETTINGS.voiceName,
      orbColor: raw.orbColor && VALID_COLORS.has(raw.orbColor) ? raw.orbColor : DEFAULT_SETTINGS.orbColor,
      orbSize: raw.orbSize && VALID_SIZES.has(raw.orbSize) ? raw.orbSize : DEFAULT_SETTINGS.orbSize,
    };
  } catch (err) {
    console.error('[cortana] Erro ao ler settings.json:', err);
    return { ...DEFAULT_SETTINGS };
  }
}

export function updateSettings(patch: Partial<CortanaSettings>): CortanaSettings {
  const current = getSettings();
  const next: CortanaSettings = {
    voiceName:
      typeof patch.voiceName === 'string' && patch.voiceName.trim()
        ? patch.voiceName.trim()
        : current.voiceName,
    orbColor:
      patch.orbColor && VALID_COLORS.has(patch.orbColor) ? patch.orbColor : current.orbColor,
    orbSize:
      patch.orbSize && VALID_SIZES.has(patch.orbSize) ? patch.orbSize : current.orbSize,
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
