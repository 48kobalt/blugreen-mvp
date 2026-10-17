// Which portal the person used last, so the site opens there next time.
const KEY = 'bg.lastPortal';
export type Portal = 'student' | 'instructor';

export function lastPortal(): Portal {
  try {
    return localStorage.getItem(KEY) === 'instructor' ? 'instructor' : 'student';
  } catch {
    return 'student';
  }
}

export function rememberPortal(p: Portal): void {
  try {
    localStorage.setItem(KEY, p);
  } catch {
    // Not important enough to report.
  }
}
