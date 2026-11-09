import type { ReactNode } from 'react';
import { fmtDate } from '../lib/format';
import type { Lesson, Note } from '../lib/types';
import { renderMarkdown } from '../lib/markdown';
import { ListenButton } from './ListenButton';
import { Badge } from './ui';

export function NoteItem({
  note,
  lesson,
  meId,
  actions,
}: {
  note: Note;
  lesson?: Lesson;
  meId: string;
  actions?: ReactNode;
}) {
  const author = note.author ? (note.author.id === meId ? 'You' : note.author.displayName) : 'Unknown';
  return (
    <li className="note">
      <div className="note-meta">
        <strong>{author}</strong>
        <span className="muted">{fmtDate(note.createdAt)}</span>
        {note.source === 'speech' ? <Badge tone="blue">Lesson summary</Badge> : <Badge>Typed</Badge>}
        {lesson ? <span className="muted">· {lesson.lessonType?.title ?? 'Lesson'}</span> : null}
      </div>
      <div className="note-body answer-body">{renderMarkdown(note.body)}</div>
      {note.recordingBlob?.startsWith('recordings/') ? <ListenButton recordingId={note.recordingBlob.slice(11)} /> : null}
      {actions ? <div className="row">{actions}</div> : null}
    </li>
  );
}
