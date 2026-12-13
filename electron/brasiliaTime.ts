export const BRASILIA_TIMEZONE = 'America/Sao_Paulo' as const;

export type BrasiliaGreeting = 'Bom dia' | 'Boa tarde' | 'Boa noite';

export interface BrasiliaClockInfo {
  timezone: typeof BRASILIA_TIMEZONE;
  iso: string;
  dateKey: string;
  dateBR: string;
  timeHM: string;
  timeHMS: string;
  dateTimeBR: string;
  weekday: string;
  hour: number;
  minute: number;
  greeting: BrasiliaGreeting;
}

const BRASILIA_PARTS_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  timeZone: BRASILIA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function getGreetingForHour(hour: number): BrasiliaGreeting {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function getBrasiliaClock(date: Date = new Date()): BrasiliaClockInfo {
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = BRASILIA_PARTS_FORMATTER.formatToParts(safeDate);
  const byType: Record<string, string> = {};
  for (const part of parts) {
    byType[part.type] = part.value;
  }

  const year = byType.year ?? '1970';
  const month = byType.month ?? '01';
  const day = byType.day ?? '01';
  const weekday = (byType.weekday ?? '').trim();

  let hourNum = Number(byType.hour ?? '0');
  if (!Number.isFinite(hourNum) || hourNum === 24) {
    hourNum = 0;
  }
  const minuteNum = Number(byType.minute ?? '0');
  const hourStr = String(hourNum).padStart(2, '0');
  const minuteStr = String(Number.isFinite(minuteNum) ? minuteNum : 0).padStart(2, '0');
  const secondNum = Number(byType.second ?? '0');
  const secondStr = String(Number.isFinite(secondNum) ? secondNum : 0).padStart(2, '0');

  const dateKey = `${year}-${month}-${day}`;
  const dateBR = `${day}/${month}/${year}`;
  const timeHM = `${hourStr}:${minuteStr}`;
  const timeHMS = `${timeHM}:${secondStr}`;

  return {
    timezone: BRASILIA_TIMEZONE,
    iso: safeDate.toISOString(),
    dateKey,
    dateBR,
    timeHM,
    timeHMS,
    dateTimeBR: `${dateBR} ${timeHM}`,
    weekday,
    hour: hourNum,
    minute: Number.isFinite(minuteNum) ? minuteNum : 0,
    greeting: getGreetingForHour(hourNum),
  };
}

export function formatBrasiliaDateTime(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '';
  return getBrasiliaClock(date).dateTimeBR;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
