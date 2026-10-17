import { useState } from 'react';
import { Button } from '../components/ui';
import { signIn } from '../lib/auth';
import { config } from '../lib/config';
import Logo from '../components/Logo';

/** Signed out: what BluGreen is, and sign in or create an account. */
export default function Landing({ misconfigured }: { misconfigured?: boolean }) {
  const [busy, setBusy] = useState<'in' | 'up'>();
  const go = (signUp: boolean) => {
    setBusy(signUp ? 'up' : 'in');
    signIn({ signUp }).catch(() => setBusy(undefined));
  };
  return (
    <div className="landing">
      <header className="landing-bar">
        <Logo />
        {config.envLabel ? <span className="env-badge">{config.envLabel}</span> : null}
      </header>
      <main className="landing-hero">
        <h1>Your golf lessons, remembered.</h1>
        <p>
          BluGreen keeps every lesson, note and drill from your instructor in one place, so the feel you found on the
          range is still there on the first tee.
        </p>
        {misconfigured ? (
          <div className="alert alert-error">Sign-in is not configured for this site yet.</div>
        ) : (
          <div className="row">
            <Button className="btn-lg btn-on-dark" busy={busy === 'in'} onClick={() => go(false)}>
              Sign in
            </Button>
            <Button className="btn-lg btn-outline-light" busy={busy === 'up'} onClick={() => go(true)}>
              Create an account
            </Button>
          </div>
        )}
      </main>
      <section className="landing-cards">
        <div className="landing-card student">
          <h2>For students</h2>
          <ul>
            <li>Lesson notes from your instructor, and your own</li>
            <li>Request and track lessons</li>
            <li>Message your instructor</li>
          </ul>
        </div>
        <div className="landing-card instructor">
          <h2>For instructors</h2>
          <ul>
            <li>Your students, their goals and progress</li>
            <li>Your lesson catalogue and calendar</li>
            <li>Notes after every lesson</li>
          </ul>
        </div>
      </section>
      <footer className="landing-foot">© BluGreen Golf</footer>
    </div>
  );
}
