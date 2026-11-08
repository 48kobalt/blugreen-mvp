import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Notice, Secret } from '../../components/ui';
import { api, ApiError, qs } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { AdminUser, CreatedAccount, KeyDelivery } from '../../lib/types';
import { KeyResult } from './KeyResult';

/** Everyone with an account: create, edit and remove them, and manage instructor keys. */
export default function Users() {
  const { me } = useSession();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const users = useLoad(() => api.get<AdminUser[]>(`manage/users${qs({ q: debounced })}`), [debounced]);
  const [result, setResult] = useState<{ name: string; delivery: KeyDelivery }>();
  const [createdNote, setCreatedNote] = useState<CreatedAccount>();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUser>();
  const [removing, setRemoving] = useState<AdminUser>();
  const act = useAction();

  const issue = (u: AdminUser) =>
    act.run(async () => {
      const verb = u.instructorKey ? 'Reset' : 'Issue';
      if (!window.confirm(`${verb} the instructor key for ${u.displayName}? ${u.instructorKey ? 'The old key stops working. ' : 'This makes them an instructor. '}You'll see the new key here, and it is emailed to them.`)) return;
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
    <Card
      title="People and instructor keys"
      actions={
        <Button onClick={() => setCreating(true)}>
          Add a person
        </Button>
      }
    >
      <input type="search" placeholder="Search by name or email" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
      {result ? <KeyResult name={result.name} result={result.delivery} /> : null}
      {createdNote ? <CreatedNotice created={createdNote} /> : null}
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
                    {u.id === me.id ? <span className="muted"> (you)</span> : null}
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
                  {u.createdBy ? ` · added by ${u.createdBy.displayName}` : ''}
                  {u.accessCode ? ` · invite code${u.accessCode.label ? ` for "${u.accessCode.label}"` : ''}` : ''}
                  {u.lastSeenAt ? ` · last seen ${fmtDateTime(u.lastSeenAt)}` : ''}
                  {u.instructorKey ? ` · key issued ${fmtDate(u.instructorKey.issuedAt)}` : ''}
                  {u.instructorKey?.failedAttempts ? ` · ${u.instructorKey.failedAttempts} wrong tries` : ''}
                  {!u.hasLogin ? ' · no sign-in login yet' : ''}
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
                      Revoke key
                    </Button>
                  ) : null}
                  <Button variant="ghost" onClick={() => setEditing(u)}>
                    Edit
                  </Button>
                  <Link className="btn btn-ghost" to={`/admin/inbox${qs({ with: u.id, name: u.displayName })}`}>
                    Message
                  </Link>
                  {u.id !== me.id ? (
                    <Button variant="ghost" className="btn-ghost-danger" onClick={() => setRemoving(u)}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No one matches.</Empty>
        )
      ) : null}

      <Modal open={creating} title="Add a person" onClose={() => setCreating(false)}>
        {creating ? (
          <CreateForm
            onDone={(c) => {
              setCreating(false);
              setCreatedNote(c);
              setResult(undefined);
              void users.reload();
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!editing} title="Edit account" onClose={() => setEditing(undefined)}>
        {editing ? (
          <EditForm
            user={editing}
            self={editing.id === me.id}
            onDone={() => {
              setEditing(undefined);
              void users.reload();
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!removing} title="Remove account" onClose={() => setRemoving(undefined)}>
        {removing ? (
          <RemoveForm
            user={removing}
            onDone={() => {
              setRemoving(undefined);
              void users.reload();
            }}
          />
        ) : null}
      </Modal>
    </Card>
  );
}

function CreatedNotice({ created }: { created: CreatedAccount }) {
  return (
    <Notice kind="success">
      <p>
        Added {created.user.displayName} ({created.user.email}).{' '}
        {created.welcomeEmailed
          ? 'They were emailed how to sign in: they enter their email and choose "Forgot password?" to set a password.'
          : 'Tell them to sign in with their email and choose "Forgot password?" to set a password.'}
      </p>
      {created.instructorKey ? (
        <p>
          Instructor key: <Secret value={created.instructorKey} label="Instructor key" />{' '}
          <span className="small">{created.keyEmailed ? '(also emailed to them)' : '(not emailed; pass it on)'}</span>
        </p>
      ) : null}
    </Notice>
  );
}

function CreateForm({ onDone }: { onDone: (c: CreatedAccount) => void }) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [instructor, setInstructor] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [notify, setNotify] = useState(true);
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.run(async () => onDone(await api.post<CreatedAccount>('manage/users', { email, displayName, instructor, admin, notify })));
  };
  return (
    <form className="form" onSubmit={submit}>
      <p className="muted">
        Creates their sign-in login and their BluGreen account. They need no invite code. Nobody sees their password: they set it
        themselves with "Forgot password?".
      </p>
      <Field label="Name">{(id) => <input id={id} required maxLength={100} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}</Field>
      <Field label="Email">{(id) => <input id={id} type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      <label className="check">
        <input type="checkbox" checked={instructor} onChange={(e) => setInstructor(e.target.checked)} /> Instructor (issues their instructor key)
      </label>
      <label className="check">
        <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> Admin
      </label>
      <label className="check">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email them how to sign in
      </label>
      <DirectoryError error={act.error} />
      <Button type="submit" busy={act.busy}>
        Add person
      </Button>
    </form>
  );
}

function EditForm({ user, self, onDone }: { user: AdminUser; self: boolean; onDone: () => void }) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email ?? '');
  const [admin, setAdmin] = useState(user.roles.includes('admin'));
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      await api.patch(`manage/users/${user.id}`, {
        displayName: displayName.trim() !== user.displayName ? displayName : undefined,
        email: email.trim().toLowerCase() !== (user.email ?? '') ? email : undefined,
        admin: admin !== user.roles.includes('admin') ? admin : undefined,
      });
      onDone();
    });
  };
  return (
    <form className="form" onSubmit={submit}>
      <Field label="Name">{(id) => <input id={id} required maxLength={100} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}</Field>
      <Field label="Email" hint={user.hasLogin ? 'Changing it changes the email they sign in with.' : undefined}>
        {(id) => <input id={id} type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <label className="check">
        <input type="checkbox" checked={admin} disabled={self} onChange={(e) => setAdmin(e.target.checked)} /> Admin
        {self ? <span className="muted small"> (you can't remove your own admin role)</span> : null}
      </label>
      <DirectoryError error={act.error} />
      <Button type="submit" busy={act.busy}>
        Save
      </Button>
    </form>
  );
}

function RemoveForm({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const [removeLogin, setRemoveLogin] = useState(user.hasLogin);
  const act = useAction();
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () => {
          await api.del(`manage/users/${user.id}${removeLogin ? '' : '?keepLogin=true'}`);
          onDone();
        });
      }}
    >
      <p>
        Remove <strong>{user.displayName || user.email}</strong>? Their profile, golf notes, lessons and instructor key are deleted.
        Messages they sent stay with the other person. This cannot be undone.
      </p>
      {user.hasLogin ? (
        <label className="check">
          <input type="checkbox" checked={removeLogin} onChange={(e) => setRemoveLogin(e.target.checked)} /> Also remove their sign-in
          login, so they can't sign in again
        </label>
      ) : null}
      <DirectoryError error={act.error} />
      <Button type="submit" variant="danger" busy={act.busy}>
        Remove account
      </Button>
    </form>
  );
}

/** Explains the one setup step account management needs. */
export function DirectoryError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'directory_not_configured') {
    return (
      <div className="alert alert-warn" role="alert">
        Account management isn't connected to the sign-in directory yet, so logins can't be created or changed. It needs the one-time
        Microsoft Graph setup in api/README.md.
      </div>
    );
  }
  return <ErrorNote error={error} />;
}
