import type { LessonStatus } from './types';

// Times show in the person's chosen time zone (Settings), or the device's own (C1).
let zone: string | undefined;

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...o, timeZone: zone });
let dateFmt = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
let timeFmt = fmt({ hour: 'numeric', minute: '2-digit' });
let shortFmt = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
let zoneNameFmt = fmt({ timeZoneName: 'short' });

/** Sets the zone every date and time on screen uses. Empty means the device's. */
export function setDisplayTimeZone(tz: string | null | undefined): void {
  zone = tz || undefined;
  dateFmt = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
  timeFmt = fmt({ hour: 'numeric', minute: '2-digit' });
  shortFmt = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
  zoneNameFmt = fmt({ timeZoneName: 'short' });
}

/** The zone in use: the chosen one, or the device's. */
export const displayTimeZone = () => zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** "CST", "PDT"…, for labelling times. */
export const zoneLabel = (at = new Date()) => zoneNameFmt.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';

export const fmtDate = (iso: string) => shortFmt.format(new Date(iso));
export const fmtDateTime = (iso: string) => `${dateFmt.format(new Date(iso))}, ${timeFmt.format(new Date(iso))}`;
export const fmtTime = (iso: string) => timeFmt.format(new Date(iso));

/** Month ("Oct") and day of month for a date badge, in the display zone. */
export function monthDay(iso: string): { month: string; day: string } {
  const parts = fmt({ month: 'short', day: 'numeric' }).formatToParts(new Date(iso));
  return { month: parts.find((p) => p.type === 'month')?.value ?? '', day: parts.find((p) => p.type === 'day')?.value ?? '' };
}

/** "Today 3:04 PM", "Yesterday", or a date, for message lists. */
export function fmtWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((dayNumber(now) - dayNumber(d)));
  if (days === 0) return timeFmt.format(d);
  if (days === 1) return 'Yesterday';
  if (days < 7 && days > 0) return fmt({ weekday: 'short' }).format(d);
  return shortFmt.format(d);
}

/** Calendar day in the display zone, as a number of days, for comparing dates. */
function dayNumber(d: Date): number {
  const p = wallParts(d);
  return Date.UTC(p.year, p.month - 1, p.day) / 86_400_000;
}

/** The wall-clock date and time of an instant in the display zone. */
function wallParts(d: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(d);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: n('year'), month: n('month'), day: n('day'), hour: n('hour') % 24, minute: n('minute') };
}

export function fmtPrice(cents: number | null, currency = 'USD'): string {
  if (cents == null) return '';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

export const fmtDuration = (min: number) =>
  min < 60 ? `${min} min` : min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;

export const statusLabel: Record<LessonStatus, string> = {
  requested: 'Requested',
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
  declined: 'Declined',
};

/** A <input type="datetime-local"> value for an ISO time, in the display time zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const p = wallParts(new Date(iso));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** The ISO time for a datetime-local value, read as wall-clock time in the display time zone. */
export function fromLocalInput(value: string): string {
  const [date, time = '00:00'] = value.split('T');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // Guess the instant, see what wall time it shows in the zone, and correct by the difference.
  // Twice, so a guess that lands across a daylight-saving change settles.
  let t = wall;
  for (let i = 0; i < 2; i++) {
    const p = wallParts(new Date(t));
    t += wall - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(t).toISOString();
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Upcoming scheduled lessons first (soonest first), then the rest newest first. */
export function splitLessons<T extends { status: LessonStatus; scheduledStart: string | null; createdAt: string }>(
  lessons: T[],
  now = Date.now(),
) {
  const upcoming = lessons
    .filter((l) => l.status === 'scheduled' && l.scheduledStart && new Date(l.scheduledStart).getTime() >= now - 3_600_000)
    .sort((a, b) => +new Date(a.scheduledStart!) - +new Date(b.scheduledStart!));
  const requested = lessons.filter((l) => l.status === 'requested');
  const past = lessons
    .filter((l) => !upcoming.includes(l) && l.status !== 'requested')
    .sort((a, b) => +new Date(b.scheduledStart ?? b.createdAt) - +new Date(a.scheduledStart ?? a.createdAt));
  return { upcoming, requested, past };
}
