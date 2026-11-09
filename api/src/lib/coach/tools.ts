import { z } from 'zod';
import { assertOpenSlot, openSlots } from '../availability.js';
import { db } from '../db.js';
import { HttpError, notFound } from '../errors.js';
import { searchFaq } from '../faq.js';
import { accountDetails, settingsFields, studentProfileFields } from '../profile.js';
import {
  assertMyStudent,
  findNotes,
  instructorLessons,
  myInstructorCatalogue,
  myLessons,
  myStudents,
  type NoteRefs,
  studentLessonsForInstructor,
  studentNotesForInstructor,
} from './context.js';
import type { ToolDef } from './model.js';

// What the coach can do. Read tools return the caller's own data. propose_* tools change nothing:
// they record a proposal the person confirms or cancels on screen (AI3). There is no tool for
// email, password, two-step sign-in or deleting an account; open_settings points there (AI4).

export type Portal = 'student' | 'instructor';

export interface Proposal {
  kind: string;
  params: Record<string, unknown>;
  /** What will happen, in words the person reads before confirming. */
  summary: string;
}

export interface ToolState {
  userId: string;
  portal: Portal;
  refs: NoteRefs;
  proposals: Proposal[];
  faqIds: Set<string>;
  link?: string;
}

type Handler = (args: unknown, s: ToolState) => Promise<unknown>;
interface Tool {
  def: ToolDef;
  run: Handler;
}

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
});

const str = (description: string) => ({ type: 'string', description });

const SETTINGS_LINKS = {
  security: '/settings#security',
  password: '/settings#security',
  email: '/settings#security',
  mfa: '/settings#security',
  delete_account: '/settings#delete',
  notifications: '/settings#notifications',
} as const;

// Shared tools ------------------------------------------------------------------------------

const searchHelp: Tool = {
  def: fn('search_help', 'Find help articles about using the BluGreen app (sign-in, invite codes, lessons, settings, privacy). Answer app questions only from what this returns.', {
    query: str('What the person wants help with'),
  }, ['query']),
  async run(args, s) {
    const { query } = z.object({ query: z.string() }).parse(args);
    const found = searchFaq(query);
    found.forEach((a) => s.faqIds.add(a.id));
    return found.length ? found.map((a) => ({ id: a.id, title: a.title, body: a.body })) : { none: 'No help article matches. Suggest Contact us.' };
  },
};

const openSettings: Tool = {
  def: fn('open_settings', 'Only for changing email, password or two-step sign-in (MFA), or deleting the account, which the coach never does itself: points the person to that settings screen. Not for theme, time zone or notifications (use propose_update_settings).', {
    section: { type: 'string', enum: Object.keys(SETTINGS_LINKS) },
  }, ['section']),
  async run(args, s) {
    const { section } = z.object({ section: z.enum(Object.keys(SETTINGS_LINKS) as [keyof typeof SETTINGS_LINKS]) }).parse(args);
    s.link = SETTINGS_LINKS[section];
    return { link: s.link, tell: 'Tell the person to open this screen; you cannot make this change for them.' };
  },
};

const proposeSettings: Tool = {
  def: fn('propose_update_settings', 'Propose changing site settings: theme (light, dark or system), time zone, and turning message, lesson or BluGreen-news notifications on or off. Use this for "dark mode", "turn off notifications" and the like. Nothing changes until the person confirms.', {
    theme: { type: ['string', 'null'], enum: ['system', 'light', 'dark', null] },
    timeZone: { type: ['string', 'null'], description: 'IANA time zone, e.g. America/Chicago' },
    notifyMessages: { type: ['boolean', 'null'] },
    notifyLessons: { type: ['boolean', 'null'] },
    notifyPlatform: { type: ['boolean', 'null'] },
  }),
  async run(args, s) {
    const raw = dropNulls(args);
    const p = settingsFields.parse(raw);
    const parts = Object.entries(p).map(([k, v]) => `${SETTING_NAMES[k] ?? k}: ${typeof v === 'boolean' ? (v ? 'on' : 'off') : v}`);
    if (!parts.length) throw new HttpError(400, 'invalid_request', 'Nothing to change');
    return propose(s, 'update_settings', p, `Change settings: ${parts.join(', ')}`);
  },
};

const SETTING_NAMES: Record<string, string> = {
  theme: 'theme',
  timeZone: 'time zone',
  notifyMessages: 'message notifications',
  notifyLessons: 'lesson notifications',
  notifyPlatform: 'BluGreen news',
};

// Student tools -----------------------------------------------------------------------------

const searchNotes: Tool = {
  def: fn('search_notes', "Search the golfer's own lesson notes for more on a topic. Returns notes with refs to cite.", {
    query: str('Words to look for, e.g. "chipping weight forward"'),
  }, ['query']),
  async run(args, s) {
    const { query } = z.object({ query: z.string() }).parse(args);
    const notes = await findNotes(s.userId, query, 6);
    return notes.length ? notes.map((n) => s.refs.render(n)).join('\n\n') : 'No notes match.';
  },
};

const listMyLessons: Tool = {
  def: fn('list_my_lessons', "The golfer's lessons: requested, scheduled, past and cancelled, with ids, dates (UTC) and status.", {}),
  run: async (_a, s) => myLessons(s.userId),
};

const listCatalogue: Tool = {
  def: fn('list_lesson_types', "The lessons the golfer's current instructor offers (id, title, length, price). Needed to request a lesson.", {}),
  run: async (_a, s) => {
    const rows = await myInstructorCatalogue(s.userId);
    return rows.length ? rows : { none: 'The golfer has no current instructor, so cannot request a lesson yet.' };
  },
};

const proposeStudentMessage: Tool = {
  def: fn('propose_send_message', 'Propose sending a message to the golfer\'s instructor or to Site Admin (BluGreen support). Nothing is sent until the person confirms.', {
    to: { type: 'string', enum: ['instructor', 'site_admin'] },
    body: str('The message, in the golfer\'s voice'),
  }, ['to', 'body']),
  async run(args, s) {
    const a = z.object({ to: z.enum(['instructor', 'site_admin']), body: z.string().trim().min(1).max(4000) }).parse(args);
    if (a.to === 'site_admin') return propose(s, 'send_message', { to: 'site-admin', body: a.body }, `Send to Site Admin: "${a.body}"`);
    const i = (
      await (await db()).query<{ id: string; name: string }>(
        `select u.id, u.display_name as name from instructor_students l join users u on u.id = l.instructor_id
          where l.student_id = $1 and l.status = 'active'`,
        [s.userId],
      )
    ).rows[0];
    if (!i) throw notFound('The golfer has no current instructor to message');
    return propose(s, 'send_message', { to: i.id, body: a.body }, `Send to ${i.name}: "${a.body}"`);
  },
};

const proposeCancel: Tool = {
  def: fn('propose_cancel_lesson', 'Propose cancelling one of the golfer\'s requested or scheduled lessons (id from list_my_lessons).', {
    lessonId: str('Lesson id'),
  }, ['lessonId']),
  async run(args, s) {
    const { lessonId } = z.object({ lessonId: z.uuid() }).parse(args);
    const l = (
      await (await db()).query<{ title: string | null; start: Date | null; status: string }>(
        `select t.title, l.scheduled_start as start, l.status from lessons l left join lesson_types t on t.id = l.lesson_type_id
          where l.id = $1 and l.student_id = $2`,
        [lessonId, s.userId],
      )
    ).rows[0];
    if (!l) throw notFound('No such lesson');
    if (!['requested', 'scheduled'].includes(l.status)) throw new HttpError(409, 'conflict', `That lesson is already ${l.status}`);
    return propose(s, 'cancel_lesson', { lessonId }, `Cancel ${describe(l.title, l.start)}`);
  },
};

const listOpenTimes: Tool = {
  def: fn('list_open_times', "The instructor's open start times (UTC) for one lesson type over the next weeks. A lesson can only be requested at one of these.", {
    lessonTypeId: str('Lesson type id from list_lesson_types'),
  }, ['lessonTypeId']),
  async run(args, s) {
    const { lessonTypeId } = z.object({ lessonTypeId: z.uuid() }).parse(args);
    const t = (
      await (await db()).query<{ instructor_id: string; duration_minutes: number }>(
        `select t.instructor_id, t.duration_minutes from lesson_types t
           join instructor_students l on l.instructor_id = t.instructor_id and l.student_id = $2 and l.status = 'active'
          where t.id = $1 and t.active`,
        [lessonTypeId, s.userId],
      )
    ).rows[0];
    if (!t) throw notFound('That lesson is not offered by the golfer\'s instructor');
    const starts = await openSlots(t.instructor_id, t.duration_minutes, new Date(), new Date(Date.now() + 28 * 86_400_000));
    return starts.length ? starts.slice(0, 60) : { none: 'The instructor has no open times in the next four weeks. Suggest messaging them.' };
  },
};

const proposeRequest: Tool = {
  def: fn('propose_request_lesson', 'Propose requesting a lesson from the golfer\'s instructor at one of their open times (lessonTypeId from list_lesson_types, requestedStart from list_open_times). Pick the open time that best fits what the golfer said.', {
    lessonTypeId: str('Lesson type id'),
    requestedStart: str('One of the start times list_open_times returned, exactly'),
    note: { type: ['string', 'null'], description: 'Optional note to the instructor' },
  }, ['lessonTypeId', 'requestedStart']),
  async run(args, s) {
    const a = z
      .object({ lessonTypeId: z.uuid(), requestedStart: z.iso.datetime({ offset: true }), note: z.string().trim().max(2000).nullable().optional() })
      .parse(args);
    const t = (await myInstructorCatalogue(s.userId)).find((x: { id: string }) => x.id === a.lessonTypeId) as
      | { title: string; durationMinutes: number }
      | undefined;
    if (!t) throw notFound('That lesson is not offered by the golfer\'s instructor');
    const instructorId = (
      await (await db()).query<{ id: string }>(`select instructor_id id from instructor_students where student_id = $1 and status = 'active'`, [s.userId])
    ).rows[0]?.id;
    if (!instructorId) throw notFound('The golfer has no current instructor');
    await assertOpenSlot(instructorId, t.durationMinutes, a.requestedStart);
    return propose(
      s,
      'request_lesson',
      { lessonTypeId: a.lessonTypeId, requestedStart: new Date(a.requestedStart).toISOString(), note: a.note ?? undefined },
      `Request "${t.title}" on ${new Date(a.requestedStart).toISOString().slice(0, 16).replace('T', ' ')} UTC${a.note ? ` with the note "${a.note}"` : ''}`,
    );
  },
};

const proposeProfile: Tool = {
  def: fn('propose_update_profile', 'Propose changing the golfer\'s profile (name, phone, birthday, handicap, hand, home course, goals, bio). Not email: use open_settings.', {
    displayName: { type: ['string', 'null'] },
    phone: { type: ['string', 'null'] },
    birthday: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    handicap: { type: ['number', 'null'] },
    dominantHand: { type: ['string', 'null'], enum: ['right', 'left', null] },
    homeCourse: { type: ['string', 'null'] },
    goals: { type: ['string', 'null'] },
    bio: { type: ['string', 'null'] },
  }),
  async run(args, s) {
    const raw = dropNulls(args);
    const account = accountDetails.parse(pick(raw, ['displayName', 'phone', 'birthday']));
    const profile = studentProfileFields.parse(pick(raw, ['handicap', 'dominantHand', 'homeCourse', 'goals', 'bio']));
    const parts = Object.entries({ ...account, ...profile }).map(([k, v]) => `${PROFILE_NAMES[k] ?? k}: ${v}`);
    if (!parts.length) throw new HttpError(400, 'invalid_request', 'Nothing to change');
    return propose(s, 'update_profile', { account, profile }, `Update your profile: ${parts.join(', ')}`);
  },
};

const PROFILE_NAMES: Record<string, string> = {
  displayName: 'name',
  phone: 'phone',
  birthday: 'birthday',
  handicap: 'handicap',
  dominantHand: 'hand',
  homeCourse: 'home course',
  goals: 'goals',
  bio: 'bio',
};

// Instructor tools --------------------------------------------------------------------------

const listStudents: Tool = {
  def: fn('list_students', "The instructor's students (current and asking to join), with ids, last completed lesson and goals.", {}),
  run: async (_a, s) => myStudents(s.userId),
};

const studentLessons: Tool = {
  def: fn('student_lessons', "One of the instructor's current students' lessons (studentId from list_students).", {
    studentId: str('Student id'),
  }, ['studentId']),
  async run(args, s) {
    const { studentId } = z.object({ studentId: z.uuid() }).parse(args);
    return studentLessonsForInstructor(s.userId, studentId);
  },
};

const studentNotes: Tool = {
  def: fn('student_notes', "Lesson notes for one of the instructor's current students, most relevant to the query first. Cite by ref.", {
    studentId: str('Student id'),
    query: str('Topic, or empty for the latest notes'),
  }, ['studentId', 'query']),
  async run(args, s) {
    const a = z.object({ studentId: z.uuid(), query: z.string() }).parse(args);
    const notes = await studentNotesForInstructor(s.userId, a.studentId, a.query);
    return notes.length ? notes.map((n) => s.refs.render(n)).join('\n\n') : 'No notes yet for this student.';
  },
};

const listInstructorLessons: Tool = {
  def: fn('list_my_lessons', "The instructor's requested and scheduled lessons, and the last 30 days, with ids, student, dates (UTC) and status.", {}),
  run: async (_a, s) => instructorLessons(s.userId),
};

const proposeInstructorMessage: Tool = {
  def: fn('propose_send_message', 'Propose sending a message to one of the instructor\'s current students, or to Site Admin. Nothing is sent until the instructor confirms.', {
    to: str('Student id from list_students, or "site_admin"'),
    body: str('The message, in the instructor\'s voice'),
  }, ['to', 'body']),
  async run(args, s) {
    const a = z.object({ to: z.string(), body: z.string().trim().min(1).max(4000) }).parse(args);
    if (a.to === 'site_admin') return propose(s, 'send_message', { to: 'site-admin', body: a.body }, `Send to Site Admin: "${a.body}"`);
    const studentId = z.uuid().parse(a.to);
    await assertMyStudent(s.userId, studentId);
    const name = (await (await db()).query<{ n: string }>('select display_name n from users where id = $1', [studentId])).rows[0]?.n;
    return propose(s, 'send_message', { to: studentId, body: a.body }, `Send to ${name}: "${a.body}"`);
  },
};

const proposeChangeLesson: Tool = {
  def: fn('propose_change_lesson', 'Propose scheduling, moving, declining, completing or cancelling one of the instructor\'s lessons (id from list_my_lessons).', {
    lessonId: str('Lesson id'),
    status: { type: 'string', enum: ['scheduled', 'completed', 'cancelled', 'declined'], description: 'scheduled also moves an already scheduled lesson' },
    scheduledStart: { type: ['string', 'null'], description: 'New start, ISO 8601 with offset, for scheduled' },
    location: { type: ['string', 'null'] },
  }, ['lessonId', 'status']),
  async run(args, s) {
    const a = z
      .object({
        lessonId: z.uuid(),
        status: z.enum(['scheduled', 'completed', 'cancelled', 'declined']),
        scheduledStart: z.iso.datetime({ offset: true }).nullable().optional(),
        location: z.string().trim().max(200).nullable().optional(),
      })
      .parse(args);
    const l = (
      await (await db()).query<{ title: string | null; start: Date | null; student: string }>(
        `select t.title, l.scheduled_start as start, s.display_name as student
           from lessons l join users s on s.id = l.student_id left join lesson_types t on t.id = l.lesson_type_id
          where l.id = $1 and l.instructor_id = $2`,
        [a.lessonId, s.userId],
      )
    ).rows[0];
    if (!l) throw notFound('No such lesson');
    const what = describe(l.title, l.start);
    const verb =
      a.status === 'scheduled'
        ? `${l.start ? 'Move' : 'Schedule'} ${l.student}'s ${what}${a.scheduledStart ? ` to ${a.scheduledStart}` : ''}`
        : `Mark ${l.student}'s ${what} as ${a.status}`;
    const params = { lessonId: a.lessonId, status: a.status, scheduledStart: a.scheduledStart ?? undefined, location: a.location ?? undefined };
    return propose(s, 'change_lesson', params, `${verb}${a.location ? ` at ${a.location}` : ''}`);
  },
};

// -------------------------------------------------------------------------------------------

export const TOOLS: Record<Portal, Tool[]> = {
  student: [searchNotes, listMyLessons, listCatalogue, listOpenTimes, searchHelp, openSettings, proposeStudentMessage, proposeCancel, proposeRequest, proposeProfile, proposeSettings],
  instructor: [listStudents, studentLessons, studentNotes, listInstructorLessons, searchHelp, openSettings, proposeInstructorMessage, proposeChangeLesson, proposeSettings],
};

/** Runs one tool call. Errors go back to the model as text, so it can tell the person. */
export async function runTool(portal: Portal, name: string, rawArgs: string, s: ToolState): Promise<string> {
  const tool = TOOLS[portal].find((t) => t.def.function.name === name);
  if (!tool) return JSON.stringify({ error: `No tool named ${name}` });
  try {
    const args = rawArgs ? JSON.parse(rawArgs) : {};
    const out = await tool.run(args, s);
    return typeof out === 'string' ? out : JSON.stringify(out);
  } catch (err) {
    const message = err instanceof HttpError ? err.message : err instanceof z.ZodError ? `Invalid input: ${err.issues.map((i) => i.message).join('; ')}` : 'That did not work';
    return JSON.stringify({ error: message });
  }
}

function propose(s: ToolState, kind: string, params: Record<string, unknown>, summary: string) {
  s.proposals.push({ kind, params, summary });
  return { proposed: summary, tell: 'Not done yet. Tell the person to tap Confirm to do it, or Cancel.' };
}

function describe(title: string | null, start: Date | null): string {
  const t = title ? `"${title}" lesson` : 'lesson';
  return start ? `${t} on ${start.toISOString().slice(0, 16).replace('T', ' ')} UTC` : `${t} (requested)`;
}

function dropNulls(args: unknown): Record<string, unknown> {
  return Object.fromEntries(Object.entries((args ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined));
}

function pick(o: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
}
