import { Link, useSearchParams } from 'react-router-dom';
import BookingFlow from '../../components/BookingFlow';
import { LessonItem } from '../../components/LessonItem';
import { Button, Card, Empty, ErrorNote, Loading, Modal, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { splitLessons } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { InstructorDetail, Lesson, MyInstructor } from '../../lib/types';

export default function StudentLessons() {
  const [params, setParams] = useSearchParams();
  const lessons = useLoad(() => api.get<Lesson[]>('me/lessons'), []);
  const mine = useLoad(async () => {
    const link = await api.get<MyInstructor | null>('me/instructor');
    const detail = link?.status === 'active' ? await api.get<InstructorDetail>(`instructors/${link.instructor.id}`) : null;
    return { link, detail };
  }, []);
  const cancel = useAction();
  const requestOpen = params.get('request') === '1';
  const setRequestOpen = (open: boolean) => setParams(open ? { request: '1' } : {}, { replace: true });

  const canRequest = mine.data?.link?.status === 'active';
  const { upcoming, requested, past } = splitLessons(lessons.data ?? []);

  const cancelLesson = (l: Lesson) =>
    cancel.run(async () => {
      if (!window.confirm(`Cancel ${l.lessonType?.title ?? 'this lesson'}?`)) return;
      const updated = await api.patch<Lesson>(`me/lessons/${l.id}`, { status: 'cancelled' });
      lessons.setData((ls) => ls?.map((x) => (x.id === l.id ? updated : x)));
    });

  const cancelBtn = (l: Lesson) => (
    <Button variant="ghost" busy={cancel.busy} onClick={() => void cancelLesson(l)}>
      Cancel
    </Button>
  );

  return (
    <div className="page">
      <PageHeader
        title="Lessons"
        actions={
          canRequest ? (
            <Button onClick={() => setRequestOpen(true)}>Request a lesson</Button>
          ) : null
        }
      />
      {mine.data && !canRequest ? (
        <p className="muted">
          {mine.data.link ? 'Once your instructor accepts you, you can request lessons here.' : <>To request lessons, first <Link to="/student/instructor">choose an instructor</Link>.</>}
        </p>
      ) : null}
      <ErrorNote error={lessons.error} />
      <ErrorNote error={cancel.error} />
      {lessons.loading && !lessons.data ? <Loading /> : null}
      {lessons.data ? (
        <>
          <Card title="Upcoming">
            {upcoming.length ? (
              <ul className="list">
                {upcoming.map((l) => (
                  <LessonItem key={l.id} lesson={l} who={l.instructor.displayName} actions={cancelBtn(l)} />
                ))}
              </ul>
            ) : (
              <Empty>No upcoming lessons.</Empty>
            )}
          </Card>
          {requested.length ? (
            <Card title="Requested">
              <ul className="list">
                {requested.map((l) => (
                  <LessonItem key={l.id} lesson={l} who={l.instructor.displayName} actions={cancelBtn(l)} />
                ))}
              </ul>
            </Card>
          ) : null}
          <Card title="Past">
            {past.length ? (
              <ul className="list">
                {past.map((l) => (
                  <LessonItem
                    key={l.id}
                    lesson={l}
                    who={l.instructor.displayName}
                    actions={
                      l.status === 'completed' ? <Link to={`/student/notes?lesson=${l.id}`}>Notes from this lesson</Link> : null
                    }
                  />
                ))}
              </ul>
            ) : (
              <Empty>No past lessons yet.</Empty>
            )}
          </Card>
        </>
      ) : null}

      <Modal open={requestOpen && !!mine.data?.detail} title="Request a lesson" onClose={() => setRequestOpen(false)}>
        {mine.data?.detail ? (
          <BookingFlow
            instructor={mine.data.detail}
            connection="active"
            onDone={() => {
              setRequestOpen(false);
              void lessons.reload();
            }}
          />
        ) : null}
      </Modal>
    </div>
  );
}

