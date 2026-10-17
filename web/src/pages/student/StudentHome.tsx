import { Link } from 'react-router-dom';
import { LessonItem } from '../../components/LessonItem';
import { NoteItem } from '../../components/NoteItem';
import { Card, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtWhen, splitLessons } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Conversation, Lesson, MyInstructor, Note } from '../../lib/types';

export default function StudentHome() {
  const { me } = useSession();
  const data = useLoad(
    () =>
      Promise.all([
        api.get<MyInstructor | null>('me/instructor'),
        api.get<Lesson[]>('me/lessons'),
        api.get<Note[]>('me/notes'),
        api.get<Conversation[]>('me/conversations'),
      ]),
    [],
  );
  const firstName = me.displayName.split(' ')[0] || 'golfer';

  if (!data.data) {
    return (
      <div className="page">
        <PageHeader title={`Hi, ${firstName}`} />
        {data.error ? <ErrorNote error={data.error} /> : <Loading />}
      </div>
    );
  }
  const [instructor, lessons, notes, convos] = data.data;
  const { upcoming, requested } = splitLessons(lessons);
  const unread = convos.filter((c) => c.unread > 0);

  return (
    <div className="page">
      <PageHeader title={`Hi, ${firstName}`} subtitle="Your golf at a glance." />
      <div className="dash">
        <Card title="Next lesson" actions={<Link to="/student/lessons">All lessons</Link>}>
          {upcoming[0] ? (
            <ul className="list">
              <LessonItem lesson={upcoming[0]} who={upcoming[0].instructor.displayName} />
            </ul>
          ) : (
            <Empty>
              No lesson scheduled.{' '}
              {instructor?.status === 'active' ? <Link to="/student/lessons?request=1">Request one</Link> : null}
            </Empty>
          )}
          {requested.length ? (
            <p className="muted">
              {requested.length} lesson {requested.length === 1 ? 'request is' : 'requests are'} waiting for your instructor.
            </p>
          ) : null}
        </Card>

        <Card title="Your instructor">
          {instructor ? (
            <p>
              <strong>{instructor.instructor.displayName}</strong>
              {instructor.instructor.location ? <span className="muted"> · {instructor.instructor.location}</span> : null}
              {instructor.status === 'pending' ? <span className="muted"> · waiting to accept you</span> : null}
            </p>
          ) : (
            <Empty>
              No instructor yet. <Link to="/student/instructor">Find one</Link>
            </Empty>
          )}
        </Card>

        <Card title="Messages" actions={<Link to="/student/messages">Open</Link>}>
          {unread.length ? (
            <ul className="list compact">
              {unread.map((c) => (
                <li key={c.with.id}>
                  <Link to={`/student/messages?with=${c.with.id}`}>
                    <strong>{c.with.displayName}</strong> <span className="badge badge-green">{c.unread} new</span>
                  </Link>
                  <div className="muted ellipsis">
                    {c.lastMessage.body} · {fmtWhen(c.lastMessage.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No new messages.</Empty>
          )}
        </Card>

        <Card title="Latest notes" actions={<Link to="/student/notes">All notes</Link>} className="span2">
          {notes.length ? (
            <ul className="list">
              {notes.slice(0, 3).map((n) => (
                <NoteItem key={n.id} note={n} meId={me.id} lesson={lessons.find((l) => l.id === n.lessonId)} />
              ))}
            </ul>
          ) : (
            <Empty>Notes from your lessons will show up here.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
