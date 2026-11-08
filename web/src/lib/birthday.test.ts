import { describe, expect, it } from 'vitest';
import { birthdayLimits } from '../pages/shared/AccountCard';

// QA 10-19: the year field took 6 digits and broke the date. A max date keeps it to 4, and the
// max itself is the 18-or-older limit.
describe('birthday limits', () => {
  it('allows 1900 up to exactly 18 years ago', () => {
    expect(birthdayLimits(new Date('2026-11-08T12:00:00Z'))).toEqual({ min: '1900-01-01', max: '2008-11-08' });
  });
});
