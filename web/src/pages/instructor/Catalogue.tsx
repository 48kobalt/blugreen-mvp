import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, Loading, Modal, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDuration, fmtPrice } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { LessonType } from '../../lib/types';

/** The instructor's lesson catalogue: what students can request. */
export default function Catalogue() {
  const types = useLoad(() => api.get<LessonType[]>('instructor/lesson-types'), []);
  const [editing, setEditing] = useState<LessonType | 'new'>();
  const act = useAction();

  const upsert = (t: LessonType) =>
    types.setData((ts) => {
      const rest = (ts ?? []).filter((x) => x.id !== t.id);
      return [...rest, t].sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title));
    });

  const setActive = (t: LessonType, active: boolean) =>
    act.run(async () => upsert(await api.patch<LessonType>(`instructor/lesson-types/${t.id}`, { active })));

  return (
    <div className="page">
      <PageHeader
        title="Lesson catalogue"
        subtitle="The lessons your students can request."
        actions={<Button onClick={() => setEditing('new')}>Add a lesson</Button>}
      />
      <ErrorNote error={types.error} />
      <ErrorNote error={act.error} />
      <Card>
        {types.loading && !types.data ? <Loading /> : null}
        {types.data ? (
          types.data.length ? (
            <ul className="list">
              {types.data.map((t) => (
                <li key={t.id} className={t.active ? 'lesson-type' : 'lesson-type retired'}>
                  <div>
                    <strong>{t.title}</strong> {t.active ? null : <Badge>Retired</Badge>}
                    <div className="muted">
                      {fmtDuration(t.durationMinutes)}
                      {t.priceCents != null ? ` · ${fmtPrice(t.priceCents, t.currency)}` : ''}
                    </div>
                    {t.category ? <span className="chip">{t.category}</span> : null}
                    {t.description ? <p className="muted">{t.description}</p> : null}
                  </div>
                  <div className="row">
                    <Button variant="secondary" onClick={() => setEditing(t)}>
                      Edit
                    </Button>
                    {t.active ? (
                      <Button variant="ghost" busy={act.busy} onClick={() => void setActive(t, false)}>
                        Retire
                      </Button>
                    ) : (
                      <Button variant="ghost" busy={act.busy} onClick={() => void setActive(t, true)}>
                        Offer again
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No lessons yet. Add the lessons you teach so students can request them.</Empty>
          )
        ) : null}
      </Card>
      <Modal open={!!editing} title={editing === 'new' ? 'Add a lesson' : 'Edit lesson'} onClose={() => setEditing(undefined)}>
        {editing ? (
          <LessonTypeForm
            initial={editing === 'new' ? undefined : editing}
            onDone={(t) => {
              upsert(t);
              setEditing(undefined);
            }}
          />
        ) : null}
      </Modal>
    </div>
  );
}

/** L1: what a lesson covers. */
const LESSON_TYPES = ['full swing', 'driving', 'irons', 'short game', 'chipping', 'pitching', 'bunker', 'putting', 'playing lesson', 'fitness'];

function LessonTypeForm({ initial, onDone }: { initial?: LessonType; onDone: (t: LessonType) => void }) {
  const [f, setF] = useState({
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    category: initial?.category ?? '',
    durationMinutes: String(initial?.durationMinutes ?? 60),
    price: initial?.priceCents != null ? String(initial.priceCents / 100) : '',
  });
  const act = useAction();
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        const body = {
          title: f.title.trim(),
          description: f.description.trim() || null,
          category: f.category || null,
          durationMinutes: Number(f.durationMinutes),
          priceCents: f.price === '' ? null : Math.round(Number(f.price) * 100),
        };
        void act.run(async () =>
          onDone(
            initial
              ? await api.patch<LessonType>(`instructor/lesson-types/${initial.id}`, body)
              : await api.post<LessonType>('instructor/lesson-types', body),
          ),
        );
      }}
    >
      <Field label="Lesson name">{(id) => <input id={id} required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
      <Field label="Lesson type">
        {(id) => (
          <select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="">Choose…</option>
            {LESSON_TYPES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid2">
        <Field label="Length (minutes)">
          {(id) => (
            <input id={id} type="number" required min={5} max={600} step={5} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} />
          )}
        </Field>
        <Field label="Price (USD)" hint="Leave empty to not show a price.">
          {(id) => <input id={id} type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />}
        </Field>
      </div>
      <Field label="Description">
        {(id) => <textarea id={id} rows={3} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}
      </Field>
      <ErrorNote error={act.error} />
      <Button type="submit" busy={act.busy}>
        {initial ? 'Save' : 'Add lesson'}
      </Button>
    </form>
  );
}
