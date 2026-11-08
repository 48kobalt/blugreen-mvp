import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Button, Card, ErrorNote, Field, Notice } from '../../components/ui';
import { api, putBlob } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { shrinkPhoto } from '../../lib/photos';
import { useSession } from '../../lib/session';

/** The latest and earliest birthday allowed: 18 or older, born 1900 or later. */
export function birthdayLimits(now = new Date()): { min: string; max: string } {
  const max = new Date(now);
  max.setFullYear(max.getFullYear() - 18);
  return { min: '1900-01-01', max: max.toISOString().slice(0, 10) };
}

/** Photo, name, birthday and phone. Email and password are changed in Settings > Security. */
export default function AccountCard() {
  const { me, reloadMe } = useSession();
  const [form, setForm] = useState({ displayName: me.displayName, birthday: me.birthday ?? '', phone: me.phone ?? '' });
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const photo = useAction();
  const file = useRef<HTMLInputElement>(null);
  const limits = birthdayLimits();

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

  const upload = (f: File | undefined) =>
    f &&
    photo.run(async () => {
      await putBlob('me/photo', await shrinkPhoto(f));
      await reloadMe();
    });

  return (
    <Card title="Account">
      <div className="photo-row">
        <Avatar name={me.displayName || me.email || '?'} size={72} userId={me.id} photo={me.photoUpdatedAt} />
        <div className="row">
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="visually-hidden"
            aria-label="Choose a photo"
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button variant="secondary" busy={photo.busy} onClick={() => file.current?.click()}>
            {me.photoUpdatedAt ? 'Change photo' : 'Add a photo'}
          </Button>
          {me.photoUpdatedAt ? (
            <Button
              variant="ghost"
              disabled={photo.busy}
              onClick={() =>
                void photo.run(async () => {
                  await api.del('me/photo');
                  await reloadMe();
                })
              }
            >
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      <ErrorNote error={photo.error} />

      <form onSubmit={save} className="form">
        <Field label="Name">
          {(id) => (
            <input id={id} required maxLength={100} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          )}
        </Field>
        <div className="grid2">
          <Field label="Date of birth" hint="You must be 18 or older.">
            {/* min and max keep the year to 4 digits; without them a 6-digit year could be typed (QA, 10-19). */}
            {(id) => (
              <input
                id={id}
                type="date"
                min={limits.min}
                max={limits.max}
                value={form.birthday}
                onChange={(e) => setForm({ ...form, birthday: e.target.value })}
              />
            )}
          </Field>
          <Field label="Phone">
            {(id) => (
              <input id={id} type="tel" maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            )}
          </Field>
        </div>
        <Field label="Email (your sign-in)" hint={<Link to="/settings#security">Change email or password in Settings</Link>}>
          {(id) => <input id={id} value={me.email ?? ''} readOnly />}
        </Field>
        <div className="row">
          <Button type="submit" busy={act.busy}>
            Save
          </Button>
        </div>
        <ErrorNote error={act.error} />
        {saved ? <Notice kind="success">Saved.</Notice> : null}
      </form>
    </Card>
  );
}
