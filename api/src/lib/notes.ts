import { z } from 'zod';
import { db, tx } from './db.js';
import { notFound } from './errors.js';
import { NOTE } from './shapes.js';

export const noteInput = z.object({
  body: z.string().trim().min(1).max(20000),
  source: z.enum(['speech', 'typed']).default('typed'),
  lessonId: z.uuid().nullable().optional(),
  recordingBlob: z.string().max(1024).nullable().optional(),
});

/** Adds a note about studentId. A lesson, if given, must be that student's. */
export async function insertNote(studentId: string, authorId: string, b: z.infer<typeof noteInput>) {
  return tx(async (c) => {
    if (b.lessonId) {
      const l = await c.query('select 1 from lessons where id = $1 and student_id = $2', [b.lessonId, studentId]);
      if (!l.rowCount) throw notFound('No such lesson for this student');
    }
    const r = await c.query<{ id: string }>(
      `insert into golf_notes (student_id, lesson_id, author_id, source, body, recording_blob)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [studentId, b.lessonId ?? null, authorId, b.source, b.body, b.recordingBlob ?? null],
    );
    return (await c.query(`${NOTE} where n.id = $1`, [r.rows[0].id])).rows[0];
  });
}

/** Only a note's author edits or deletes it. */
export async function updateOwnNote(noteId: string, authorId: string, body: string) {
  const pool = await db();
  const r = await pool.query('update golf_notes set body = $3, updated_at = now() where id = $1 and author_id = $2', [
    noteId,
    authorId,
    body,
  ]);
  if (!r.rowCount) throw notFound();
  return (await pool.query(`${NOTE} where n.id = $1`, [noteId])).rows[0];
}

export async function deleteOwnNote(noteId: string, authorId: string): Promise<void> {
  const r = await (await db()).query('delete from golf_notes where id = $1 and author_id = $2', [noteId, authorId]);
  if (!r.rowCount) throw notFound();
}
