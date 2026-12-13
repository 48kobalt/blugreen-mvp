import { Link } from 'react-router-dom';
import { Badge, Button } from '../../components/ui';
import { fmtDate } from '../../lib/format';
import { renderMarkdown } from '../../lib/markdown';
import { mentionsHealth } from '../../lib/terms';
import type { CoachAction, CoachMessage, FaqSource, NoteSource, Portal } from '../../lib/types';

const isNote = (s: NoteSource | FaqSource): s is NoteSource => 'noteId' in s;

/** One coach answer: the text, where it came from, and anything waiting for a yes. */
export default function CoachAnswer({
  message,
  question,
  portal,
  busy,
  onGeneral,
  onConfirm,
  onCancel,
}: {
  message: CoachMessage;
  /** The question this answers, if known; pain or injury questions get the medical line. */
  question?: string;
  portal: Portal;
  busy?: boolean;
  onGeneral?: () => void;
  onConfirm?: (a: CoachAction) => void;
  onCancel?: (a: CoachAction) => void;
}) {
  return (
    <div className="answer">
      {message.kind === 'general' ? (
        <p className="answer-label">
          <Badge tone="flag">General golf advice</Badge> <span className="muted small">Not from your instructor or your notes.</span>
        </p>
      ) : null}
      <div className="answer-body">{renderMarkdown(message.body)}</div>
      {/* LGL-01: a fixed line from the app, not the model, whenever pain or injury comes up. */}
      {mentionsHealth(question, message.body) ? (
        <p className="medical-line">
          <span aria-hidden="true">⚕</span>
          <span>
            Not medical advice. Pain that lasts or gets worse needs a doctor, not a golf tip. <Link to="/terms#not-medical-advice">Terms</Link>
          </span>
        </p>
      ) : null}

      {message.sources.length ? (
        <div className="sources" aria-label="Sources">
          <span className="muted small">{message.sources.some(isNote) ? 'From your lessons:' : 'From help:'}</span>
          {message.sources.map((s) =>
            isNote(s) ? (
              <Link
                key={s.noteId}
                className="source"
                to={portal === 'student' ? `/student/notes${s.lessonId ? `?lesson=${s.lessonId}` : ''}` : '/instructor/students'}
              >
                {s.ownNote ? 'Your note' : s.lessonTitle ?? 'Lesson note'} · {fmtDate(s.date)}
                {!s.ownNote && s.author ? ` · ${s.author}` : ''}
              </Link>
            ) : (
              <Link key={s.faqId} className="source" to={`/help#${s.faqId}`}>
                {s.title}
              </Link>
            ),
          )}
        </div>
      ) : null}

      {message.offerGeneral && onGeneral ? (
        <div className="row">
          <Button variant="secondary" busy={busy} onClick={onGeneral}>
            Get general advice
          </Button>
          <span className="muted small">It won't be from your instructor.</span>
        </div>
      ) : null}

      {message.link ? (
        <div className="row">
          <Link className="btn btn-secondary" to={message.link}>
            Open settings
          </Link>
        </div>
      ) : null}

      {message.actions.map((a) => (
        <div key={a.id} className={`action-card ${a.status}`}>
          <p>{a.summary}</p>
          {a.status === 'proposed' && onConfirm && onCancel ? (
            <div className="row">
              <Button busy={busy} onClick={() => onConfirm(a)}>
                Confirm
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => onCancel(a)}>
                Cancel
              </Button>
            </div>
          ) : (
            <p className="small action-status">
              {a.status === 'done' ? '✓ Done' : a.status === 'cancelled' ? 'Cancelled' : a.status === 'failed' ? `Didn't work: ${a.result ?? ''}` : 'Waiting for your yes'}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
