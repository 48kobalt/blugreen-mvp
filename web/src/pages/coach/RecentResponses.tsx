import { Link } from 'react-router-dom';
import { Card, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtWhen } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import type { CoachMessage, Portal } from '../../lib/types';
import CoachAnswer from './CoachAnswer';

/**
 * Recent GPT responses, from the breakout menu: the last questions and answers, newest first.
 * Kept on the server, so the same list shows on any device you sign in on (G1).
 */
export default function RecentResponses({ portal }: { portal: Portal }) {
  const history = useLoad(() => api.get<CoachMessage[]>(`coach/history?portal=${portal}&limit=80`), [portal]);

  // Pair each answer with the question before it (the list is newest first).
  const pairs: { q: CoachMessage | undefined; a: CoachMessage }[] = [];
  const list = history.data ?? [];
  list.forEach((m, i) => {
    if (m.role === 'coach') pairs.push({ a: m, q: list[i + 1]?.role === 'user' ? list[i + 1] : undefined });
  });

  return (
    <div className="page narrow-page">
      <PageHeader title="Recent responses" subtitle="Your last questions to the coach and its answers, on every device." />
      <ErrorNote error={history.error} />
      {history.loading && !history.data ? <Loading /> : null}
      {history.data ? (
        pairs.length ? (
          <ul className="list cards">
            {pairs.slice(0, 40).map(({ q, a }) => (
              <li key={a.id}>
                <div className="row spread">
                  <strong>{q?.body ?? 'Question'}</strong>
                  <span className="muted small">{fmtWhen(a.createdAt)}</span>
                </div>
                <CoachAnswer message={a} question={q?.body} portal={portal} />
              </li>
            ))}
          </ul>
        ) : (
          <Card>
            <Empty>
              No questions yet. <Link to={portal === 'student' ? '/student' : '/instructor'}>Ask your coach</Link>
            </Empty>
          </Card>
        )
      ) : null}
    </div>
  );
}
