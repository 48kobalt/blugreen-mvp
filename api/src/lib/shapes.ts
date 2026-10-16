// Shared SELECTs that return rows in the API's JSON shape.

export const LESSON = `
  select l.id, l.status, l.request_note as "requestNote", l.preferred_times as "preferredTimes",
         l.scheduled_start as "scheduledStart", l.location, l.created_at as "createdAt", l.updated_at as "updatedAt",
         json_build_object('id', s.id, 'displayName', s.display_name) as student,
         json_build_object('id', i.id, 'displayName', i.display_name) as instructor,
         case when t.id is null then null else
           json_build_object('id', t.id, 'title', t.title, 'durationMinutes', t.duration_minutes) end as "lessonType"
    from lessons l
    join users s on s.id = l.student_id
    join users i on i.id = l.instructor_id
    left join lesson_types t on t.id = l.lesson_type_id`;

export const NOTE = `
  select n.id, n.student_id as "studentId", n.lesson_id as "lessonId", n.source, n.body,
         n.recording_blob as "recordingBlob", n.created_at as "createdAt", n.updated_at as "updatedAt",
         case when a.id is null then null else json_build_object('id', a.id, 'displayName', a.display_name) end as author
    from golf_notes n
    left join users a on a.id = n.author_id`;

export const LESSON_TYPE = `
  select id, title, description, duration_minutes as "durationMinutes", price_cents as "priceCents", currency,
         active, created_at as "createdAt", updated_at as "updatedAt"
    from lesson_types`;
