import { useState } from 'react';
import { Button, ErrorNote, Field } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import type { Lesson, LessonType, StudentLink } from '../../lib/types';

/** A default start time: tomorrow at 9:00 local. */
function tomorrowNine(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

/** Schedules a requested lesson, or reschedules a scheduled one. */
export function ScheduleForm({ lesson, onDone }: { lesson: Lesson; onDone: (l: Lesson) => void }) {
  const [when, setWhen] = useState(toLocalInput(lesson.scheduledStart ?? lesson.requestedStart ?? tomorrowNine()));
  const [location, setLocation] = useState(lesson.location ?? '');
  const act = useAction();
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () =>
          onDone(
            await api.patch<Lesson>(`instructor/lessons/${lesson.id}`, {
              status: 'scheduled',
              scheduledStart: fromLocalInput(when),
              location: location.trim() || null,
            }),
          ),
        );
      }}
    >
      <p>
        <strong>{lesson.lessonType?.title ?? 'Lesson'}</strong> with {lesson.student.displayName}
        {lesson.requestedStart && lesson.status === 'requested' ? (
          <span className="muted block">Asked for {fmtDateTime(lesson.requestedStart)}</span>
        ) : lesson.preferredTimes ? (
          <span className="muted block">Prefers: {lesson.preferredTimes}</span>
        ) : null}
      </p>
      <Field label="Date and time">{(id) => <input id={id} type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
      <Field label="Where">{(id) => <input id={id} maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Lacoma Golf Course" />}</Field>
      <ErrorNote error={act.error} />
      <Button type="submit" busy={act.busy}>
        {lesson.status === 'requested' ? 'Schedule' : 'Save'}
      </Button>
    </form>
  );
}

/** Books a lesson directly for one of the instructor's active students. */
export function BookForm({
  students,
  lessonTypes,
  studentId: fixedStudent,
  onDone,
}: {
  students: StudentLink[];
  lessonTypes: LessonType[];
  studentId?: string;
  onDone: (l: Lesson) => void;
}) {
  const active = students.filter((s) => s.status === 'active');
  const types = lessonTypes.filter((t) => t.active);
  const [studentId, setStudentId] = useState(fixedStudent ?? active[0]?.id ?? '');
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [when, setWhen] = useState(toLocalInput(tomorrowNine()));
  const [location, setLocation] = useState('');
  const act = useAction();
  if (!active.length) return <p className="muted">Accept a student first, then you can book lessons for them.</p>;
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () =>
          onDone(
            await api.post<Lesson>('instructor/lessons', {
              studentId,
              lessonTypeId: typeId || null,
              scheduledStart: fromLocalInput(when),
              location: location.trim() || null,
            }),
          ),
        );
      }}
    >
      {fixedStudent ? null : (
        <Field label="Student">
          {(id) => (
            <select id={id} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.displayName}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Field label="Lesson">
        {(id) => (
          <select id={id} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
            <option value="">Other (not in your catalogue)</option>
          </select>
        )}
      </Field>
      <Field label="Date and time">{(id) => <input id={id} type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
      <Field label="Where">{(id) => <input id={id} maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Lacoma Golf Course" />}</Field>
      <ErrorNote error={act.error} />
      <Button type="submit" busy={act.busy} disabled={!studentId}>
        Book lesson
      </Button>
    </form>
  );
}
