import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, Loading, Modal } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { Application, KeyDelivery } from '../../lib/types';
import { KeyResult } from './KeyResult';

type Status = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'all';
const tone = { pending: 'flag', approved: 'green', rejected: 'red', withdrawn: 'neutral' } as const;

export default function Applications() {
  const [status, setStatus] = useState<Status>('pending');
  const apps = useLoad(() => api.get<Application[]>(`manage/instructor-applications${qs({ status })}`), [status]);
  const [result, setResult] = useState<{ name: string; delivery: KeyDelivery }>();
  const [rejecting, setRejecting] = useState<Application>();
  const act = useAction();

  const approve = (a: Application) =>
    act.run(async () => {
      if (!window.confirm(`Approve ${a.applicant.displayName} as an instructor? Their key is emailed to ${a.applicant.email ?? 'them'}.`)) return;
      const r = await api.post<{ application: Application } & KeyDelivery>(`manage/instructor-applications/${a.id}/approve`);
      setResult({ name: a.applicant.displayName, delivery: r });
      await apps.reload();
    });

  return (
    <Card
      title="Instructor applications"
      actions={
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          <option value="pending">Waiting</option>
          <option value="approved">Approved</option>
          <option value="rejected">Declined</option>
          <option value="withdrawn">Withdrawn</option>
          <option value="all">All</option>
        </select>
      }
    >
      {result ? <KeyResult name={result.name} result={result.delivery} /> : null}
      <ErrorNote error={apps.error} />
      <ErrorNote error={act.error} />
      {apps.loading && !apps.data ? <Loading /> : null}
      {apps.data ? (
        apps.data.length ? (
          <ul className="list">
            {apps.data.map((a) => (
              <li key={a.id} className="application">
                <div className="row spread">
                  <span>
                    <strong>{a.applicant.displayName || '(no name)'}</strong>{' '}
                    <span className="muted">{a.applicant.email}</span>
                  </span>
                  <Badge tone={tone[a.status]}>{a.status}</Badge>
                </div>
                <div className="muted small">
                  Applied {fmtDateTime(a.createdAt)}
                  {a.decidedAt ? ` · decided ${fmtDateTime(a.decidedAt)}` : ''}
                  {a.status === 'pending' && !a.adminNotified ? ' · notification email was not sent' : ''}
                </div>
                {a.message ? <blockquote>{a.message}</blockquote> : null}
                {a.decisionNote ? <p className="muted">Note: {a.decisionNote}</p> : null}
                {a.status === 'pending' ? (
                  <div className="row">
                    <Button busy={act.busy} onClick={() => void approve(a)}>
                      Approve
                    </Button>
                    <Button variant="ghost" onClick={() => setRejecting(a)}>
                      Decline
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{status === 'pending' ? 'No applications waiting.' : 'None.'}</Empty>
        )
      ) : null}
      <Modal open={!!rejecting} title="Decline application" onClose={() => setRejecting(undefined)}>
        {rejecting ? (
          <RejectForm
            app={rejecting}
            onDone={() => {
              setRejecting(undefined);
              void apps.reload();
            }}
          />
        ) : null}
      </Modal>
    </Card>
  );
}

function RejectForm({ app, onDone }: { app: Application; onDone: () => void }) {
  const [note, setNote] = useState('');
  const act = useAction();
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () => {
          await api.post(`manage/instructor-applications/${app.id}/reject`, { note: note.trim() || undefined });
          onDone();
        });
      }}
    >
      <p>
        Decline {app.applicant.displayName}'s application. The note is emailed to them.
      </p>
      <Field label="Note (optional)">{(id) => <textarea id={id} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <ErrorNote error={act.error} />
      <Button type="submit" variant="danger" busy={act.busy}>
        Decline
      </Button>
    </form>
  );
}
