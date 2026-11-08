import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Tabs } from '../../components/ui';
import { config } from '../../lib/config';
import MessagesPage from '../shared/MessagesPage';
import AccessCodes from './AccessCodes';
import Applications from './Applications';
import Broadcast from './Broadcast';
import SampleData from './SampleData';
import TestLogins from './TestLogins';
import Users from './Users';

// The sample data and test logins exist only in Dev (and locally).
const isDev = config.envLabel.toLowerCase() === 'dev' || import.meta.env.DEV;

type Tab = 'users' | 'applications' | 'invites' | 'inbox' | 'send' | 'sample-data' | 'test-logins';

const TABS: { value: Tab; label: string }[] = [
  { value: 'users', label: 'People & keys' },
  { value: 'applications', label: 'Applications' },
  { value: 'invites', label: 'Invite codes' },
  { value: 'inbox', label: 'Site Admin inbox' },
  { value: 'send', label: 'Send a message' },
  ...(isDev
    ? ([
        { value: 'sample-data', label: 'Sample data' },
        { value: 'test-logins', label: 'Test logins' },
      ] as const)
    : []),
];

export default function AdminPage() {
  const { tab = 'users' } = useParams();
  const navigate = useNavigate();
  const current = (TABS.some((t) => t.value === tab) ? tab : 'users') as Tab;
  return (
    <div className="page wide">
      <PageHeader title="Admin" subtitle="People, instructor keys, invite codes and Site Admin messages." />
      <Tabs<Tab> value={current} onChange={(v) => navigate(`/admin/${v}`)} options={[...TABS]} />
      {current === 'users' ? <Users /> : null}
      {current === 'applications' ? <Applications /> : null}
      {current === 'invites' ? <AccessCodes /> : null}
      {current === 'inbox' ? (
        <div className="card flush">
          <MessagesPage mode="admin" embedded />
        </div>
      ) : null}
      {current === 'send' ? <Broadcast /> : null}
      {current === 'sample-data' ? <SampleData /> : null}
      {current === 'test-logins' ? <TestLogins /> : null}
    </div>
  );
}
