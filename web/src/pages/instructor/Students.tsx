import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Secret } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import type { InstructorSummary, Invitation, StudentLink, Transfer } from '../../lib/types';

/**
 * The student directory (IN3): every current student with photo and last lesson, searchable,
 * one tap to their lessons, and Message (IN6). Invite (IN1, IN2), remove (IN4) and transfer (IN5).
 */
export default function Students() {
  const students = useLoad(() => api.get<StudentLink[]>('instructor/students'), []);
  const transfers = useLoad(() => api.get<Transfer[]>('instructor/transfers'), []);
  const [q, setQ] = useState('');
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<StudentLink>();
  const [moving, setMoving] = useState<StudentLink>();
  const act = useAction();

  const all = students.data ?? [];
  const match = (s: StudentLink) => !q || s.displayName.toLowerCase().includes(q.toLowerCase());
  const pending = all.filter((s) => s.status === 'pending' && match(s));
  const active = all.filter((s) => s.status === 'active' && match(s));

  const accept = (s: StudentLink) =>
    act.run(async () => {
      const u = await api.patch<StudentLink>(`instructor/students/${s.id}`, { status: 'active' });
      students.setData((ss) => ss?.map((x) => (x.id === s.id ? u : x)));
    });
  const decline = (s: StudentLink) =>
    act.run(async () => {
      if (!window.confirm(`Decline ${s.displayName}'s request?`)) return;
      await api.del(`instructor/students/${s.id}`);
      students.setData((ss) => ss?.filter((x) => x.id !== s.id));
    });
  const answerTransfer = (t: Transfer, ok: boolean) =>
    act.run(async () => {
      const left = await api.post<Transfer[]>(`instructor/transfers/${t.id}`, { accept: ok });
      transfers.setData(() => left);
      await students.reload();
    });

  return (
    <div className="page">
      <PageHeader title="Student directory" actions={<Button onClick={() => setInviting(true)}>Invite a student</Button>} />
      <input type="search" placeholder="Search your students by name" aria-label="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={students.error} />
      <ErrorNote error={act.error} />
      {students.loading && !students.data ? <Loading /> : null}

      {transfers.data?.length ? (
        <Card title="Students being transferred to you" className="highlight">
          <ul className="list">
            {transfers.data.map((t) => (
              <li key={t.id}>
                <p>
                  {t.from?.displayName ?? 'Another instructor'} wants to transfer <strong>{t.student.displayName}</strong> to you.
                  {t.studentAcceptedAt ? ' They have agreed.' : ' Waiting for them to agree too.'}
                </p>
                <div className="row">
                  <Button busy={act.busy} onClick={() => void answerTransfer(t, true)}>
                    Accept
                  </Button>
                  <Button variant="ghost" busy={act.busy} onClick={() => void answerTransfer(t, false)}>
                    Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {pending.length ? (
        <Card title="Asking to join">
          <ul className="list">
            {pending.map((s) => (
              <li key={s.id} className="person">
                <Avatar name={s.displayName} userId={s.id} photo={s.photoUpdatedAt} />
                <div className="person-main">
                  <strong>{s.displayName}</strong>
                  <div className="muted">Asked {fmtDate(s.requestedAt)}</div>
                  {s.profile?.goals ? <div className="muted">Goal: {s.profile.goals}</div> : null}
                  <div className="row">
                    <Button busy={act.busy} onClick={() => void accept(s)}>
                      Accept
                    </Button>
                    <Button variant="ghost" busy={act.busy} onClick={() => void decline(s)}>
                      Decline
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {students.data ? (
        <Card title={`Your students${active.length ? ` (${active.length})` : ''}`}>
          {active.length ? (
            <ul className="list">
              {active.map((s) => (
                <li key={s.id} className="person">
                  <Link to={`/instructor/students/${s.id}`} className="person link-row grow" aria-label={`${s.displayName}: lessons and notes`}>
                    <Avatar name={s.displayName} userId={s.id} photo={s.photoUpdatedAt} />
                    <div className="person-main">
                      <strong>{s.displayName}</strong>
                      <div className="muted">
                        {[
                          s.lastLessonAt ? `Last lesson ${fmtDate(s.lastLessonAt)}` : 'No lessons yet',
                          s.profile?.handicap != null ? `Handicap ${s.profile.handicap}` : null,
                          s.profile?.homeCourse,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {s.profile?.goals ? <div className="muted">Goal: {s.profile.goals}</div> : null}
                    </div>
                  </Link>
                  <div className="row person-actions">
                    <Link className="btn btn-secondary" to={`/instructor/messages?with=${s.id}`}>
                      Message
                    </Link>
                    <Button variant="ghost" onClick={() => setMoving(s)}>
                      Transfer
                    </Button>
                    <Button variant="ghost" className="btn-ghost-danger" onClick={() => setRemoving(s)}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{all.length ? 'No students match.' : 'No students yet. Invite one, or let students find you in the catalogue.'}</Empty>
          )}
        </Card>
      ) : null}

      <Invitations />

      <Modal open={inviting} title="Invite a student" onClose={() => setInviting(false)}>
        {inviting ? <InviteForm /> : null}
      </Modal>
      <Modal open={!!removing} title="Remove student" onClose={() => setRemoving(undefined)}>
        {removing ? (
          <RemoveForm
            student={removing}
            onDone={() => {
              students.setData((ss) => ss?.filter((x) => x.id !== removing.id));
              setRemoving(undefined);
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!moving} title="Transfer student" onClose={() => setMoving(undefined)}>
        {moving ? <TransferForm student={moving} onDone={() => setMoving(undefined)} /> : null}
      </Modal>
    </div>
  );
}

/** IN1: QR code, copied link, email, text message, or the phone's share sheet (contacts). */
function InviteForm() {
  const [made, setMade] = useState<Invitation>();
  const [qr, setQr] = useState<string>();
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const act = useAction();
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

  useEffect(() => {
    if (made?.method === 'qr') void QRCode.toDataURL(made.link, { width: 260, margin: 1, color: { dark: '#0A2A3F', light: '#FFFFFF' } }).then(setQr);
  }, [made]);

  const make = (method: Invitation['method'], extra: Record<string, string> = {}) =>
    act.run(async () => {
      const inv = await api.post<Invitation>('instructor/invitations', { method, ...extra });
      setMade(inv);
      return inv;
    });
  const text = (link: string) => `Join me on BluGreen AI, the golf coach that remembers our lessons: ${link}`;

  if (made) {
    return (
      <div className="form invite-result">
        {made.method === 'qr' ? (
          qr ? <img className="qr" src={qr} alt="Invitation QR code" width={260} height={260} /> : <Loading />
        ) : null}
        {made.method === 'email' ? <p>Sent to {made.email}.</p> : null}
        <p className="muted small">Works for one student until {fmtDate(made.expiresAt)}.</p>
        <Secret value={made.link} label="Invitation link" />
        <Button variant="ghost" onClick={() => setMade(undefined)}>
          Invite someone else
        </Button>
      </div>
    );
  }

  const send = (e: FormEvent) => {
    e.preventDefault();
    void make('email', { email });
  };
  const sms = async () => {
    const inv = await make('sms', phone ? { phone } : {});
    if (inv) window.location.href = `sms:${phone}${/iphone|ipad/i.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(text(inv.link))}`;
  };
  const share = async () => {
    const inv = await make('contacts');
    if (inv) await navigator.share({ title: 'BluGreen AI', text: text(inv.link), url: inv.link }).catch(() => {});
  };

  return (
    <div className="form">
      <p className="muted">The student opens the invitation, creates an account if they need one, and lands in your directory. No invite code needed.</p>
      <div className="row">
        <Button busy={act.busy} onClick={() => void make('qr')}>
          Show a QR code
        </Button>
        <Button variant="secondary" busy={act.busy} onClick={() => void make('link')}>
          Copy a link
        </Button>
        {canShare ? (
          <Button variant="secondary" busy={act.busy} onClick={() => void share()}>
            Pick from contacts
          </Button>
        ) : null}
      </div>
      <form className="form" onSubmit={send}>
        <Field label="Email an invitation">
          {(id) => <input id={id} type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="student@example.com" />}
        </Field>
        <Button type="submit" variant="secondary" busy={act.busy}>
          Send email
        </Button>
      </form>
      <Field label="Text an invitation" hint="Opens your phone's messages with the invitation filled in.">
        {(id) => <input id={id} type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number (optional)" />}
      </Field>
      <Button variant="secondary" busy={act.busy} onClick={() => void sms()}>
        Text it
      </Button>
      <ErrorNote error={act.error} />
    </div>
  );
}

/** IN2: invitations not yet accepted; resend or cancel. */
function Invitations() {
  const list = useLoad(() => api.get<Invitation[]>('instructor/invitations'), []);
  const act = useAction();
  const pending = (list.data ?? []).filter((i) => i.status === 'pending');
  const label = { qr: 'QR code', link: 'Link', email: 'Email', sms: 'Text', contacts: 'Contacts' } as const;
  if (!pending.length) return null;
  return (
    <Card title="Pending invitations">
      <ul className="list compact">
        {pending.map((i) => (
          <li key={i.id} className="row spread">
            <span>
              <Badge>{label[i.method]}</Badge> {i.email ?? i.phone ?? ''} <span className="muted small">sent {fmtDate(i.createdAt)}, expires {fmtDate(i.expiresAt)}</span>
            </span>
            <span className="row">
              <Button
                variant="ghost"
                busy={act.busy}
                onClick={() =>
                  void act.run(async () => {
                    await api.post(`instructor/invitations/${i.id}/resend`);
                    await list.reload();
                  })
                }
              >
                {i.method === 'email' ? 'Resend' : 'Extend'}
              </Button>
              <Button
                variant="ghost"
                busy={act.busy}
                onClick={() =>
                  void act.run(async () => {
                    await api.del(`instructor/invitations/${i.id}`);
                    await list.reload();
                  })
                }
              >
                Cancel
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <ErrorNote error={act.error} />
    </Card>
  );
}

/** IN4: one confirmation; access ends at once; the student keeps their notes and is told. */
function RemoveForm({ student, onDone }: { student: StudentLink; onDone: () => void }) {
  const act = useAction();
  return (
    <div className="form">
      <p>
        Remove <strong>{student.displayName}</strong>? You lose access to their notes and messages right away, their open lessons are cancelled,
        and they're told. They keep their lesson notes.
      </p>
      <ErrorNote error={act.error} />
      <Button
        variant="danger"
        busy={act.busy}
        onClick={() =>
          void act.run(async () => {
            await api.del(`instructor/students/${student.id}`);
            onDone();
          })
        }
      >
        Remove student
      </Button>
    </div>
  );
}

/** IN5: pick another instructor; it completes when the student and that instructor both accept. */
function TransferForm({ student, onDone }: { student: StudentLink; onDone: () => void }) {
  const [q, setQ] = useState('');
  const found = useLoad(() => api.get<InstructorSummary[]>(`instructors${qs({ q })}`), [q]);
  const [sent, setSent] = useState<Transfer>();
  const act = useAction();
  if (sent) {
    return (
      <div className="form">
        <p>
          Sent. {student.displayName} and {sent.to.displayName} both need to accept. {student.displayName.split(' ')[0]} also decides whether{' '}
          {sent.to.displayName.split(' ')[0]} sees their past lessons.
        </p>
        <Button onClick={onDone}>Done</Button>
      </div>
    );
  }
  return (
    <div className="form">
      <Field label={`Move ${student.displayName} to`}>
        {(id) => <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search instructors" />}
      </Field>
      <ul className="list compact">
        {(found.data ?? []).map((i) => (
          <li key={i.id} className="row spread">
            <span>
              <strong>{i.displayName}</strong> <span className="muted">{[i.location, i.city].filter(Boolean).join(', ')}</span>
            </span>
            <Button
              variant="secondary"
              busy={act.busy}
              onClick={() => void act.run(async () => setSent(await api.post<Transfer>(`instructor/students/${student.id}/transfer`, { toInstructorId: i.id })))}
            >
              Choose
            </Button>
          </li>
        ))}
      </ul>
      <ErrorNote error={act.error ?? found.error} />
    </div>
  );
}
