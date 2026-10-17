import { useState, type FormEvent } from 'react';
import { Button, Card, ErrorNote, Field, Notice } from '../../components/ui';
import { api } from '../../lib/api';
import { signIn } from '../../lib/auth';
import { config } from '../../lib/config';
import { useAction } from '../../lib/hooks';
import { useSession } from '../../lib/session';

/** Name, birthday and phone (app data); email and password stay in the sign-in tenant. */
export default function AccountCard() {
  const { me, reloadMe } = useSession();
  const [form, setForm] = useState({ displayName: me.displayName, birthday: me.birthday ?? '', phone: me.phone ?? '' });
  const [saved, setSaved] = useState(false);
  const act = useAction();

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void act.run(async () => {
      await api.patch('me', {
        displayName: form.displayName.trim() || undefined,
        birthday: form.birthday || null,
        phone: form.phone.trim() || null,
      });
      await reloadMe();
      setSaved(true);
    });
  };

  return (
    <Card title="Account">
      <form onSubmit={save} className="form">
        <Field label="Name">
          {(id) => (
            <input id={id} required maxLength={100} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          )}
        </Field>
        <div className="grid2">
          <Field label="Birthday" hint="You must be 18 or older.">
            {(id) => <input id={id} type="date" value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} />}
          </Field>
          <Field label="Phone">
            {(id) => (
              <input id={id} type="tel" maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            )}
          </Field>
        </div>
        <Field label="Email (your sign-in)" hint="Your email and password are managed by BluGreen sign-in.">
          {(id) => <input id={id} value={me.email ?? ''} readOnly />}
        </Field>
        <div className="row">
          <Button type="submit" busy={act.busy}>
            Save
          </Button>
          {config.devUser ? null : (
            <Button variant="secondary" onClick={() => void signIn({ reauth: true, loginHint: me.email ?? undefined })}>
              Change password
            </Button>
          )}
        </div>
        <p className="muted small">
          To change your password, choose Change password and then "Forgot password?" on the sign-in page.
        </p>
        <ErrorNote error={act.error} />
        {saved ? <Notice kind="success">Saved.</Notice> : null}
      </form>
    </Card>
  );
}
