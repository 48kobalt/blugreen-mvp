// Light, dark, or follow the device. The choice is saved with the account (Settings), and the
// last one used is remembered on this device so the next visit paints in it straight away.

type Theme = 'system' | 'light' | 'dark';
const KEY = 'bg.theme';
let unwatch: (() => void) | undefined;

function paint(dark: boolean): void {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0A2A3F' : '#0B5C8A');
}

export function applyTheme(theme: Theme): () => void {
  unwatch?.();
  unwatch = undefined;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Only a convenience.
  }
  if (theme === 'system') {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    paint(!!mq?.matches);
    const onChange = (e: MediaQueryListEvent) => paint(e.matches);
    mq?.addEventListener?.('change', onChange);
    unwatch = () => mq?.removeEventListener?.('change', onChange);
  } else {
    paint(theme === 'dark');
  }
  return () => unwatch?.();
}

/** Before sign-in: the theme this device used last. */
export function applySavedTheme(): void {
  let t: Theme = 'system';
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') t = v;
  } catch {
    // Default to the device's.
  }
  applyTheme(t);
}
