import { useEffect } from 'react';
import DevRibbon from '../components/DevRibbon';
import Logo from '../components/Logo';
import { config } from '../lib/config';
import { isTestSite, TERMS_DATE } from '../lib/terms';

/**
 * LGL-01: the Disclaimer and terms. The no-warranties clause covers the whole BluGreen service, not
 * only AI answers (Ken, 13 Dec 2026). Reachable signed out (landing footer) and signed in (Help,
 * Settings, the line under the coach).
 *
 * PLACEHOLDER WORDING pending review by BluGreen's attorney. Do not take it to Prod unchanged.
 * When the wording changes, change TERMS_BASE in api/src/lib/terms.ts so everyone accepts again.
 */
export function TermsText() {
  return (
    <>
      <p className="alert alert-warn small">Draft wording for review by BluGreen's attorney. Not final and not legal advice.</p>
      <p className="muted small">Version: {TERMS_DATE}, draft 2{isTestSite ? ` (${config.envLabel} test site)` : ''}</p>

      <h2 id="no-warranties">No warranties</h2>
      <p>
        The entire BluGreen AI service, including the website and app, accounts, lesson scheduling, messaging, lesson recordings,
        transcripts and summaries, and AI coach answers, is provided "as is" and "as available", without warranties of any kind, express
        or implied. This includes any warranty of accuracy, availability, uninterrupted or error-free operation, keeping your data, fitness
        for a particular purpose and non-infringement.
      </p>

      <h2 id="no-guarantee">No guarantee of results</h2>
      <p>
        BluGreen AI does not guarantee any improvement in your golf game, including your scores, handicap, swing or skills. It also does not
        guarantee that you will be satisfied with your experience, or that you will enjoy golf, your lessons or BluGreen AI more. Results
        vary from person to person and depend on many things outside BluGreen's control, such as practice, physical condition, equipment and
        course conditions.
      </p>
      <p>
        This applies to everything in BluGreen AI, including AI coach answers, lesson summaries, and advice or lessons from instructors you
        connect with here. Goals, examples and suggestions are not promises of results.
      </p>

      <h2 id="ai-advice">AI-generated advice</h2>
      <p>
        Answers are written by artificial intelligence from your lesson notes and general golf knowledge. They can be wrong or incomplete.
        Check important advice with your instructor.
      </p>

      <h2 id="not-medical-advice">Not medical advice</h2>
      <p>Nothing in BluGreen AI is medical advice. For pain or injury, see a qualified health professional.</p>

      {isTestSite ? (
        <>
          <h2 id="test-site">Test site ({config.envLabel} only)</h2>
          <p>
            This site is for testing. Features can change or break, and data, including notes and messages, may be reset or deleted without
            notice.
          </p>
        </>
      ) : null}

      <h2 id="liability">Limitation of liability</h2>
      <p>To the extent the law allows, BluGreen is not liable for any loss or injury arising from use of the app or its advice.</p>
    </>
  );
}

/** In the app, inside the menu and top bar. */
export default function TermsPage() {
  useEffect(() => {
    document.title = 'Disclaimer and terms · BluGreen AI';
  }, []);
  return (
    <div className="page narrow-page">
      <article className="card terms">
        <h1>Disclaimer and terms</h1>
        <TermsText />
      </article>
    </div>
  );
}

/** Signed out, or opened directly at /terms: no sign-in needed. */
export function StandaloneTerms() {
  useEffect(() => {
    document.title = 'Disclaimer and terms · BluGreen AI';
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <div className="landing">
      <DevRibbon />
      <header className="landing-bar">
        <a href="/" aria-label="BluGreen AI home">
          <Logo tagline />
        </a>
        {config.envLabel ? <span className="env-badge">{config.envLabel}</span> : null}
      </header>
      <main className="page narrow-page">
        <article className="card terms">
          <h1>Disclaimer and terms</h1>
          <TermsText />
          <p>
            <a href="/">Back to BluGreen AI</a>
          </p>
        </article>
      </main>
    </div>
  );
}
