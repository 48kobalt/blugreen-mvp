import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { signOut } from '../lib/auth';
import { config } from '../lib/config';
import { usePoll } from '../lib/hooks';
import { lastPortal, rememberPortal, type Portal } from '../lib/last-portal';
import { useSession } from '../lib/session';
import type { Conversation } from '../lib/types';
import Logo from './Logo';
import { Avatar } from './ui';

export const MESSAGES_CHANGED = 'bg:messages-changed';

const NAV: Record<Portal, { to: string; label: string; icon: string; end?: boolean }[]> = {
  student: [
    { to: '/student', label: 'Home', icon: 'home', end: true },
    { to: '/student/lessons', label: 'Lessons', icon: 'calendar' },
    { to: '/student/notes', label: 'Notes', icon: 'note' },
    { to: '/student/instructor', label: 'Instructor', icon: 'coach' },
    { to: '/student/messages', label: 'Messages', icon: 'chat' },
  ],
  instructor: [
    { to: '/instructor', label: 'Home', icon: 'home', end: true },
    { to: '/instructor/students', label: 'Students', icon: 'people' },
    { to: '/instructor/lessons', label: 'Lessons', icon: 'calendar' },
    { to: '/instructor/catalogue', label: 'Catalogue', icon: 'list' },
    { to: '/instructor/messages', label: 'Messages', icon: 'chat' },
  ],
};

export default function Layout() {
  const { me, has, portalOpen, keyRequired, lockInstructor } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const section = location.pathname.split('/')[1];
  const portal: Portal =
    section === 'instructor' ? 'instructor' : section === 'student' ? 'student' : lastPortal();
  const [unread, setUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (section === 'student' || (section === 'instructor' && portalOpen)) rememberPortal(section);
  }, [section, portalOpen]);

  useEffect(() => {
    document.body.dataset.portal = portal;
  }, [portal]);

  const loadUnread = useCallback(() => {
    api
      .get<Conversation[]>('me/conversations')
      .then((c) => setUnread(c.reduce((n, x) => n + x.unread, 0)))
      .catch(() => {});
  }, []);
  useEffect(loadUnread, [loadUnread, location.pathname]);
  usePoll(loadUnread, 60_000);
  useEffect(() => {
    window.addEventListener(MESSAGES_CHANGED, loadUnread);
    return () => window.removeEventListener(MESSAGES_CHANGED, loadUnread);
  }, [loadUnread]);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const signOutAll = async () => {
    if (portalOpen) await lockInstructor().catch(() => {});
    if (config.devUser) window.location.assign('/');
    else await signOut();
  };

  // The instructor menu only once the portal is open; until then the gate page sits under the student menu.
  const nav = NAV[portal === 'instructor' && portalOpen ? 'instructor' : 'student'];

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="topbar-brand" aria-label="BluGreen home">
          <Logo small />
          {config.envLabel ? <span className="env-badge">{config.envLabel}</span> : null}
        </Link>

        <div className="portal-switch" role="group" aria-label="Portal">
          <button
            type="button"
            className={portal === 'student' && section !== 'admin' ? 'on student' : ''}
            onClick={() => navigate('/student')}
          >
            Student
          </button>
          <button
            type="button"
            className={portal === 'instructor' && section !== 'admin' ? 'on instructor' : ''}
            onClick={() => navigate('/instructor')}
          >
            Instructor
            {has('instructor') && !portalOpen ? <span className="lock" aria-label="needs your key">🔒</span> : null}
          </button>
        </div>

        <nav className="topnav" aria-label="Main">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              {n.label}
              {n.icon === 'chat' && unread ? <span className="count">{unread}</span> : null}
            </NavLink>
          ))}
          {has('admin') ? <NavLink to="/admin">Admin</NavLink> : null}
        </nav>

        <div className="usermenu">
          <button
            type="button"
            className="usermenu-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Avatar name={me.displayName || me.email || '?'} size={34} />
          </button>
          {menuOpen ? (
            <div className="menu" role="menu">
              <div className="menu-who">
                <strong>{me.displayName || 'New golfer'}</strong>
                <span className="muted">{me.email}</span>
              </div>
              <Link role="menuitem" to={portal === 'instructor' && portalOpen ? '/instructor/profile' : '/student/profile'}>
                Profile
              </Link>
              {has('admin') ? (
                <Link role="menuitem" to="/admin">
                  Admin
                </Link>
              ) : null}
              {portalOpen && keyRequired ? (
                <button
                  role="menuitem"
                  type="button"
                  onClick={async () => {
                    await lockInstructor().catch(() => {});
                    navigate('/student');
                  }}
                >
                  Lock instructor portal
                </button>
              ) : null}
              <button role="menuitem" type="button" onClick={() => void signOutAll()}>
                Sign out
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <main className="content">
        <Outlet />
      </main>

      <nav className="tabbar" aria-label="Main">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <Icon name={n.icon} />
            <span>{n.label}</span>
            {n.icon === 'chat' && unread ? <span className="count">{unread}</span> : null}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    note: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
    coach: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    chat: 'M4 5h16v11H9l-5 4z',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 4 6',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[name]} />
    </svg>
  );
}
