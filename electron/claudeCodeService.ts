import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { app } from 'electron';
import { openCortanaChrome } from './chromeService';
import { serveProjectDist } from './projectServer';
import { onEmergencyStop } from './safetyGate';

export interface ClaudeCodeDonePayload {
  ok: boolean;
  jobId: string;
  projeto: string;
  pasta: string;
  url?: string;
  resumo?: string;
  erro?: string;
}

export interface ClaudeCodeStatus {
  ativo: boolean;
  jobId?: string;
  projeto?: string;
  pasta?: string;
  ultimoPasso?: string;
}

interface ActiveClaudeJob {
  jobId: string;
  projeto: string;
  pasta: string;
  process: ChildProcess;
  ultimoPasso: string;
  cancelled: boolean;
}

let activeJob: ActiveClaudeJob | null = null;
let emergencyListenerRegistered = false;

export function getProjectsRoot(): string {
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'projects');
  }
  return path.resolve(__dirname, '..', 'projects');
}

export function ensureProjectsDir(): string {
  const root = getProjectsRoot();
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export function slugifyProjectName(raw: string): string {
  const slug = raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || `projeto-${Date.now()}`;
}

function findClaudeInPath(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('where.exe', ['claude'], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve(null);
        return;
      }
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && fs.existsSync(l));
      const exeFirst = lines.find((l) => l.toLowerCase().endsWith('.exe'));
      resolve(exeFirst ?? lines[0] ?? null);
    });
  });
}

async function resolveClaudeExecutable(): Promise<string | null> {
  const fromEnv = process.env.CLAUDE_CODE_PATH?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) {
    return fromEnv;
  }

  const fromPath = await findClaudeInPath();
  if (fromPath) {
    return fromPath;
  }

  const candidates = [
    path.join(process.env.USERPROFILE ?? '', '.local', 'bin', 'claude.exe'),
    path.join(process.env.USERPROFILE ?? '', '.claude', 'local', 'claude.exe'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'claude-code', 'claude.exe'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links', 'claude.exe'),
    path.join(process.env.APPDATA ?? '', 'npm', 'claude.cmd'),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function writeRestrictedClaudeSettings(projectDir: string): void {
  const claudeDir = path.join(projectDir, '.claude');
  fs.mkdirSync(claudeDir, { recursive: true });
  const settingsPath = path.join(claudeDir, 'settings.local.json');

  const restrictedSettings = {
    permissions: {
      allow: [
        'Read(./**)',
        'Write(./**)',
        'Edit(./**)',
        'MultiEdit(./**)',
        'Glob(./**)',
        'Grep(./**)',
        'Bash(npm *)',
        'Bash(npx *)',
        'Bash(node *)',
      ],
      deny: [
        'Read(../**)',
        'Write(../**)',
        'Edit(../**)',
        'MultiEdit(../**)',
        'Bash(git *)',
        'Bash(powershell *)',
        'Bash(pwsh *)',
        'Bash(cmd *)',
        'Bash(curl *)',
        'Bash(wget *)',
        'Bash(rm *)',
        'Bash(del *)',
        'Bash(rmdir *)',
      ],
    },
  };

  fs.writeFileSync(settingsPath, JSON.stringify(restrictedSettings, null, 2), 'utf-8');
}

function describeToolStep(toolName: string, input: Record<string, unknown>): string {
  const filePath = String(input.file_path ?? input.path ?? '');
  const baseName = filePath ? path.basename(filePath) : '';

  if (toolName === 'Write' || toolName === 'Edit' || toolName === 'MultiEdit') {
    return baseName ? `escrevendo ${baseName}` : 'editando arquivo';
  }
  if (toolName === 'Read') {
    return baseName ? `lendo ${baseName}` : 'lendo arquivo';
  }
  if (toolName === 'Glob' || toolName === 'Grep') {
    return 'inspecionando arquivos do projeto';
  }
  if (toolName === 'Bash') {
    const cmd = String(input.command ?? '').trim();
    if (cmd.includes('npm install') || cmd.includes('npm i ')) {
      return 'instalando dependências (npm)';
    }
    if (cmd.includes('build')) {
      return 'gerando build de produção';
    }
    if (cmd.includes('create-vite') || cmd.includes('vite')) {
      return 'configurando projeto React + Vite';
    }
    const shortCmd = cmd.slice(0, 38);
    return shortCmd ? `executando ${shortCmd}` : 'executando comando npm/node';
  }

  return `executando ${toolName}`;
}

function buildClaudePrompt(pedido: string): string {
  return [
    'Crie um site/aplicação web completo em React com Vite dentro desta pasta atual.',
    `Pedido do usuário: ${pedido}`,
    'Requisitos obrigatórios:',
    '1. Trabalhe SOMENTE dentro desta pasta atual do projeto e rode apenas comandos npm, npx ou node.',
    '2. Configure base: "./" no vite.config para funcionar corretamente em build estático.',
    '3. Crie uma interface moderna, responsiva e com conteúdo realista em português do Brasil.',
    '4. Instale as dependências com npm install e execute npm run build ao final, garantindo que dist/index.html seja gerado sem erros.',
    '5. Ao terminar, responda com um resumo curto (2 frases) em português do Brasil do que foi criado.',
  ].join('\n');
}

function killProcessTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () =>
      resolve(),
    );
  });
}

export function stopActiveClaudeCode(): boolean {
  if (!activeJob) return false;
  const job = activeJob;
  job.cancelled = true;
  const pid = job.process.pid;
  activeJob = null;

  if (pid) {
    void killProcessTree(pid);
  } else {
    try {
      job.process.kill('SIGTERM');
    } catch {
      // Ignora
    }
  }
  return true;
}

export function getClaudeCodeStatus(): ClaudeCodeStatus {
  if (!activeJob) {
    return { ativo: false };
  }
  return {
    ativo: true,
    jobId: activeJob.jobId,
    projeto: activeJob.projeto,
    pasta: activeJob.pasta,
    ultimoPasso: activeJob.ultimoPasso,
  };
}

export async function startClaudeCodeTask(
  nomeProjeto: string,
  pedido: string,
  callbacks: {
    onStep: (stepLabel: string, detail?: string) => void;
    onComplete: (payload: ClaudeCodeDonePayload) => void;
    onCancelled: (jobId: string, projeto: string) => void;
  },
): Promise<Record<string, unknown>> {
  if (!emergencyListenerRegistered) {
    emergencyListenerRegistered = true;
    onEmergencyStop(() => {
      stopActiveClaudeCode();
    });
  }

  if (activeJob) {
    return {
      ok: false,
      erro: `O Claude Code já está trabalhando no projeto "${activeJob.projeto}" (${activeJob.ultimoPasso}). Diga se quer esperar ou use Ctrl + Alt + P para parar.`,
    };
  }

  const claudeBin = await resolveClaudeExecutable();
  if (!claudeBin) {
    return {
      ok: false,
      erro: 'Não encontrei o Claude Code (claude) instalado neste computador. Instale ou adicione ao PATH do Windows.',
    };
  }

  const projectsRoot = ensureProjectsDir();
  const slug = slugifyProjectName(nomeProjeto);
  const projectDir = path.resolve(projectsRoot, slug);
  if (!projectDir.startsWith(projectsRoot + path.sep)) {
    return { ok: false, erro: 'Nome de projeto inválido.' };
  }

  fs.mkdirSync(projectDir, { recursive: true });
  writeRestrictedClaudeSettings(projectDir);

  const jobId = crypto.randomUUID();
  const promptText = buildClaudePrompt(pedido);

  const cliArgs = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--allowedTools',
    'Read',
    'Write',
    'Edit',
    'MultiEdit',
    'Glob',
    'Grep',
    'Bash(npm *)',
    'Bash(npx *)',
    'Bash(node *)',
  ];

  // Se for shim .cmd do npm, tenta rodar o cli.js direto com node para evitar quirks de cmd.exe e manter controle exato de PID
  let spawnCommand = claudeBin;
  let spawnArgs = cliArgs;
  let useShell = false;

  if (claudeBin.toLowerCase().endsWith('.cmd')) {
    const npmCliJs = path.join(
      path.dirname(claudeBin),
      'node_modules',
      '@anthropic-ai',
      'claude-code',
      'cli.js',
    );
    if (fs.existsSync(npmCliJs)) {
      spawnCommand = 'node';
      spawnArgs = [npmCliJs, ...cliArgs];
      useShell = false;
    } else {
      useShell = true;
    }
  }

  const child = spawn(spawnCommand, spawnArgs, {
    cwd: projectDir,
    windowsHide: true,
    shell: useShell,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const job: ActiveClaudeJob = {
    jobId,
    projeto: slug,
    pasta: projectDir,
    process: child,
    ultimoPasso: 'iniciando Claude Code',
    cancelled: false,
  };
  activeJob = job;

  // Envia o prompt via stdin para suportar múltiplas linhas e acentos sem problemas de escape no Windows
  try {
    child.stdin.write(promptText, 'utf-8');
    child.stdin.end();
  } catch {
    // Ignora se stdin fechar
  }

  let stdoutBuffer = '';
  let stderrOutput = '';
  let finalResultText = '';

  child.stdout.on('data', (chunk: Buffer) => {
    if (job.cancelled) return;
    stdoutBuffer += chunk.toString('utf-8');
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      try {
        const parsed = JSON.parse(line) as {
          type?: string;
          subtype?: string;
          result?: string;
          is_error?: boolean;
          message?: {
            content?: Array<{
              type?: string;
              name?: string;
              input?: Record<string, unknown>;
              text?: string;
            }>;
          };
        };

        if (parsed.type === 'assistant' && Array.isArray(parsed.message?.content)) {
          for (const block of parsed.message.content) {
            if (block.type === 'tool_use' && block.name) {
              const step = describeToolStep(block.name, block.input ?? {});
              job.ultimoPasso = step;
              callbacks.onStep(`Claude Code: ${step}`);
            }
          }
        } else if (parsed.type === 'result' && typeof parsed.result === 'string') {
          finalResultText = parsed.result.trim();
        }
      } catch {
        // Ignora linha nao-JSON
      }
    }
  });

  child.stderr.on('data', (chunk: Buffer) => {
    stderrOutput += chunk.toString('utf-8');
    if (stderrOutput.length > 4000) {
      stderrOutput = stderrOutput.slice(-4000);
    }
  });

  child.on('error', (err) => {
    if (activeJob?.jobId === jobId) {
      activeJob = null;
    }
    if (job.cancelled) return;
    callbacks.onComplete({
      ok: false,
      jobId,
      projeto: slug,
      pasta: projectDir,
      erro: `Falha ao iniciar o Claude Code: ${err.message}`,
    });
  });

  child.on('close', (code) => {
    if (activeJob?.jobId === jobId) {
      activeJob = null;
    }

    if (job.cancelled) {
      callbacks.onCancelled(jobId, slug);
      return;
    }

    const distDir = path.join(projectDir, 'dist');
    const indexHtml = path.join(distDir, 'index.html');

    if (code === 0 && fs.existsSync(indexHtml)) {
      void (async () => {
        try {
          callbacks.onStep('Abrindo site pronto no Chrome da Cortana...');
          const previewUrl = await serveProjectDist(distDir);
          await openCortanaChrome(previewUrl);
          callbacks.onComplete({
            ok: true,
            jobId,
            projeto: slug,
            pasta: projectDir,
            url: previewUrl,
            resumo:
              finalResultText ||
              `Site "${slug}" criado em React + Vite, compilado e aberto no Chrome da Cortana.`,
          });
        } catch (err) {
          callbacks.onComplete({
            ok: false,
            jobId,
            projeto: slug,
            pasta: projectDir,
            erro: `O build terminou, mas falhou ao abrir no Chrome: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      })();
    } else {
      const detailError =
        finalResultText ||
        stderrOutput.trim().split(/\r?\n/).slice(-3).join(' ') ||
        `O Claude Code encerrou com código ${code ?? 'desconhecido'} sem gerar dist/index.html.`;

      callbacks.onComplete({
        ok: false,
        jobId,
        projeto: slug,
        pasta: projectDir,
        erro: detailError.slice(0, 320),
      });
    }
  });

  return {
    ok: true,
    iniciado: true,
    jobId,
    projeto: slug,
    pasta: projectDir,
  };
}
