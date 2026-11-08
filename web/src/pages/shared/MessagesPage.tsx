import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { MESSAGES_CHANGED } from '../../components/Layout';
import { Avatar, Button, Card, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtWhen } from '../../lib/format';
import { useAction, useLoad, usePoll } from '../../lib/hooks';
import type { Contact, Conversation, Message } from '../../lib/types';

/**
 * Conversations and one open thread (?with=<id>). "personal" is the signed-in person's own
 * messages; "admin" is the shared Site Admin inbox.
 */
export default function MessagesPage({ mode, embedded }: { mode: 'personal' | 'admin'; embedded?: boolean }) {
  const base = mode === 'admin' ? 'manage' : 'me';
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const withId = params.get('with');
  const convos = useLoad(() => api.get<Conversation[]>(`${base}/conversations`), [base]);
  const contacts = useLoad(() => (mode === 'personal' ? api.get<Contact[]>('me/contacts') : Promise.resolve([])), [mode]);
  usePoll(() => void convos.reload(), 20_000);

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('with', id);
    else next.delete('with');
    setParams(next);
  };

  const names = new Map<string, string>();
  for (const c of contacts.data ?? []) names.set(c.id, c.displayName);
  for (const c of convos.data ?? []) names.set(c.with.id, c.with.displayName);
  const withName = withId ? (names.get(withId) ?? params.get('name') ?? undefined) : undefined;
  const newContacts = (contacts.data ?? []).filter((c) => !(convos.data ?? []).some((x) => x.with.id === c.id));

  const content = (
    <div className={withId ? 'messages has-thread' : 'messages'}>
      <aside className="convo-list">
        <ErrorNote error={convos.error} />
        {convos.loading && !convos.data ? <Loading /> : null}
        {convos.data && !convos.data.length && !newContacts.length ? <Empty>No messages yet.</Empty> : null}
        <ul>
          {(convos.data ?? []).map((c) => (
            <li key={c.with.id}>
              <button type="button" className={c.with.id === withId ? 'convo on' : 'convo'} onClick={() => open(c.with.id)}>
                <Avatar name={c.with.displayName || '?'} />
                <span className="convo-main">
                  <span className="convo-top">
                    <strong>{c.with.displayName || 'Someone'}</strong>
                    <span className="muted small">{fmtWhen(c.lastMessage.createdAt)}</span>
                  </span>
                  <span className="muted ellipsis">{c.lastMessage.body}</span>
                </span>
                {c.unread ? <span className="count">{c.unread}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        {newContacts.length ? (
          <>
            <h3 className="list-label">Start a conversation</h3>
            <ul>
              {newContacts.map((c) => (
                <li key={c.id}>
                  <button type="button" className={c.id === withId ? 'convo on' : 'convo'} onClick={() => open(c.id)}>
                    <Avatar name={c.displayName} userId={c.id} photo={c.photoUpdatedAt} />
                    <span className="convo-main">
                      <strong>{c.displayName}</strong>
                      <span className="muted small">{c.relation === 'site-admin' ? 'BluGreen support' : `Your ${c.relation}`}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </aside>
      <section className="thread-pane">
        {withId ? (
          <Thread
            key={withId}
            base={base}
            mode={mode}
            partner={withId}
            name={withName ?? (withId === 'site-admin' ? 'Site Admin' : '')}
            onBack={() => open(null)}
            onChanged={() => {
              void convos.reload();
              window.dispatchEvent(new Event(MESSAGES_CHANGED));
            }}
          />
        ) : (
          <div className="thread-empty muted">Choose a conversation.</div>
        )}
      </section>
    </div>
  );

  if (embedded) return content;
  return (
    <div className="page wide">
      <PageHeader
        title="Messages"
        subtitle={
          location.pathname.startsWith('/instructor') ? 'Message your students or Site Admin.' : 'Message your instructor or Site Admin.'
        }
      />
      <Card className="flush">{content}</Card>
    </div>
  );
}

function Thread({
  base,
  mode,
  partner,
  name,
  onBack,
  onChanged,
}: {
  base: string;
  mode: 'personal' | 'admin';
  partner: string;
  name: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const msgs = useLoad(() => api.get<Message[]>(`${base}/messages${qs({ with: partner })}`), [base, partner]);
  const [body, setBody] = useState('');
  const send = useAction();
  const end = useRef<HTMLDivElement>(null);
  usePoll(() => void msgs.reload(), 15_000);

  const unreadIncoming = (msgs.data ?? []).some((m) => !m.mine && !m.readAt);
  useEffect(() => {
    if (!unreadIncoming) return;
    api
      .post(`${base}/messages/read`, { with: partner })
      .then(onChanged)
      .catch(() => {});
    // Only when new unread messages arrive.
  }, [unreadIncoming, base, partner]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [msgs.data?.length]);

  const submit = () =>
    send.run(async () => {
      const text = body.trim();
      if (!text) return;
      if (mode === 'admin') {
        await api.post('manage/messages', { to: [partner], body: text });
        await msgs.reload();
      } else {
        const m = await api.post<Message>('me/messages', { to: partner, body: text });
        msgs.setData((ms) => [...(ms ?? []), m]);
      }
      setBody('');
      onChanged();
    });

  return (
    <div className="thread">
      <header className="thread-head">
        <button type="button" className="icon-btn back" onClick={onBack} aria-label="Back to conversations">
          ‹
        </button>
        <Avatar name={name || '?'} size={30} />
        <strong>{name || 'Conversation'}</strong>
        {mode === 'admin' ? <span className="muted small">replying as Site Admin</span> : null}
      </header>
      <div className="thread-body">
        <ErrorNote error={msgs.error} />
        {msgs.loading && !msgs.data ? <Loading /> : null}
        {msgs.data && !msgs.data.length ? <Empty>No messages yet. Say hello.</Empty> : null}
        {(msgs.data ?? []).map((m) => (
          <div key={m.id} className={m.mine ? 'bubble mine' : 'bubble'}>
            {!m.mine && m.from.id !== partner ? <span className="from">{m.from.displayName}</span> : null}
            <p>{m.body}</p>
            <span className="time">{fmtWhen(m.createdAt)}</span>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          rows={2}
          maxLength={4000}
          placeholder={`Message ${name || ''}`.trim()}
          aria-label="Message"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <Button type="submit" busy={send.busy} disabled={!body.trim()}>
          Send
        </Button>
      </form>
      <ErrorNote error={send.error} />
      {mode === 'personal' && partner !== 'site-admin' && send.error ? (
        <p className="muted small">
          You can message your instructor, your students and <Link to="?with=site-admin">Site Admin</Link>.
        </p>
      ) : null}
    </div>
  );
}
