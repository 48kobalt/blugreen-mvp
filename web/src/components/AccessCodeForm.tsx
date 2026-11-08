import { useState, type FormEvent } from 'react';
import { checkAccessCode, saveAccessCode } from '../lib/access-code';
import { Button, ErrorNote, Field } from './ui';

/**
 * BluGreen is invitation-only for now: a new account needs the invite code Ken gave the person.
 * Checks the code, keeps it for this browser session, then calls onAccepted.
 */
export default function AccessCodeForm({
  submitLabel = 'Continue',
  onAccepted,
  initialError,
}: {
  submitLabel?: string;
  onAccepted: () => void | Promise<void>;
  initialError?: unknown;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(initialError);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError(new Error('Enter your invite code.'));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const r = await checkAccessCode(trimmed);
      if (r.required && !r.valid) {
        setError(new Error('That invite code is not valid or was already used. Check it, or ask whoever invited you for a new one.'));
        return;
      }
      saveAccessCode(trimmed);
      await onAccepted();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form access-code" onSubmit={submit}>
      <Field label="Invite code" hint="It looks like K7MQ-2XPA. Each code works for one account.">
        {(id) => (
          <input
            id={id}
            className="code-input"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
      </Field>
      <ErrorNote error={error} />
      <Button type="submit" busy={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}
