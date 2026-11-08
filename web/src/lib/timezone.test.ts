import { afterEach, describe, expect, it } from 'vitest';
import { fmtDateTime, fromLocalInput, monthDay, setDisplayTimeZone, toLocalInput } from './format';

// Ken tests from Central time; choosing a zone in Settings shows and enters times in that zone (C1).
describe('display time zone', () => {
  afterEach(() => setDisplayTimeZone(null));

  it('shows the same instant as local wall time in the chosen zone', () => {
    const iso = '2026-11-14T15:00:00.000Z'; // 9 am in Chicago, 7 am in Los Angeles
    setDisplayTimeZone('America/Chicago');
    expect(toLocalInput(iso)).toBe('2026-11-14T09:00');
    expect(fmtDateTime(iso)).toMatch(/9:00/);
    setDisplayTimeZone('America/Los_Angeles');
    expect(toLocalInput(iso)).toBe('2026-11-14T07:00');
  });

  it('reads an entered time in the chosen zone, across daylight saving', () => {
    setDisplayTimeZone('America/New_York');
    expect(fromLocalInput('2026-11-14T10:00')).toBe('2026-11-14T15:00:00.000Z'); // EST
    expect(fromLocalInput('2026-07-14T10:00')).toBe('2026-07-14T14:00:00.000Z'); // EDT
    expect(fromLocalInput(toLocalInput('2026-03-08T07:30:00.000Z'))).toBe('2026-03-08T07:30:00.000Z');
  });

  it('dates the badge by the chosen zone', () => {
    setDisplayTimeZone('Asia/Tokyo');
    expect(monthDay('2026-11-14T20:00:00.000Z').day).toBe('15');
    setDisplayTimeZone('America/Chicago');
    expect(monthDay('2026-11-14T20:00:00.000Z').day).toBe('14');
  });
});
