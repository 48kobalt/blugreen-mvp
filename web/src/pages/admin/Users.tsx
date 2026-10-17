import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorNote, Loading } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { AdminUser, KeyDelivery } from '../../lib/types';
import { KeyResult } from './KeyResult';

export default function Users() {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const users = useLoad(() => api.get<AdminUser[]>(`manage/users${qs({ q: debounced })}`), [debounced]);
  const [result, setResult] = useState<{ name: string; delivery: KeyDelivery }>();
  const act = useAction();

  const issue = (u: AdminUser) =>
    act.run(async () => {
      const verb = u.instructorKey ? 'Reset' : 'Issue';
      if (!window.confirm(`${verb} the instructor key for ${u.displayName}? ${u.instructorKey ? 'The old key stops working. ' : 'This makes them an instructor. '}The new key is emailed to them.`)) return;
      setResult({ name: u.displayName, delivery: await api.post<KeyDelivery>(`manage/users/${u.id}/instructor-key`) });
      await users.reload();
    });
  const revoke = (u: AdminUser) =>
    act.run(async () => {
      if (!window.confirm(`Revoke ${u.displayName}'s instructor key? They stop being an instructor.`)) return;
      await api.del(`manage/users/${u.id}/instructor-key`);
      setResult(undefined);
      await users.reload();
    });
  const unlock = (u: AdminUser) =>
    act.run(async () => {
      await api.post(`manage/users/${u.id}/instructor-key/unlock`);
      await users.reload();
    });

  return (
    <Card title="People and instructor keys">
      <input type="search" placeholder="Search by name or email" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
      {result ? <KeyResult name={result.name} result={result.delivery} /> : null}
      <ErrorNote error={users.error} />
      <ErrorNote error={act.error} />
      {users.loading && !users.data ? <Loading /> : null}
      {users.data ? (
        users.data.length ? (
          <ul className="list">
            {users.data.map((u) => (
              <li key={u.id} className="admin-user">
                <div className="row spread">
                  <span>
                    <strong>{u.displayName || '(no name)'}</strong> <span className="muted">{u.email}</span>
                  </span>
                  <span className="row">
                    {u.roles.map((r) => (
                      <Badge key={r} tone={r === 'admin' ? 'flag' : r === 'instructor' ? 'blue' : 'green'}>
                        {r}
                      </Badge>
                    ))}
                    {u.isSeed ? <Badge>sample</Badge> : null}
                  </span>
                </div>
                <div className="muted small">
                  Joined {fmtDate(u.createdAt)}
                  {u.lastSeenAt ? ` · last seen ${fmtDateTime(u.lastSeenAt)}` : ''}
                  {u.instructorKey ? ` · key issued ${fmtDate(u.instructorKey.issuedAt)}` : ''}
                  {u.instructorKey?.failedAttempts ? ` · ${u.instructorKey.failedAttempts} wrong tries` : ''}
                </div>
                {u.instructorKey?.lockedUntil ? (
                  <div className="alert alert-warn">Key locked until {fmtDateTime(u.instructorKey.lockedUntil)}.</div>
                ) : null}
                <div className="row">
                  <Button variant="secondary" busy={act.busy} onClick={() => void issue(u)}>
                    {u.instructorKey ? 'Reset key' : 'Issue instructor key'}
                  </Button>
                  {u.instructorKey?.lockedUntil ? (
                    <Button variant="secondary" busy={act.busy} onClick={() => void unlock(u)}>
                      Unlock
                    </Button>
                  ) : null}
                  {u.instructorKey ? (
                    <Button variant="ghost" busy={act.busy} onClick={() => void revoke(u)}>
                      Revoke
                    </Button>
                  ) : null}
                  <Link className="btn btn-ghost" to={`/admin/inbox${qs({ with: u.id, name: u.displayName })}`}>
                    Message as Site Admin
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No one matches.</Empty>
        )
      ) : null}
    </Card>
  );
}
