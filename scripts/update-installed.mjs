import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const setupPath = path.join(rootDir, 'release', 'Cortana-Setup.exe');

console.log('[cortana-update] Gerando novo instalador...');
execFileSync(
  process.platform === 'win32' ? 'npm.cmd' : 'npm',
  ['run', 'build:installer'],
  { cwd: rootDir, stdio: 'inherit', shell: true },
);

if (!fs.existsSync(setupPath)) {
  console.error(`[cortana-update] Instalador não encontrado em: ${setupPath}`);
  process.exit(1);
}

console.log(`[cortana-update] Executando atualização silenciosa via ${setupPath} /S ...`);
const child = spawn(setupPath, ['/S'], {
  detached: true,
  stdio: 'ignore',
  windowsHide: false,
});
child.unref();
console.log('[cortana-update] Atualizador iniciado em segundo plano.');
