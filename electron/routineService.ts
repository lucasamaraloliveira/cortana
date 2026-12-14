import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { addDaysToDateKey, getBrasiliaClock } from './brasiliaTime';
import { normalizeDocKey, readNote, readSkill } from './skillsNotesService';

export interface RoutineItem {
  id: string;
  title: string;
  prompt: string;
  scheduleType: 'daily' | 'once';
  time: string;
  onceDate?: string;
  skillName?: string;
  noteName?: string;
  enabled: boolean;
  lastRunKey?: string;
  lastRunAt?: string;
  createdAt: string;
}

export interface RoutineExecutionPayload {
  routine: RoutineItem;
  skillContent?: string;
  noteContent?: string;
  trigger: 'scheduled' | 'manual';
}

export interface CreateRoutineInput {
  title: string;
  prompt: string;
  time: string;
  scheduleType?: 'daily' | 'once';
  onceDate?: string;
  skillName?: string;
  noteName?: string;
}

function getRoutinesPath(): string {
  return path.join(app.getPath('userData'), 'routines.json');
}

function readRoutinesFile(): RoutineItem[] {
  try {
    const filePath = getRoutinesPath();
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    return Array.isArray(parsed)
      ? (parsed as RoutineItem[]).filter(
          (item) => typeof item?.id === 'string' && typeof item?.time === 'string',
        )
      : [];
  } catch (err) {
    console.error('[cortana] Erro ao ler routines.json:', err);
    return [];
  }
}

function writeRoutinesFile(items: RoutineItem[]): void {
  try {
    const filePath = getRoutinesPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf-8');
  } catch (err) {
    console.error('[cortana] Erro ao salvar routines.json:', err);
  }
}

export function formatLocalDate(date: Date): string {
  return getBrasiliaClock(date).dateKey;
}

export function formatLocalTime(date: Date): string {
  return getBrasiliaClock(date).timeHM;
}

export function normalizeRoutineTime(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;

  if (lower.includes('meio-dia') || lower.includes('meio dia')) return '12:00';
  if (lower.includes('meia-noite') || lower.includes('meia noite')) return '00:00';

  const match = /(\d{1,2})\s*(?::|h)?\s*(\d{2})?/i.exec(lower);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return null;
  }

  if ((lower.includes('tarde') || lower.includes('noite') || lower.includes('pm')) && hour < 12) {
    hour += 12;
  } else if ((lower.includes('manhã') || lower.includes('manha') || lower.includes('am')) && hour === 12) {
    hour = 0;
  }

  if (hour < 0 || hour > 23) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function inferDefaultsForRoutine(input: CreateRoutineInput): {
  skillName?: string;
  noteName?: string;
} {
  const combined = `${input.title} ${input.prompt}`.toLowerCase();
  let skillName = input.skillName?.trim() || undefined;
  let noteName = input.noteName?.trim() || undefined;

  if (
    !skillName &&
    (combined.includes('bom dia') ||
      combined.includes('previsão do tempo') ||
      combined.includes('previsao do tempo') ||
      combined.includes('compromisso'))
  ) {
    skillName = 'bom-dia';
  }

  if (!noteName && (combined.includes('agenda') || combined.includes('compromisso'))) {
    noteName = 'agenda';
  }

  return { skillName, noteName };
}

export function listRoutines(): RoutineItem[] {
  return readRoutinesFile();
}

export function createRoutine(input: CreateRoutineInput): {
  ok: boolean;
  routine?: RoutineItem;
  list: RoutineItem[];
  erro?: string;
} {
  const normalizedTime = normalizeRoutineTime(input.time);
  if (!normalizedTime) {
    return {
      ok: false,
      list: listRoutines(),
      erro: `Horário inválido: "${input.time}". Informe no formato HH:MM, como 09:00.`,
    };
  }

  const scheduleType: 'daily' | 'once' = input.scheduleType === 'once' ? 'once' : 'daily';
  const now = new Date();
  let onceDate = input.onceDate?.trim() || undefined;
  if (scheduleType === 'once' && !onceDate) {
    const clock = getBrasiliaClock(now);
    onceDate =
      normalizedTime <= clock.timeHM
        ? addDaysToDateKey(clock.dateKey, 1)
        : clock.dateKey;
  }

  const inferred = inferDefaultsForRoutine(input);

  const routine: RoutineItem = {
    id: crypto.randomUUID(),
    title: input.title.trim() || 'Rotina agendada',
    prompt: input.prompt.trim() || input.title.trim() || 'Executar rotina',
    scheduleType,
    time: normalizedTime,
    onceDate,
    skillName: inferred.skillName,
    noteName: inferred.noteName,
    enabled: true,
    createdAt: now.toISOString(),
  };

  const list = [routine, ...readRoutinesFile()];
  writeRoutinesFile(list);
  return { ok: true, routine, list };
}

function findRoutineIndex(list: RoutineItem[], idOrTitle: string): number {
  const byId = list.findIndex((r) => r.id === idOrTitle);
  if (byId >= 0) return byId;

  const key = normalizeDocKey(idOrTitle);
  if (!key) return -1;
  return list.findIndex(
    (r) => normalizeDocKey(r.title) === key || normalizeDocKey(r.title).includes(key),
  );
}

export function toggleRoutine(
  idOrTitle: string,
  enabled?: boolean,
): { ok: boolean; routine?: RoutineItem; list: RoutineItem[]; erro?: string } {
  const list = readRoutinesFile();
  const idx = findRoutineIndex(list, idOrTitle);
  if (idx < 0) {
    return { ok: false, list, erro: `Rotina "${idOrTitle}" não encontrada.` };
  }

  const current = list[idx];
  const nextEnabled = typeof enabled === 'boolean' ? enabled : !current.enabled;
  const updated: RoutineItem = { ...current, enabled: nextEnabled };
  list[idx] = updated;
  writeRoutinesFile(list);
  return { ok: true, routine: updated, list };
}

export function deleteRoutine(idOrTitle: string): {
  ok: boolean;
  deletedId?: string;
  list: RoutineItem[];
  erro?: string;
} {
  const list = readRoutinesFile();
  const idx = findRoutineIndex(list, idOrTitle);
  if (idx < 0) {
    return { ok: false, list, erro: `Rotina "${idOrTitle}" não encontrada.` };
  }

  const [removed] = list.splice(idx, 1);
  writeRoutinesFile(list);
  return { ok: true, deletedId: removed.id, list };
}

export function updateRoutine(
  id: string,
  patch: {
    title?: string;
    prompt?: string;
    time?: string;
    scheduleType?: 'daily' | 'once';
    skillName?: string;
    noteName?: string;
  },
): { ok: boolean; routine?: RoutineItem; list: RoutineItem[]; erro?: string } {
  const list = readRoutinesFile();
  const idx = list.findIndex((r) => r.id === id);
  if (idx < 0) {
    return { ok: false, list, erro: 'Rotina não encontrada.' };
  }

  const current = list[idx];
  let nextTime = current.time;
  if (patch.time !== undefined) {
    const normalized = normalizeRoutineTime(patch.time);
    if (!normalized) {
      return {
        ok: false,
        list,
        erro: `Horário inválido: "${patch.time}". Informe no formato HH:MM.`,
      };
    }
    nextTime = normalized;
  }

  const nextScheduleType: 'daily' | 'once' =
    patch.scheduleType === 'once' || patch.scheduleType === 'daily'
      ? patch.scheduleType
      : current.scheduleType;

  const updated: RoutineItem = {
    ...current,
    title: patch.title !== undefined ? patch.title.trim() || current.title : current.title,
    prompt: patch.prompt !== undefined ? patch.prompt.trim() || current.prompt : current.prompt,
    time: nextTime,
    scheduleType: nextScheduleType,
    skillName:
      patch.skillName !== undefined ? patch.skillName.trim() || undefined : current.skillName,
    noteName:
      patch.noteName !== undefined ? patch.noteName.trim() || undefined : current.noteName,
  };

  list[idx] = updated;
  writeRoutinesFile(list);
  return { ok: true, routine: updated, list };
}

export function getRoutineById(id: string): RoutineItem | null {
  return readRoutinesFile().find((r) => r.id === id) ?? null;
}

export function markRoutineManualRun(id: string): RoutineItem[] {
  const list = readRoutinesFile();
  const idx = list.findIndex((r) => r.id === id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], lastRunAt: new Date().toISOString() };
    writeRoutinesFile(list);
  }
  return list;
}

export function buildRoutineExecutionPayload(
  routine: RoutineItem,
  trigger: 'scheduled' | 'manual',
): RoutineExecutionPayload {
  const skill = routine.skillName ? readSkill(routine.skillName) : null;
  const note = routine.noteName ? readNote(routine.noteName) : null;

  return {
    routine,
    skillContent: skill?.content,
    noteContent: note?.content,
    trigger,
  };
}

export function startRoutineScheduler(
  onTrigger: (routine: RoutineItem, updatedList: RoutineItem[]) => void,
): () => void {
  const check = () => {
    const now = new Date();
    const nowDate = formatLocalDate(now);
    const nowTime = formatLocalTime(now);
    const runKey = `${nowDate} ${nowTime}`;

    const list = readRoutinesFile();
    const dueRoutines: RoutineItem[] = [];
    let modified = false;

    for (let i = 0; i < list.length; i += 1) {
      const r = list[i];
      if (!r.enabled) continue;
      if (r.time !== nowTime) continue;
      if (r.scheduleType === 'once' && r.onceDate && r.onceDate !== nowDate) continue;
      if (r.lastRunKey === runKey) continue;

      const updated: RoutineItem = {
        ...r,
        lastRunKey: runKey,
        lastRunAt: now.toISOString(),
        enabled: r.scheduleType === 'once' ? false : r.enabled,
      };
      list[i] = updated;
      dueRoutines.push(updated);
      modified = true;
    }

    if (modified) {
      writeRoutinesFile(list);
      for (const due of dueRoutines) {
        onTrigger(due, list);
      }
    }
  };

  const timer = setInterval(check, 3000);
  check();
  return () => clearInterval(timer);
}
