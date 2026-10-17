import { describe, expect, it } from 'vitest';
import { fmtDuration, fmtPrice, fmtWhen, fromLocalInput, initials, splitLessons, toLocalInput } from './format';
import type { LessonStatus } from './types';

const lesson = (status: LessonStatus, scheduledStart: string | null, createdAt = '2026-10-01T00:00:00Z') => ({
  status,
  scheduledStart,
  createdAt,
});

describe('splitLessons', () => {
  const now = Date.parse('2026-10-17T12:00:00Z');
  const soon = lesson('scheduled', '2026-10-19T15:00:00Z');
  const later = lesson('scheduled', '2026-10-25T15:00:00Z');
  const overdue = lesson('scheduled', '2026-10-10T15:00:00Z');
  const asked = lesson('requested', null);
  const done = lesson('completed', '2026-10-03T15:00:00Z');
  const cancelled = lesson('cancelled', '2026-10-12T15:00:00Z');

  it('puts upcoming lessons soonest first, and requests on their own', () => {
    const r = splitLessons([later, done, asked, soon, cancelled, overdue], now);
    expect(r.upcoming).toEqual([soon, later]);
    expect(r.requested).toEqual([asked]);
  });

  it('keeps past and overdue lessons newest first', () => {
    expect(splitLessons([done, overdue, cancelled, soon], now).past).toEqual([cancelled, overdue, done]);
  });
});

describe('formatting', () => {
  it('formats durations', () => {
    expect(fmtDuration(30)).toBe('30 min');
    expect(fmtDuration(60)).toBe('1 h');
    expect(fmtDuration(90)).toBe('1 h 30 min');
  });

  it('formats prices from cents', () => {
    expect(fmtPrice(9000, 'USD')).toContain('90');
    expect(fmtPrice(9050, 'USD')).toContain('90.50');
    expect(fmtPrice(null)).toBe('');
  });

  it('makes initials', () => {
    expect(initials('Michael Kathie')).toBe('MK');
    expect(initials('Ken Van Osterhaus')).toBe('KO');
    expect(initials('sarah')).toBe('S');
    expect(initials('  ')).toBe('?');
  });

  it('round-trips datetime-local values', () => {
    const iso = '2026-10-20T16:30:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe('');
  });

  it('shows yesterday for messages from the day before', () => {
    const now = new Date(2026, 9, 17, 9, 0);
    expect(fmtWhen(new Date(2026, 9, 16, 22, 0).toISOString(), now)).toBe('Yesterday');
  });
});
