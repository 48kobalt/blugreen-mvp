import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LessonItem } from '../../components/LessonItem';
import { NoteForm } from '../../components/NoteForm';
import { NoteItem } from '../../components/NoteItem';
import { Avatar, Button, Card, Empty, ErrorNote, Loading, Modal, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, splitLessons } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Lesson, LessonType, Note, StudentLink } from '../../lib/types';
import { BookForm } from './lessonForms';
import { useLessonActions } from './useLessonActions';

export default function StudentDetail() {
  const { studentId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const lessonFilter = params.get('lesson') ?? '';
  const { me } = useSession();
  const navigate = useNavigate();
  const student = useLoad(() => api.get<StudentLink>(`instructor/students/${studentId}`), [studentId]);
  const active = student.data?.status === 'active';
  const lessons = useLoad(
    async () => (await api.get<Lesson[]>('instructor/lessons')).filter((l) => l.student.id === studentId),
    [studentId],
  );
  const notes = useLoad(
    () => (active ? api.get<Note[]>(`instructor/students/${studentId}/notes`) : Promise.resolve([])),
    [studentId, active],
  );
  const types = useLoad(() => api.get<LessonType[]>('instructor/lesson-types'), []);
  const [booking, setBooking] = useState(false);
  const act = useAction();
  const lessonActions = useLessonActions((l) => lessons.setData((ls) => ls?.map((x) => (x.id === l.id ? l : x))));

  if (student.error) {
    return (
      <div className="page">
        <PageHeader title="Student" />
        <ErrorNote error={student.error} />
        <Link to="/instructor/students">Back to students</Link>
      </div>
    );
  }
  if (!student.data) return <Loading />;
  const s = student.data;
  const p = s.profile ?? {};
  const { upcoming, requested, past } = splitLessons(lessons.data ?? []);
  const lessonById = new Map((lessons.data ?? []).map((l) => [l.id, l]));
  const shownNotes = (notes.data ?? []).filter((n) => !lessonFilter || n.lessonId === lessonFilter);

  return (
    <div className="page">
      <p className="crumbs">
        <Link to="/instructor/students">Students</Link> ›
      </p>
      <PageHeader
        title={s.displayName}
        actions={
          active ? (
            <>
              <Button onClick={() => setBooking(true)}>Book lesson</Button>
              <Link className="btn btn-secondary" to={`/instructor/messages?with=${s.id}`}>
                Message
              </Link>
            </>
          ) : (
            <Button
              busy={act.busy}
              onClick={() =>
                act.run(async () => {
                  await api.patch(`instructor/students/${s.id}`, { status: 'active' });
                  await student.reload();
                })
              }
            >
              Accept student
            </Button>
          )
        }
      />
      <ErrorNote error={act.error} />
      <ErrorNote error={lessonActions.error} />
      <div className="dash">
        <Card title="About">
          <div className="person">
            <Avatar name={s.displayName} size={48} userId={s.id} photo={s.photoUpdatedAt} />
            <div className="person-main">
              <dl className="facts">
                {p.handicap != null ? (
                  <>
                    <dt>Handicap</dt>
                    <dd>{p.handicap}</dd>
                  </>
                ) : null}
                {p.dominantHand ? (
                  <>
                    <dt>Plays</dt>
                    <dd>{p.dominantHand === 'left' ? 'Left-handed' : 'Right-handed'}</dd>
                  </>
                ) : null}
                {p.homeCourse ? (
                  <>
                    <dt>Home course</dt>
                    <dd>{p.homeCourse}</dd>
                  </>
                ) : null}
                {p.goals ? (
                  <>
                    <dt>Goal</dt>
                    <dd>{p.goals}</dd>
                  </>
                ) : null}
                {s.email ? (
                  <>
                    <dt>Email</dt>
                    <dd>{s.email}</dd>
                  </>
                ) : null}
                {s.phone ? (
                  <>
                    <dt>Phone</dt>
                    <dd>{s.phone}</dd>
                  </>
                ) : null}
                <dt>{active ? 'Student since' : 'Asked'}</dt>
                <dd>{fmtDate(s.acceptedAt ?? s.requestedAt)}</dd>
              </dl>
              {p.bio ? <p>{p.bio}</p> : null}
            </div>
          </div>
        </Card>

        <Card title="Lessons">
          {lessons.loading && !lessons.data ? <Loading /> : null}
          {[...requested, ...upcoming].length ? (
            <ul className="list">
              {[...requested, ...upcoming].map((l) => (
                <LessonItem key={l.id} lesson={l} who={s.displayName} actions={lessonActions.actions(l)} />
              ))}
            </ul>
          ) : (
            <Empty>No upcoming lessons.</Empty>
          )}
          {past.length ? (
            <details>
              <summary>Past lessons ({past.length})</summary>
              <ul className="list">
                {past.map((l) => (
                  <LessonItem
                    key={l.id}
                    lesson={l}
                    who={s.displayName}
                    actions={
                      l.status === 'scheduled' ? (
                        lessonActions.actions(l)
                      ) : l.status === 'completed' ? (
                        <Button variant="ghost" onClick={() => setParams({ lesson: l.id })}>
                          Show notes
                        </Button>
                      ) : null
                    }
                  />
                ))}
              </ul>
            </details>
          ) : null}
        </Card>

        {active ? (
          <Card
            title="Golf notes"
            className="span2"
            actions={
              lessonFilter ? (
                <Button variant="ghost" onClick={() => setParams({})}>
                  Show all notes
                </Button>
              ) : null
            }
          >
            <NoteForm
              key={lessonFilter}
              lessons={(lessons.data ?? []).filter((l) => l.status === 'completed' || l.status === 'scheduled')}
              initialLessonId={lessonFilter}
              onSave={async (body, lessonId) => {
                const n = await api.post<Note>(`instructor/students/${studentId}/notes`, {
                  body,
                  lessonId: lessonId || null,
                  source: 'typed',
                });
                notes.setData((ns) => [n, ...(ns ?? [])]);
              }}
            />
            <ErrorNote error={notes.error} />
            {shownNotes.length ? (
              <ul className="list">
                {shownNotes.map((n) => (
                  <NoteItem key={n.id} note={n} meId={me.id} lesson={n.lessonId ? lessonById.get(n.lessonId) : undefined} />
                ))}
              </ul>
            ) : notes.data ? (
              <Empty>{lessonFilter ? 'No notes for this lesson yet.' : 'No notes yet.'}</Empty>
            ) : null}
          </Card>
        ) : null}
      </div>

      <p>
        <Button
          variant="danger"
          busy={act.busy}
          onClick={() =>
            act.run(async () => {
              const msg = active
                ? `Stop teaching ${s.displayName}? Their notes and lessons stay with them.`
                : `Decline ${s.displayName}'s request?`;
              if (!window.confirm(msg)) return;
              await api.del(`instructor/students/${s.id}`);
              navigate('/instructor/students');
            })
          }
        >
          {active ? 'Remove student' : 'Decline request'}
        </Button>
      </p>

      <Modal open={booking} title={`Book a lesson with ${s.displayName}`} onClose={() => setBooking(false)}>
        {booking && types.data ? (
          <BookForm
            students={[s]}
            studentId={s.id}
            lessonTypes={types.data}
            onDone={(l) => {
              lessons.setData((ls) => [l, ...(ls ?? [])]);
              setBooking(false);
            }}
          />
        ) : (
          <Loading />
        )}
      </Modal>
      {lessonActions.dialog}
    </div>
  );
}

