import { useState } from 'react';
import { Button, Card, ErrorNote, Field, Loading, Notice } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Application } from '../../lib/types';

/** Applying to become an instructor; the admin approves and the key is emailed. */
export default function InstructorApplication() {
  const { has, me } = useSession();
  const app = useLoad(() => api.get<Application | null>('me/instructor-application'), []);
  const [message, setMessage] = useState('');
  const act = useAction();

  if (has('instructor')) {
    return (
      <Card title="Instructor">
        <p>
          You're a BluGreen instructor. {me.instructorKey.issued ? 'Your instructor key was emailed to you.' : 'Your instructor key has not been issued yet.'}
        </p>
      </Card>
    );
  }
  if (app.loading && !app.data) return <Loading />;
  const a = app.data;

  return (
    <Card title="Become an instructor">
      <ErrorNote error={app.error} />
      {a?.status === 'pending' ? (
        <>
          <Notice>
            Your application from {fmtDate(a.createdAt)} is waiting for approval. When it's approved, your instructor
            key is emailed to {me.email ?? 'you'}.
          </Notice>
          {a.message ? <blockquote>{a.message}</blockquote> : null}
          <Button
            variant="secondary"
            busy={act.busy}
            onClick={() => act.run(async () => (await api.del('me/instructor-application'), app.reload()))}
          >
            Withdraw application
          </Button>
        </>
      ) : (
        <>
          {a?.status === 'rejected' ? (
            <Notice kind="warn">
              Your last application was not approved{a.decisionNote ? `: ${a.decisionNote}` : '.'} You can apply again.
            </Notice>
          ) : null}
          {a?.status === 'approved' ? (
            <Notice kind="success">Your application was approved. Your key was emailed to {me.email}.</Notice>
          ) : null}
          <p>
            Tell us about your teaching: where you teach, your certifications, and who you like to coach. BluGreen
            reviews each application; once approved, your 6-digit instructor key is emailed to you.
          </p>
          <Field label="About your teaching">
            {(id) => (
              <textarea
                id={id}
                rows={5}
                maxLength={4000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="PGA professional at Lacoma Golf Course, 10 years coaching beginners…"
              />
            )}
          </Field>
          <Button
            busy={act.busy}
            onClick={() =>
              act.run(async () => {
                await api.post('me/instructor-application', { message: message.trim() || undefined });
                setMessage('');
                await app.reload();
              })
            }
          >
            Apply to be an instructor
          </Button>
        </>
      )}
      <ErrorNote error={act.error} />
    </Card>
  );
}
