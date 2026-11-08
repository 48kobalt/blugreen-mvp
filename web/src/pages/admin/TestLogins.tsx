import { useState } from 'react';
import { Badge, Button, Card, Empty, Loading, Notice, Secret } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAction, useLoad } from '../../lib/hooks';
import type { KeyDelivery, TestLogin } from '../../lib/types';
import { KeyResult } from './KeyResult';
import { DirectoryError } from './Users';

type Result = { directoryConfigured: boolean; people: TestLogin[] };

/**
 * Dev only: sign in as the sample people during QA. Their logins and passwords live in Dev's Key
 * Vault; nothing like this exists in Prod, where no one can see anyone's password.
 */
export default function TestLogins() {
  const logins = useLoad(() => api.get<Result>('manage/test-logins'), []);
  const [key, setKey] = useState<{ name: string; delivery: KeyDelivery }>();
  const act = useAction();

  const provision = () =>
    act.run(async () => {
      const r = await api.post<Result>('manage/test-logins');
      logins.setData(() => r);
    });
  const resetPassword = (p: TestLogin) =>
    act.run(async () => {
      if (!window.confirm(`Give ${p.name} a new password? The old one stops working.`)) return;
      const r = await api.post<Result>(`manage/test-logins/${p.key}/password`);
      logins.setData(() => r);
    });
  const resetKey = (p: TestLogin) =>
    act.run(async () => {
      if (!p.account) return;
      setKey({ name: p.name, delivery: await api.post<KeyDelivery>(`manage/users/${p.account.id}/instructor-key`) });
      await logins.reload();
    });

  const people = logins.data?.people ?? [];
  const missing = people.some((p) => !p.login || !p.account?.linked);

  return (
    <Card title="Test logins (Dev only)">
      <p>
        Sign in as a sample person: open the site in a private window, choose Sign in, and use the email and password below. Load the
        sample data first (Sample data tab). Passwords are kept in Dev's Key Vault, and this screen does not exist outside Dev.
      </p>
      {logins.data && !logins.data.directoryConfigured ? (
        <DirectoryError error={new ApiError(503, 'directory_not_configured', '')} />
      ) : null}
      <DirectoryError error={logins.error} />
      <DirectoryError error={act.error} />
      {key ? <KeyResult name={key.name} result={key.delivery} /> : null}
      {logins.loading && !logins.data ? <Loading /> : null}
      {logins.data ? (
        <>
          {missing ? (
            <div className="row">
              <Button busy={act.busy} onClick={() => void provision()}>
                Create missing test logins
              </Button>
            </div>
          ) : null}
          {people.length ? (
            <ul className="list">
              {people.map((p) => (
                <li key={p.key}>
                  <div className="row spread">
                    <strong>{p.name}</strong>
                    <span className="row">
                      <Badge tone={p.role === 'instructor' ? 'blue' : 'green'}>{p.role}</Badge>
                      {!p.account ? <Badge tone="red">sample data not loaded</Badge> : !p.account.linked ? <Badge tone="flag">not linked</Badge> : null}
                    </span>
                  </div>
                  {p.login ? (
                    <dl className="facts">
                      <dt>Email</dt>
                      <dd>
                        <Secret value={p.login.email} label="Email" />
                      </dd>
                      <dt>Password</dt>
                      <dd>
                        <Secret value={p.login.password} label="Password" />
                      </dd>
                    </dl>
                  ) : (
                    <p className="muted small">No login yet ({p.email}).</p>
                  )}
                  <div className="row">
                    {p.login ? (
                      <Button variant="ghost" busy={act.busy} onClick={() => void resetPassword(p)}>
                        New password
                      </Button>
                    ) : null}
                    {p.role === 'instructor' && p.account ? (
                      <Button variant="ghost" busy={act.busy} onClick={() => void resetKey(p)}>
                        {p.account.instructorKeyIssued ? 'Show a new instructor key' : 'Issue instructor key'}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No sample people.</Empty>
          )}
          {!missing && people.length ? (
            <Notice kind="info">Every sample person has a login linked to their sample account.</Notice>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
