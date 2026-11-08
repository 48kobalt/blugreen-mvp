import { useState } from 'react';
import { Button, Card, ErrorNote, Notice, Secret } from '../../components/ui';
import { api } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { SeedResult } from '../../lib/types';

/** Dev only: loads, or deletes and reloads, the sample people, lessons, notes and messages. */
export default function SampleData() {
  const { reloadMe } = useSession();
  const [result, setResult] = useState<SeedResult>();
  const act = useAction();

  const run = (reset: boolean) =>
    act.run(async () => {
      if (reset && !window.confirm('Delete all sample data and load it again? Accounts and data created by real people stay.')) return;
      setResult(await api.post<SeedResult>('manage/seed', { reset }));
      await reloadMe();
    });

  const keys = result
    ? [
        ...result.accounts.filter((a) => a.instructorKey).map((a) => ({ name: a.name, key: a.instructorKey! })),
        ...(result.superUser?.instructorKey ? [{ name: `${result.superUser.name} (you)`, key: result.superUser.instructorKey }] : []),
      ]
    : [];

  return (
    <Card title="Dev sample data">
      <p>
        Loads instructor Michael Kathie, his students Sarah Farrad and Jon Augusta, their lessons, golf notes and
        messages. It also makes you Michael's student and an instructor with your own catalogue. Sample rows are
        flagged, so a reset removes only them. Only works in Dev.
      </p>
      <div className="row">
        <Button busy={act.busy} onClick={() => void run(false)}>
          Load sample data
        </Button>
        <Button variant="secondary" busy={act.busy} onClick={() => void run(true)}>
          Reset sample data
        </Button>
      </div>
      <ErrorNote error={act.error} />
      {result ? (
        result.created ? (
          <Notice kind="success">
            Sample data loaded{result.removedAccounts ? ` (removed ${result.removedAccounts} old sample accounts first)` : ''}:{' '}
            {result.accounts.map((a) => `${a.name} (${a.role})`).join(', ')}.
          </Notice>
        ) : (
          <Notice>Sample data is already loaded. Use Reset to load it fresh.</Notice>
        )
      ) : null}
      {keys.length ? (
        <Notice kind="warn">
          <p>New instructor keys. Save them now; they are not shown again.</p>
          <ul>
            {keys.map((k) => (
              <li key={k.name}>
                {k.name}: <Secret value={k.key} label="Instructor key" />
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </Card>
  );
}
