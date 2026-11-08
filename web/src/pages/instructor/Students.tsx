import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { StudentLink } from '../../lib/types';

export default function Students() {
  const students = useLoad(() => api.get<StudentLink[]>('instructor/students'), []);
  const [q, setQ] = useState('');
  const act = useAction();

  const all = students.data ?? [];
  const match = (s: StudentLink) => !q || s.displayName.toLowerCase().includes(q.toLowerCase());
  const pending = all.filter((s) => s.status === 'pending' && match(s));
  const active = all.filter((s) => s.status === 'active' && match(s));

  const accept = (s: StudentLink) =>
    act.run(async () => {
      const u = await api.patch<StudentLink>(`instructor/students/${s.id}`, { status: 'active' });
      students.setData((ss) => ss?.map((x) => (x.id === s.id ? u : x)));
    });
  const decline = (s: StudentLink) =>
    act.run(async () => {
      if (!window.confirm(`Decline ${s.displayName}'s request?`)) return;
      await api.del(`instructor/students/${s.id}`);
      students.setData((ss) => ss?.filter((x) => x.id !== s.id));
    });

  return (
    <div className="page">
      <PageHeader title="Students" />
      <input type="search" placeholder="Search students" aria-label="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={students.error} />
      <ErrorNote error={act.error} />
      {students.loading && !students.data ? <Loading /> : null}
      {pending.length ? (
        <Card title="Requests">
          <ul className="list">
            {pending.map((s) => (
              <li key={s.id} className="person">
                <Avatar name={s.displayName} userId={s.id} photo={s.photoUpdatedAt} />
                <div className="person-main">
                  <strong>{s.displayName}</strong>
                  <div className="muted">Asked {fmtDate(s.requestedAt)}</div>
                  {s.profile?.goals ? <div className="muted">Goal: {s.profile.goals}</div> : null}
                  <div className="row">
                    <Button busy={act.busy} onClick={() => void accept(s)}>
                      Accept
                    </Button>
                    <Button variant="ghost" busy={act.busy} onClick={() => void decline(s)}>
                      Decline
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {students.data ? (
        <Card title="Your students">
          {active.length ? (
            <ul className="list">
              {active.map((s) => (
                <li key={s.id}>
                  <Link to={`/instructor/students/${s.id}`} className="person link-row">
                    <Avatar name={s.displayName} userId={s.id} photo={s.photoUpdatedAt} />
                    <div className="person-main">
                      <strong>{s.displayName}</strong>
                      <div className="muted">
                        {[
                          s.profile?.handicap != null ? `Handicap ${s.profile.handicap}` : null,
                          s.profile?.homeCourse,
                          s.profile?.dominantHand ? `${s.profile.dominantHand}-handed` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {s.profile?.goals ? <div className="muted">Goal: {s.profile.goals}</div> : null}
                    </div>
                    <Badge tone="blue">Open</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{all.length ? 'No students match.' : 'No students yet. Students find you by name and ask to join.'}</Empty>
          )}
        </Card>
      ) : null}
    </div>
  );
}
