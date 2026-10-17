import { Notice } from '../../components/ui';
import type { KeyDelivery } from '../../lib/types';

/** What happened to a new instructor key: emailed, or shown here because the email failed. */
export function KeyResult({ name, result }: { name: string; result: KeyDelivery }) {
  if (result.keyEmailed) return <Notice kind="success">The instructor key was emailed to {name}.</Notice>;
  return (
    <Notice kind="warn">
      The email to {name} could not be sent. Their instructor key is <strong className="mono">{result.instructorKey}</strong>.
      Pass it on privately; it is not shown again.
    </Notice>
  );
}
