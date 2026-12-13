import { useState } from 'react';
import AccessCodeForm from '../components/AccessCodeForm';
import DevRibbon from '../components/DevRibbon';
import Logo from '../components/Logo';
import { Button, Modal } from '../components/ui';
import { signIn } from '../lib/auth';
import { config } from '../lib/config';

/**
 * Signed out. Leads with the mission (Ken, 2026-10-19): use AI to deliver real-time, personalized
 * golf advice. Everything on this page points back to that.
 */
export default function Landing({ misconfigured }: { misconfigured?: boolean }) {
  const [busy, setBusy] = useState<'in' | 'up'>();
  const [askCode, setAskCode] = useState(false);
  const go = (signUp: boolean) => {
    setBusy(signUp ? 'up' : 'in');
    signIn({ signUp }).catch(() => setBusy(undefined));
  };

  return (
    <div className="landing">
      <DevRibbon />
      <header className="landing-bar">
        <Logo tagline />
        {config.envLabel ? <span className="env-badge">{config.envLabel}</span> : null}
      </header>

      <main className="landing-hero">
        <p className="eyebrow">Real-time, personalized golf advice</p>
        <h1>Your instructor's advice, on every hole.</h1>
        <p>
          Ask BluGreen AI anything about your game, on the range or mid-round, and get an answer in seconds from your own lessons. It
          remembers what your coach told you, so the feel you found last week is still there on the first tee.
        </p>
        {misconfigured ? (
          <div className="alert alert-error">Sign-in is not configured for this site yet.</div>
        ) : (
          <div className="row">
            <Button className="btn-lg btn-on-dark" busy={busy === 'in'} onClick={() => go(false)}>
              Sign in
            </Button>
            <Button className="btn-lg btn-outline-light" busy={busy === 'up'} onClick={() => setAskCode(true)}>
              Create an account
            </Button>
          </div>
        )}
        <p className="invite-note">Invitation-only while we test with friends and family.</p>
      </main>

      <section className="landing-promise" aria-label="How BluGreen AI helps">
        <div>
          <h2>Ask in real time</h2>
          <p>"Why am I pushing it right?" Type it between shots and read the answer before your playing partner hits.</p>
        </div>
        <div>
          <h2>Personal to you</h2>
          <p>Answers come from your lesson notes, your goals and your swing, and name the lesson they came from.</p>
        </div>
        <div>
          <h2>Says when it doesn't know</h2>
          <p>
            If your lessons don't cover it, BluGreen AI says so, and general tips are always labeled as general. AI answers can still be
            wrong.
          </p>
        </div>
      </section>

      <section className="landing-cards">
        <div className="landing-card student">
          <h2>For golfers</h2>
          <ul>
            <li>A coach in your pocket that knows your lessons</li>
            <li>Every note and drill from your instructor, searchable by asking</li>
            <li>Message your instructor and book your next lesson</li>
          </ul>
        </div>
        <div className="landing-card instructor">
          <h2>For instructors</h2>
          <ul>
            <li>Your coaching stays with your students between lessons</li>
            <li>Ask about any student: what you covered, what's next</li>
            <li>Your students, catalogue and calendar in one place</li>
          </ul>
        </div>
      </section>
      <footer className="landing-foot">
        © BluGreen AI · <a href="/terms">Disclaimer and terms</a>
      </footer>

      <Modal open={askCode} title="Create your account" onClose={() => setAskCode(false)}>
        <p>BluGreen AI is invitation-only while we test it with friends and family. Enter the invite code you were given.</p>
        <AccessCodeForm submitLabel="Continue to sign-up" onAccepted={() => go(true)} />
      </Modal>
    </div>
  );
}
