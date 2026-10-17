import { useState } from 'react';
import { useAction } from '../lib/hooks';
import { fmtDate } from '../lib/format';
import type { Lesson } from '../lib/types';
import { Button, ErrorNote, Field } from './ui';

/** Writes a typed note, optionally about one lesson. Also used to edit. */
export function NoteForm({
  lessons,
  initial = '',
  initialLessonId = '',
  submitLabel = 'Add note',
  onSave,
  onCancel,
}: {
  lessons?: Lesson[];
  initial?: string;
  initialLessonId?: string;
  submitLabel?: string;
  onSave: (body: string, lessonId: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(initial);
  const [lessonId, setLessonId] = useState(initialLessonId);
  const act = useAction();
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () => {
          await onSave(body.trim(), lessonId);
          if (!initial) {
            setBody('');
            setLessonId(initialLessonId);
          }
        });
      }}
    >
      <Field label="Note">
        {(id) => (
          <textarea
            id={id}
            rows={3}
            maxLength={20000}
            required
            placeholder="What felt good, what to work on next…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        )}
      </Field>
      {lessons && lessons.length ? (
        <Field label="About a lesson (optional)">
          {(id) => (
            <select id={id} value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              <option value="">No particular lesson</option>
              {lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.lessonType?.title ?? 'Lesson'} · {fmtDate(l.scheduledStart ?? l.createdAt)}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        <Button type="submit" busy={act.busy} disabled={!body.trim()}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
