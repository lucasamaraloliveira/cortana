import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { app } from 'electron';

export interface ApiKeySummary {
  id: string;
  label: string;
  masked: string;
  source: 'env' | 'panel';
  status: 'active' | 'cooldown';
  cooldownUntil?: string;
  reason?: string;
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

const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000;
const cooldownMap = new Map<string, { until: number; reason: string }>();

function getUserKeysPath(): string {
  return path.join(app.getPath('userData'), 'api-keys.json');
}

function maskKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 10) {
    return '***';
  }
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function readStoredUserKeys(): StoredUserKey[] {
  try {
    const filePath = getUserKeysPath();
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    return Array.isArray(parsed)
      ? (parsed as StoredUserKey[]).filter(
          (item) => typeof item?.id === 'string' && typeof item?.key === 'string',
        )
      : [];
  } catch (err) {
    console.error('[cortana] Erro ao ler api-keys.json:', err);
    return [];
  }
}

function writeStoredUserKeys(items: StoredUserKey[]): void {
  try {
    const filePath = getUserKeysPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar api-keys.json:', err);
  }
}

function loadEnvCandidateKeys(): string[] {
  const envDirs = [
    process.env.PORTABLE_EXECUTABLE_DIR,
    path.dirname(process.execPath),
    app.getPath('userData'),
    process.cwd(),
  ].filter((d): d is string => Boolean(d && d.trim()));

  for (const dir of envDirs) {
    const envPath = path.resolve(dir, '.env');
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false, quiet: true });
    }
  }

  const collected: string[] = [];
  const single = process.env.GEMINI_API_KEY?.trim();
  if (single) {
    collected.push(single);
  }

  const multi = process.env.GEMINI_API_KEYS?.trim();
  if (multi) {
    for (const part of multi.split(/[\r\n,;]+/)) {
      const k = part.trim();
      if (k) collected.push(k);
    }
  }

  return collected;
}

export function getAllConfiguredKeys(): ResolvedApiKey[] {
  const seenKeys = new Set<string>();
  const result: ResolvedApiKey[] = [];

  const envKeys = loadEnvCandidateKeys();
  envKeys.forEach((rawKey, idx) => {
    if (seenKeys.has(rawKey)) return;
    seenKeys.add(rawKey);
    result.push({
      id: `env-${idx + 1}`,
      label: idx === 0 ? 'Chave principal (.env)' : `Chave reserva ${idx} (.env)`,
      key: rawKey,
      masked: maskKey(rawKey),
      source: 'env',
    });
  });

  const panelKeys = readStoredUserKeys();
  for (const item of panelKeys) {
    const trimmed = item.key.trim();
    if (!trimmed || seenKeys.has(trimmed)) continue;
    seenKeys.add(trimmed);
    result.push({
      id: item.id,
      label: item.label.trim() || 'Chave adicionada no painel',
      key: trimmed,
      masked: maskKey(trimmed),
      source: 'panel',
    });
  }

  return result;
}

function getActiveCooldown(keyId: string): { until: number; reason: string } | null {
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
  durationMs = DEFAULT_COOLDOWN_MS,
): void {
  if (!keyId) return;
  cooldownMap.set(keyId, {
    until: Date.now() + durationMs,
    reason,
  });
}

export function resetAllKeyCooldowns(): void {
  cooldownMap.clear();
}

export function listMaskedKeys(): ApiKeySummary[] {
  return getAllConfiguredKeys().map((item) => {
    const cd = getActiveCooldown(item.id);
    return {
      id: item.id,
      label: item.label,
      masked: item.masked,
      source: item.source,
      status: cd ? 'cooldown' : 'active',
      cooldownUntil: cd ? new Date(cd.until).toISOString() : undefined,
      reason: cd?.reason,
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

  const existing = getAllConfiguredKeys().find((k) => k.key === cleaned);
  if (existing) {
    cooldownMap.delete(existing.id);
    return { ok: true, list: listMaskedKeys() };
  }

  const stored = readStoredUserKeys();
  const nextLabel = label?.trim() || `Chave reserva ${stored.length + 1}`;
  const updated: StoredUserKey[] = [
    ...stored,
    {
      id: crypto.randomUUID(),
      label: nextLabel,
      key: cleaned,
      addedAt: new Date().toISOString(),
    },
  ];

  writeStoredUserKeys(updated);
  return { ok: true, list: listMaskedKeys() };
}

export function removeUserApiKey(id: string): ApiKeySummary[] {
  cooldownMap.delete(id);
  const stored = readStoredUserKeys();
  const updated = stored.filter((item) => item.id !== id);
  writeStoredUserKeys(updated);
  return listMaskedKeys();
}
