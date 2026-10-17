import { useMemo, useState } from 'react';
import { Button, Card, ErrorNote, Field, Loading, Notice } from '../../components/ui';
import { api } from '../../lib/api';
import { useAction, useLoad } from '../../lib/hooks';
import type { AdminUser, Role } from '../../lib/types';

/** Sends one message as Site Admin to each chosen person. Replies land in the Site Admin inbox. */
export default function Broadcast() {
  const users = useLoad(() => api.get<AdminUser[]>('manage/users'), []);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [body, setBody] = useState('');
  const [sent, setSent] = useState<number>();
  const act = useAction();

  const people = useMemo(() => (users.data ?? []).slice().sort((a, b) => a.displayName.localeCompare(b.displayName)), [users.data]);
  const pick = (role: Role | 'all') =>
    setChosen(new Set(people.filter((u) => role === 'all' || u.roles.includes(role)).map((u) => u.id)));
  const toggle = (id: string) =>
    setChosen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Card title="Send a message as Site Admin">
      {users.loading && !users.data ? <Loading /> : null}
      <ErrorNote error={users.error} />
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setSent(undefined);
          void act.run(async () => {
            const r = await api.post<{ sent: number }>('manage/messages', { to: [...chosen], body: body.trim() });
            setSent(r.sent);
            setBody('');
            setChosen(new Set());
          });
        }}
      >
        <div className="row">
          <span className="muted">Choose:</span>
          <Button variant="ghost" onClick={() => pick('all')}>
            Everyone
          </Button>
          <Button variant="ghost" onClick={() => pick('instructor')}>
            Instructors
          </Button>
          <Button variant="ghost" onClick={() => pick('student')}>
            Students
          </Button>
          <Button variant="ghost" onClick={() => setChosen(new Set())}>
            None
          </Button>
        </div>
        <div className="checklist">
          {people.map((u) => (
            <label key={u.id}>
              <input type="checkbox" checked={chosen.has(u.id)} onChange={() => toggle(u.id)} /> {u.displayName || u.email}
              <span className="muted small"> {u.roles.filter((r) => r !== 'student').join(', ')}</span>
            </label>
          ))}
        </div>
        <Field label="Message" hint="Each person gets it from Site Admin; they never see which admin sent it.">
          {(id) => <textarea id={id} rows={4} maxLength={4000} required value={body} onChange={(e) => setBody(e.target.value)} />}
        </Field>
        <ErrorNote error={act.error} />
        {sent !== undefined ? <Notice kind="success">Sent to {sent} {sent === 1 ? 'person' : 'people'}.</Notice> : null}
        <Button type="submit" busy={act.busy} disabled={!chosen.size || !body.trim()}>
          Send to {chosen.size} {chosen.size === 1 ? 'person' : 'people'}
        </Button>
      </form>
    </Card>
  );
}
