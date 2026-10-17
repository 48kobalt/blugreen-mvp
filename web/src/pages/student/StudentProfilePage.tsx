import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, ErrorNote, Field, Loading, Notice, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { useAction, useLoad } from '../../lib/hooks';
import type { StudentProfile } from '../../lib/types';
import AccountCard from '../shared/AccountCard';
import InstructorApplication from '../shared/InstructorApplication';

const blank = { handicap: '', dominantHand: '', homeCourse: '', goals: '', bio: '' };

export default function StudentProfilePage() {
  const profile = useLoad(() => api.get<StudentProfile | null>('me/student-profile'), []);
  const [form, setForm] = useState(blank);
  const [saved, setSaved] = useState(false);
  const act = useAction();

  useEffect(() => {
    const p = profile.data;
    if (p)
      setForm({
        handicap: p.handicap == null ? '' : String(p.handicap),
        dominantHand: p.dominantHand ?? '',
        homeCourse: p.homeCourse ?? '',
        goals: p.goals ?? '',
        bio: p.bio ?? '',
      });
  }, [profile.data]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void act.run(async () => {
      const p = await api.put<StudentProfile>('me/student-profile', {
        handicap: form.handicap === '' ? null : Number(form.handicap),
        dominantHand: form.dominantHand || null,
        homeCourse: form.homeCourse.trim() || null,
        goals: form.goals.trim() || null,
        bio: form.bio.trim() || null,
      });
      profile.setData(() => p);
      setSaved(true);
    });
  };

  return (
    <div className="page narrow-page">
      <PageHeader title="Profile" />
      <AccountCard />
      <Card title="Your golf">
        {profile.loading && !profile.data ? <Loading /> : null}
        <ErrorNote error={profile.error} />
        <form onSubmit={save} className="form">
          <div className="grid2">
            <Field label="Handicap">
              {(id) => (
                <input
                  id={id}
                  type="number"
                  step="0.1"
                  min={-10}
                  max={54}
                  value={form.handicap}
                  onChange={(e) => setForm({ ...form, handicap: e.target.value })}
                />
              )}
            </Field>
            <Field label="Plays">
              {(id) => (
                <select id={id} value={form.dominantHand} onChange={(e) => setForm({ ...form, dominantHand: e.target.value })}>
                  <option value="">Not set</option>
                  <option value="right">Right-handed</option>
                  <option value="left">Left-handed</option>
                </select>
              )}
            </Field>
          </div>
          <Field label="Home course">
            {(id) => <input id={id} maxLength={200} value={form.homeCourse} onChange={(e) => setForm({ ...form, homeCourse: e.target.value })} />}
          </Field>
          <Field label="Goals">
            {(id) => <textarea id={id} rows={2} maxLength={2000} value={form.goals} onChange={(e) => setForm({ ...form, goals: e.target.value })} />}
          </Field>
          <Field label="About you">
            {(id) => <textarea id={id} rows={4} maxLength={4000} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />}
          </Field>
          <Button type="submit" busy={act.busy}>
            Save
          </Button>
          <ErrorNote error={act.error} />
          {saved ? <Notice kind="success">Saved.</Notice> : null}
        </form>
      </Card>
      <InstructorApplication />
    </div>
  );
}
