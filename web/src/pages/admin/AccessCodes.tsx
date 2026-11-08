import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, Loading, Notice, Secret } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { AccessCode } from '../../lib/types';

const tone = { open: 'green', used: 'blue', revoked: 'neutral', expired: 'neutral' } as const;

/** Invite codes: one per person; each opens one sign-up. */
export default function AccessCodes() {
  const codes = useLoad(() => api.get<{ required: boolean; codes: AccessCode[] }>('manage/access-codes'), []);
  const [label, setLabel] = useState('');
  const [days, setDays] = useState('');
  const [made, setMade] = useState<AccessCode>();
  const act = useAction();

  const create = (e: FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      const c = await api.post<AccessCode>('manage/access-codes', {
        label: label.trim(),
        expiresInDays: days ? Number(days) : undefined,
      });
      setMade(c);
      setLabel('');
      await codes.reload();
    });
  };
  const revoke = (c: AccessCode) =>
    act.run(async () => {
      if (!window.confirm(`Revoke ${c.code}${c.label ? ` (${c.label})` : ''}? It stops working.`)) return;
      await api.del(`manage/access-codes/${c.id}`);
      await codes.reload();
    });

  return (
    <Card title="Invite codes">
      <p>
        Make one code for each person you invite. A code opens one new account, and you can see who used it. People you add yourself
        under People &amp; keys don't need one.
      </p>
      {codes.data && !codes.data.required ? (
        <Notice kind="warn">Invite codes are switched off in this environment (REQUIRE_ACCESS_CODE), so anyone can sign up.</Notice>
      ) : null}
      <form className="form inline-form" onSubmit={create}>
        <Field label="Who it's for">{(id) => <input id={id} maxLength={200} placeholder="e.g. Brother Tom" value={label} onChange={(e) => setLabel(e.target.value)} />}</Field>
        <Field label="Expires after (days, optional)">
          {(id) => <input id={id} type="number" min={1} max={365} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />}
        </Field>
        <Button type="submit" busy={act.busy}>
          Make a code
        </Button>
      </form>
      {made ? (
        <Notice kind="success">
          New code{made.label ? ` for ${made.label}` : ''}: <Secret value={made.code} label="Invite code" />
        </Notice>
      ) : null}
      <ErrorNote error={codes.error} />
      <ErrorNote error={act.error} />
      {codes.loading && !codes.data ? <Loading /> : null}
      {codes.data ? (
        codes.data.codes.length ? (
          <ul className="list">
            {codes.data.codes.map((c) => (
              <li key={c.id}>
                <div className="row spread">
                  <span className="row">
                    {c.status === 'open' ? <Secret value={c.code} label="Invite code" /> : <code className="mono muted">{c.code}</code>}
                    <span>{c.label || <span className="muted">(no label)</span>}</span>
                  </span>
                  <Badge tone={tone[c.status]}>{c.status}</Badge>
                </div>
                <div className="muted small">
                  Made {fmtDate(c.createdAt)}
                  {c.expiresAt && c.status === 'open' ? ` · expires ${fmtDate(c.expiresAt)}` : ''}
                  {c.usedBy ? ` · used by ${c.usedBy.displayName || c.usedBy.email} on ${fmtDateTime(c.usedAt!)}` : ''}
                </div>
                {c.status === 'open' ? (
                  <Button variant="ghost" busy={act.busy} onClick={() => void revoke(c)}>
                    Revoke
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No codes yet.</Empty>
        )
      ) : null}
    </Card>
  );
}
