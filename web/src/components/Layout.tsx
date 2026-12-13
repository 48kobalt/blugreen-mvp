import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { signOut } from '../lib/auth';
import { config } from '../lib/config';
import { usePoll } from '../lib/hooks';
import { lastPortal, rememberPortal, type Portal } from '../lib/last-portal';
import { useSession } from '../lib/session';
import type { Conversation } from '../lib/types';
import { NOTIFICATIONS_CHANGED } from '../pages/NotificationsPage';
import DevRibbon from './DevRibbon';
import Logo from './Logo';
import { Avatar } from './ui';

export const MESSAGES_CHANGED = 'bg:messages-changed';

type Item = { to: string; label: string; icon: string; end?: boolean };

// The breakout menu (8-31 mockups): everything beyond the coach lives here.
const MENU: Record<Portal, Item[]> = {
  student: [
    { to: '/student', label: 'Coach', icon: 'coach', end: true },
    { to: '/student/history', label: 'Recent responses', icon: 'history' },
    { to: '/student/lessons', label: 'Lessons', icon: 'calendar' },
    { to: '/student/notes', label: 'Golf notes', icon: 'note' },
    { to: '/student/instructor', label: 'My instructor', icon: 'person' },
    { to: '/student/messages', label: 'Messages', icon: 'chat' },
    { to: '/student/profile', label: 'Profile', icon: 'id' },
  ],
  instructor: [
    { to: '/instructor', label: 'Coach', icon: 'coach', end: true },
    { to: '/instructor/history', label: 'Recent responses', icon: 'history' },
    { to: '/instructor/record', label: 'Record new lesson', icon: 'mic' },
    { to: '/instructor/recorded', label: 'Lesson catalogue', icon: 'note' },
    { to: '/instructor/students', label: 'Student directory', icon: 'people' },
    { to: '/instructor/lessons', label: 'Calendar & lessons', icon: 'calendar' },
    { to: '/instructor/catalogue', label: 'Lessons you offer', icon: 'list' },
    { to: '/instructor/messages', label: 'Messages', icon: 'chat' },
    { to: '/instructor/profile', label: 'Profile', icon: 'id' },
  ],
};

// The phone tab bar: the coach first, then the two things people check most, then the menu.
const TABS: Record<Portal, Item[]> = {
  student: [
    { to: '/student', label: 'Coach', icon: 'coach', end: true },
    { to: '/student/lessons', label: 'Lessons', icon: 'calendar' },
    { to: '/student/messages', label: 'Messages', icon: 'chat' },
  ],
  instructor: [
    { to: '/instructor', label: 'Coach', icon: 'coach', end: true },
    { to: '/instructor/students', label: 'Students', icon: 'people' },
    { to: '/instructor/messages', label: 'Messages', icon: 'chat' },
  ],
};

export default function Layout() {
  const { me, has, portalOpen, keyRequired, lockInstructor } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const section = location.pathname.split('/')[1];
  const portal: Portal = section === 'instructor' ? 'instructor' : section === 'student' ? 'student' : lastPortal();
  const [unread, setUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const drawer = useRef<HTMLElement>(null);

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

  // N1: new notifications show within a minute (polled every 30 seconds while the page is open).
  const [notices, setNotices] = useState(0);
  const loadNotices = useCallback(() => {
    api
      .get<{ unread: number }>('me/notifications')
      .then((n) => setNotices(n.unread))
      .catch(() => {});
  }, []);
  useEffect(loadNotices, [loadNotices, location.pathname]);
  usePoll(loadNotices, 30_000);
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, loadNotices);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, loadNotices);
  }, [loadNotices]);
  useEffect(() => {
    window.addEventListener(MESSAGES_CHANGED, loadUnread);
    return () => window.removeEventListener(MESSAGES_CHANGED, loadUnread);
  }, [loadUnread]);

  useEffect(() => setMenuOpen(false), [location.pathname, location.hash]);
  useEffect(() => {
    if (!menuOpen) return;
    drawer.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const signOutAll = async () => {
    if (portalOpen && keyRequired) await lockInstructor().catch(() => {});
    if (config.devUser) window.location.assign('/');
    else await signOut();
  };

  // The instructor menu only once the portal is open; until then the key page sits under the student menu.
  const which: Portal = portal === 'instructor' && portalOpen ? 'instructor' : 'student';
  const badge = (icon: string) => (icon === 'chat' && unread ? <span className="count">{unread}</span> : null);

  return (
    <div className="app">
      <DevRibbon />
      <header className="topbar">
        <button
          type="button"
          className="menu-btn"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="breakout-menu"
          onClick={() => setMenuOpen(true)}
        >
          <Icon name="menu" />
          {unread ? <span className="dot" aria-hidden /> : null}
        </button>
        <Link to="/" className="topbar-brand" aria-label="BluGreen AI home">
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
          {TABS[which].map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              {n.label}
              {badge(n.icon)}
            </NavLink>
          ))}
        </nav>
        <Link to="/notifications" className="bell" aria-label={notices ? `Notifications, ${notices} new` : 'Notifications'}>
          <Icon name="bell" />
          {notices ? <span className="count">{notices > 99 ? '99+' : notices}</span> : null}
        </Link>
        <Link to={which === 'instructor' ? '/instructor/profile' : '/student/profile'} className="topbar-avatar" aria-label="Your profile">
          <Avatar name={me.displayName || me.email || '?'} size={34} userId={me.id} photo={me.photoUpdatedAt} />
        </Link>
      </header>

      {menuOpen ? <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden /> : null}
      <nav id="breakout-menu" ref={drawer} className={`drawer${menuOpen ? ' open' : ''}`} aria-label="Menu" aria-hidden={!menuOpen} inert={!menuOpen}>
        <div className="drawer-head">
          <Avatar name={me.displayName || me.email || '?'} size={40} userId={me.id} photo={me.photoUpdatedAt} />
          <div className="drawer-who">
            <strong>{me.displayName || 'New golfer'}</strong>
            <span className="muted small">{me.email}</span>
          </div>
          <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            ×
          </button>
        </div>
        <ul>
          {MENU[which].map((n) => (
            <li key={n.to}>
              <NavLink to={n.to} end={n.end}>
                <Icon name={n.icon} />
                <span>{n.label}</span>
                {badge(n.icon)}
              </NavLink>
            </li>
          ))}
        </ul>
        <ul className="drawer-more">
          <li>
            <NavLink to="/notifications">
              <Icon name="bell" />
              <span>Notifications</span>
              {notices ? <span className="count">{notices}</span> : null}
            </NavLink>
          </li>
          <li>
            <NavLink to="/settings">
              <Icon name="gear" />
              <span>Settings</span>
            </NavLink>
          </li>
          <li>
            <NavLink to="/help">
              <Icon name="help" />
              <span>Help</span>
            </NavLink>
          </li>
          {has('admin') ? (
            <li>
              <NavLink to="/admin">
                <Icon name="shield" />
                <span>Admin</span>
              </NavLink>
            </li>
          ) : null}
          <li>
            <button type="button" onClick={() => navigate(which === 'instructor' ? '/student' : '/instructor')}>
              <Icon name="switch" />
              <span>{which === 'instructor' ? 'Switch to student' : 'Switch to instructor'}</span>
            </button>
          </li>
          {portalOpen && keyRequired ? (
            <li>
              <button
                type="button"
                onClick={async () => {
                  await lockInstructor().catch(() => {});
                  navigate('/student');
                }}
              >
                <Icon name="lock" />
                <span>Lock instructor portal</span>
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" onClick={() => void signOutAll()}>
              <Icon name="out" />
              <span>Sign out</span>
            </button>
          </li>
        </ul>
      </nav>

      <main className="content">
        <Outlet />
      </main>

      <nav className="tabbar" aria-label="Main">
        {TABS[which].map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <Icon name={n.icon} />
            <span>{n.label}</span>
            {badge(n.icon)}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-controls="breakout-menu">
          <Icon name="menu" />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    menu: 'M4 7h16M4 12h16M4 17h16',
    mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
    coach: 'M8 21V3M8 4l9 3.5L8 11M4 21h12',
    history: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    note: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
    person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    id: 'M4 5h16v14H4zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 16a3 3 0 0 1 6 0M14 9h4M14 13h4',
    chat: 'M4 5h16v11H9l-5 4z',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 4 6',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    switch: 'M7 7h13l-3-3M17 17H4l3 3',
    lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
    out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[name]} />
    </svg>
  );
}
