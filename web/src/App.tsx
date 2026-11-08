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
import { lastPortal } from './lib/last-portal';
import { SessionProvider, useSession } from './lib/session';
import type { Me } from './lib/types';
import AdminPage from './pages/admin/AdminPage';
import InstructorHome from './pages/instructor/InstructorHome';
import InstructorLessons from './pages/instructor/InstructorLessons';
import InstructorProfilePage from './pages/instructor/InstructorProfilePage';
import Catalogue from './pages/instructor/Catalogue';
import KeyGate from './pages/instructor/KeyGate';
import StudentDetail from './pages/instructor/StudentDetail';
import Students from './pages/instructor/Students';
import Landing from './pages/Landing';
import MessagesPage from './pages/shared/MessagesPage';
import StudentHome from './pages/student/StudentHome';
import StudentInstructor from './pages/student/StudentInstructor';
import StudentLessons from './pages/student/StudentLessons';
import StudentNotes from './pages/student/StudentNotes';
import StudentProfilePage from './pages/student/StudentProfilePage';

export default function App() {
  if (!config.devUser) {
    if (!authConfigured) return <Landing misconfigured />;
    if (!currentAccount()) return <Landing />;
  }
  return <Boot />;
}

/** Loads the signed-in account (creating it on the first visit), then the app. */
function Boot() {
  const [me, setMe] = useState<Me>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError(undefined);
    api.get<Me>('me').then((m) => {
      // The account exists now; the invite code has done its job.
      saveAccessCode(null);
      setMe(m);
    }, setError);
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
  if (!me) {
    return (
      <div className="center-screen">
        <Loading label="Signing you in" />
      </div>
    );
  }
  return (
    <SessionProvider me={me}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </SessionProvider>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="student">
          <Route index element={<StudentHome />} />
          <Route path="lessons" element={<StudentLessons />} />
          <Route path="notes" element={<StudentNotes />} />
          <Route path="instructor" element={<StudentInstructor />} />
          <Route path="messages" element={<MessagesPage mode="personal" />} />
          <Route path="profile" element={<StudentProfilePage />} />
        </Route>
        <Route path="instructor" element={<InstructorGate />}>
          <Route index element={<InstructorHome />} />
          <Route path="students" element={<Students />} />
          <Route path="students/:studentId" element={<StudentDetail />} />
          <Route path="lessons" element={<InstructorLessons />} />
          <Route path="catalogue" element={<Catalogue />} />
          <Route path="messages" element={<MessagesPage mode="personal" />} />
          <Route path="profile" element={<InstructorProfilePage />} />
        </Route>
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

/** The instructor portal needs the instructor role and the key, once per browser session. */
function InstructorGate() {
  const { portalOpen } = useSession();
  return portalOpen ? <Outlet /> : <KeyGate />;
}

function AdminGate() {
  const { has } = useSession();
  return has('admin') ? <Outlet /> : <Navigate to="/" replace />;
}
