import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, ErrorNote, Field, Loading, Notice, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime, fromLocalInput } from '../../lib/format';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Availability, InstructorProfile } from '../../lib/types';
import AccountCard from '../shared/AccountCard';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function InstructorProfilePage() {
  const { lockInstructor, keyRequired } = useSession();
  const navigate = useNavigate();
  const profile = useLoad(() => api.get<InstructorProfile | null>('instructor/profile'), []);
  const focusAreas = useLoad(() => api.get<string[]>('instructors-focus'), []);
  const [f, setF] = useState({ bio: '', location: '', city: '', region: '', specialties: [] as string[], certifications: '', listed: false });
  const [saved, setSaved] = useState(false);
  const act = useAction();

  useEffect(() => {
    const p = profile.data;
    if (p)
      setF({
        bio: p.bio ?? '',
        location: p.location ?? '',
        city: p.city ?? '',
        region: p.region ?? '',
        specialties: p.specialties ?? [],
        certifications: p.certifications ?? '',
        listed: p.listed,
      });
  }, [profile.data]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void act.run(async () => {
      const p = await api.put<InstructorProfile>('instructor/profile', {
        bio: f.bio.trim() || null,
        location: f.location.trim() || null,
        city: f.city.trim() || null,
        region: f.region.trim() || null,
        specialties: f.specialties,
        certifications: f.certifications.trim() || null,
        listed: f.listed,
      });
      profile.setData(() => p);
      setSaved(true);
    });
  };

  const toggleFocus = (s: string) =>
    setF({ ...f, specialties: f.specialties.includes(s) ? f.specialties.filter((x) => x !== s) : [...f.specialties, s] });

  return (
    <div className="page narrow-page">
      <PageHeader title="Instructor profile" subtitle="Students see this when they look you up." />
      <Card title="Teaching">
        {profile.loading && !profile.data ? <Loading /> : null}
        <ErrorNote error={profile.error} />
        <form className="form" onSubmit={save}>
          <label className="toggle">
            <span>
              <strong>List me in the instructor catalogue</strong>
              <span className="muted small block">Students can find you and ask to join. Off: only people you invite can.</span>
            </span>
            <input type="checkbox" role="switch" checked={f.listed} onChange={(e) => setF({ ...f, listed: e.target.checked })} />
          </label>
          <Field label="Course or range where you teach">
            {(id) => <input id={id} maxLength={200} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />}
          </Field>
          <div className="grid2">
            <Field label="City">{(id) => <input id={id} maxLength={100} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />}</Field>
            <Field label="State">{(id) => <input id={id} maxLength={100} value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} />}</Field>
          </div>
          <fieldset className="chips">
            <legend>What you help with</legend>
            {(focusAreas.data ?? []).map((s) => (
              <button key={s} type="button" className={`chip-btn${f.specialties.includes(s) ? ' on' : ''}`} aria-pressed={f.specialties.includes(s)} onClick={() => toggleFocus(s)}>
                {s}
              </button>
            ))}
          </fieldset>
          <Field label="Certifications">
            {(id) => <input id={id} maxLength={1000} value={f.certifications} onChange={(e) => setF({ ...f, certifications: e.target.value })} />}
          </Field>
          <Field label="About you">
            {(id) => <textarea id={id} rows={5} maxLength={4000} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} />}
          </Field>
          <Button type="submit" busy={act.busy}>
            Save
          </Button>
          <ErrorNote error={act.error} />
          {saved ? <Notice kind="success">Saved.</Notice> : null}
        </form>
      </Card>
      <HoursCard />
      <AccountCard />
      {keyRequired ? (
        <Card title="Instructor portal">
          <p className="muted">Locking ends your instructor session on every device. You'll need your key to come back.</p>
          <Button
            variant="secondary"
            onClick={async () => {
              await lockInstructor().catch(() => {});
              navigate('/student');
            }}
          >
            Lock instructor portal
          </Button>
        </Card>
      ) : null}
    </div>
  );
}

/** ST4: weekly teaching hours and time off. Students pick lesson times from these. */
function HoursCard() {
  const data = useLoad(() => api.get<Availability>('instructor/availability'), []);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [tz, setTz] = useState(deviceZone);
  const [rows, setRows] = useState(DAYS.map(() => ({ on: false, start: '09:00', end: '17:00' })));
  const [off, setOff] = useState({ start: '', end: '', note: '' });
  const [saved, setSaved] = useState(false);
  const act = useAction();

  useEffect(() => {
    const a = data.data;
    if (!a) return;
    setTz(a.timeZone ?? deviceZone);
    setRows(
      DAYS.map((_, d) => {
        const w = a.weekly.find((x) => x.weekday === d);
        return w ? { on: true, start: w.start, end: w.end === '24:00' ? '23:59' : w.end } : { on: false, start: '09:00', end: '17:00' };
      }),
    );
  }, [data.data, deviceZone]);

  const save = () =>
    act.run(async () => {
      setSaved(false);
      const a = await api.put<Availability>('instructor/availability', {
        timeZone: tz,
        weekly: rows.flatMap((r, weekday) => (r.on ? [{ weekday, start: r.start, end: r.end }] : [])),
      });
      data.setData(() => a);
      setSaved(true);
    });
  const addOff = (e: FormEvent) => {
    e.preventDefault();
    void act.run(async () => {
      const a = await api.post<Availability>('instructor/time-off', {
        startsAt: fromLocalInput(off.start),
        endsAt: fromLocalInput(off.end),
        note: off.note.trim() || undefined,
      });
      data.setData(() => a);
      setOff({ start: '', end: '', note: '' });
    });
  };

  return (
    <Card title="When you teach">
      <p className="muted">Students pick lesson times from these hours. They only see open times, never your other lessons or time off.</p>
      {data.loading && !data.data ? <Loading /> : null}
      <ul className="list compact hours">
        {DAYS.map((name, d) => (
          <li key={name} className="row">
            <label className="check hours-day">
              <input type="checkbox" checked={rows[d].on} onChange={(e) => setRows(rows.map((r, i) => (i === d ? { ...r, on: e.target.checked } : r)))} />
              {name}
            </label>
            {rows[d].on ? (
              <>
                <input type="time" aria-label={`${name} from`} value={rows[d].start} onChange={(e) => setRows(rows.map((r, i) => (i === d ? { ...r, start: e.target.value } : r)))} />
                <span className="muted">to</span>
                <input type="time" aria-label={`${name} until`} value={rows[d].end} onChange={(e) => setRows(rows.map((r, i) => (i === d ? { ...r, end: e.target.value } : r)))} />
              </>
            ) : (
              <span className="muted small">Not teaching</span>
            )}
          </li>
        ))}
      </ul>
      <Field label="Time zone of these hours">{(id) => <input id={id} value={tz} onChange={(e) => setTz(e.target.value)} />}</Field>
      <div className="row">
        <Button busy={act.busy} onClick={() => void save()}>
          Save hours
        </Button>
        {saved ? <span className="muted small">Saved.</span> : null}
      </div>

      <h3>Time off</h3>
      {data.data?.timeOff.length ? (
        <ul className="list compact">
          {data.data.timeOff.map((t) => (
            <li key={t.id} className="row spread">
              <span>
                {fmtDateTime(t.startsAt)} – {fmtDateTime(t.endsAt)}
                {t.note ? <span className="muted"> · {t.note}</span> : null}
              </span>
              <Button
                variant="ghost"
                onClick={() =>
                  void act.run(async () => {
                    const a = await api.del<Availability>(`instructor/time-off/${t.id}`);
                    data.setData(() => a);
                  })
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">None planned.</p>
      )}
      <form className="form" onSubmit={addOff}>
        <div className="grid2">
          <Field label="Off from">{(id) => <input id={id} type="datetime-local" required value={off.start} onChange={(e) => setOff({ ...off, start: e.target.value })} />}</Field>
          <Field label="Until">{(id) => <input id={id} type="datetime-local" required value={off.end} onChange={(e) => setOff({ ...off, end: e.target.value })} />}</Field>
        </div>
        <Field label="Note (only you see it)">{(id) => <input id={id} maxLength={200} value={off.note} onChange={(e) => setOff({ ...off, note: e.target.value })} />}</Field>
        <Button type="submit" variant="secondary" busy={act.busy}>
          Add time off
        </Button>
      </form>
      <ErrorNote error={act.error ?? data.error} />
    </Card>
  );
}
