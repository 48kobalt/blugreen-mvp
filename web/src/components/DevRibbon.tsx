import { useState } from 'react';
import { isTestSite } from '../lib/terms';

const KEY = 'bg.testRibbon';

function savedOpen(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'min';
  } catch {
    return true;
  }
}

/**
 * LGL-01 (Dev only): a test-site notice on every screen. The arrow hides or shows the details and
 * the browser remembers the choice; collapsed, "Test site" still shows.
 */
export default function DevRibbon() {
  const [open, setOpen] = useState(savedOpen);
  if (!isTestSite) return null;
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(KEY, next ? 'open' : 'min');
    } catch {
      // Then it simply isn't remembered.
    }
  };
  return (
    <div className={`dev-ribbon${open ? '' : ' min'}`} role="note" aria-label="Test site notice">
      <span aria-hidden="true">⚠</span>
      <span className="dev-ribbon-text">
        Test site
        {open ? (
          <>
            . Data may be reset and features may change. <a href="/terms#test-site">About this test</a>
          </>
        ) : null}
      </span>
      <button type="button" className="dev-ribbon-toggle" aria-expanded={open} aria-label={open ? 'Hide test-site details' : 'Show test-site details'} onClick={toggle}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 15l6-6 6 6" />
        </svg>
      </button>
    </div>
  );
}
