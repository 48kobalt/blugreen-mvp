import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Empty, ErrorNote, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { fmtWhen } from '../lib/format';
import { useLoad } from '../lib/hooks';
import type { AppNotification } from '../lib/types';

export const NOTIFICATIONS_CHANGED = 'bg:notifications-changed';

/**
 * N1: new messages, lesson requests and changes, lesson summaries and accepted invitations. New
 * ones first, then earlier ones; 90 days are kept. Each opens the thing it is about.
 */
export default function NotificationsPage() {
  const list = useLoad(() => api.get<{ unread: number; items: AppNotification[] }>('me/notifications'), []);
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Notifications · BluGreen AI';
  }, []);

  const open = async (n: AppNotification) => {
    if (!n.readAt) {
      await api.post('me/notifications/read', { ids: [n.id] }).catch(() => {});
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    }
    if (n.link) navigate(n.link);
    else void list.reload();
  };
  const markAll = async () => {
    await api.post('me/notifications/read', {});
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    await list.reload();
  };

  const items = list.data?.items ?? [];
  const fresh = items.filter((n) => !n.readAt);
  const earlier = items.filter((n) => n.readAt);

  const row = (n: AppNotification) => (
    <li key={n.id}>
      <button type="button" className={`notice-row${n.readAt ? '' : ' unread'}`} onClick={() => void open(n)}>
        <span className={`notice-dot kind-${n.kind}`} aria-hidden />
        <span className="notice-main">
          <strong>{n.title}</strong>
          {n.body ? <span className="muted ellipsis">{n.body}</span> : null}
        </span>
        <span className="muted small">{fmtWhen(n.createdAt)}</span>
      </button>
    </li>
  );

  return (
    <div className="page narrow-page">
      <PageHeader
        title="Notifications"
        actions={fresh.length ? <Button variant="ghost" onClick={() => void markAll()}>Mark all read</Button> : null}
      />
      <ErrorNote error={list.error} />
      {list.loading && !list.data ? <Loading /> : null}
      {list.data ? (
        <>
          <Card title="New">{fresh.length ? <ul className="list notice-list">{fresh.map(row)}</ul> : <Empty>You're all caught up.</Empty>}</Card>
          <Card title="Earlier">
            {earlier.length ? <ul className="list notice-list">{earlier.map(row)}</ul> : <Empty>Nothing in the last 90 days.</Empty>}
          </Card>
        </>
      ) : null}
    </div>
  );
}
