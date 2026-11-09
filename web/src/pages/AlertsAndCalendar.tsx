import { useEffect, useState } from 'react';
import { Button, Card, ErrorNote, Notice, Secret } from '../components/ui';
import { api } from '../lib/api';
import { useAction, useLoad } from '../lib/hooks';
import { pushState, turnPushOff, turnPushOn, type PushState } from '../lib/push';

/** N2: push alerts on this device. */
export function PushCard() {
  const [state, setState] = useState<PushState>();
  const act = useAction();
  useEffect(() => {
    pushState().then(setState, () => setState('unsupported'));
  }, []);
  return (
    <Card title="Push alerts on this device">
      {state === undefined ? null : state === 'on' ? (
        <>
          <p>On. You'll get the notifications you chose above as alerts on this device.</p>
          <Button variant="secondary" busy={act.busy} onClick={() => void act.run(async () => setState(await turnPushOff()))}>
            Turn off on this device
          </Button>
        </>
      ) : state === 'off' ? (
        <>
          <p>Get alerts for new messages and lesson changes even when BluGreen AI isn't open.</p>
          <Button busy={act.busy} onClick={() => void act.run(async () => setState(await turnPushOn()))}>
            Turn on push alerts
          </Button>
        </>
      ) : state === 'needs-home-screen' ? (
        <Notice>
          On iPhone, alerts work once BluGreen AI is on your Home Screen: tap Share, then <strong>Add to Home Screen</strong>, open BluGreen AI from
          there, and come back to this setting.
        </Notice>
      ) : state === 'blocked' ? (
        <Notice kind="warn">Alerts are blocked for this site. Allow notifications for BluGreen AI in your browser or phone settings, then try again.</Notice>
      ) : state === 'not-configured' ? (
        <p className="muted">Push alerts aren't switched on for this environment yet. In-app notifications still work.</p>
      ) : (
        <p className="muted">This browser doesn't support push alerts. In-app notifications still work.</p>
      )}
      <ErrorNote error={act.error} />
    </Card>
  );
}

/** C2: one-way sync to Apple and Google Calendar through a private link. */
export function CalendarCard() {
  const status = useLoad(() => api.get<{ active: boolean }>('me/calendar-link'), []);
  const [url, setUrl] = useState<string>();
  const act = useAction();
  const make = () =>
    act.run(async () => {
      if (status.data?.active && !window.confirm('Make a new link? The old one stops working, so calendars using it stop updating.')) return;
      setUrl((await api.post<{ url: string }>('me/calendar-link')).url);
      await status.reload();
    });
  const off = () =>
    act.run(async () => {
      if (!window.confirm('Turn off calendar sync? Calendars using the link stop updating.')) return;
      await api.del('me/calendar-link');
      setUrl(undefined);
      await status.reload();
    });
  const webcal = url?.replace(/^https?:/, 'webcal:');
  return (
    <Card title="Lessons in your calendar">
      <p className="muted">
        Your BluGreen lessons appear in Apple or Google Calendar and stay up to date there, including changes and cancellations. Events you add in
        those calendars don't come back to BluGreen.
      </p>
      {url && webcal ? (
        <div className="form">
          <Notice kind="success">
            Your private calendar link (keep it to yourself): <Secret value={url} label="Calendar link" />
          </Notice>
          <div className="row">
            <a className="btn btn-primary" href={webcal}>
              Add to Apple Calendar
            </a>
            <a className="btn btn-secondary" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener noreferrer">
              Add to Google Calendar
            </a>
          </div>
          <p className="muted small">Apple Calendar checks for changes every 15 minutes or so; Google Calendar can take several hours.</p>
        </div>
      ) : (
        <div className="row">
          <Button busy={act.busy} onClick={() => void make()}>
            {status.data?.active ? 'Show a new link' : 'Connect a calendar'}
          </Button>
          {status.data?.active ? (
            <Button variant="ghost" busy={act.busy} onClick={() => void off()}>
              Turn off
            </Button>
          ) : null}
        </div>
      )}
      {status.data?.active && !url ? <p className="muted small">Calendar sync is on. The link is only shown when it's made.</p> : null}
      <ErrorNote error={act.error ?? status.error} />
    </Card>
  );
}
