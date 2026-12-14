import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { app } from 'electron';
import { getSettings } from './storageService';

export interface UpdateCheckResult {
  ok: boolean;
  available: boolean;
  currentVersion: string;
  installerPath?: string;
  updatedAt?: string;
  sourceLabel?: string;
  erro?: string;
}

const DEFAULT_DEV_RELEASE_DIR = path.resolve(__dirname, '..', 'release');
const INSTALLER_FILENAME = 'Cortana-Setup.exe';

function resolveLocalInstallerCandidate(rawSource?: string): string | null {
  const candidates: string[] = [];
  const trimmed = (rawSource ?? '').trim();

  if (trimmed && !/^https?:\/\//i.test(trimmed)) {
    if (trimmed.toLowerCase().endsWith('.exe')) {
      candidates.push(trimmed);
    } else {
      candidates.push(path.join(trimmed, INSTALLER_FILENAME));
    }
  }

  candidates.push(path.join(DEFAULT_DEV_RELEASE_DIR, INSTALLER_FILENAME));
  candidates.push(path.join(path.dirname(process.execPath), INSTALLER_FILENAME));

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignora caminho inacessível
    }
  }
  return null;
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function fetchJsonUrl(url: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https://') ? https : http;
    const req = mod.get(url, { timeout: 8000 }, (res) => {
      if (res.statusCode && res.statusCode >= 400) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data) as Record<string, unknown>);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Timeout ao verificar atualização remota.'));
    });
  });
}

export async function checkForAppUpdate(customSource?: string): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion() || '1.0.0';
  const configuredSource = (customSource ?? getSettings().updateSource ?? '').trim();

  if (configuredSource && /^https?:\/\//i.test(configuredSource)) {
    try {
      const manifestUrl = configuredSource.endsWith('.json')
        ? configuredSource
        : `${configuredSource.replace(/\/+$/, '')}/latest.json`;
      const manifest = await fetchJsonUrl(manifestUrl);
      const remoteVersion = String(manifest.version ?? '');
      const downloadUrl = String(manifest.url ?? '');
      const hasNewer =
        Boolean(remoteVersion) && compareSemver(remoteVersion, currentVersion) > 0;
      return {
        ok: true,
        available: hasNewer && Boolean(downloadUrl),
        currentVersion,
        installerPath: downloadUrl || undefined,
        updatedAt: typeof manifest.releaseDate === 'string' ? manifest.releaseDate : undefined,
        sourceLabel: manifestUrl,
      };
    } catch (err) {
      return {
        ok: false,
        available: false,
        currentVersion,
        erro: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const localInstaller = resolveLocalInstallerCandidate(configuredSource);
  if (!localInstaller) {
    return {
      ok: true,
      available: false,
      currentVersion,
      sourceLabel: configuredSource || DEFAULT_DEV_RELEASE_DIR,
    };
  }

  try {
    const installerStat = fs.statSync(localInstaller);
    const currentExecStat = fs.existsSync(process.execPath) ? fs.statSync(process.execPath) : null;
    // Margem de 60s para evitar falso positivo logo após instalar
    const available = app.isPackaged && currentExecStat
      ? installerStat.mtimeMs > currentExecStat.mtimeMs + 60_000
      : false;

    return {
      ok: true,
      available,
      currentVersion,
      installerPath: localInstaller,
      updatedAt: installerStat.mtime.toISOString(),
      sourceLabel: localInstaller,
    };
  } catch (err) {
    return {
      ok: false,
      available: false,
      currentVersion,
      erro: err instanceof Error ? err.message : String(err),
    };
  }
}

export function applyAppUpdate(
  installerPath: string,
  silent = true,
): { ok: boolean; erro?: string } {
  const clean = (installerPath ?? '').trim();
  if (!clean) {
    return { ok: false, erro: 'Caminho do instalador não informado.' };
  }

  if (/^https?:\/\//i.test(clean)) {
    return {
      ok: false,
      erro: 'Baixe o instalador remoto pelo navegador ou informe uma pasta local do Cortana-Setup.exe.',
    };
  }

  if (!clean.toLowerCase().endsWith('.exe') || !fs.existsSync(clean)) {
    return { ok: false, erro: `Instalador não encontrado em: ${clean}` };
  }

  try {
    const args = silent ? ['/S'] : [];
    const child = spawn(clean, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();

    setTimeout(() => {
      app.quit();
    }, 400);

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      erro: err instanceof Error ? err.message : String(err),
    };
  }
}
