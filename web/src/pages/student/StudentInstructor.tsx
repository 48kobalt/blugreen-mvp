import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { InstructorCard } from '../../components/InstructorCard';
import { Badge, Button, Card, Empty, ErrorNote, Loading, Modal, PageHeader } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { useAction, useLoad } from '../../lib/hooks';
import type { InstructorDetail, InstructorSummary, MyInstructor } from '../../lib/types';

export default function StudentInstructor() {
  const mine = useLoad(async () => {
    const link = await api.get<MyInstructor | null>('me/instructor');
    const detail = link ? await api.get<InstructorDetail>(`instructors/${link.instructor.id}`) : null;
    return { link, detail };
  }, []);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const results = useLoad(() => api.get<InstructorSummary[]>(`instructors${qs({ q: debounced })}`), [debounced]);
  const [viewing, setViewing] = useState<string>();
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

  return (
    <div className="page">
      <PageHeader title="Your instructor" />
      <ErrorNote error={mine.error} />
      <ErrorNote error={act.error} />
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
                    <Link className="btn btn-primary" to="/student/lessons?request=1">
                      Request a lesson
                    </Link>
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
          <Empty>You don't have an instructor yet. Find one below and ask to join.</Empty>
        )}
      </Card>

      <Card title="Find an instructor">
        <input
          type="search"
          placeholder="Search by name or course"
          aria-label="Search instructors"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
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
                          View lessons
                        </Button>
                        {link?.instructor.id === i.id ? null : (
                          <Button busy={act.busy} onClick={() => void join(i.id, i.displayName)}>
                            Ask to join
                          </Button>
                        )}
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No instructors match “{debounced}”.</Empty>
          )
        ) : null}
      </Card>

      <Modal open={!!viewing} title="Instructor" onClose={() => setViewing(undefined)}>
        {viewing ? <InstructorModal id={viewing} isMine={link?.instructor.id === viewing} onJoin={join} busy={act.busy} /> : null}
      </Modal>
    </div>
  );
}

function InstructorModal({
  id,
  isMine,
  onJoin,
  busy,
}: {
  id: string;
  isMine: boolean;
  onJoin: (id: string, name: string) => void;
  busy: boolean;
}) {
  const d = useLoad(() => api.get<InstructorDetail>(`instructors/${id}`), [id]);
  if (d.error) return <ErrorNote error={d.error} />;
  if (!d.data) return <Loading />;
  return (
    <InstructorCard
      instructor={d.data}
      actions={
        isMine ? null : (
          <Button busy={busy} onClick={() => onJoin(d.data!.id, d.data!.displayName)}>
            Ask to join
          </Button>
        )
      }
    />
  );
}
