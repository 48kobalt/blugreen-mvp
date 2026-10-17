import { useState } from 'react';
import { LessonItem } from '../../components/LessonItem';
import { Button, Card, Empty, ErrorNote, Loading, Modal, PageHeader, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { splitLessons } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import type { Lesson, LessonType, StudentLink } from '../../lib/types';
import { BookForm } from './lessonForms';
import { useLessonActions } from './useLessonActions';

type View = 'upcoming' | 'requested' | 'past';

export default function InstructorLessons() {
  const lessons = useLoad(() => api.get<Lesson[]>('instructor/lessons'), []);
  const [view, setView] = useState<View>('upcoming');
  const [booking, setBooking] = useState(false);
  const booking$ = useLoad(
    () =>
      booking
        ? Promise.all([api.get<StudentLink[]>('instructor/students'), api.get<LessonType[]>('instructor/lesson-types')])
        : Promise.resolve(undefined),
    [booking],
  );
  const lessonActions = useLessonActions((l) => lessons.setData((ls) => ls?.map((x) => (x.id === l.id ? l : x))));
  const groups = splitLessons(lessons.data ?? []);
  const shown = groups[view];

  return (
    <div className="page">
      <PageHeader title="Lessons" actions={<Button onClick={() => setBooking(true)}>Book a lesson</Button>} />
      <Tabs<View>
        value={view}
        onChange={setView}
        options={[
          { value: 'upcoming', label: `Upcoming (${groups.upcoming.length})` },
          { value: 'requested', label: `Requests (${groups.requested.length})` },
          { value: 'past', label: 'Past' },
        ]}
      />
      <ErrorNote error={lessons.error} />
      <ErrorNote error={lessonActions.error} />
      <Card>
        {lessons.loading && !lessons.data ? <Loading /> : null}
        {lessons.data ? (
          shown.length ? (
            <ul className="list">
              {shown.map((l) => (
                <LessonItem key={l.id} lesson={l} who={l.student.displayName} actions={lessonActions.actions(l)} />
              ))}
            </ul>
          ) : (
            <Empty>
              {view === 'upcoming' ? 'Nothing scheduled.' : view === 'requested' ? 'No lesson requests.' : 'No past lessons.'}
            </Empty>
          )
        ) : null}
      </Card>
      <Modal open={booking} title="Book a lesson" onClose={() => setBooking(false)}>
        {booking$.data ? (
          <BookForm
            students={booking$.data[0]}
            lessonTypes={booking$.data[1]}
            onDone={(l) => {
              lessons.setData((ls) => [l, ...(ls ?? [])]);
              setBooking(false);
              setView('upcoming');
            }}
          />
        ) : booking$.error ? (
          <ErrorNote error={booking$.error} />
        ) : (
          <Loading />
        )}
      </Modal>
      {lessonActions.dialog}
    </div>
  );
}
