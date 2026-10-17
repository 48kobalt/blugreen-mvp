import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NoteForm } from '../../components/NoteForm';
import { NoteItem } from '../../components/NoteItem';
import { Button, Card, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Lesson, Note } from '../../lib/types';

export default function StudentNotes() {
  const { me } = useSession();
  const [params, setParams] = useSearchParams();
  const lessonFilter = params.get('lesson') ?? '';
  const notes = useLoad(() => api.get<Note[]>('me/notes'), []);
  const lessons = useLoad(() => api.get<Lesson[]>('me/lessons'), []);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string>();
  const act = useAction();

  const lessonById = new Map((lessons.data ?? []).map((l) => [l.id, l]));
  const shown = (notes.data ?? []).filter(
    (n) => (!lessonFilter || n.lessonId === lessonFilter) && (!query || n.body.toLowerCase().includes(query.toLowerCase())),
  );

  return (
    <div className="page">
      <PageHeader title="Golf notes" subtitle="Your instructor's lesson notes and your own." />
      <Card title="Add a note">
        <NoteForm
          lessons={(lessons.data ?? []).filter((l) => l.status === 'completed' || l.status === 'scheduled')}
          onSave={async (body, lessonId) => {
            const n = await api.post<Note>('me/notes', { body, lessonId: lessonId || null, source: 'typed' });
            notes.setData((ns) => [n, ...(ns ?? [])]);
          }}
        />
      </Card>
      <div className="toolbar">
        <input type="search" placeholder="Search notes" aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Lesson" value={lessonFilter} onChange={(e) => setParams(e.target.value ? { lesson: e.target.value } : {})}>
          <option value="">All lessons</option>
          {(lessons.data ?? [])
            .filter((l) => l.status === 'completed')
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.lessonType?.title ?? 'Lesson'} · {fmtDate(l.scheduledStart ?? l.createdAt)}
              </option>
            ))}
        </select>
      </div>
      <ErrorNote error={notes.error} />
      <ErrorNote error={act.error} />
      {notes.loading && !notes.data ? <Loading /> : null}
      {notes.data ? (
        shown.length ? (
          <ul className="list cards">
            {shown.map((n) =>
              editing === n.id ? (
                <li key={n.id} className="note">
                  <NoteForm
                    initial={n.body}
                    submitLabel="Save"
                    onCancel={() => setEditing(undefined)}
                    onSave={async (body) => {
                      const u = await api.patch<Note>(`me/notes/${n.id}`, { body });
                      notes.setData((ns) => ns?.map((x) => (x.id === n.id ? u : x)));
                      setEditing(undefined);
                    }}
                  />
                </li>
              ) : (
                <NoteItem
                  key={n.id}
                  note={n}
                  meId={me.id}
                  lesson={n.lessonId ? lessonById.get(n.lessonId) : undefined}
                  actions={
                    n.author?.id === me.id ? (
                      <>
                        <Button variant="ghost" onClick={() => setEditing(n.id)}>
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            act.run(async () => {
                              if (!window.confirm('Delete this note?')) return;
                              await api.del(`me/notes/${n.id}`);
                              notes.setData((ns) => ns?.filter((x) => x.id !== n.id));
                            })
                          }
                        >
                          Delete
                        </Button>
                      </>
                    ) : null
                  }
                />
              ),
            )}
          </ul>
        ) : (
          <Empty>{notes.data.length ? 'No notes match.' : 'No notes yet. Notes from your lessons will show up here.'}</Empty>
        )
      ) : null}
    </div>
  );
}
