import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LessonItem } from '../../components/LessonItem';
import { Button, Card, Empty, ErrorNote, Field, Loading, Modal, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDuration, fmtPrice, splitLessons } from '../../lib/format';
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
          <RequestForm
            instructor={mine.data.detail}
            onDone={(l) => {
              lessons.setData((ls) => [l, ...(ls ?? [])]);
              setRequestOpen(false);
            }}
          />
        ) : null}
      </Modal>
    </div>
  );
}

function RequestForm({ instructor, onDone }: { instructor: InstructorDetail; onDone: (l: Lesson) => void }) {
  const [typeId, setTypeId] = useState(instructor.lessonTypes[0]?.id ?? '');
  const [preferredTimes, setPreferredTimes] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();
  if (!instructor.lessonTypes.length) return <Empty>{instructor.displayName} has no lessons listed yet.</Empty>;
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () =>
          onDone(
            await api.post<Lesson>('me/lessons', {
              lessonTypeId: typeId,
              preferredTimes: preferredTimes.trim() || undefined,
              note: note.trim() || undefined,
            }),
          ),
        );
      }}
    >
      <fieldset className="choices">
        <legend>Lesson with {instructor.displayName}</legend>
        {instructor.lessonTypes.map((t) => (
          <label key={t.id} className={typeId === t.id ? 'choice on' : 'choice'}>
            <input type="radio" name="lessonType" value={t.id} checked={typeId === t.id} onChange={() => setTypeId(t.id)} />
            <span>
              <strong>{t.title}</strong>
              <span className="muted">
                {' '}
                · {fmtDuration(t.durationMinutes)}
                {t.priceCents != null ? ` · ${fmtPrice(t.priceCents, t.currency)}` : ''}
              </span>
              {t.description ? <span className="muted block">{t.description}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>
      <Field label="When works for you?">
        {(id) => (
          <input id={id} maxLength={500} placeholder="Saturday mornings, weekday evenings…" value={preferredTimes} onChange={(e) => setPreferredTimes(e.target.value)} />
        )}
      </Field>
      <Field label="Anything to work on?">
        {(id) => <textarea id={id} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <ErrorNote error={act.error} />
      <Button type="submit" busy={act.busy} disabled={!typeId}>
        Send request
      </Button>
    </form>
  );
}
