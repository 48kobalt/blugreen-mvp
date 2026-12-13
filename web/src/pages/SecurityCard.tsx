import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Card, ErrorNote, Field, Modal, Notice } from '../components/ui';
import { api, request } from '../lib/api';
import { recentlyReauthed, signIn, signOut } from '../lib/auth';
import { config } from '../lib/config';
import { useAction } from '../lib/hooks';
import { useSession } from '../lib/session';

/**
 * Password, sign-in email (P2) and deleting the account (A5). Changing the email or password
 * asks for the current password first, on the sign-in page.
 */
export default function SecurityCard() {
  const { me } = useSession();
  return (
    <Card title="Security">
      <div id="security" className="form">
        <dl className="facts">
          <dt>Signed in as</dt>
          <dd>{me.email ?? '—'}</dd>
        </dl>
        <p className="muted small">
          Your password and sign-in codes are handled by the secure BluGreen sign-in page. For your safety the coach can't change them.
        </p>
        {config.devUser ? (
          <p className="muted small">Signed in as a local test user; security settings need a real sign-in.</p>
        ) : (
          <>
            <div>
              <Button
                variant="secondary"
                onClick={() => void signIn({ reauth: true, loginHint: me.email ?? undefined, returnTo: '/settings#security' })}
              >
                Change password
              </Button>
              <p className="muted small">On the sign-in page, choose "Forgot password?" and follow the code sent to your email.</p>
            </div>
            <ChangeEmail />
          </>
        )}
      </div>
      <DeleteAccount />
    </Card>
  );
}

function ChangeEmail() {
  const { me, reloadMe } = useSession();
  const [params, setParams] = useSearchParams();
  const [step, setStep] = useState<'idle' | 'email' | 'code' | 'done'>(() =>
    params.get('change') === 'email' && recentlyReauthed('email') ? 'email' : 'idle',
  );
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const act = useAction();

  const begin = () => {
    if (recentlyReauthed('email')) setStep('email');
    // The current password first (P2), then back here to enter the new address.
    else void signIn({ reauth: true, loginHint: me.email ?? undefined, reauthFor: 'email', returnTo: '/settings?change=email#security' });
  };

  const sendCode = (e: FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      await api.post('me/email/start', { email });
      setCode('');
      setCurrentCode('');
      setStep('code');
    });
  };
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      await api.post('me/email/confirm', { code, currentCode });
      await reloadMe();
      setStep('done');
      params.delete('change');
      setParams(params, { replace: true });
    });
  };

  if (step === 'idle' || step === 'done') {
    return (
      <div>
        {step === 'done' ? <Notice kind="success">Your sign-in email is now {me.email}. Use it the next time you sign in.</Notice> : null}
        <Button variant="secondary" onClick={begin}>
          Change email
        </Button>
      </div>
    );
  }
  return step === 'email' ? (
    <form className="form" onSubmit={sendCode}>
      <Field label="New email" hint="We'll send a code to it, and another to your current email, to make sure it's you.">
        {(id) => <input id={id} type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <ErrorNote error={act.error} />
      <div className="row">
        <Button type="submit" busy={act.busy}>
          Send code
        </Button>
        <Button variant="ghost" onClick={() => setStep('idle')}>
          Cancel
        </Button>
      </div>
    </form>
  ) : (
    <form className="form" onSubmit={confirm}>
      <p className="muted small">We sent two codes. They expire in 15 minutes. Check junk mail if they aren't there.</p>
      <Field label={`Code sent to ${email}`}>
        {(id) => (
          <input id={id} inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        )}
      </Field>
      <Field label={`Code sent to your current email${me.email ? ` (${me.email})` : ''}`}>
        {(id) => (
          <input id={id} inputMode="numeric" required value={currentCode} onChange={(e) => setCurrentCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        )}
      </Field>
      <ErrorNote error={act.error} />
      <div className="row">
        <Button type="submit" busy={act.busy} disabled={code.length !== 6 || currentCode.length !== 6}>
          Change my email
        </Button>
        <Button variant="ghost" onClick={() => setStep('email')}>
          Use a different email
        </Button>
      </div>
    </form>
  );
}

function DeleteAccount() {
  const { has } = useSession();
  const [open, setOpen] = useState(false);
  const act = useAction();
  return (
    <div id="delete" className="danger-zone-inline">
      <h3>Delete account</h3>
      <p className="muted small">
        Removes your account and sign-in. Your golf notes, lessons and recordings are erased. If you teach, your students keep their lesson
        notes, marked as from a former instructor.
      </p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Modal open={open} title="Delete your account?" onClose={() => setOpen(false)}>
        <p>
          This can't be undone. You'll be signed out and won't be able to sign in again{has('instructor') ? '. Your students keep their lesson notes' : ''}.
        </p>
        <ErrorNote error={act.error} />
        <div className="row">
          <Button
            variant="danger"
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                await request('DELETE', 'me/account', { confirm: true });
                if (config.devUser) window.location.assign('/');
                else await signOut();
              })
            }
          >
            Delete my account
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Keep it
          </Button>
        </div>
      </Modal>
    </div>
  );
}
