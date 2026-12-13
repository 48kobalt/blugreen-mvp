import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// A11Y-01/02: keeps the theme tokens used for text, icons, borders and focus on colored fills
// at WCAG 2.2 AA (4.5:1 text, 3:1 non-text) in both themes.

const css = (f: string) => readFileSync(path.join(import.meta.dirname, '..', f), 'utf8');
function vars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{3,6})\b/gi)) out[m[1]] = m[2];
  return out;
}
const lightBlock = css('styles.css').match(/:root \{([\s\S]*?)\n\}/)![1];
const darkBlock = css('round2.css').match(/:root\[data-theme='dark'\] \{([\s\S]*?)\n\}/)![1];
const light = vars(lightBlock);
const dark = { ...light, ...vars(darkBlock) };
const instructorDark = { ...dark, 'on-accent': css('round2.css').match(/data-portal='instructor'\] \{ --on-accent: (#[0-9a-f]+)/i)![1], accent: dark.blu };
const lightInstructor = { ...light, accent: light.blu };

function lum(hex: string): number {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, (c) => c + c).slice(1) : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

type T = Record<string, string>;
const text: [string, string, string][] = [
  ['on-flag', 'flag', 'flag badges, DEV badge'],
  ['on-green', 'green', 'primary button, send, selected time'],
  ['danger', 'surface', 'danger buttons and headings'],
  ['danger', 'error-bg', 'red badge'],
  ['dusk', 'surface', 'body text'],
  ['muted', 'surface', 'muted text'],
  ['muted', 'bg', 'coach reminder under the composer'],
  ['warn-ink', 'warn-bg', 'test-site ribbon and medical line'],
];
const nonText: [string, string, string][] = [
  ['focus', 'surface', 'focus ring on cards'],
  ['focus', 'bg', 'focus ring on the page'],
  ['input-line', 'surface', 'input border and switch track'],
];

describe.each([
  ['light', light],
  ['dark', dark],
] as [string, T][])('%s theme contrast', (_name, t) => {
  it.each(text)('%s on %s (%s) is at least 4.5:1', (fg, bg) => {
    expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(nonText)('%s on %s (%s) is at least 3:1', (fg, bg) => {
    expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(3);
  });
});

it.each([
  ['light student', { ...light, accent: light.green }],
  ['light instructor', lightInstructor],
  ['dark student', { ...dark, accent: dark.green }],
  ['dark instructor', instructorDark],
] as [string, T][])('%s: text on the accent chip is at least 4.5:1', (_n, t) => {
  expect(ratio(t['on-accent'], t.accent)).toBeGreaterThanOrEqual(4.5);
});
