import { Link } from 'react-router-dom';
import { LessonItem } from '../../components/LessonItem';
import { Button, Card, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtWhen, splitLessons } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Conversation, Lesson, StudentLink } from '../../lib/types';
import { useLessonActions } from './useLessonActions';

export default function InstructorHome() {
  const { me } = useSession();
  const data = useLoad(
    () =>
      Promise.all([
        api.get<StudentLink[]>('instructor/students'),
        api.get<Lesson[]>('instructor/lessons'),
        api.get<Conversation[]>('me/conversations'),
      ]),
    [],
  );
  const accept = useAction();
  const lessonActions = useLessonActions(() => void data.reload());

  const firstName = me.displayName.split(' ')[0] || 'coach';
  if (!data.data) {
    return (
      <div className="page">
        <PageHeader title={`Hi, ${firstName}`} />
        {data.error ? <ErrorNote error={data.error} /> : <Loading />}
      </div>
    );
  }
  const [students, lessons, convos] = data.data;
  const pending = students.filter((s) => s.status === 'pending');
  const active = students.filter((s) => s.status === 'active');
  const { upcoming, requested } = splitLessons(lessons);
  const unread = convos.filter((c) => c.unread > 0);

  return (
    <div className="page">
      <PageHeader title={`Hi, ${firstName}`} subtitle={`${active.length} ${active.length === 1 ? 'student' : 'students'} · ${upcoming.length} upcoming ${upcoming.length === 1 ? 'lesson' : 'lessons'}`} />
      <ErrorNote error={accept.error} />
      <ErrorNote error={lessonActions.error} />
      <div className="dash">
        {pending.length ? (
          <Card title="New student requests" className="span2 highlight">
            <ul className="list">
              {pending.map((s) => (
                <li key={s.id} className="row spread">
                  <span>
                    <strong>{s.displayName}</strong>
                    <span className="muted"> · asked {fmtWhen(s.requestedAt)}</span>
                  </span>
                  <span className="row">
                    <Button
                      busy={accept.busy}
                      onClick={() =>
                        accept.run(async () => {
                          await api.patch(`instructor/students/${s.id}`, { status: 'active' });
                          await data.reload();
                        })
                      }
                    >
                      Accept
                    </Button>
                    <Link className="btn btn-ghost" to={`/instructor/students/${s.id}`}>
                      View
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {requested.length ? (
          <Card title="Lesson requests" className="span2">
            <ul className="list">
              {requested.map((l) => (
                <LessonItem key={l.id} lesson={l} who={l.student.displayName} actions={lessonActions.actions(l)} />
              ))}
            </ul>
          </Card>
        ) : null}

        <Card title="Upcoming lessons" actions={<Link to="/instructor/lessons">Calendar</Link>}>
          {upcoming.length ? (
            <ul className="list">
              {upcoming.slice(0, 5).map((l) => (
                <LessonItem key={l.id} lesson={l} who={l.student.displayName} />
              ))}
            </ul>
          ) : (
            <Empty>Nothing scheduled.</Empty>
          )}
        </Card>

        <Card title="Messages" actions={<Link to="/instructor/messages">Open</Link>}>
          {unread.length ? (
            <ul className="list compact">
              {unread.map((c) => (
                <li key={c.with.id}>
                  <Link to={`/instructor/messages?with=${c.with.id}`}>
                    <strong>{c.with.displayName}</strong> <span className="badge badge-green">{c.unread} new</span>
                  </Link>
                  <div className="muted ellipsis">{c.lastMessage.body}</div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No new messages.</Empty>
          )}
        </Card>
      </div>
      {lessonActions.dialog}
    </div>
  );
}
