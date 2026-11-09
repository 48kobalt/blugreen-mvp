import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { displayTimeZone, fmtDuration, fmtPrice, fmtTime, monthDay, zoneLabel } from '../lib/format';
import { useAction, useLoad } from '../lib/hooks';
import type { InstructorDetail, LessonType } from '../lib/types';
import { Button, Empty, ErrorNote, Field, Loading } from './ui';

/**
 * Booking a lesson (ST2, ST4): pick a lesson from the instructor's catalogue (so the length and
 * price are clear up front), then one of their open times, shown in your own time zone. Only open
 * times are shown, never what else is on the instructor's calendar. When the student isn't the
 * instructor's student yet, booking also asks to join.
 */
export default function BookingFlow({
  instructor,
  connection,
  initialLessonTypeId,
  onDone,
}: {
  instructor: InstructorDetail;
  /** none: not their student yet (booking also asks to join); pending: asked already; active. */
  connection: 'none' | 'pending' | 'active';
  initialLessonTypeId?: string;
  onDone: () => void;
}) {
  const [typeId, setTypeId] = useState(initialLessonTypeId ?? (instructor.lessonTypes.length === 1 ? instructor.lessonTypes[0].id : ''));
  const [day, setDay] = useState('');
  const [start, setStart] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();
  const type = instructor.lessonTypes.find((t) => t.id === typeId);

  const open = useLoad(
    () =>
      typeId
        ? api.get<{ durationMinutes: number; starts: string[] }>(`instructors/${instructor.id}/open-times?lessonTypeId=${typeId}`)
        : Promise.resolve(null),
    [typeId, instructor.id],
  );

  // Open times grouped by day in the display time zone.
  const days = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of open.data?.starts ?? []) {
      const label = dayKey(s);
      m.set(label, [...(m.get(label) ?? []), s]);
    }
    return [...m.entries()];
  }, [open.data]);

  const submit = () =>
    act.run(async () => {
      const lesson = { lessonTypeId: typeId, requestedStart: start, note: note.trim() || undefined };
      if (connection === 'none') await api.put('me/instructor', { instructorId: instructor.id, lesson });
      else await api.post('me/lessons', lesson);
      onDone();
    });

  if (!instructor.lessonTypes.length) return <Empty>{instructor.displayName} hasn't listed any lessons yet.</Empty>;

  return (
    <div className="booking form">
      <fieldset className="choices">
        <legend>1. Choose a lesson</legend>
        {instructor.lessonTypes.map((t: LessonType) => (
          <label key={t.id} className={`choice${t.id === typeId ? ' on' : ''}`}>
            <input
              type="radio"
              name="lesson-type"
              checked={t.id === typeId}
              onChange={() => {
                setTypeId(t.id);
                setDay('');
                setStart('');
              }}
            />
            <span>
              <strong>{t.title}</strong>
              <span className="muted block">
                {fmtDuration(t.durationMinutes)}
                {t.priceCents != null ? ` · ${fmtPrice(t.priceCents, t.currency)}` : ''}
              </span>
              {t.description ? <span className="muted small block">{t.description}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>

      {typeId ? (
        <fieldset className="choices">
          <legend>2. Pick a time ({zoneLabel()})</legend>
          {open.loading && !open.data ? <Loading label="Finding open times" /> : null}
          <ErrorNote error={open.error} />
          {open.data && !open.data.starts.length ? (
            <Empty>
              {instructor.sharesAvailability
                ? `${instructor.displayName} has no open times in the next four weeks. Message them to find a time.`
                : `${instructor.displayName} hasn't shared their teaching hours yet. Message them to find a time.`}
            </Empty>
          ) : null}
          {days.length ? (
            <>
              <div className="day-strip" role="listbox" aria-label="Day">
                {days.map(([label, starts]) => {
                  const md = monthDay(starts[0]);
                  return (
                    <button
                      key={label}
                      type="button"
                      role="option"
                      aria-selected={day === label}
                      className={`day${day === label ? ' on' : ''}`}
                      onClick={() => {
                        setDay(label);
                        setStart('');
                      }}
                    >
                      <span className="dow">{label.split(' ')[0]}</span>
                      <span className="d">{md.day}</span>
                      <span className="m">{md.month}</span>
                    </button>
                  );
                })}
              </div>
              {day ? (
                <div className="time-grid" role="listbox" aria-label="Time">
                  {(days.find(([l]) => l === day)?.[1] ?? []).map((s) => (
                    <button key={s} type="button" role="option" aria-selected={start === s} className={`time${start === s ? ' on' : ''}`} onClick={() => setStart(s)}>
                      {fmtTime(s)}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="muted small">Choose a day to see open times.</p>
              )}
            </>
          ) : null}
        </fieldset>
      ) : null}

      {start && type ? (
        <>
          <Field label="Note for your instructor (optional)">
            {(id) => <textarea id={id} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What do you want to work on?" />}
          </Field>
          <div className="booking-summary">
            <strong>
              {type.title} with {instructor.displayName}
            </strong>
            <span>
              {day}, {fmtTime(start)} {zoneLabel(new Date(start))} · {fmtDuration(type.durationMinutes)}
              {type.priceCents != null ? ` · ${fmtPrice(type.priceCents, type.currency)}` : ''}
            </span>
            <span className="muted small">
              {connection === 'none'
                ? `This also asks ${instructor.displayName.split(' ')[0]} to take you on as a student. Nothing is booked until they accept.`
                : `${instructor.displayName.split(' ')[0]} confirms the time; you'll get a notification.`}
            </span>
          </div>
          <ErrorNote error={act.error} />
          <Button busy={act.busy} onClick={() => void submit()}>
            {connection === 'none' ? 'Ask to join and request this lesson' : 'Request this lesson'}
          </Button>
        </>
      ) : null}
    </div>
  );
}

/** "Sat Nov 14" in the display time zone, to group open times by day. */
function dayKey(iso: string): string {
  const md = monthDay(iso);
  const dow = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: displayTimeZone() }).format(new Date(iso));
  return `${dow} ${md.month} ${md.day}`;
}
