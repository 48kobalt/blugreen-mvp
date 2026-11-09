import type { ReactNode } from 'react';
import { fmtDateTime, fmtDuration, monthDay, statusLabel } from '../lib/format';
import type { Lesson } from '../lib/types';
import { Badge } from './ui';

const tone = { requested: 'flag', scheduled: 'blue', completed: 'green', cancelled: 'neutral', declined: 'red' } as const;

/** One lesson in a list. `who` is the other person's name (instructor or student). */
export function LessonItem({ lesson, who, actions }: { lesson: Lesson; who: string; actions?: ReactNode }) {
  const when = lesson.scheduledStart ? new Date(lesson.scheduledStart) : null;
  return (
    <li className="lesson">
      <div className="lesson-date" aria-hidden>
        {when ? (
          <>
            <span className="m">{monthDay(when.toISOString()).month}</span>
            <span className="d">{monthDay(when.toISOString()).day}</span>
          </>
        ) : (
          <span className="m">TBD</span>
        )}
      </div>
      <div className="lesson-main">
        <div className="lesson-title">
          <strong>{lesson.lessonType?.title ?? 'Lesson'}</strong>
          <Badge tone={tone[lesson.status]}>{statusLabel[lesson.status]}</Badge>
        </div>
        <div className="muted">
          {who}
          {lesson.instructor.former && who === lesson.instructor.displayName ? ' (former instructor)' : ''}
          {lesson.lessonType?.durationMinutes ? ` · ${fmtDuration(lesson.lessonType.durationMinutes)}` : ''}
        </div>
        <div className="muted">
          {when
            ? fmtDateTime(lesson.scheduledStart!)
            : lesson.requestedStart
              ? `Requested for ${fmtDateTime(lesson.requestedStart)}`
              : lesson.preferredTimes
                ? `Prefers: ${lesson.preferredTimes}`
                : 'Not scheduled yet'}
          {lesson.location ? ` · ${lesson.location}` : ''}
        </div>
        {lesson.requestNote ? <p className="lesson-note">“{lesson.requestNote}”</p> : null}
        {actions ? <div className="row lesson-actions">{actions}</div> : null}
      </div>
    </li>
  );
}
