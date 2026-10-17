import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Tabs } from '../../components/ui';
import MessagesPage from '../shared/MessagesPage';
import Applications from './Applications';
import Broadcast from './Broadcast';
import SampleData from './SampleData';
import Users from './Users';

const TABS = [
  { value: 'applications', label: 'Applications' },
  { value: 'users', label: 'People & keys' },
  { value: 'inbox', label: 'Site Admin inbox' },
  { value: 'send', label: 'Send a message' },
  { value: 'sample-data', label: 'Sample data' },
] as const;
type Tab = (typeof TABS)[number]['value'];

export default function AdminPage() {
  const { tab = 'applications' } = useParams();
  const navigate = useNavigate();
  const current = (TABS.some((t) => t.value === tab) ? tab : 'applications') as Tab;
  return (
    <div className="page wide">
      <PageHeader title="Admin" subtitle="Instructor approvals, keys, Site Admin messages and Dev sample data." />
      <Tabs<Tab> value={current} onChange={(v) => navigate(`/admin/${v}`)} options={[...TABS]} />
      {current === 'applications' ? <Applications /> : null}
      {current === 'users' ? <Users /> : null}
      {current === 'inbox' ? (
        <div className="card flush">
          <MessagesPage mode="admin" embedded />
        </div>
      ) : null}
      {current === 'send' ? <Broadcast /> : null}
      {current === 'sample-data' ? <SampleData /> : null}
    </div>
  );
}
