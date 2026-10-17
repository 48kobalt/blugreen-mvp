import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, ErrorNote, Field, Loading, Notice, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { useAction, useLoad } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { InstructorProfile } from '../../lib/types';
import AccountCard from '../shared/AccountCard';

export default function InstructorProfilePage() {
  const { lockInstructor } = useSession();
  const navigate = useNavigate();
  const profile = useLoad(() => api.get<InstructorProfile | null>('instructor/profile'), []);
  const [f, setF] = useState({ bio: '', location: '', specialties: '', certifications: '' });
  const [saved, setSaved] = useState(false);
  const act = useAction();

  useEffect(() => {
    const p = profile.data;
    if (p)
      setF({
        bio: p.bio ?? '',
        location: p.location ?? '',
        specialties: (p.specialties ?? []).join(', '),
        certifications: p.certifications ?? '',
      });
  }, [profile.data]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void act.run(async () => {
      const p = await api.put<InstructorProfile>('instructor/profile', {
        bio: f.bio.trim() || null,
        location: f.location.trim() || null,
        specialties: f.specialties
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        certifications: f.certifications.trim() || null,
      });
      profile.setData(() => p);
      setSaved(true);
    });
  };

  return (
    <div className="page narrow-page">
      <PageHeader title="Instructor profile" subtitle="Students see this when they look you up." />
      <Card title="Teaching">
        {profile.loading && !profile.data ? <Loading /> : null}
        <ErrorNote error={profile.error} />
        <form className="form" onSubmit={save}>
          <Field label="Where you teach">
            {(id) => <input id={id} maxLength={200} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />}
          </Field>
          <Field label="Specialties" hint="Separate with commas, for example: full swing, short game, beginners.">
            {(id) => <input id={id} value={f.specialties} onChange={(e) => setF({ ...f, specialties: e.target.value })} />}
          </Field>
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
      <AccountCard />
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
    </div>
  );
}
