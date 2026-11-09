import { useEffect, useState } from 'react';
import Logo from '../components/Logo';
import { Button, ErrorNote, Loading } from '../components/ui';
import { api } from '../lib/api';
import { signIn } from '../lib/auth';
import { inviteInfo, saveInvite } from '../lib/invite';

type Info = Awaited<ReturnType<typeof inviteInfo>>;

function useInviteInfo(token: string) {
  const [info, setInfo] = useState<Info>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    inviteInfo(token).then(setInfo, setError);
  }, [token]);
  return { info, error };
}

/** Signed out, on an invitation link: who invited you, then sign up or sign in. */
export function JoinLanding({ token }: { token: string }) {
  const { info, error } = useInviteInfo(token);
  const [busy, setBusy] = useState<'up' | 'in'>();
  const go = (signUp: boolean) => {
    setBusy(signUp ? 'up' : 'in');
    signIn({ signUp, returnTo: `/join/${token}` }).catch(() => setBusy(undefined));
  };
  return (
    <div className="center-screen">
      <div className="card narrow join-card">
        <Logo tagline />
        {error ? <ErrorNote error={error} /> : !info ? <Loading /> : !info.valid ? (
          <>
            <h1>This invitation has closed</h1>
            <p className="muted">It was used, cancelled or has expired. Ask {info.instructor.displayName} for a new one.</p>
          </>
        ) : (
          <>
            <h1>{info.instructor.displayName} invited you</h1>
            <p>
              Join BluGreen AI to get real-time golf advice from your own lessons with {info.instructor.displayName.split(' ')[0]}. No invite code
              needed.
            </p>
            <div className="row">
              <Button busy={busy === 'up'} onClick={() => go(true)}>
                Create my account
              </Button>
              <Button variant="secondary" busy={busy === 'in'} onClick={() => go(false)}>
                I already have one
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Signed in, holding an invitation: a new account is connected at once; an existing one confirms
 * once (IN1). Then the app.
 */
export function JoinConfirm({ token, isNew, onDone }: { token: string; isNew: boolean; onDone: () => void }) {
  const { info, error: infoError } = useInviteInfo(token);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const finish = () => {
    saveInvite(null);
    window.history.replaceState(null, '', '/student/instructor');
    onDone();
  };
  const accept = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.post(`invitations/${token}/accept`);
      finish();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (isNew && info?.valid) void accept();
    // Accept once, as soon as we know the invitation is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, info?.valid]);

  return (
    <div className="center-screen">
      <div className="card narrow join-card">
        <Logo tagline />
        {infoError ? <ErrorNote error={infoError} /> : !info || (isNew && info.valid && !error) ? <Loading label="Connecting you" /> : !info.valid ? (
          <>
            <h1>This invitation has closed</h1>
            <p className="muted">Ask {info.instructor.displayName} for a new one.</p>
            <Button onClick={finish}>Continue to BluGreen AI</Button>
          </>
        ) : (
          <>
            <h1>Join {info.instructor.displayName}?</h1>
            <p>{info.instructor.displayName.split(' ')[0]} becomes your instructor, and their lesson notes feed your coach. If you have another instructor, this replaces them.</p>
            <ErrorNote error={error} />
            <div className="row">
              <Button busy={busy} onClick={() => void accept()}>
                Yes, join
              </Button>
              <Button variant="ghost" onClick={finish}>
                Not now
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
