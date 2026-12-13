import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { app, safeStorage } from 'electron';
import { getBrasiliaClock } from './brasiliaTime';

export type CooldownKind = 'quota' | 'auth';

export interface KeyUsageStats {
  dateKey: string;
  requestsToday: number;
  liveSessionsToday: number;
  computerUseCallsToday: number;
  quotaHitsToday: number;
  totalRequests: number;
  lastUsedAt?: string;
  dailyLimit?: number;
}

export interface ApiKeySummary {
  id: string;
  label: string;
  masked: string;
  source: 'env' | 'panel';
  status: 'active' | 'cooldown';
  cooldownKind?: CooldownKind;
  cooldownUntil?: string;
  reason?: string;
  isPreferred?: boolean;
  isCurrentSession?: boolean;
  usage: KeyUsageStats;
}

export interface ResolvedApiKey {
  id: string;
  label: string;
  key: string;
  masked: string;
  source: 'env' | 'panel';
}

interface StoredUserKey {
  id: string;
  label: string;
  key: string;
  addedAt: string;
}

interface PersistedUserKey {
  id: string;
  label: string;
  key?: string;
  encryptedKey?: string;
  addedAt: string;
}

interface KeyPoolMeta {
  preferredKeyId?: string;
}

const INITIAL_ENV_SINGLE = process.env.GEMINI_API_KEY?.trim() || undefined;
const INITIAL_ENV_MULTI = process.env.GEMINI_API_KEYS?.trim() || undefined;

const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000;
const cooldownMap = new Map<string, { until: number; reason: string; kind: CooldownKind }>();
let currentActiveKeyId: string | null = null;
const keyPoolListeners = new Set<(list: ApiKeySummary[]) => void>();

function notifyKeyPoolChanged(): void {
  if (keyPoolListeners.size === 0) return;
  const list = listMaskedKeys();
  for (const listener of keyPoolListeners) {
    try {
      listener(list);
    } catch {
      // Ignora erros de ouvintes
    }
  }
}

export function onKeyPoolChanged(listener: (list: ApiKeySummary[]) => void): () => void {
  keyPoolListeners.add(listener);
  return () => {
    keyPoolListeners.delete(listener);
  };
}

function getUserKeysPath(): string {
  return path.join(app.getPath('userData'), 'api-keys.json');
}

function getKeyMetaPath(): string {
  return path.join(app.getPath('userData'), 'api-keys-meta.json');
}

function getKeyUsagePath(): string {
  return path.join(app.getPath('userData'), 'api-keys-usage.json');
}

function todayDateKey(): string {
  return getBrasiliaClock().dateKey;
}

function createEmptyUsage(dateKey = todayDateKey()): KeyUsageStats {
  return {
    dateKey,
    requestsToday: 0,
    liveSessionsToday: 0,
    computerUseCallsToday: 0,
    quotaHitsToday: 0,
    totalRequests: 0,
  };
}

function readUsageMap(): Record<string, KeyUsageStats> {
  try {
    const filePath = getKeyUsagePath();
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const today = todayDateKey();
    const out: Record<string, KeyUsageStats> = {};
    for (const [id, raw] of Object.entries(parsed as Record<string, Partial<KeyUsageStats>>)) {
      if (!raw || typeof raw !== 'object') continue;
      const sameDay = raw.dateKey === today;
      out[id] = {
        dateKey: today,
        requestsToday: sameDay && typeof raw.requestsToday === 'number' ? raw.requestsToday : 0,
        liveSessionsToday: sameDay && typeof raw.liveSessionsToday === 'number' ? raw.liveSessionsToday : 0,
        computerUseCallsToday:
          sameDay && typeof raw.computerUseCallsToday === 'number' ? raw.computerUseCallsToday : 0,
        quotaHitsToday: sameDay && typeof raw.quotaHitsToday === 'number' ? raw.quotaHitsToday : 0,
        totalRequests: typeof raw.totalRequests === 'number' ? raw.totalRequests : 0,
        lastUsedAt: typeof raw.lastUsedAt === 'string' ? raw.lastUsedAt : undefined,
        dailyLimit:
          typeof raw.dailyLimit === 'number' && Number.isFinite(raw.dailyLimit) && raw.dailyLimit > 0
            ? Math.round(raw.dailyLimit)
            : undefined,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeUsageMap(map: Record<string, KeyUsageStats>): void {
  try {
    const filePath = getKeyUsagePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(map, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar api-keys-usage.json:', err);
  }
}

export function setCurrentActiveKeyId(keyId: string | null): void {
  const next = keyId?.trim() || null;
  if (currentActiveKeyId === next) return;
  currentActiveKeyId = next;
  notifyKeyPoolChanged();
}

export function recordKeyUsage(keyId: string, kind: 'live_session' | 'computer_use'): void {
  if (!keyId) return;
  const map = readUsageMap();
  const today = todayDateKey();
  const current = map[keyId] ?? createEmptyUsage(today);
  current.dateKey = today;
  current.requestsToday += 1;
  current.totalRequests += 1;
  if (kind === 'live_session') {
    current.liveSessionsToday += 1;
  } else {
    current.computerUseCallsToday += 1;
  }
  current.lastUsedAt = new Date().toISOString();
  map[keyId] = current;
  writeUsageMap(map);
  notifyKeyPoolChanged();
}

export function setKeyDailyLimit(keyId: string, limit: number | null): ApiKeySummary[] {
  if (!keyId) return listMaskedKeys();
  const map = readUsageMap();
  const today = todayDateKey();
  const current = map[keyId] ?? createEmptyUsage(today);
  if (limit !== null && Number.isFinite(limit) && limit > 0) {
    current.dailyLimit = Math.round(limit);
  } else {
    delete current.dailyLimit;
  }
  map[keyId] = current;
  writeUsageMap(map);
  const list = listMaskedKeys();
  notifyKeyPoolChanged();
  return list;
}

export function resetKeyUsageStats(keyId?: string): ApiKeySummary[] {
  const map = readUsageMap();
  const today = todayDateKey();
  if (keyId) {
    const prevLimit = map[keyId]?.dailyLimit;
    map[keyId] = { ...createEmptyUsage(today), ...(prevLimit ? { dailyLimit: prevLimit } : {}) };
  } else {
    for (const id of Object.keys(map)) {
      const prevLimit = map[id]?.dailyLimit;
      map[id] = { ...createEmptyUsage(today), ...(prevLimit ? { dailyLimit: prevLimit } : {}) };
    }
  }
  writeUsageMap(map);
  const list = listMaskedKeys();
  notifyKeyPoolChanged();
  return list;
}

function maskKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 10) {
    return '***';
  }
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function canUseSafeStorage(): boolean {
  try {
    return typeof safeStorage?.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function readStoredUserKeys(): StoredUserKey[] {
  try {
    const filePath = getUserKeysPath();
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    if (!Array.isArray(parsed)) return [];

    const encryptionReady = canUseSafeStorage();
    const result: StoredUserKey[] = [];
    let needsMigration = false;

    for (const rawItem of parsed as PersistedUserKey[]) {
      if (typeof rawItem?.id !== 'string') continue;
      let resolvedKey = '';

      if (typeof rawItem.encryptedKey === 'string' && rawItem.encryptedKey.trim()) {
        if (encryptionReady) {
          try {
            resolvedKey = safeStorage
              .decryptString(Buffer.from(rawItem.encryptedKey, 'base64'))
              .trim();
          } catch (err) {
            console.error('[cortana] Erro ao descriptografar chave salva:', err);
          }
        }
      } else if (typeof rawItem.key === 'string' && rawItem.key.trim()) {
        resolvedKey = rawItem.key.trim();
        if (encryptionReady) {
          needsMigration = true;
        }
      }

      if (resolvedKey) {
        result.push({
          id: rawItem.id,
          label: typeof rawItem.label === 'string' ? rawItem.label : 'Chave adicionada no painel',
          key: resolvedKey,
          addedAt: typeof rawItem.addedAt === 'string' ? rawItem.addedAt : new Date().toISOString(),
        });
      }
    }

    if (needsMigration && result.length > 0) {
      writeStoredUserKeys(result);
    }

    return result;
  } catch (err) {
    console.error('[cortana] Erro ao ler api-keys.json:', err);
    return [];
  }
}

function writeStoredUserKeys(items: StoredUserKey[]): void {
  try {
    const filePath = getUserKeysPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const encryptionReady = canUseSafeStorage();
    const serialized: PersistedUserKey[] = items.map((item) => {
      if (encryptionReady) {
        return {
          id: item.id,
          label: item.label,
          encryptedKey: safeStorage.encryptString(item.key).toString('base64'),
          addedAt: item.addedAt,
        };
      }
      return {
        id: item.id,
        label: item.label,
        key: item.key,
        addedAt: item.addedAt,
      };
    });
    fs.writeFileSync(filePath, JSON.stringify(serialized, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar api-keys.json:', err);
  }
}

function readKeyPoolMeta(): KeyPoolMeta {
  try {
    const filePath = getKeyMetaPath();
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    if (parsed && typeof parsed === 'object') {
      const preferredKeyId = (parsed as KeyPoolMeta).preferredKeyId;
      return typeof preferredKeyId === 'string' && preferredKeyId.trim()
        ? { preferredKeyId: preferredKeyId.trim() }
        : {};
    }
    return {};
  } catch {
    return {};
  }
}

function writeKeyPoolMeta(meta: KeyPoolMeta): void {
  try {
    const filePath = getKeyMetaPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(meta, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar api-keys-meta.json:', err);
  }
}

function parseMultiKeys(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[\r\n,;]+/)
    .map((part) => part.trim())
    .filter((k) => k.length > 0);
}

function loadEnvCandidateKeys(): string[] {
  const envDirs = [
    process.env.PORTABLE_EXECUTABLE_DIR,
    path.dirname(process.execPath),
    app.getPath('userData'),
    process.cwd(),
  ].filter((d): d is string => Boolean(d && d.trim()));

  const collected: string[] = [];

  for (const dir of envDirs) {
    const envPath = path.resolve(dir, '.env');
    if (!fs.existsSync(envPath)) continue;
    try {
      const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf-8'));
      const single = parsed.GEMINI_API_KEY?.trim();
      if (single) collected.push(single);
      collected.push(...parseMultiKeys(parsed.GEMINI_API_KEYS));
    } catch (err) {
      console.error(`[cortana] Erro ao ler ${envPath}:`, err);
    }
  }

  if (INITIAL_ENV_SINGLE) {
    collected.push(INITIAL_ENV_SINGLE);
  }
  collected.push(...parseMultiKeys(INITIAL_ENV_MULTI));

  return collected;
}

export function getAllConfiguredKeys(): ResolvedApiKey[] {
  const seenKeys = new Set<string>();
  const panelList: ResolvedApiKey[] = [];
  const envList: ResolvedApiKey[] = [];

  // Chaves adicionadas no Painel (da mais recente para a mais antiga quando ordenadas por addedAt)
  const panelKeys = [...readStoredUserKeys()].sort((a, b) => {
    const ta = Date.parse(a.addedAt || '') || 0;
    const tb = Date.parse(b.addedAt || '') || 0;
    return tb - ta;
  });

  for (const item of panelKeys) {
    const trimmed = item.key.trim();
    if (!trimmed || seenKeys.has(trimmed)) continue;
    seenKeys.add(trimmed);
    panelList.push({
      id: item.id,
      label: item.label.trim() || 'Chave adicionada no painel',
      key: trimmed,
      masked: maskKey(trimmed),
      source: 'panel',
    });
  }

  const envKeys = loadEnvCandidateKeys();
  let envCounter = 0;
  for (const rawKey of envKeys) {
    if (seenKeys.has(rawKey)) continue;
    seenKeys.add(rawKey);
    envCounter += 1;
    envList.push({
      id: `env-${envCounter}`,
      label: envCounter === 1 ? 'Chave principal (.env)' : `Chave reserva ${envCounter - 1} (.env)`,
      key: rawKey,
      masked: maskKey(rawKey),
      source: 'env',
    });
  }

  const combined = [...panelList, ...envList];
  const { preferredKeyId } = readKeyPoolMeta();

  if (preferredKeyId) {
    const idx = combined.findIndex((item) => item.id === preferredKeyId);
    if (idx > 0) {
      const [preferred] = combined.splice(idx, 1);
      combined.unshift(preferred);
    }
  }

  return combined;
}

function getActiveCooldown(
  keyId: string,
): { until: number; reason: string; kind: CooldownKind } | null {
  const entry = cooldownMap.get(keyId);
  if (!entry) return null;
  if (Date.now() >= entry.until) {
    cooldownMap.delete(keyId);
    return null;
  }
  return entry;
}

export function getAvailableKeys(): ResolvedApiKey[] {
  const all = getAllConfiguredKeys();
  return all.filter((item) => !getActiveCooldown(item.id));
}

export function getAvailableKey(): ResolvedApiKey | null {
  return getAvailableKeys()[0] ?? null;
}

export function getPrimaryApiKeyForBackend(): string | undefined {
  return getAvailableKey()?.key ?? getAllConfiguredKeys()[0]?.key;
}

export function markKeyCooldown(
  keyId: string,
  reason: string,
  kind: CooldownKind = 'quota',
  durationMs = DEFAULT_COOLDOWN_MS,
): void {
  if (!keyId) return;
  cooldownMap.set(keyId, {
    until: Date.now() + durationMs,
    reason,
    kind,
  });
  if (currentActiveKeyId === keyId) {
    currentActiveKeyId = null;
  }
  if (kind === 'quota') {
    const map = readUsageMap();
    const today = todayDateKey();
    const current = map[keyId] ?? createEmptyUsage(today);
    current.dateKey = today;
    current.quotaHitsToday += 1;
    map[keyId] = current;
    writeUsageMap(map);
  }
  notifyKeyPoolChanged();
}

export function resetAllKeyCooldowns(): void {
  cooldownMap.clear();
  notifyKeyPoolChanged();
}

export function setPreferredApiKey(id: string): ApiKeySummary[] {
  const cleanedId = id.trim();
  if (cleanedId) {
    cooldownMap.delete(cleanedId);
    const exists = getAllConfiguredKeys().some((k) => k.id === cleanedId);
    if (exists) {
      writeKeyPoolMeta({ preferredKeyId: cleanedId });
    }
  }
  return listMaskedKeys();
}

export function listMaskedKeys(): ApiKeySummary[] {
  const all = getAllConfiguredKeys();
  const { preferredKeyId } = readKeyPoolMeta();
  const usageMap = readUsageMap();
  const today = todayDateKey();

  return all.map((item, idx) => {
    const cd = getActiveCooldown(item.id);
    const isPreferred = preferredKeyId ? item.id === preferredKeyId : idx === 0;
    const usage = usageMap[item.id] ?? createEmptyUsage(today);
    return {
      id: item.id,
      label: item.label,
      masked: item.masked,
      source: item.source,
      status: cd ? 'cooldown' : 'active',
      cooldownKind: cd?.kind,
      cooldownUntil: cd ? new Date(cd.until).toISOString() : undefined,
      reason: cd?.reason,
      isPreferred,
      isCurrentSession: currentActiveKeyId === item.id,
      usage,
    };
  });
}

export function addUserApiKey(
  rawKey: string,
  label?: string,
): { ok: boolean; list: ApiKeySummary[]; erro?: string } {
  const cleaned = rawKey.trim();
  if (!cleaned || cleaned.length < 16) {
    return {
      ok: false,
      list: listMaskedKeys(),
      erro: 'Chave inválida. Cole a chave completa do Gemini (ex.: AIza...).',
    };
  }

  const stored = readStoredUserKeys();
  const existingPanel = stored.find((k) => k.key.trim() === cleaned);
  if (existingPanel) {
    cooldownMap.delete(existingPanel.id);
    if (label?.trim()) {
      existingPanel.label = label.trim();
      writeStoredUserKeys(stored);
    }
    writeKeyPoolMeta({ preferredKeyId: existingPanel.id });
    return { ok: true, list: listMaskedKeys() };
  }

  const existingAll = getAllConfiguredKeys().find((k) => k.key === cleaned);
  if (existingAll) {
    cooldownMap.delete(existingAll.id);
    writeKeyPoolMeta({ preferredKeyId: existingAll.id });
    return { ok: true, list: listMaskedKeys() };
  }

  const nextId = crypto.randomUUID();
  const nextLabel = label?.trim() || `Chave reserva ${stored.length + 1}`;
  const updated: StoredUserKey[] = [
    {
      id: nextId,
      label: nextLabel,
      key: cleaned,
      addedAt: new Date().toISOString(),
    },
    ...stored,
  ];

  writeStoredUserKeys(updated);
  cooldownMap.delete(nextId);
  writeKeyPoolMeta({ preferredKeyId: nextId });
  return { ok: true, list: listMaskedKeys() };
}

export function removeUserApiKey(id: string): ApiKeySummary[] {
  cooldownMap.delete(id);
  const stored = readStoredUserKeys();
  const updated = stored.filter((item) => item.id !== id);
  writeStoredUserKeys(updated);

  const meta = readKeyPoolMeta();
  if (meta.preferredKeyId === id) {
    writeKeyPoolMeta({});
  }

  return listMaskedKeys();
}
