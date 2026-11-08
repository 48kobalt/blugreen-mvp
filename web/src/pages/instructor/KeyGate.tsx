import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, ErrorNote, Notice, PageHeader } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { extractKey } from '../../lib/key-input';
import { useSession } from '../../lib/session';
import InstructorApplication from '../shared/InstructorApplication';

/** Student to instructor: the account's secret 6-digit key, once per browser session. */
export default function KeyGate() {
  const { has, me, unlockInstructor, reloadMe } = useSession();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [requested, setRequested] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const requestKey = async () => {
    setRequesting(true);
    setError(undefined);
    try {
      await api.post('me/instructor-key/request');
      setRequested(true);
    } catch (err) {
      setError(err);
    } finally {
      setRequesting(false);
    }
  };

  if (!has('instructor')) {
    return (
      <div className="page narrow-page">
        <PageHeader
          title="Instructor portal"
          subtitle="Teach on BluGreen: keep your students, lesson catalogue and calendar in one place."
        />
        <InstructorApplication />
      </div>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(key)) {
      setError(new Error('Enter the 6 digits of your instructor key.'));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await unlockInstructor(key);
    } catch (err) {
      setError(err);
      setKey('');
      input.current?.focus();
      if (err instanceof ApiError && err.status === 423) void reloadMe();
    } finally {
      setBusy(false);
    }
  };

  const remaining =
    error instanceof ApiError && error.code === 'wrong_instructor_key'
      ? (error.details as { attemptsRemaining?: number } | undefined)?.attemptsRemaining
      : undefined;
  const lockedUntil =
    (error instanceof ApiError && (error.details as { lockedUntil?: string } | undefined)?.lockedUntil) ||
    (me.instructorKey.lockedUntil && new Date(me.instructorKey.lockedUntil) > new Date() ? me.instructorKey.lockedUntil : null);

  return (
    <div className="page narrow-page">
      <PageHeader title="Instructor portal" />
      <Card className="keygate">
        <h2>Enter your instructor key</h2>
        <p className="muted">
          The 6-digit key BluGreen emailed you when you became an instructor. You need it once per browser session.
        </p>
        {!me.instructorKey.issued ? (
          <div className="alert alert-warn">
            This account has no instructor key yet. Message Site Admin from{' '}
            <Link to="/student/messages?with=site-admin">Messages</Link> to ask for one.
          </div>
        ) : null}
        <form onSubmit={submit} className="keygate-form">
          {/* No maxLength: it cut pasted text before the digits were picked out. */}
          <input
            ref={input}
            className="key-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Instructor key"
            placeholder="••••••"
            value={key}
            autoFocus
            onChange={(e) => setKey(extractKey(e.target.value))}
            onPaste={(e) => {
              e.preventDefault();
              setKey(extractKey(e.clipboardData.getData('text')));
            }}
            disabled={!!lockedUntil && new Date(lockedUntil) > new Date()}
          />
          <Button type="submit" busy={busy} disabled={key.length !== 6}>
            Open instructor portal
          </Button>
        </form>
        {lockedUntil && new Date(lockedUntil) > new Date() ? (
          <div className="alert alert-error" role="alert">
            Too many wrong keys. Try again after {fmtDateTime(lockedUntil)}, or message Site Admin to unlock it.
          </div>
        ) : (
          <>
            <ErrorNote error={error} />
            {remaining !== undefined ? (
              <p className="muted">
                {remaining} {remaining === 1 ? 'try' : 'tries'} left before the key locks for 15 minutes.
              </p>
            ) : null}
          </>
        )}
        {me.instructorKey.issued ? (
          requested ? (
            <Notice kind="success">
              Request sent. Site Admin will send you a new key; it also appears in your{' '}
              <Link to="/student/messages?with=site-admin">messages</Link> with Site Admin.
            </Notice>
          ) : (
            <p className="muted small">
              Lost your key, or it didn't arrive?{' '}
              <Button variant="ghost" busy={requesting} onClick={() => void requestKey()}>
                Ask for a new key
              </Button>
            </p>
          )
        ) : null}
      </Card>
    </div>
  );
}
