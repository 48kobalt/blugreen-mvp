import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorNote, Loading, Modal, Notice, PageHeader } from '../../components/ui';
import { api, fetchBlob } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useAction, useLoad, usePoll } from '../../lib/hooks';
import { listLocal, removeLocal, type LocalRecording } from '../../lib/local-recordings';
import { renderMarkdown } from '../../lib/markdown';
import { uploadRecording } from '../../lib/upload-recording';
import type { Recording, StudentLink } from '../../lib/types';

const STATUS: Record<Recording['processingStatus'], { label: string; tone: 'neutral' | 'blue' | 'flag' | 'green' | 'red' }> = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  transcribing: { label: 'Transcribing', tone: 'blue' },
  summarizing: { label: 'Summarizing', tone: 'blue' },
  review: { label: 'Ready to review', tone: 'flag' },
  published: { label: 'Shared with student', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
};

const mins = (s: number | null) => (s == null ? '—' : s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
const fileType = (t: string) => t.split(';')[0].replace('audio/', '').replace('x-', '').toUpperCase();

/**
 * The lesson catalogue of recordings (L8): all lessons or one student's, newest first; search by
 * student, lesson, date or a word in the transcript (L7); each with its details (L10). Recordings
 * still on this device wait at the top to be uploaded (L6).
 */
export default function RecordedLessons() {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [studentId, setStudentId] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const list = useLoad(
    () => api.get<Recording[]>(`instructor/recordings?${new URLSearchParams({ ...(debounced ? { q: debounced } : {}), ...(studentId ? { studentId } : {}) })}`),
    [debounced, studentId],
  );
  const students = useLoad(() => api.get<StudentLink[]>('instructor/students?status=active'), []);
  const busy = (list.data ?? []).some((r) => ['waiting', 'transcribing', 'summarizing'].includes(r.processingStatus));
  usePoll(() => {
    if (busy) void list.reload();
  }, 10_000);

  return (
    <div className="page">
      <PageHeader
        title="Lesson catalogue"
        subtitle="Your recorded lessons, newest first."
        actions={
          <>
            <Link className="btn btn-primary" to="/instructor/record">
              Record new lesson
            </Link>
            <Link className="btn btn-secondary" to="/instructor/record?upload=1">
              Upload
            </Link>
          </>
        }
      />
      <OnThisDevice onUploaded={() => void list.reload()} />
      <div className="toolbar">
        <input type="search" placeholder="Search student, lesson, date (2026-11-14) or a word said" aria-label="Search lessons" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Student" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
          <option value="">All students</option>
          {(students.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.displayName}
            </option>
          ))}
        </select>
      </div>
      <ErrorNote error={list.error} />
      {list.loading && !list.data ? <Loading /> : null}
      {list.data ? (
        list.data.length ? (
          <ul className="list cards">
            {list.data.map((r) => (
              <li key={r.id}>
                <Link to={`/instructor/recorded/${r.id}`} className="recording-row">
                  <div>
                    <strong>{r.title}</strong>
                    <div className="muted small">
                      {r.student.displayName} · {fmtDateTime(r.recordedAt)} · {mins(r.durationSeconds)} · {fileType(r.contentType)} · {mb(r.sizeBytes)}
                    </div>
                  </div>
                  <span className="row">
                    {r.uploadStatus !== 'uploaded' ? <Badge tone="flag">Upload {r.uploadStatus}</Badge> : null}
                    <Badge tone={STATUS[r.processingStatus].tone}>{STATUS[r.processingStatus].label}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{debounced || studentId ? 'No lessons match.' : 'No recorded lessons yet. Record your next lesson, or upload a voice memo.'}</Empty>
        )
      ) : null}
    </div>
  );
}

/** L6: recordings saved on this device, waiting to upload; an interrupted upload resumes. */
function OnThisDevice({ onUploaded }: { onUploaded: () => void }) {
  const [items, setItems] = useState<LocalRecording[]>([]);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const act = useAction();
  const reload = () => void listLocal().then(setItems, () => setItems([]));
  useEffect(reload, []);
  if (!items.length) return null;
  const up = (r: LocalRecording) =>
    act.run(async () => {
      await uploadRecording(r, (f) => setProgress((p) => ({ ...p, [r.localId]: f })));
      reload();
      onUploaded();
    });
  return (
    <Card title="Waiting on this device" className="highlight">
      <ul className="list compact">
        {items.map((r) => (
          <li key={r.localId} className="row spread">
            <span>
              <strong>{r.title}</strong> <span className="muted small">{r.studentName} · {fmtDate(r.startedAt)} · {mins(r.durationSeconds)}{r.status === 'recording' ? ' · cut off' : ''}</span>
            </span>
            {progress[r.localId] !== undefined ? (
              <progress max={1} value={progress[r.localId]} />
            ) : (
              <span className="row">
                <Button busy={act.busy} onClick={() => void up(r)}>
                  {r.serverId ? 'Resume upload' : 'Upload now'}
                </Button>
                <Button
                  variant="ghost"
                  className="btn-ghost-danger"
                  onClick={async () => {
                    if (!window.confirm('Delete this recording from this device? You will lose this lesson. This cannot be undone.')) return;
                    await removeLocal(r.localId);
                    reload();
                  }}
                >
                  Delete
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote error={act.error} />
    </Card>
  );
}

/** One recorded lesson: listen, read the transcript, correct and share the summary (L5), remove (L9). */
export function RecordedLesson() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const rec = useLoad(() => api.get<Recording>(`instructor/recordings/${id}`), [id]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [audio, setAudio] = useState<string>();
  const [removing, setRemoving] = useState(false);
  const act = useAction();
  const r = rec.data;
  const working = r && ['waiting', 'transcribing', 'summarizing'].includes(r.processingStatus);
  usePoll(() => {
    if (working) void rec.reload();
  }, 5000);
  useEffect(() => {
    if (r?.summary != null && !editing) setDraft(r.summary);
  }, [r?.summary, editing]);
  useEffect(() => () => void (audio && URL.revokeObjectURL(audio)), [audio]);

  if (!r) return <div className="page">{rec.error ? <ErrorNote error={rec.error} /> : <Loading />}</div>;

  const save = () =>
    act.run(async () => {
      const x = await api.patch<Recording>(`instructor/recordings/${id}`, { summary: draft });
      rec.setData(() => x);
      setEditing(false);
    });
  const publish = () =>
    act.run(async () => {
      if (editing) await api.patch(`instructor/recordings/${id}`, { summary: draft });
      const x = await api.post<Recording>(`instructor/recordings/${id}/publish`);
      rec.setData(() => x);
      setEditing(false);
    });

  return (
    <div className="page narrow-page">
      <Link className="crumbs" to="/instructor/recorded">
        ← Lesson catalogue
      </Link>
      <PageHeader title={r.title} subtitle={`${r.student.displayName} · ${fmtDateTime(r.recordedAt)}`} />
      <Card title="Details">
        <dl className="facts">
          <dt>Student</dt>
          <dd>{r.student.displayName}</dd>
          <dt>Date</dt>
          <dd>{fmtDateTime(r.recordedAt)}</dd>
          <dt>Length</dt>
          <dd>{mins(r.durationSeconds)}</dd>
          <dt>File</dt>
          <dd>
            {fileType(r.contentType)}, {mb(r.sizeBytes)} ({r.source === 'recorded' ? 'recorded in the app' : 'uploaded'})
          </dd>
          <dt>Upload</dt>
          <dd>{r.uploadStatus}</dd>
          <dt>Processing</dt>
          <dd>
            <Badge tone={STATUS[r.processingStatus].tone}>{STATUS[r.processingStatus].label}</Badge>
          </dd>
        </dl>
        {r.uploadStatus === 'uploaded' ? (
          audio ? (
            <audio controls src={audio} className="lesson-audio" />
          ) : (
            <Button variant="secondary" onClick={() => void fetchBlob(`recordings/${id}/audio`).then((b) => setAudio(URL.createObjectURL(b)))}>
              Listen
            </Button>
          )
        ) : null}
        {r.processingStatus === 'failed' ? (
          <Notice kind="warn">
            Processing failed: {r.processingError}{' '}
            <Button variant="secondary" busy={act.busy} onClick={() =>
                void act.run(async () => {
                  const x = await api.post<Recording>(`instructor/recordings/${id}/retry`);
                  rec.setData(() => x);
                })
              }
            >
              Try again
            </Button>
          </Notice>
        ) : null}
        {working ? <Loading label="Transcribing and summarizing (usually a few minutes)" /> : null}
      </Card>

      {r.summary != null ? (
        <Card
          title={r.processingStatus === 'published' ? 'Summary (shared with your student)' : 'Summary (check it before your student sees it)'}
          actions={
            editing ? null : (
              <Button variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )
          }
        >
          {editing ? (
            <textarea rows={12} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Summary" />
          ) : (
            <div className="answer-body">{renderMarkdown(r.summary)}</div>
          )}
          <ErrorNote error={act.error} />
          <div className="row">
            {editing ? (
              <>
                <Button variant="secondary" busy={act.busy} onClick={() => void save()}>
                  Save
                </Button>
                <Button variant="ghost" onClick={() => setEditing(false)}>
                  Discard changes
                </Button>
              </>
            ) : null}
            {r.processingStatus === 'review' ? (
              <Button busy={act.busy} onClick={() => void publish()}>
                Share with {r.student.displayName.split(' ')[0]}
              </Button>
            ) : null}
          </div>
          {r.processingStatus === 'review' ? (
            <p className="muted small">Sharing adds it to {r.student.displayName.split(' ')[0]}'s lesson notes, where their coach can answer from it, and notifies them.</p>
          ) : null}
        </Card>
      ) : null}

      {r.transcript ? (
        <Card title="Transcript">
          <details>
            <summary>Show the full transcript</summary>
            <p className="transcript">{r.transcript}</p>
          </details>
        </Card>
      ) : null}

      <Card>
        <Button variant="danger" onClick={() => setRemoving(true)}>
          Remove this lesson
        </Button>
      </Card>
      <Modal open={removing} title="Remove lesson?" onClose={() => setRemoving(false)}>
        <p>
          The recording, transcript and summary are deleted, and the lesson notes disappear from {r.student.displayName.split(' ')[0]}'s view and their coach right away. This cannot be undone.
        </p>
        <div className="row">
          <Button
            variant="danger"
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                await api.del(`instructor/recordings/${id}`);
                navigate('/instructor/recorded');
              })
            }
          >
            Remove lesson
          </Button>
          <Button variant="ghost" onClick={() => setRemoving(false)}>
            Keep it
          </Button>
        </div>
      </Modal>
    </div>
  );
}

