import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setModelForTests } from '../src/lib/coach/model.js';
import { closeDb } from '../src/lib/db.js';
import { invoke } from '../src/lib/http.js';
import { memoryRecordingStore, setEnqueueForTests, setRecordingStoreForTests } from '../src/lib/recording-store.js';
import { processRecording } from '../src/lib/recordings.js';
import { setTranscriberForTests } from '../src/lib/speech.js';
import { as, resetDatabase, token } from './helpers.js';

type Client = Awaited<ReturnType<typeof as>>;
const store = memoryRecordingStore();
const queued: string[] = [];
let transcriptText = 'Speaker 1: Your weight is drifting back on chips. Keep sixty percent on the lead foot.\nSpeaker 2: Like this?\nSpeaker 1: Yes. Ten brush-the-grass swings, then ten balls.';
let speechFails = false;
let summarySeen = '';

let coach: { client: Client; id: string };
let sam: Client;
let samId: string;
let other: Client;

async function put(recordingId: string, index: number, data: Buffer) {
  const bearer = await token('oid-coach', { email: 'coach@example.com' });
  return invoke('PUT', `instructor/recordings/${recordingId}/blocks/${index}`, {
    headers: { authorization: `Bearer ${bearer}`, 'x-portal-session': portal },
    raw: { data, contentType: 'application/octet-stream' },
  });
}
let portal = '';

beforeAll(async () => {
  await resetDatabase();
  setRecordingStoreForTests(store);
  setEnqueueForTests(async (id) => void queued.push(id));
  setTranscriberForTests(async () => {
    if (speechFails) throw new Error('Speech is down');
    return { text: transcriptText, durationMs: 1_800_000 };
  });
  setModelForTests({
    async complete(req) {
      summarySeen = String(req.messages[1].content);
      return { content: JSON.stringify({ summary: '**Focus:** chipping.\n\n**Fixes and feels:** keep 60% on your lead foot.\n\n**Practice:** 10 brush-the-grass swings, then 10 balls.' }) };
    },
  });
  const admin = await as('oid-admin');
  await admin.get('me');
  const c = await as('oid-coach', 'coach@example.com', 'Casey Coach');
  const cid = (await c.get('me')).body.id;
  const key = (await admin.post(`manage/users/${cid}/instructor-key`)).body.instructorKey;
  portal = (await c.post('portal/instructor', { key })).body.portalSession;
  c.setPortal(portal);
  coach = { client: c, id: cid };
  sam = await as('oid-sam', 'sam@example.com', 'Sam Student');
  samId = (await sam.get('me')).body.id;
  await sam.put('me/instructor', { instructorId: cid });
  await c.patch(`instructor/students/${samId}`, { status: 'active' });
  other = await as('oid-other', 'other@example.com', 'Other Student');
  await other.get('me');
});
afterAll(async () => {
  setRecordingStoreForTests(undefined);
  setEnqueueForTests(undefined);
  setTranscriberForTests(undefined);
  setModelForTests(undefined);
  await closeDb();
});

describe('recorded lessons (L1-L10)', () => {
  let recId: string;
  const piece = (n: number, fill: number) => Buffer.alloc(n, fill);

  it('L1: a catalogue lesson has a name, type and description', async () => {
    const t = await coach.client.post('instructor/lesson-types', { title: 'Short game', category: 'chipping', description: 'Chips and pitches', durationMinutes: 45 });
    expect(t.body).toMatchObject({ title: 'Short game', category: 'chipping', description: 'Chips and pitches' });
  });

  it('checks the student, the file type, size and length', async () => {
    const base = { studentId: samId, title: 'Chipping', source: 'recorded', contentType: 'audio/webm', sizeBytes: 10 };
    expect((await coach.client.post('instructor/recordings', { ...base, studentId: (await other.get('me')).body.id })).status).toBe(404);
    expect((await coach.client.post('instructor/recordings', { ...base, contentType: 'video/mp4' })).status).toBe(415);
    expect((await coach.client.post('instructor/recordings', { ...base, sizeBytes: 400 * 1024 * 1024 })).status).toBe(413);
    expect((await coach.client.post('instructor/recordings', { ...base, durationSeconds: 3 * 3600 })).body.error.code).toBe('too_long');
  });

  it('L6: an interrupted upload resumes, then processing starts (L10 metadata)', async () => {
    const r = await coach.client.post('instructor/recordings', {
      studentId: samId,
      title: 'Chipping tune-up',
      source: 'recorded',
      contentType: 'audio/webm;codecs=opus',
      sizeBytes: 9,
      durationSeconds: 1800,
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ uploadStatus: 'uploading', processingStatus: 'waiting', blockBytes: 4 * 1024 * 1024, student: { displayName: 'Sam Student' } });
    recId = r.body.id;
    await put(recId, 0, piece(4, 1));
    await put(recId, 2, piece(2, 3));
    // The connection drops; the app asks what arrived and sends the rest.
    expect((await coach.client.get(`instructor/recordings/${recId}/blocks`)).body.blocksReceived).toEqual([0, 2]);
    expect((await coach.client.post(`instructor/recordings/${recId}/complete`, { blockCount: 3 })).body.error.code).toBe('missing_pieces');
    await put(recId, 1, piece(3, 2));
    await put(recId, 1, piece(3, 2)); // sent twice: harmless
    const done = await coach.client.post(`instructor/recordings/${recId}/complete`, { blockCount: 3 });
    expect(done.body).toMatchObject({ uploadStatus: 'uploaded', processingStatus: 'waiting', blockCount: 3, durationSeconds: 1800 });
    expect(queued).toEqual([recId]);
    expect([...store.files.values()][0].data).toEqual(Buffer.concat([piece(4, 1), piece(3, 2), piece(2, 3)]));
    expect((await put(recId, 3, piece(1, 1))).status).toBe(409);
  });

  it('L3, L5: processing transcribes and drafts a summary; the student sees nothing yet', async () => {
    await processRecording(recId);
    const r = (await coach.client.get(`instructor/recordings/${recId}`)).body;
    expect(r.processingStatus).toBe('review');
    expect(r.transcript).toContain('lead foot');
    expect(r.summary).toContain('brush-the-grass');
    expect(summarySeen).toContain('Speaker 1: Your weight');
    expect((await sam.get('me/notes')).body).toEqual([]);
    // Running it again does nothing.
    await processRecording(recId);
    expect((await coach.client.get(`instructor/recordings/${recId}`)).body.summary).toBe(r.summary);
  });

  it('L5: the instructor corrects and publishes; the student gets the note and a notification', async () => {
    await coach.client.patch(`instructor/recordings/${recId}`, { summary: '**Focus:** chipping. Keep 60% on your lead foot.' });
    const p = await coach.client.post(`instructor/recordings/${recId}/publish`);
    expect(p.body).toMatchObject({ processingStatus: 'published' });
    const notes = (await sam.get('me/notes')).body;
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ body: '**Focus:** chipping. Keep 60% on your lead foot.', source: 'speech', author: { displayName: 'Casey Coach' } });
    const lessons = (await sam.get('me/lessons')).body;
    expect(lessons[0]).toMatchObject({ status: 'completed', lessonType: { title: 'Chipping tune-up' } });
    expect((await sam.get('me/notifications')).body.items[0]).toMatchObject({ kind: 'summary', title: 'New lesson summary from Casey Coach' });
    // A later correction reaches the student's note.
    await coach.client.patch(`instructor/recordings/${recId}`, { summary: 'Corrected.' });
    expect((await sam.get('me/notes')).body[0].body).toBe('Corrected.');
  });

  it('X5: the audio plays for its instructor and student only', async () => {
    const own = await coach.client.get(`recordings/${recId}/audio`);
    expect(own.status).toBe(200);
    expect(own.headers?.['Content-Type']).toBe('audio/webm;codecs=opus');
    expect((await sam.get(`recordings/${recId}/audio`)).status).toBe(200);
    expect((await other.get(`recordings/${recId}/audio`)).status).toBe(404);
    expect((await invoke('GET', `recordings/${recId}/audio`)).status).toBe(401);
  });

  it('L7, L8: newest first, by student, and searchable by name, lesson, date or a transcript word', async () => {
    const list = (q: string) => coach.client.get(`instructor/recordings?q=${encodeURIComponent(q)}`).then((r) => r.body.map((x: { id: string }) => x.id));
    expect(await list('')).toEqual([recId]);
    expect(await list('sam')).toEqual([recId]);
    expect(await list('tune-up')).toEqual([recId]);
    expect(await list('weight')).toEqual([recId]);
    expect(await list(new Date().toISOString().slice(0, 10))).toEqual([recId]);
    expect(await list('bunker')).toEqual([]);
    expect((await coach.client.get(`instructor/recordings?studentId=${samId}`)).body).toHaveLength(1);
  });

  it('a failed transcription can be retried', async () => {
    const r = (await coach.client.post('instructor/recordings', { studentId: samId, title: 'Putting', source: 'uploaded', contentType: 'audio/x-m4a', sizeBytes: 2 })).body;
    await put(r.id, 0, piece(2, 9));
    await coach.client.post(`instructor/recordings/${r.id}/complete`, { blockCount: 1 });
    speechFails = true;
    await processRecording(r.id);
    expect((await coach.client.get(`instructor/recordings/${r.id}`)).body).toMatchObject({ processingStatus: 'failed', processingError: 'Speech is down' });
    speechFails = false;
    await coach.client.post(`instructor/recordings/${r.id}/retry`);
    await processRecording(r.id);
    expect((await coach.client.get(`instructor/recordings/${r.id}`)).body.processingStatus).toBe('review');
    await coach.client.del(`instructor/recordings/${r.id}`);
  });

  it('L9: removing deletes the audio, the transcript and the student\'s note at once', async () => {
    expect((await coach.client.del(`instructor/recordings/${recId}`)).body).toEqual({ removed: true });
    expect(store.files.size).toBe(0);
    expect((await sam.get('me/notes')).body).toEqual([]);
    expect((await coach.client.get('instructor/recordings')).body).toEqual([]);
    expect((await sam.get(`recordings/${recId}/audio`)).status).toBe(404);
  });

  it('another instructor cannot touch it', async () => {
    const r = (await coach.client.post('instructor/recordings', { studentId: samId, title: 'Mine', source: 'recorded', contentType: 'audio/webm', sizeBytes: 1 })).body;
    const admin = await as('oid-admin');
    const intruder = await as('oid-intruder', 'i@example.com', 'Intruder');
    const iid = (await intruder.get('me')).body.id;
    const key = (await admin.post(`manage/users/${iid}/instructor-key`)).body.instructorKey;
    intruder.setPortal((await intruder.post('portal/instructor', { key })).body.portalSession);
    expect((await intruder.get(`instructor/recordings/${r.id}`)).status).toBe(404);
    expect((await intruder.del(`instructor/recordings/${r.id}`)).status).toBe(404);
  });
});
