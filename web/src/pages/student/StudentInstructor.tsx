import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BookingFlow from '../../components/BookingFlow';
import { InstructorCard } from '../../components/InstructorCard';
import { Badge, Button, Card, Empty, ErrorNote, Loading, Modal, Notice, PageHeader } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDuration, fmtPrice } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { InstructorDetail, InstructorSummary, MyInstructor, Transfer } from '../../lib/types';

/**
 * Your instructor, and the catalogue of instructors who chose to be listed (ST1). Ask to become
 * someone's student, optionally picking your first lesson and time at once (ST2).
 */
export default function StudentInstructor() {
  const mine = useLoad(async () => {
    const link = await api.get<MyInstructor | null>('me/instructor');
    const detail = link ? await api.get<InstructorDetail>(`instructors/${link.instructor.id}`) : null;
    return { link, detail };
  }, []);
  const transfer = useLoad(() => api.get<Transfer | null>('me/transfer'), []);
  const focusAreas = useLoad(() => api.get<string[]>('instructors-focus'), []);
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const results = useLoad(() => api.get<InstructorSummary[]>(`instructors${qs({ q: debounced, focus })}`), [debounced, focus]);
  const [viewing, setViewing] = useState<string>();
  const [booking, setBooking] = useState<{ instructor: InstructorDetail; lessonTypeId?: string }>();
  const act = useAction();

  const join = (instructorId: string, name: string) =>
    act.run(async () => {
      if (mine.data?.link && !window.confirm(`Ask ${name} to be your instructor? This replaces ${mine.data.link.instructor.displayName}.`)) return;
      await api.put('me/instructor', { instructorId });
      setViewing(undefined);
      await mine.reload();
    });

  const leave = () =>
    act.run(async () => {
      const l = mine.data?.link;
      if (!l) return;
      const verb = l.status === 'pending' ? 'Withdraw your request to' : 'Stop taking lessons from';
      if (!window.confirm(`${verb} ${l.instructor.displayName}? Your notes and past lessons stay with you.`)) return;
      await api.del('me/instructor');
      await mine.reload();
    });

  const link = mine.data?.link;
  const connectionTo = (id: string): 'none' | 'pending' | 'active' => (link?.instructor.id === id ? link.status : 'none');

  return (
    <div className="page">
      <PageHeader title="Your instructor" />
      <ErrorNote error={mine.error} />
      <ErrorNote error={act.error} />
      {transfer.data ? <TransferPrompt transfer={transfer.data} onDone={() => void Promise.all([transfer.reload(), mine.reload()])} /> : null}
      <Card>
        {mine.loading && !mine.data ? (
          <Loading />
        ) : link && mine.data?.detail ? (
          <InstructorCard
            instructor={mine.data.detail}
            actions={
              <>
                {link.status === 'pending' ? (
                  <Badge tone="flag">Waiting for {link.instructor.displayName.split(' ')[0]} to accept</Badge>
                ) : (
                  <>
                    <Badge tone="green">Your instructor</Badge>
                    <Button onClick={() => setBooking({ instructor: mine.data!.detail! })}>Request a lesson</Button>
                    <Link className="btn btn-secondary" to={`/student/messages?with=${link.instructor.id}`}>
                      Message
                    </Link>
                  </>
                )}
                <Button variant="ghost" busy={act.busy} onClick={() => void leave()}>
                  {link.status === 'pending' ? 'Withdraw request' : 'Leave'}
                </Button>
              </>
            }
          />
        ) : (
          <Empty>You don't have an instructor yet. Find one below. You can use your coach without one, too.</Empty>
        )}
      </Card>

      <Card title="Find an instructor">
        <input
          type="search"
          placeholder="Search by name, course or city"
          aria-label="Search instructors"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="chips filter-chips" role="group" aria-label="What do you want help with?">
          <span className="muted small">Help with:</span>
          {['', ...(focusAreas.data ?? [])].map((f) => (
            <button key={f || 'all'} type="button" className={`chip-btn${focus === f ? ' on' : ''}`} aria-pressed={focus === f} onClick={() => setFocus(f)}>
              {f || 'Anything'}
            </button>
          ))}
        </div>
        <ErrorNote error={results.error} />
        {results.loading && !results.data ? <Loading /> : null}
        {results.data ? (
          results.data.length ? (
            <ul className="list">
              {results.data.map((i) => (
                <li key={i.id}>
                  <InstructorCard
                    instructor={i}
                    actions={
                      <>
                        <Button variant="secondary" onClick={() => setViewing(i.id)}>
                          See lessons and prices
                        </Button>
                        {link?.instructor.id === i.id ? null : (
                          <Button variant="ghost" busy={act.busy} onClick={() => void join(i.id, i.displayName)}>
                            Ask to become their student
                          </Button>
                        )}
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No instructors match{debounced ? ` “${debounced}”` : ''}{focus ? ` for ${focus}` : ''}.</Empty>
          )
        ) : null}
      </Card>

      <Modal open={!!viewing} title="Instructor" onClose={() => setViewing(undefined)}>
        {viewing ? (
          <InstructorModal
            id={viewing}
            connection={connectionTo(viewing)}
            onBook={(instructor, lessonTypeId) => {
              setViewing(undefined);
              setBooking({ instructor, lessonTypeId });
            }}
            onJoin={join}
            busy={act.busy}
          />
        ) : null}
      </Modal>

      <Modal open={!!booking} title="Request a lesson" onClose={() => setBooking(undefined)}>
        {booking ? (
          <BookingFlow
            instructor={booking.instructor}
            connection={connectionTo(booking.instructor.id)}
            initialLessonTypeId={booking.lessonTypeId}
            onDone={() => {
              setBooking(undefined);
              void mine.reload();
            }}
          />
        ) : null}
      </Modal>
    </div>
  );
}

function InstructorModal({
  id,
  connection,
  onBook,
  onJoin,
  busy,
}: {
  id: string;
  connection: 'none' | 'pending' | 'active';
  onBook: (instructor: InstructorDetail, lessonTypeId?: string) => void;
  onJoin: (id: string, name: string) => void;
  busy: boolean;
}) {
  const d = useLoad(() => api.get<InstructorDetail>(`instructors/${id}`), [id]);
  if (d.error) return <ErrorNote error={d.error} />;
  if (!d.data) return <Loading />;
  const i = d.data;
  return (
    <>
      <InstructorCard instructor={{ ...i, lessonTypes: [] }} />
      <h3>Lessons</h3>
      {i.lessonTypes.length ? (
        <ul className="list compact">
          {i.lessonTypes.map((t) => (
            <li key={t.id} className="row spread">
              <span>
                <strong>{t.title}</strong>
                <span className="muted block small">
                  {fmtDuration(t.durationMinutes)}{t.priceCents != null ? ` · ${fmtPrice(t.priceCents, t.currency)}` : ''}
                  {t.description ? ` · ${t.description}` : ''}
                </span>
              </span>
              {connection === 'pending' ? null : (
                <Button variant="secondary" onClick={() => onBook(i, t.id)}>
                  {connection === 'active' ? 'Request this lesson' : 'Choose this lesson'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No lessons listed yet.</p>
      )}
      {connection === 'none' ? (
        <div className="row">
          <Button variant="ghost" busy={busy} onClick={() => onJoin(i.id, i.displayName)}>
            Ask to become their student without booking
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** IN5: your instructor suggested another; you decide, and whether they see your history. */
function TransferPrompt({ transfer, onDone }: { transfer: Transfer; onDone: () => void }) {
  const [share, setShare] = useState(false);
  const act = useAction();
  const respond = (accept: boolean) =>
    act.run(async () => {
      await api.post(`me/transfer/${transfer.id}`, { accept, shareHistory: share });
      onDone();
    });
  if (transfer.studentAcceptedAt) {
    return <Notice>You accepted moving to {transfer.to.displayName}. It completes when they accept too.</Notice>;
  }
  return (
    <Card title="A new instructor for you?" className="highlight">
      <p>
        {transfer.from?.displayName ?? 'Your instructor'} suggests {transfer.to.displayName} as your instructor. It only happens if you and{' '}
        {transfer.to.displayName.split(' ')[0]} both agree.
      </p>
      <label className="check">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Let {transfer.to.displayName.split(' ')[0]} see my past
        lessons and notes
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <Button busy={act.busy} onClick={() => void respond(true)}>
          Accept
        </Button>
        <Button variant="ghost" busy={act.busy} onClick={() => void respond(false)}>
          Decline
        </Button>
      </div>
    </Card>
  );
}
