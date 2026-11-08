import { describe, expect, it } from 'vitest';
import { extractKey } from './key-input';

describe('extractKey', () => {
  it('takes typed digits, up to six', () => {
    expect(extractKey('12')).toBe('12');
    expect(extractKey('1234567')).toBe('123456');
  });

  it('keeps all six digits from pasted text with spaces or a line break', () => {
    expect(extractKey(' 123456')).toBe('123456');
    expect(extractKey('123456\n')).toBe('123456');
    expect(extractKey('123 456')).toBe('123456');
    expect(extractKey('123-456')).toBe('123456');
  });

  it('finds the key in a pasted email line', () => {
    expect(extractKey('Your instructor key: 482913')).toBe('482913');
    expect(extractKey('Key for 2026: 482913.')).toBe('482913');
  });
});
