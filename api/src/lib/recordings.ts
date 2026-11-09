import { model } from './coach/model.js';
import { db, tx } from './db.js';
import { conflict, HttpError, notFound } from './errors.js';
import { notify } from './notifications.js';
import { enqueue, recordingStore } from './recording-store.js';
import { transcribe } from './speech.js';
import type { CurrentUser } from './users.js';

// Recorded lessons (L1-L10). An instructor records in the app or uploads a voice memo; the audio
// is uploaded in pieces (resumable), transcribed by Azure Speech, and summarized for the student.
// The instructor reviews and corrects the summary; publishing it makes it a lesson note the
// student and the coach can read. Removing a recording removes all of it.

export const MAX_BYTES = 300 * 1024 * 1024;
export const MAX_SECONDS = 60 * 60 + 120; // 60 minutes, with a little slack
export const BLOCK_BYTES = 4 * 1024 * 1024;
const AUDIO_TYPES = /^audio\/(webm|ogg|mp4|m4a|x-m4a|mpeg|mp3|wav|x-wav|aac|flac|amr)(;.*)?$/i;

export const RECORDING = `
  select r.id, r.title, r.source, r.recorded_at as "recordedAt", r.content_type as "contentType",
         r.size_bytes::float as "sizeBytes", r.duration_seconds as "durationSeconds",
         r.upload_status as "uploadStatus", r.processing_status as "processingStatus", r.processing_error as "processingError",
         r.block_count as "blockCount", r.uploaded_at as "uploadedAt", r.processed_at as "processedAt",
         r.published_at as "publishedAt", r.created_at as "createdAt", r.lesson_id as "lessonId",
         json_build_object('id', s.id, 'displayName', s.display_name, 'photoUpdatedAt', s.photo_updated_at) as student,
         case when t.id is null then null else json_build_object('id', t.id, 'title', t.title, 'category', t.category) end as "lessonType"
    from recordings r
    join users s on s.id = r.student_id
    left join lesson_types t on t.id = r.lesson_type_id`;

/** With the transcript and summary, for the recording's own screen. */
const RECORDING_FULL = RECORDING.replace('select r.id,', 'select r.transcript, r.summary, r.id,');

async function mine(instructorId: string, id: string) {
  const r = (
    await (await db()).query<{ blob_path: string; upload_status: string; processing_status: string; student_id: string; content_type: string; note_id: string | null }>(
      'select blob_path, upload_status, processing_status, student_id, content_type, note_id from recordings where id = $1 and instructor_id = $2',
      [id, instructorId],
    )
  ).rows[0];
  if (!r) throw notFound('No such recording');
  return r;
}

export async function getRecording(instructorId: string, id: string) {
  await mine(instructorId, id);
  return (await (await db()).query(`${RECORDING_FULL} where r.id = $1`, [id])).rows[0];
}

/**
 * L8, L7: the instructor's recorded lessons, newest first; by student; or matching a student
 * name, lesson name, date (YYYY-MM-DD) or a word in the transcript.
 */
export async function listRecordings(instructorId: string, f: { studentId?: string; q?: string }) {
  const q = (f.q ?? '').trim().slice(0, 100);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : null;
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const r = await (await db()).query(
    `${RECORDING}
      where r.instructor_id = $1 and ($2::uuid is null or r.student_id = $2)
        and ($3 = '' or s.display_name ilike $4 or r.title ilike $4 or coalesce(t.title, '') ilike $4
             or r.search @@ plainto_tsquery('english', $3)
             or ($5::date is not null and (r.recorded_at at time zone coalesce(
                   (select coalesce(us.time_zone, ip.time_zone) from users iu
                      left join user_settings us on us.user_id = iu.id
                      left join instructor_profiles ip on ip.user_id = iu.id where iu.id = $1), 'UTC'))::date = $5::date))
      order by r.recorded_at desc limit 200`,
    [instructorId, f.studentId ?? null, q, like, date],
  );
  return r.rows;
}

/** Starts an upload: checks the student and the file, and says how to send it. */
export async function createRecording(
  instructor: CurrentUser,
  b: {
    studentId: string;
    title: string;
    lessonTypeId?: string;
    lessonId?: string;
    source: 'recorded' | 'uploaded';
    contentType: string;
    sizeBytes: number;
    durationSeconds?: number;
    recordedAt?: string;
  },
) {
  if (!AUDIO_TYPES.test(b.contentType)) throw new HttpError(415, 'unsupported_type', 'Use an audio file (M4A, MP3, WAV, WebM, OGG, AAC or FLAC)');
  if (b.sizeBytes > MAX_BYTES) throw new HttpError(413, 'too_large', 'The recording must be 300 MB or smaller');
  if ((b.durationSeconds ?? 0) > MAX_SECONDS) throw new HttpError(413, 'too_long', 'A lesson recording can be up to 60 minutes');
  const pool = await db();
  const linked = await pool.query(`select 1 from instructor_students where instructor_id = $1 and student_id = $2 and status = 'active'`, [
    instructor.id,
    b.studentId,
  ]);
  if (!linked.rowCount) throw notFound('Not one of your current students');
  if (b.lessonTypeId) {
    const t = await pool.query('select 1 from lesson_types where id = $1 and instructor_id = $2', [b.lessonTypeId, instructor.id]);
    if (!t.rowCount) throw notFound('No such lesson in your catalogue');
  }
  if (b.lessonId) {
    const l = await pool.query('select 1 from lessons where id = $1 and instructor_id = $2 and student_id = $3', [b.lessonId, instructor.id, b.studentId]);
    if (!l.rowCount) throw notFound('No such lesson with this student');
  }
  const r = await pool.query<{ id: string }>(
    `insert into recordings (instructor_id, student_id, lesson_id, lesson_type_id, title, source, recorded_at, content_type,
                             size_bytes, duration_seconds, blob_path)
     values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8, $9, $10, '') returning id`,
    [instructor.id, b.studentId, b.lessonId ?? null, b.lessonTypeId ?? null, b.title, b.source, b.recordedAt ?? null,
     b.contentType, b.sizeBytes, b.durationSeconds ?? null],
  );
  const id = r.rows[0].id;
  await pool.query('update recordings set blob_path = $2 where id = $1', [id, `${instructor.id}/${id}`]);
  return { ...(await getRecording(instructor.id, id)), blockBytes: BLOCK_BYTES, blocksReceived: [] as number[] };
}

/** L6: one piece of the upload. Sending a piece again is harmless, so an upload can resume. */
export async function putBlock(instructorId: string, id: string, index: number, data: Buffer) {
  const r = await mine(instructorId, id);
  if (r.upload_status !== 'uploading') throw conflict('This recording is already uploaded');
  if (!Number.isInteger(index) || index < 0 || index > 10_000) throw new HttpError(400, 'invalid_request', 'Bad piece number');
  if (!data.length || data.length > BLOCK_BYTES) throw new HttpError(400, 'invalid_request', `Each piece must be 1 byte to ${BLOCK_BYTES} bytes`);
  await recordingStore().putBlock(r.blob_path, index, data);
  return { received: index };
}

/** L6: which pieces have arrived, so the app sends only the rest. */
export async function receivedBlocks(instructorId: string, id: string) {
  const r = await mine(instructorId, id);
  return { uploadStatus: r.upload_status, blocksReceived: r.upload_status === 'uploading' ? await recordingStore().blocks(r.blob_path) : [] };
}

/** Joins the pieces and starts processing. */
export async function completeUpload(instructorId: string, id: string, blockCount: number) {
  const r = await mine(instructorId, id);
  if (r.upload_status !== 'uploading') throw conflict('This recording is already uploaded');
  const have = new Set(await recordingStore().blocks(r.blob_path));
  const missing = Array.from({ length: blockCount }, (_, i) => i).filter((i) => !have.has(i));
  if (missing.length) throw new HttpError(409, 'missing_pieces', 'Some pieces have not arrived yet', { missing: missing.slice(0, 50) });
  await recordingStore().commit(r.blob_path, blockCount, r.content_type);
  await (await db()).query(
    `update recordings set upload_status = 'uploaded', uploaded_at = now(), block_count = $2, processing_status = 'waiting', updated_at = now()
      where id = $1`,
    [id, blockCount],
  );
  await enqueue(id);
  return getRecording(instructorId, id);
}

const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary'],
  properties: { summary: { type: 'string' } },
};

function summaryPrompt(title: string, student: string, instructor: string): string {
  return `You turn a golf lesson transcript into the lesson notes the student keeps. The lesson: "${title}". Instructor: ${instructor}. Student: ${student}.
The transcript comes from speech recognition: speakers are labeled Speaker 1, 2…; work out who is the instructor from what they say. Fix obvious mis-hearings of golf terms.
Write for the student, in second person, in Markdown, under 250 words:
- **Focus:** one line on what the lesson worked on.
- **What ${instructor.split(' ')[0] || 'your instructor'} saw:** the faults or patterns named.
- **Fixes and feels:** the cues, feels and positions to use, in the instructor's words where possible.
- **Practice:** each drill with clubs and reps as said.
- **Next time:** anything planned for the next lesson.
Use ONLY what is in the transcript. Never add advice, drills or numbers that were not said. Leave out a section if the transcript has nothing for it. If the transcript is empty or not a golf lesson, say so in one line.`;
}

/**
 * Turns uploaded audio into a transcript and a draft summary for the instructor to review (L3,
 * L5). Run by the queue trigger; safe to run again.
 */
export async function processRecording(id: string): Promise<void> {
  const pool = await db();
  const r = (
    await pool.query<{ blob_path: string; content_type: string; title: string; student: string; instructor: string; upload_status: string; processing_status: string }>(
      `select r.blob_path, r.content_type, r.title, s.display_name as student, i.display_name as instructor, r.upload_status, r.processing_status
         from recordings r join users s on s.id = r.student_id join users i on i.id = r.instructor_id where r.id = $1`,
      [id],
    )
  ).rows[0];
  if (!r || r.upload_status !== 'uploaded' || ['review', 'published'].includes(r.processing_status)) return;
  const set = (status: string, extra = '', params: unknown[] = []) =>
    pool.query(`update recordings set processing_status = $2, updated_at = now()${extra} where id = $1`, [id, status, ...params]);
  try {
    await set('transcribing', ', processing_error = null');
    const audio = await recordingStore().get(r.blob_path);
    if (!audio) throw new Error('The audio file is missing');
    const t = await transcribe(audio.data, r.content_type);
    await set('summarizing', ', transcript = $3, duration_seconds = coalesce(nullif($4, 0), duration_seconds)', [
      t.text,
      Math.round(t.durationMs / 1000),
    ]);
    let summary = 'No speech was recognized in this recording.';
    if (t.text.trim()) {
      const turn = await model().complete({
        messages: [
          { role: 'system', content: summaryPrompt(r.title, r.student, r.instructor) },
          { role: 'user', content: `Transcript:\n${t.text.slice(0, 120_000)}` },
        ],
        tools: [],
        answerSchema: SUMMARY_SCHEMA,
      });
      try {
        summary = String(JSON.parse(turn.content ?? '{}').summary ?? '').trim() || summary;
      } catch {
        summary = (turn.content ?? '').trim() || summary;
      }
    }
    await set('review', ', summary = $3, processed_at = now()', [summary.slice(0, 20000)]);
  } catch (err) {
    console.error('Processing recording failed', id, err);
    await set('failed', ', processing_error = $3', [((err as Error).message ?? 'Processing failed').slice(0, 500)]);
  }
}

/** Try processing again after a failure. */
export async function retryProcessing(instructorId: string, id: string) {
  const r = await mine(instructorId, id);
  if (r.upload_status !== 'uploaded') throw conflict('Finish the upload first');
  if (r.processing_status !== 'failed') throw conflict('This recording is not in a failed state');
  await (await db()).query(`update recordings set processing_status = 'waiting', updated_at = now() where id = $1`, [id]);
  await enqueue(id);
  return getRecording(instructorId, id);
}

/** L5: the instructor corrects the draft (or a published) summary, and the title. */
export async function editRecording(instructorId: string, id: string, b: { summary?: string; title?: string }) {
  const r = await mine(instructorId, id);
  await tx(async (c) => {
    await c.query('update recordings set summary = coalesce($2, summary), title = coalesce($3, title), updated_at = now() where id = $1', [
      id,
      b.summary ?? null,
      b.title ?? null,
    ]);
    // A published summary is the student's note: keep them the same.
    if (r.note_id && b.summary) await c.query('update golf_notes set body = $2, updated_at = now() where id = $1', [r.note_id, b.summary]);
  });
  return getRecording(instructorId, id);
}

/**
 * L5: the student sees the summary only now, as a lesson note the coach can answer from (AI1),
 * and is notified (N1).
 */
export async function publishRecording(instructor: CurrentUser, id: string) {
  const r = await mine(instructor.id, id);
  if (r.processing_status !== 'review') throw conflict(r.processing_status === 'published' ? 'Already published' : 'The summary is not ready yet');
  const pool = await db();
  const row = (await pool.query<{ summary: string | null; lesson_id: string | null; title: string; recorded_at: Date; lesson_type_id: string | null }>(
    'select summary, lesson_id, title, recorded_at, lesson_type_id from recordings where id = $1',
    [id],
  )).rows[0];
  if (!row.summary?.trim()) throw new HttpError(400, 'invalid_request', 'Write a summary first');
  await tx(async (c) => {
    // A recording always belongs to a completed lesson, so it shows with the student's lessons.
    let lessonId = row.lesson_id;
    if (!lessonId) {
      lessonId = (
        await c.query<{ id: string }>(
          `insert into lessons (student_id, instructor_id, lesson_type_id, status, scheduled_start, former_lesson_title)
           values ($1, $2, $3, 'completed', $4, $5) returning id`,
          [r.student_id, instructor.id, row.lesson_type_id, row.recorded_at, row.lesson_type_id ? null : row.title],
        )
      ).rows[0].id;
    }
    const note = await c.query<{ id: string }>(
      `insert into golf_notes (student_id, lesson_id, author_id, source, body, recording_blob) values ($1, $2, $3, 'speech', $4, $5) returning id`,
      [r.student_id, lessonId, instructor.id, row.summary, `recordings/${id}`],
    );
    await c.query(
      `update recordings set processing_status = 'published', published_at = now(), note_id = $2, lesson_id = $3, updated_at = now() where id = $1`,
      [id, note.rows[0].id, lessonId],
    );
  });
  await notify(r.student_id, {
    kind: 'summary',
    title: `New lesson summary from ${instructor.displayName || 'your instructor'}`,
    body: row.title,
    link: '/student/notes',
  });
  return getRecording(instructor.id, id);
}

/**
 * L9: after one confirmation the lesson is gone: the audio, the transcript, and the student's
 * note, so the coach stops answering from it at once.
 */
export async function removeRecording(instructorId: string, id: string) {
  const r = await mine(instructorId, id);
  await recordingStore().remove(r.blob_path);
  await tx(async (c) => {
    if (r.note_id) await c.query('delete from golf_notes where id = $1', [r.note_id]);
    await c.query('delete from recordings where id = $1', [id]);
  });
  return { removed: true };
}

/** X5: the audio, only to its instructor and its student. */
export async function recordingAudio(viewerId: string, id: string) {
  const r = (
    await (await db()).query<{ blob_path: string; upload_status: string }>(
      'select blob_path, upload_status from recordings where id = $1 and (instructor_id = $2 or (student_id = $2 and published_at is not null))',
      [id, viewerId],
    )
  ).rows[0];
  if (!r || r.upload_status !== 'uploaded') throw notFound();
  const audio = await recordingStore().get(r.blob_path);
  if (!audio) throw notFound();
  return audio;
}
