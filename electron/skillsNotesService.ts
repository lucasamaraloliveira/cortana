import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';

export interface MarkdownDocItem {
  id: string;
  filename: string;
  title: string;
  summary: string;
  content: string;
  updatedAt: string;
  filePath: string;
}

const DEFAULT_SKILLS: Array<{ filename: string; content: string }> = [
  {
    filename: 'bom-dia.md',
    content: `# Bom dia

Quando o usuário pedir um "bom dia" ou iniciar a rotina matinal:

1. Leia primeiro a nota \`agenda\` usando \`ler_nota\` para pegar os compromissos reais de hoje.
2. Nunca invente, chute ou adicione compromissos que não estejam escritos na nota \`agenda\`. Se a nota estiver vazia ou não existir, diga claramente que não há compromissos anotados.
3. Consulte a previsão do tempo atual de São Paulo usando a Busca do Google.
4. Responda em português do Brasil, de forma curta, educada e natural, trazendo:
   - Um cumprimento rápido de bom dia;
   - A previsão do tempo de São Paulo para hoje;
   - Os compromissos listados na nota \`agenda\`.
`,
  },
  {
    filename: 'criar-site.md',
    content: `# Criar site

Quando o usuário pedir para criar um site ou aplicação web usando o Claude Code:

1. Use a ferramenta \`pedir_claude_code(nome_projeto, pedido)\` passando um nome curto de pasta (ex.: \`cafeteria-aurora\`) e uma especificação completa e objetiva.
2. Inclua no pedido ao Claude Code:
   - Objetivo do site, público e clima visual;
   - Seções essenciais (hero com chamada clara, cardápio/serviços, diferenciais, depoimentos ou galeria, contato/rodapé);
   - Identidade visual (paleta de cores, tipografia, responsividade desktop e celular) em **React com Vite**;
   - Conteúdo realista em português do Brasil, sem textos genéricos ou placeholders vazios;
   - Configuração \`base: './'\` no \`vite.config\`, \`npm install\` e \`npm run build\` prontos para abrir direto.
3. Assim que chamar \`pedir_claude_code\`, avise brevemente o usuário que o Claude Code começou em segundo plano e continue conversando normalmente.
`,
  },
  {
    filename: 'responder-comentario.md',
    content: `# Responder comentário

Quando o usuário pedir para responder um comentário no YouTube:

1. Leia o comentário com atenção (na tela ou pelo Chrome da Cortana).
2. Escreva uma resposta no jeito natural do usuário: curta, simpática, direta, educada e em português do Brasil informal na medida certa, sem parecer texto automático nem usar frases longas.
3. Antes de enviar ou publicar qualquer resposta, sempre mostre e fale em voz alta exatamente o texto sugerido e peça confirmação clara do usuário.
4. Só envie depois de receber um sim claro.
`,
  },
];

const DEFAULT_NOTES: Array<{ filename: string; content: string }> = [
  {
    filename: 'agenda.md',
    content: `# Agenda de hoje

09:30: gravar vídeo
14:00: revisar roteiro do canal
17:30: reunião de alinhamento
`,
  },
];

export function getSkillsDir(): string {
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'skills');
  }
  return path.resolve(__dirname, '..', 'skills');
}

export function getNotesDir(): string {
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'notes');
  }
  return path.resolve(__dirname, '..', 'notes');
}

export function normalizeDocKey(input: string): string {
  return input
    .trim()
    .replace(/\.md$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractTitleAndSummary(filename: string, content: string): {
  title: string;
  summary: string;
} {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let title = filename.replace(/\.md$/i, '');
  let summaryLineIndex = 0;

  if (lines[0]?.startsWith('#')) {
    title = lines[0].replace(/^#+\s*/, '').trim() || title;
    summaryLineIndex = 1;
  }

  const summary = (lines[summaryLineIndex] ?? '').replace(/^[-*]\s*/, '').slice(0, 140);
  return { title, summary };
}

function readMarkdownDir(dirPath: string): MarkdownDocItem[] {
  fs.mkdirSync(dirPath, { recursive: true });
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const docs: MarkdownDocItem[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    const fullPath = path.join(dirPath, entry.name);
    try {
      const content = fs.readFileSync(fullPath, 'utf-8');
      const stat = fs.statSync(fullPath);
      const { title, summary } = extractTitleAndSummary(entry.name, content);
      docs.push({
        id: normalizeDocKey(entry.name),
        filename: entry.name,
        title,
        summary,
        content,
        updatedAt: stat.mtime.toISOString(),
        filePath: fullPath,
      });
    } catch (err) {
      console.error(`[cortana] Erro ao ler ${fullPath}:`, err);
    }
  }

  return docs.sort((a, b) => a.filename.localeCompare(b.filename, 'pt-BR'));
}

export function ensureDefaultSkillsAndNotes(): void {
  const skillsDir = getSkillsDir();
  const notesDir = getNotesDir();
  fs.mkdirSync(skillsDir, { recursive: true });
  fs.mkdirSync(notesDir, { recursive: true });

  for (const skill of DEFAULT_SKILLS) {
    const target = path.join(skillsDir, skill.filename);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, skill.content, 'utf-8');
    }
  }

  for (const note of DEFAULT_NOTES) {
    const target = path.join(notesDir, note.filename);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, note.content, 'utf-8');
    }
  }
}

export function listSkills(): MarkdownDocItem[] {
  return readMarkdownDir(getSkillsDir());
}

export function readSkill(name: string): MarkdownDocItem | null {
  const key = normalizeDocKey(name);
  if (!key) return null;
  const skills = listSkills();
  return (
    skills.find((s) => s.id === key || normalizeDocKey(s.title) === key) ??
    skills.find((s) => s.id.includes(key) || normalizeDocKey(s.title).includes(key)) ??
    null
  );
}

export function listNotes(): MarkdownDocItem[] {
  return readMarkdownDir(getNotesDir());
}

export function readNote(name: string): MarkdownDocItem | null {
  const key = normalizeDocKey(name);
  if (!key) return null;
  const notes = listNotes();
  return (
    notes.find((n) => n.id === key || normalizeDocKey(n.title) === key) ??
    notes.find((n) => n.id.includes(key) || normalizeDocKey(n.title).includes(key)) ??
    null
  );
}

export function saveNote(
  name: string,
  content: string,
  mode: 'substituir' | 'anexar' = 'substituir',
): MarkdownDocItem {
  const notesDir = getNotesDir();
  fs.mkdirSync(notesDir, { recursive: true });

  const existing = readNote(name);
  const slug = existing?.id || normalizeDocKey(name) || 'nota';
  const filename = existing?.filename || `${slug}.md`;
  const targetPath = path.join(notesDir, filename);

  let nextContent = content.trim();
  if (mode === 'anexar' && existing) {
    const prev = existing.content.trimEnd();
    nextContent = prev ? `${prev}\n${nextContent}` : nextContent;
  }

  fs.writeFileSync(targetPath, `${nextContent}\n`, 'utf-8');
  const stat = fs.statSync(targetPath);
  const { title, summary } = extractTitleAndSummary(filename, nextContent);

  return {
    id: slug,
    filename,
    title,
    summary,
    content: `${nextContent}\n`,
    updatedAt: stat.mtime.toISOString(),
    filePath: targetPath,
  };
}

export function saveSkill(
  name: string,
  content: string,
): { ok: boolean; skill?: MarkdownDocItem; list: MarkdownDocItem[]; erro?: string } {
  const cleanName = name.trim();
  const cleanContent = content.trim();
  if (!cleanName) {
    return { ok: false, list: listSkills(), erro: 'Informe o nome da skill.' };
  }
  if (!cleanContent) {
    return { ok: false, list: listSkills(), erro: 'Informe o conteúdo da skill.' };
  }

  const skillsDir = getSkillsDir();
  fs.mkdirSync(skillsDir, { recursive: true });

  const existing = readSkill(cleanName);
  const slug = existing?.id || normalizeDocKey(cleanName) || 'skill';
  const filename = existing?.filename || `${slug}.md`;
  const targetPath = path.join(skillsDir, filename);

  fs.writeFileSync(targetPath, `${cleanContent}\n`, 'utf-8');
  const stat = fs.statSync(targetPath);
  const { title, summary } = extractTitleAndSummary(filename, cleanContent);

  const skill: MarkdownDocItem = {
    id: slug,
    filename,
    title,
    summary,
    content: `${cleanContent}\n`,
    updatedAt: stat.mtime.toISOString(),
    filePath: targetPath,
  };

  return { ok: true, skill, list: listSkills() };
}

export function deleteSkill(
  idOrName: string,
): { ok: boolean; list: MarkdownDocItem[]; erro?: string } {
  const existing = readSkill(idOrName);
  if (!existing) {
    return { ok: false, list: listSkills(), erro: 'Skill não encontrada.' };
  }
  try {
    if (fs.existsSync(existing.filePath)) {
      fs.unlinkSync(existing.filePath);
    }
    return { ok: true, list: listSkills() };
  } catch (err) {
    return {
      ok: false,
      list: listSkills(),
      erro: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function openSkillsFolder(): Promise<Record<string, unknown>> {
  const dir = getSkillsDir();
  fs.mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir);
  return err ? { ok: false, erro: err } : { ok: true, pasta: dir };
}

export async function openNotesFolder(): Promise<Record<string, unknown>> {
  const dir = getNotesDir();
  fs.mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir);
  return err ? { ok: false, erro: err } : { ok: true, pasta: dir };
}
