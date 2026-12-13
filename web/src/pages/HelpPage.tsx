import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Card, ErrorNote, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import type { HelpArticle } from '../lib/types';

/** Help articles. The coach answers app questions from these same articles and links here (AI5). */
export default function HelpPage() {
  const articles = useLoad(() => api.get<HelpArticle[]>('help'), []);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash && articles.data) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash, articles.data]);

  return (
    <div className="page narrow-page">
      <PageHeader title="Help" subtitle="How BluGreen AI works, and what to do when something doesn't." />
      <p>
        <Link to="/terms">Disclaimer and terms</Link>: BluGreen AI comes with no warranties, and AI answers can be wrong.
      </p>
      <ErrorNote error={articles.error} />
      {articles.loading && !articles.data ? <Loading /> : null}
      {articles.data ? (
        <>
          <nav className="card help-index" aria-label="Help topics">
            <ul>
              {articles.data.map((a) => (
                <li key={a.id}>
                  <a href={`#${a.id}`}>{a.title}</a>
                </li>
              ))}
            </ul>
          </nav>
          {articles.data.map((a) => (
            <Card key={a.id} className={`help-article${hash === `#${a.id}` ? ' highlight' : ''}`}>
              <h2 id={a.id}>{a.title}</h2>
              <p>{a.body}</p>
              {a.id === 'contact-us' ? (
                <Link className="btn btn-secondary" to="/student/messages?with=site-admin">
                  Message Site Admin
                </Link>
              ) : null}
            </Card>
          ))}
        </>
      ) : null}
    </div>
  );
}
