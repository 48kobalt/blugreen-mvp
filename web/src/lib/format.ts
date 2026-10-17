import type { LessonStatus } from './types';

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const shortFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export const fmtDate = (iso: string) => shortFmt.format(new Date(iso));
export const fmtDateTime = (iso: string) => `${dateFmt.format(new Date(iso))}, ${timeFmt.format(new Date(iso))}`;

/** "Today 3:04 PM", "Yesterday", or a date, for message lists. */
export function fmtWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.floor((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0) return timeFmt.format(d);
  if (days === 1) return 'Yesterday';
  if (days < 7 && days > 0) return new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(d);
  return shortFmt.format(d);
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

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

/** A <input type="datetime-local"> value for an ISO time, in the browser's time zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The ISO time for a datetime-local value (read in the browser's time zone). */
export const fromLocalInput = (value: string) => new Date(value).toISOString();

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
