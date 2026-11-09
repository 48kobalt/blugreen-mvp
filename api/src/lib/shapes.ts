// Shared SELECTs that return rows in the API's JSON shape.

// A lesson keeps its instructor's name and lesson title after the instructor deletes their
// account (A5): instructor.former is then true and id is null.
export const LESSON = `
  select l.id, l.status, l.request_note as "requestNote", l.preferred_times as "preferredTimes",
         l.scheduled_start as "scheduledStart", l.requested_start as "requestedStart", l.location, l.created_at as "createdAt", l.updated_at as "updatedAt",
         json_build_object('id', s.id, 'displayName', s.display_name) as student,
         json_build_object('id', i.id, 'displayName', coalesce(i.display_name, l.former_instructor, 'Former instructor'),
                           'former', i.id is null) as instructor,
         case when t.id is not null then
                json_build_object('id', t.id, 'title', t.title, 'durationMinutes', t.duration_minutes)
              when l.former_lesson_title is not null then
                json_build_object('id', null, 'title', l.former_lesson_title, 'durationMinutes', null)
         end as "lessonType"
    from lessons l
    join users s on s.id = l.student_id
    left join users i on i.id = l.instructor_id
    left join lesson_types t on t.id = l.lesson_type_id`;

export const NOTE = `
  select n.id, n.student_id as "studentId", n.lesson_id as "lessonId", n.source, n.body,
         n.recording_blob as "recordingBlob", n.created_at as "createdAt", n.updated_at as "updatedAt",
         case when a.id is not null then json_build_object('id', a.id, 'displayName', a.display_name)
              when n.former_author is not null then json_build_object('id', null, 'displayName', n.former_author, 'former', true)
         end as author
    from golf_notes n
    left join users a on a.id = n.author_id`;

export const LESSON_TYPE = `
  select id, title, description, category, duration_minutes as "durationMinutes", price_cents as "priceCents", currency,
         active, created_at as "createdAt", updated_at as "updatedAt"
    from lesson_types`;
