import { Notice, Secret } from '../../components/ui';
import type { KeyDelivery } from '../../lib/types';

/** A new instructor key, shown once to copy, and whether the email to its owner went out. */
export function KeyResult({ name, result }: { name: string; result: KeyDelivery }) {
  return (
    <Notice kind={result.keyEmailed ? 'success' : 'warn'}>
      <p>
        {name}'s instructor key: <Secret value={result.instructorKey} label="Instructor key" />
      </p>
      <p className="small">
        {result.keyEmailed
          ? 'It was also emailed to them. If it does not arrive (check junk mail), pass it on privately.'
          : 'The email to them could not be sent, so pass it on privately.'}{' '}
        It is not shown again.
      </p>
    </Notice>
  );
}
