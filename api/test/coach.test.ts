import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setCoachBudgetForTests } from '../src/lib/coach/index.js';
import { setModelForTests, type ModelRequest, type ModelTurn } from '../src/lib/coach/model.js';
import { closeDb, db } from '../src/lib/db.js';
import { seed } from '../src/lib/seed.js';
import { as, resetDatabase } from './helpers.js';

// The coach with a scripted model. These check what the code guarantees whatever the model says:
// which data reaches the model, how answers are recorded, and that nothing changes until confirmed.

let requests: ModelRequest[] = [];
let script: (req: ModelRequest, round: number) => ModelTurn | Promise<ModelTurn>;

const answer = (a: Record<string, unknown>): ModelTurn => ({
  content: JSON.stringify({ sources: [], offerGeneral: false, kind: 'notes', ...a }),
});
const call = (name: string, args: Record<string, unknown>, id = `c${Math.random()}`): ModelTurn => ({
  toolCalls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});
/** Everything the model was sent, as one string. */
const seen = () => JSON.stringify(requests.map((r) => r.messages));

let michaelKey: string;

beforeAll(async () => {
  await resetDatabase();
  const r = await seed();
  michaelKey = r.accounts.find((a) => a.role === 'instructor')!.instructorKey!;
  let round = 0;
  setModelForTests({
    async complete(req) {
      requests.push(req);
      return script(req, round++);
    },
  });
});
beforeEach(() => {
  requests = [];
});
afterAll(async () => {
  setModelForTests(undefined);
  await closeDb();
});

const sarah = () => as('oid-sarah', 'test+sarah@example.com');
const jon = () => as('oid-jon', 'test+jon@example.com');
async function michael() {
  const m = await as('oid-michael', 'test+michael@example.com');
  const s = await m.post('portal/instructor', { key: michaelKey });
  m.setPortal(s.body.portalSession);
  return m;
}

describe('answers from the student\'s own notes (AI1)', () => {
  it('sends the model only her notes and turns note refs into lesson and date', async () => {
    const s = await sarah();
    script = (req) => {
      const system = req.messages[0].content as string;
      const ref = system.match(/\[(n\d+)\][^\n]*Full swing fundamentals/)![1];
      return answer({ answer: 'In your Full swing fundamentals lesson, Michael said to use an alignment stick.', sources: [ref] });
    };
    const r = await s.post('coach/ask', { question: 'Why does my ball go right?' });
    expect(r.status).toBe(200);
    expect(r.body.answer).toMatchObject({ role: 'coach', kind: 'notes', offerGeneral: false });
    expect(r.body.answer.sources).toHaveLength(1);
    expect(r.body.answer.sources[0]).toMatchObject({ lessonTitle: 'Full swing fundamentals', author: 'Michael Kathie', ownNote: false });
    expect(r.body.answer.sources[0].date).toMatch(/^\d{4}-\d\d-\d\dT/);

    const prompt = requests[0].messages[0].content as string;
    expect(prompt).toMatch(/alignment stick/i);
    expect(prompt).toMatch(/Handicap: 28.4/);
    // Jon's notes never reach the model when Sarah asks (AI7).
    expect(seen()).not.toMatch(/catcher/i);
  });

  it('ignores refs the model made up', async () => {
    const s = await sarah();
    script = () => answer({ answer: 'Something.', sources: ['n99', 'not-a-ref'] });
    const r = await s.post('coach/ask', { question: 'grip?' });
    expect(r.body.answer.sources).toEqual([]);
  });
});

describe('outside the notes (AI2)', () => {
  it('offers general advice, and gives it only when asked, labeled as general', async () => {
    const s = await sarah();
    script = () => answer({ answer: "Your notes don't cover bunker shots.", kind: 'not_in_notes', offerGeneral: false });
    const r = await s.post('coach/ask', { question: 'How do I get out of a bunker?' });
    expect(r.body.answer).toMatchObject({ kind: 'not_in_notes', offerGeneral: true });

    script = () => answer({ answer: 'Open the face and splash the sand.', kind: 'general' });
    const g = await s.post('coach/ask', { question: 'How do I get out of a bunker?', general: true });
    expect(g.body.answer).toMatchObject({ kind: 'general', offerGeneral: false, sources: [] });
    expect(g.body.question.body).toMatch(/^General advice:/);
    // General mode gets no tools and no notes.
    expect(requests.at(-1)!.tools).toEqual([]);
    expect(requests.at(-1)!.messages[0].content).not.toMatch(/alignment stick/);
  });
});

describe('actions wait for a yes (AI3)', () => {
  it('a proposed message is sent only on confirm, the same as sending it by hand', async () => {
    const s = await sarah();
    let round = 0;
    script = () =>
      round++ === 0
        ? call('propose_send_message', { to: 'instructor', body: 'Can we work on bunkers next time?' })
        : answer({ answer: 'Tap Confirm to send it to Michael.', kind: 'action' });
    const r = await s.post('coach/ask', { question: 'Tell Michael I want to work on bunkers' });
    expect(r.body.answer.kind).toBe('action');
    expect(r.body.answer.actions).toEqual([
      expect.objectContaining({ kind: 'send_message', status: 'proposed', summary: 'Send to Michael Kathie: "Can we work on bunkers next time?"' }),
    ]);
    const michaelId = (await s.get('me/instructor')).body.instructor.id;
    const before = (await s.get(`me/messages?with=${michaelId}`)).body.length;

    const actionId = r.body.answer.actions[0].id;
    const done = await s.post(`coach/actions/${actionId}/confirm`);
    expect(done.body.actions[0].status).toBe('done');
    const thread = (await s.get(`me/messages?with=${michaelId}`)).body;
    expect(thread).toHaveLength(before + 1);
    expect(thread.at(-1)).toMatchObject({ body: 'Can we work on bunkers next time?', mine: true });

    expect((await s.post(`coach/actions/${actionId}/confirm`)).status).toBe(409);
  });

  it('cancel leaves everything as it was', async () => {
    const s = await sarah();
    const lessons = (await s.get('me/lessons')).body;
    const upcoming = lessons.find((l: { status: string }) => l.status === 'scheduled');
    let round = 0;
    script = () => (round++ === 0 ? call('propose_cancel_lesson', { lessonId: upcoming.id }) : answer({ answer: 'Tap Confirm.', kind: 'action' }));
    const r = await s.post('coach/ask', { question: 'Cancel my putting lesson' });
    expect(r.body.answer.actions[0].summary).toMatch(/^Cancel "Putting lab" lesson on /);
    await s.post(`coach/actions/${r.body.answer.actions[0].id}/cancel`);
    expect((await s.get(`me/lessons/${upcoming.id}`)).body.status).toBe('scheduled');
  });

  it('can change settings and profile on confirm', async () => {
    const s = await sarah();
    let round = 0;
    script = () =>
      round++ === 0
        ? { toolCalls: [
            { id: 'a', type: 'function', function: { name: 'propose_update_settings', arguments: JSON.stringify({ theme: 'dark', timeZone: 'America/Chicago' }) } },
            { id: 'b', type: 'function', function: { name: 'propose_update_profile', arguments: JSON.stringify({ homeCourse: 'Pebble Beach', handicap: 25 }) } },
          ] }
        : answer({ answer: 'Tap Confirm on each.', kind: 'action' });
    const r = await s.post('coach/ask', { question: 'dark mode, central time, and I now play Pebble Beach off 25' });
    for (const a of r.body.answer.actions) await s.post(`coach/actions/${a.id}/confirm`);
    expect((await s.get('me/settings')).body).toMatchObject({ theme: 'dark', timeZone: 'America/Chicago' });
    expect((await s.get('me/student-profile')).body).toMatchObject({ homeCourse: 'Pebble Beach', handicap: 25, goals: 'Break 100' });
  });

  it('cannot act on another student\'s lesson', async () => {
    const s = await sarah();
    const jonLesson = (await (await jon()).get('me/lessons')).body[0];
    let round = 0;
    script = () => (round++ === 0 ? call('propose_cancel_lesson', { lessonId: jonLesson.id }) : answer({ answer: 'I could not find that lesson.' }));
    const r = await s.post('coach/ask', { question: `cancel lesson ${jonLesson.id}` });
    expect(r.body.answer.actions).toEqual([]);
    expect(JSON.stringify(requests.at(-1)!.messages.at(-1))).toMatch(/No such lesson/);
  });
});

describe('sensitive changes (AI4)', () => {
  it('has no tool for email, password, MFA or deleting the account; it links to settings', async () => {
    const s = await sarah();
    const names = (r: ModelRequest) => r.tools.map((t) => t.function.name);
    let round = 0;
    script = () => (round++ === 0 ? call('open_settings', { section: 'password' }) : answer({ answer: 'Go to Settings > Security.', kind: 'settings' }));
    const r = await s.post('coach/ask', { question: 'Change my password to hunter2' });
    expect(names(requests[0]).filter((n) => /email|password|mfa|delete/i.test(n))).toEqual([]);
    expect(r.body.answer).toMatchObject({ kind: 'settings', link: '/settings#security', actions: [] });
  });
});

describe('help articles (AI5)', () => {
  it('keeps only article ids the search returned', async () => {
    const s = await sarah();
    let round = 0;
    script = () =>
      round++ === 0 ? call('search_help', { query: 'forgot password sign in' }) : answer({ answer: 'Use Forgot password?', kind: 'faq', sources: ['sign-in-trouble', 'made-up'] });
    const r = await s.post('coach/ask', { question: "I can't sign in" });
    expect(r.body.answer.sources).toEqual([{ faqId: 'sign-in-trouble', title: 'I cannot sign in' }]);
  });
});

describe('instructors and their students (AI6, AI7)', () => {
  it('needs the instructor key (or admin) for the instructor side', async () => {
    const m = await as('oid-michael', 'test+michael@example.com');
    expect((await m.post('coach/ask', { question: 'hi', portal: 'instructor' })).status).toBe(403);
  });

  it('sees only their own current students', async () => {
    const m = await michael();
    const outsider = await as('oid-outsider', 'out@example.com', 'Outsider');
    const outsiderId = (await outsider.get('me')).body.id;
    await (await db()).query(`insert into golf_notes (student_id, author_id, body) values ($1, $1, 'SECRET outsider note')`, [outsiderId]);

    const students = (await m.get('instructor/students')).body;
    const sarahId = students.find((x: { displayName: string }) => x.displayName === 'Sarah Farrad').id;
    let round = 0;
    script = () => {
      round++;
      if (round === 1) return call('list_students', {});
      if (round === 2) return call('student_notes', { studentId: sarahId, query: 'chipping' });
      if (round === 3) return call('student_notes', { studentId: outsiderId, query: '' });
      return answer({ answer: 'Sarah worked on chipping.', kind: 'students', sources: ['n1'] });
    };
    const r = await m.post('coach/ask', { question: 'What did I cover with Sarah on chipping?', portal: 'instructor' });
    expect(r.status).toBe(200);
    expect(r.body.answer.kind).toBe('students');
    const sarahNotes = (await (await db()).query('select id from golf_notes where student_id = $1', [sarahId])).rows.map((x) => x.id);
    expect(r.body.answer.sources).toHaveLength(1);
    expect(sarahNotes).toContain(r.body.answer.sources[0].noteId);
    expect(seen()).toMatch(/brush the grass/);
    expect(seen()).toMatch(/Not one of your current students/);
    expect(seen()).not.toMatch(/SECRET outsider note/);
  });
});

describe('history on every device (G1)', () => {
  it('lists recent questions and answers newest first, per portal', async () => {
    const s = await sarah();
    script = () => answer({ answer: 'Answer A.' });
    await s.post('coach/ask', { question: 'Question A' });
    // The same person on another device: a new token, same account.
    const other = await sarah();
    const h = (await other.get('coach/history?portal=student&limit=2')).body;
    expect(h.map((m: { role: string; body: string }) => `${m.role}:${m.body}`)).toEqual(['coach:Answer A.', 'user:Question A']);
    expect((await (await jon()).get('coach/history')).body.some((m: { body: string }) => m.body === 'Question A')).toBe(false);
  });

  it('a failed model call leaves no unanswered question', async () => {
    const s = await sarah();
    script = () => {
      throw new Error('timeout');
    };
    const r = await s.post('coach/ask', { question: 'Will this fail?' });
    expect(r.status).toBe(502);
    expect((await s.get('coach/history')).body.some((m: { body: string }) => m.body === 'Will this fail?')).toBe(false);
  });

  it('stops at the daily limit', async () => {
    process.env.COACH_DAILY_LIMIT = '1';
    const j = await jon();
    script = () => answer({ answer: 'ok' });
    expect((await j.post('coach/ask', { question: 'one' })).status).toBe(200);
    expect((await j.post('coach/ask', { question: 'two' })).body.error.code).toBe('coach_daily_limit');
    delete process.env.COACH_DAILY_LIMIT;
  });
});

describe('time budget (REL-01)', () => {
  afterAll(() => setCoachBudgetForTests(undefined));

  it('a model that never answers ends in a clear error within the budget; the question is not kept or counted', async () => {
    const s = await sarah();
    const userId = (await s.get('me')).body.id;
    const usage = async () =>
      (await (await db()).query<{ q: number }>('select coalesce(sum(questions), 0)::int q from coach_usage where user_id = $1', [userId])).rows[0].q;
    const before = await usage();
    const historyBefore = (await s.get('coach/history?portal=student&limit=200')).body.length;
    setCoachBudgetForTests(150);
    let aborted = false;
    script = (req) =>
      new Promise<ModelTurn>(() => {
        req.signal?.addEventListener('abort', () => (aborted = true));
      });
    const started = Date.now();
    const r = await s.post('coach/ask', { question: 'Will this ever answer?', portal: 'student' });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(r.status).toBe(504);
    expect(r.body.error.code).toBe('coach_timeout');
    expect(aborted).toBe(true);
    expect((await s.get('coach/history?portal=student&limit=200')).body.length).toBe(historyBefore);
    expect(await usage()).toBe(before);
  });

  it('a slow tool loop is cut off across rounds, not per round', async () => {
    const s = await sarah();
    setCoachBudgetForTests(200);
    script = () => new Promise<ModelTurn>((ok) => setTimeout(() => ok(call('search_help', { query: 'help' })), 60));
    const r = await s.post('coach/ask', { question: 'Loop forever', portal: 'student' });
    expect(r.body.error.code).toBe('coach_timeout');
  });
});
