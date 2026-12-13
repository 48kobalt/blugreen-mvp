import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Logo from '../../components/Logo';
import { Button, ErrorNote } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { CoachAction, CoachMessage, Lesson, MyInstructor, Portal } from '../../lib/types';
import CoachAnswer from './CoachAnswer';

const SUGGESTIONS: Record<Portal, string[]> = {
  student: [
    'What should I work on before my next round?',
    'What has my instructor told me about my swing?',
    'Summarize my short game lessons.',
    'What drills should I practice this week?',
  ],
  instructor: [
    'Which students have lessons this week?',
    'What did I cover with my students last week?',
    'Who has asked for a lesson?',
    'Which students haven’t had a lesson in a month?',
  ],
};

/** Where the conversation on screen starts; "New chat" moves it. History stays in Recent responses. */
const SINCE_KEY = (p: Portal) => `bg.coachSince.${p}`;
function readSince(p: Portal): string {
  try {
    return sessionStorage.getItem(SINCE_KEY(p)) ?? '';
  } catch {
    return '';
  }
}

/**
 * Home: ask the coach. Real-time, personalized golf advice from your own lessons (students), or
 * answers about your students (instructors), with the shortcuts from the 8-31 mockups above it.
 */
export default function CoachHome({ portal }: { portal: Portal }) {
  const { me } = useSession();
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [since, setSince] = useState(() => readSince(portal));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [failed, setFailed] = useState<{ question: string; general: boolean }>();
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const history = useLoad(() => api.get<CoachMessage[]>(`coach/history?portal=${portal}&limit=40`), [portal]);
  useEffect(() => {
    if (history.data) setMessages([...history.data].reverse());
  }, [history.data]);

  useEffect(() => {
    document.title = 'Coach · BluGreen AI';
  }, []);

  const shown = messages.filter((m) => !since || m.createdAt > since);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [shown.length, busy]);

  const send = async (question: string, general = false) => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(undefined);
    setFailed(undefined);
    const known = new Set(messages.map((m) => m.id));
    try {
      // REL-01: the API gives up at about 35 s; wait a little longer than that, never forever.
      const r = await api.post<{ question: CoachMessage; answer: CoachMessage }>('coach/ask', { question: q, portal, general }, { timeoutMs: 42_000 });
      setMessages((m) => [...m, r.question, r.answer]);
    } catch (err) {
      // A gateway timeout or dropped connection can hide an answer the server did save. Look
      // before offering "Try again", so the question isn't asked (and counted) twice.
      if (err instanceof ApiError && (err.status === 0 || (err.status >= 500 && err.code === 'http_error'))) {
        const arrived = await api.get<CoachMessage[]>(`coach/history?portal=${portal}&limit=40`).catch(() => undefined);
        const fresh = arrived?.filter((m) => !known.has(m.id)) ?? [];
        if (fresh.some((m) => m.role === 'coach')) {
          setMessages([...arrived!].reverse());
          return;
        }
      }
      setError(err);
      setFailed({ question: q, general });
    } finally {
      setBusy(false);
    }
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    // REL-02: Enter while the coach is busy keeps the question in the box.
    if (busy) return;
    const q = input;
    setInput('');
    void send(q);
  };

  const replace = (updated: CoachMessage) => setMessages((m) => m.map((x) => (x.id === updated.id ? updated : x)));
  const decide = async (a: CoachAction, verb: 'confirm' | 'cancel') => {
    setBusy(true);
    setError(undefined);
    try {
      replace(await api.post<CoachMessage>(`coach/actions/${a.id}/${verb}`));
    } catch (err) {
      setError(err);
      void history.reload();
    } finally {
      setBusy(false);
    }
  };

  const newChat = () => {
    const now = new Date().toISOString();
    try {
      sessionStorage.setItem(SINCE_KEY(portal), now);
    } catch {
      // Only for this visit then.
    }
    setSince(now);
    setError(undefined);
    inputRef.current?.focus();
  };

  /** The golfer's question an answer replied to, for "Get general advice". */
  const questionBefore = (i: number) => {
    for (let j = i - 1; j >= 0; j--) if (shown[j].role === 'user') return shown[j].body;
    return '';
  };

  const firstName = me.displayName.split(' ')[0];

  return (
    <div className="coach">
      <div className="coach-top">
        {portal === 'student' ? <StudentShortcuts /> : <InstructorShortcuts />}
        {shown.length ? (
          <Button variant="ghost" onClick={newChat}>
            + New chat
          </Button>
        ) : null}
      </div>

      <div className="coach-thread" role="log" aria-live="polite" aria-label="Conversation with your coach">
        {!shown.length && !busy ? (
          <section className="coach-welcome">
            <Logo tagline />
            <h1>{firstName ? `What are we working on today, ${firstName}?` : 'What are we working on today?'}</h1>
            <p className="muted">
              {portal === 'student'
                ? "Ask anything about your game. Your coach answers from your own lesson notes, and says so when they don't cover it."
                : 'Ask about your students, their lessons and what you covered. Only your own students.'}
            </p>
            <ul className="suggestions">
              {SUGGESTIONS[portal].map((s) => (
                <li key={s}>
                  <button type="button" className="suggestion" onClick={() => void send(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {shown.map((m, i) =>
          m.role === 'user' ? (
            <div key={m.id} className="msg msg-user">
              <div className="bubble mine">
                <p>{m.body}</p>
              </div>
            </div>
          ) : (
            <div key={m.id} className="msg msg-coach">
              <CoachAvatar />
              <div className="bubble">
                <span className="from">Coach</span>
                <CoachAnswer
                  message={m}
                  question={shown[i - 1]?.role === 'user' ? shown[i - 1].body : undefined}
                  portal={portal}
                  busy={busy}
                  onGeneral={() => void send(questionBefore(i), true)}
                  onConfirm={(a) => void decide(a, 'confirm')}
                  onCancel={(a) => void decide(a, 'cancel')}
                />
              </div>
            </div>
          ),
        )}

        {busy ? (
          <div className="msg msg-coach">
            <CoachAvatar />
            <div className="bubble">
              <span className="from">Coach</span>
              <span className="typing" aria-hidden>
                <span />
                <span />
                <span />
              </span>
              <span className="visually-hidden">Coach is thinking…</span>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="coach-error">
            <ErrorNote error={error} />
            {failed && !(error instanceof ApiError && error.status === 429) ? (
              <Button variant="secondary" onClick={() => void send(failed.question, failed.general)}>
                Try again
              </Button>
            ) : null}
          </div>
        ) : null}
        <ErrorNote error={history.error} />
        <div ref={endRef} />
      </div>

      <div className="coach-dock">
        <form className="coach-composer" onSubmit={submit}>
          <label htmlFor="coach-q" className="visually-hidden">
            Ask your coach
          </label>
          <textarea
            id="coach-q"
            ref={inputRef}
            rows={1}
            maxLength={2000}
            enterKeyHint="send"
            placeholder={portal === 'student' ? 'Ask your coach about your game…' : 'Ask about your students…'}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button type="submit" className="send" disabled={busy || !input.trim()} aria-label="Send">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M4 12h14M12 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </form>
        {/* LGL-01: one line, always visible; the full text is one tap away. */}
        <p className="coach-disc">
          {portal === 'student'
            ? "AI answers can be wrong. They don't replace your instructor or medical advice."
            : 'AI answers can be wrong. Check anything important against your own notes.'}{' '}
          BluGreen comes with no warranties. <Link to="/terms">Terms</Link>
        </p>
      </div>
    </div>
  );
}

function CoachAvatar() {
  return (
    <span className="coach-avatar" aria-hidden>
      <svg viewBox="0 0 24 24" width="18" height="18">
        <path d="M8 21V3M8 4l9 3.5L8 11M4 21h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** One tap to the instructor (ST3), the next lesson, and booking one. */
function StudentShortcuts() {
  const data = useLoad(() => Promise.all([api.get<MyInstructor | null>('me/instructor'), api.get<Lesson[]>('me/lessons')]), []);
  if (!data.data) return <div className="shortcuts" />;
  const [instructor, lessons] = data.data;
  const next = lessons
    .filter((l) => l.status === 'scheduled' && l.scheduledStart && new Date(l.scheduledStart).getTime() > Date.now() - 3_600_000)
    .sort((a, b) => +new Date(a.scheduledStart!) - +new Date(b.scheduledStart!))[0];
  const active = instructor?.status === 'active';
  return (
    <div className="shortcuts">
      {active ? (
        <Link className="chip-link" to={`/student/messages?with=${instructor.instructor.id}`}>
          Message {instructor.instructor.displayName.split(' ')[0]}
        </Link>
      ) : (
        <Link className="chip-link" to="/student/instructor">
          Find an instructor
        </Link>
      )}
      {next ? (
        <Link className="chip-link" to="/student/lessons">
          Next lesson: {fmtDateTime(next.scheduledStart!)}
        </Link>
      ) : active ? (
        <Link className="chip-link" to="/student/lessons?request=1">
          Request a lesson
        </Link>
      ) : null}
    </div>
  );
}

/** The instructor home shortcuts from the 8-31 mockup. */
function InstructorShortcuts() {
  return (
    <div className="shortcuts">
      <Link className="chip-link primary" to="/instructor/record">
        Record new lesson
      </Link>
      <Link className="chip-link" to="/instructor/record?upload=1">
        Upload
      </Link>
      <Link className="chip-link" to="/instructor/recorded">
        Lesson catalogue
      </Link>
      <Link className="chip-link" to="/instructor/students">
        Student directory
      </Link>
      <Link className="chip-link" to="/instructor/lessons">
        Calendar &amp; lessons
      </Link>
    </div>
  );
}
