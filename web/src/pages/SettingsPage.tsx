import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, Card, ErrorNote, Field, Notice, PageHeader } from '../components/ui';
import { signIn } from '../lib/auth';
import { config } from '../lib/config';
import { fmtDateTime, zoneLabel } from '../lib/format';
import { useAction } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Settings } from '../lib/types';

const COMMON_ZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
  'Europe/London',
  'Europe/Madrid',
  'Asia/Tokyo',
  'Australia/Sydney',
];

/**
 * Settings (S1): two taps from any screen (menu, then Settings). Everything here is saved with the
 * account, so it is the same on every device.
 */
export default function SettingsPage() {
  const { me, settings, saveSettings } = useSession();
  const { hash } = useLocation();
  const act = useAction();
  const [saved, setSaved] = useState<string>();

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);

  const save = (patch: Partial<Settings>, what: string) =>
    act.run(async () => {
      await saveSettings(patch);
      setSaved(what);
      window.setTimeout(() => setSaved(undefined), 2500);
    });

  const zones = useMemo(() => {
    const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? COMMON_ZONES;
    return [...COMMON_ZONES, ...all.filter((z) => !COMMON_ZONES.includes(z))];
  }, []);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="page narrow-page settings">
      <PageHeader title="Settings" subtitle="Saved with your account, on every device." />
      {saved ? <Notice kind="success">Saved: {saved}.</Notice> : null}
      <ErrorNote error={act.error} />

      <Card title="Appearance">
        <fieldset className="choices horizontal">
          <legend className="visually-hidden">Theme</legend>
          {(['system', 'light', 'dark'] as const).map((t) => (
            <label key={t} className={`choice${settings.theme === t ? ' on' : ''}`}>
              <input type="radio" name="theme" checked={settings.theme === t} onChange={() => void save({ theme: t }, 'theme')} />
              {t === 'system' ? 'Match my device' : t === 'light' ? 'Light' : 'Dark'}
            </label>
          ))}
        </fieldset>
      </Card>

      <Card title="Time zone">
        <Field
          label="Show lesson times in"
          hint={`Now showing ${zoneLabel()} times, for example ${fmtDateTime(new Date().toISOString())}. Choose another zone to see lessons as someone there would.`}
        >
          {(id) => (
            <select id={id} value={settings.timeZone ?? ''} onChange={(e) => void save({ timeZone: e.target.value || null }, 'time zone')}>
              <option value="">This device's time zone ({deviceZone.replace(/_/g, ' ')})</option>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Card>

      <Card title="Notifications">
        <div id="notifications" className="toggles">
          <Toggle label="New messages" checked={settings.notifyMessages} onChange={(v) => void save({ notifyMessages: v }, 'message notifications')} />
          <Toggle label="Lesson requests and changes" checked={settings.notifyLessons} onChange={(v) => void save({ notifyLessons: v }, 'lesson notifications')} />
          <Toggle label="News from BluGreen" checked={settings.notifyPlatform} onChange={(v) => void save({ notifyPlatform: v }, 'BluGreen news')} />
        </div>
      </Card>

      <Card title="Security">
        <div id="security">
          <dl className="facts">
            <dt>Signed in as</dt>
            <dd>{me.email ?? '—'}</dd>
          </dl>
          <p className="muted small">
            Your password and sign-in codes are handled by the secure BluGreen sign-in page. For your safety the coach can't change
            them.
          </p>
          {config.devUser ? null : (
            <Button variant="secondary" onClick={() => void signIn({ reauth: true, loginHint: me.email ?? undefined })}>
              Change password
            </Button>
          )}
          <p className="muted small">On the sign-in page, choose "Forgot password?" and follow the code sent to your email to set a new one.</p>
        </div>
      </Card>

      <Card title="Help and contact">
        <div className="row">
          <Link className="btn btn-secondary" to="/help">
            Help
          </Link>
          <Link className="btn btn-ghost" to="/student/messages?with=site-admin">
            Contact us
          </Link>
        </div>
      </Card>

      <Card title="About">
        <p className="muted small">
          BluGreen AI: real-time, personalized golf advice from your own lessons.
          {config.envLabel ? ` Environment: ${config.envLabel}.` : ''}
        </p>
      </Card>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
