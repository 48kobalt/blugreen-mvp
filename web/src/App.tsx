import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import AccessCodeForm from './components/AccessCodeForm';
import Layout from './components/Layout';
import Logo from './components/Logo';
import { Button, ErrorNote, Loading } from './components/ui';
import { ACCESS_CODE_ERRORS, saveAccessCode } from './lib/access-code';
import { api, ApiError } from './lib/api';
import { currentAccount, signOut } from './lib/auth';
import { authConfigured, config } from './lib/config';
import { inviteFromPath, savedInvite } from './lib/invite';
import { lastPortal } from './lib/last-portal';
import { JoinConfirm, JoinLanding } from './pages/JoinPages';
import { SessionProvider, useSession } from './lib/session';
import type { Me, Settings } from './lib/types';
import AdminPage from './pages/admin/AdminPage';
import CoachHome from './pages/coach/CoachHome';
import RecentResponses from './pages/coach/RecentResponses';
import HelpPage from './pages/HelpPage';
import NotificationsPage from './pages/NotificationsPage';
import Catalogue from './pages/instructor/Catalogue';
import RecordLesson from './pages/instructor/RecordLesson';
import RecordedLessons, { RecordedLesson } from './pages/instructor/RecordedLessons';
import InstructorLessons from './pages/instructor/InstructorLessons';
import InstructorProfilePage from './pages/instructor/InstructorProfilePage';
import KeyGate from './pages/instructor/KeyGate';
import StudentDetail from './pages/instructor/StudentDetail';
import Students from './pages/instructor/Students';
import Landing from './pages/Landing';
import TermsPage, { StandaloneTerms, TermsText } from './pages/TermsPage';
import { isTestSite } from './lib/terms';
import SettingsPage from './pages/SettingsPage';
import MessagesPage from './pages/shared/MessagesPage';
import StudentInstructor from './pages/student/StudentInstructor';
import StudentLessons from './pages/student/StudentLessons';
import StudentNotes from './pages/student/StudentNotes';
import StudentProfilePage from './pages/student/StudentProfilePage';
import { birthdayLimits } from './pages/shared/AccountCard';

export default function App() {
  // LGL-01: the Disclaimer and terms open without signing in (and before accepting them).
  if (window.location.pathname === '/terms') return <StandaloneTerms />;
  const invite = inviteFromPath() ?? savedInvite();
  if (!config.devUser) {
    if (!authConfigured) return <Landing misconfigured />;
    if (!currentAccount()) return invite ? <JoinLanding token={invite} /> : <Landing />;
  }
  return <Boot />;
}

/** Loads the signed-in account (creating it on the first visit) and its settings, then the app. */
function Boot() {
  const [loaded, setLoaded] = useState<{ me: Me; settings: Settings }>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError(undefined);
    // "me" first: the first call creates the account (and uses the invite code).
    api
      .get<Me>('me')
      .then(async (me) => {
        // The account exists now; the invite code has done its job.
        saveAccessCode(null);
        setLoaded({ me, settings: await api.get<Settings>('me/settings') });
      })
      .catch(setError);
  }, [attempt]);

  if (error instanceof ApiError && ACCESS_CODE_ERRORS.includes(error.code)) {
    // Signed in to a brand-new account without a usable invite code.
    return (
      <div className="center-screen">
        <div className="card narrow">
          <Logo />
          <h1>Enter your invite code</h1>
          <p className="muted">BluGreen AI is invitation-only while we test it with friends and family.</p>
          <AccessCodeForm
            submitLabel="Finish creating my account"
            initialError={error.code === 'access_code_invalid' ? error : undefined}
            onAccepted={() => setAttempt((n) => n + 1)}
          />
          {config.devUser ? null : (
            <Button variant="ghost" onClick={() => void signOut()}>
              Sign out
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (error instanceof ApiError && error.code === 'account_blocked') {
    return (
      <div className="center-screen">
        <div className="card narrow">
          <Logo />
          <h1>BluGreen AI is for adults</h1>
          <p>You need to be 18 or older to use BluGreen AI during this test. Thanks for your interest.</p>
          {config.devUser ? null : (
            <Button variant="secondary" onClick={() => void signOut()}>
              Sign out
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (error) {
    const notReady = error instanceof ApiError && (error.status === 503 || error.status === 502 || error.status === 404);
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h1>Can't load BluGreen</h1>
          <ErrorNote error={error} />
          {notReady ? <p className="muted">The BluGreen service may be starting up. Try again in a minute.</p> : null}
          <div className="row">
            <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
            {config.devUser ? null : (
              <Button variant="secondary" onClick={() => void signOut()}>
                Sign out
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="center-screen">
        <Loading label="Signing you in" />
      </div>
    );
  }
  const invite = savedInvite();
  if (invite) {
    // Created in the last 10 minutes: they signed up through the invitation, so connect at once.
    const isNew = Date.now() - new Date(loaded.me.createdAt).getTime() < 10 * 60_000;
    return <JoinConfirm token={invite} isNew={isNew} onDone={() => setAttempt((n) => n + 1)} />;
  }
  if (!loaded.me.birthday) {
    return <AgeGate onDone={(err) => (err ? setError(err) : setAttempt((n) => n + 1))} />;
  }
  if (loaded.me.terms && loaded.me.terms.accepted !== loaded.me.terms.current) {
    return <TermsGate version={loaded.me.terms.current} renewed={!!loaded.me.terms.accepted} onDone={() => setAttempt((n) => n + 1)} />;
  }
  return (
    <SessionProvider me={loaded.me} settings={loaded.settings}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </SessionProvider>
  );
}

/** A2: a new account gives its date of birth once; BluGreen is for adults. */
function AgeGate({ onDone }: { onDone: (blocked?: unknown) => void }) {
  const [birthday, setBirthday] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const limits = birthdayLimits();
  return (
    <div className="center-screen">
      <form
        className="card narrow form age-gate"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(undefined);
          try {
            await api.post('me/age', { birthday });
            onDone();
          } catch (error) {
            if (error instanceof ApiError && error.code === 'account_blocked') onDone(error);
            else setErr(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Logo tagline />
        <h1>One more thing</h1>
        <p className="muted">BluGreen AI is for adults 18 and over. What's your date of birth?</p>
        <label className="visually-hidden" htmlFor="dob">
          Date of birth
        </label>
        {/* No max here: an honest younger date must reach the API to be refused. */}
        <input id="dob" type="date" required min={limits.min} max={new Date().toISOString().slice(0, 10)} value={birthday} onChange={(e) => setBirthday(e.target.value)} />
        <ErrorNote error={err} />
        <Button type="submit" busy={busy} disabled={!birthday}>
          Continue
        </Button>
      </form>
    </div>
  );
}

/**
 * LGL-01: every account accepts the Disclaimer and terms before first use, and again when the
 * version changes (for example the attorney's final wording). The API stores version and time.
 */
function TermsGate({ version, renewed, onDone }: { version: string; renewed: boolean; onDone: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  return (
    <div className="center-screen">
      <form
        className="card narrow form terms-gate"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(undefined);
          try {
            await api.post('me/terms', { version });
            onDone();
          } catch (error) {
            setErr(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Logo tagline />
        <h1>{renewed ? 'Our terms have changed' : 'Before you start'}</h1>
        <p>Please read and accept these terms before using BluGreen AI.</p>
        <ul className="terms-summary">
          <li>The whole BluGreen service, including lessons, scheduling, messages, recordings and AI answers, is provided as is, with no warranties of any kind.</li>
          <li>BluGreen AI does not guarantee any improvement in your golf game, your experience or your enjoyment.</li>
          <li>AI answers can be wrong or incomplete.</li>
          <li>Nothing here replaces your instructor, or a doctor for pain or injury.</li>
          {isTestSite ? <li>This is the {config.envLabel} test site. Your data may be reset at any time.</li> : null}
        </ul>
        <details className="terms-full">
          <summary>Read the full Disclaimer and terms</summary>
          <TermsText />
        </details>
        <label className="check-row">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required />
          <span>
            I have read and accept the{' '}
            <a href="/terms" target="_blank" rel="noopener">
              Disclaimer and terms
            </a>
            .
          </span>
        </label>
        <ErrorNote error={err} />
        <Button type="submit" busy={busy} disabled={!agreed}>
          Continue
        </Button>
        {config.devUser ? null : (
          <Button variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        )}
      </form>
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="student">
          {/* Home is the coach: real-time advice from your own lessons. */}
          <Route index element={<CoachHome portal="student" />} />
          <Route path="history" element={<RecentResponses portal="student" />} />
          <Route path="lessons" element={<StudentLessons />} />
          <Route path="notes" element={<StudentNotes />} />
          <Route path="instructor" element={<StudentInstructor />} />
          <Route path="messages" element={<MessagesPage mode="personal" />} />
          <Route path="profile" element={<StudentProfilePage />} />
        </Route>
        <Route path="instructor" element={<InstructorGate />}>
          <Route index element={<CoachHome portal="instructor" />} />
          <Route path="history" element={<RecentResponses portal="instructor" />} />
          <Route path="students" element={<Students />} />
          <Route path="students/:studentId" element={<StudentDetail />} />
          <Route path="lessons" element={<InstructorLessons />} />
          <Route path="catalogue" element={<Catalogue />} />
          <Route path="record" element={<RecordLesson />} />
          <Route path="recorded" element={<RecordedLessons />} />
          <Route path="recorded/:id" element={<RecordedLesson />} />
          <Route path="messages" element={<MessagesPage mode="personal" />} />
          <Route path="profile" element={<InstructorProfilePage />} />
        </Route>
        <Route path="settings" element={<SettingsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="terms" element={<TermsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="admin" element={<AdminGate />}>
          <Route index element={<AdminPage />} />
          <Route path=":tab" element={<AdminPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function Home() {
  const { portalOpen } = useSession();
  return <Navigate to={lastPortal() === 'instructor' && portalOpen ? '/instructor' : '/student'} replace />;
}

/** The instructor portal needs the instructor role and the key, once per browser session (not for admins). */
function InstructorGate() {
  const { portalOpen } = useSession();
  return portalOpen ? <Outlet /> : <KeyGate />;
}

function AdminGate() {
  const { has } = useSession();
  return has('admin') ? <Outlet /> : <Navigate to="/" replace />;
}
