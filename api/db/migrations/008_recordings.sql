-- Round 2: recorded lessons (L1-L10, X5).

-- L1: a catalogue lesson has a type (what it covers), shown with its name and description.
alter table lesson_types add column category text check (length(category) <= 60);

-- A lesson recorded in the app or uploaded as a voice memo. The audio is kept privately in Blob
-- Storage (recordings/<instructor>/<id>) and served only through the API to its instructor and
-- student (X5). The transcript and the summary come from Azure Speech and the chat model; the
-- student sees the summary only after the instructor publishes it (L5).
create table recordings (
  id                 uuid primary key default gen_random_uuid(),
  instructor_id      uuid not null references users on delete cascade,
  student_id         uuid not null references users on delete cascade,
  lesson_id          uuid references lessons on delete set null,
  lesson_type_id     uuid references lesson_types on delete set null,
  title              text not null check (length(title) between 1 and 200),
  source             text not null check (source in ('recorded', 'uploaded')),
  recorded_at        timestamptz not null default now(),
  -- L10: file details.
  content_type       text not null check (length(content_type) <= 100),
  size_bytes         bigint not null check (size_bytes > 0),
  duration_seconds   integer check (duration_seconds >= 0),
  blob_path          text not null,
  block_count        integer,
  upload_status      text not null default 'uploading' check (upload_status in ('uploading', 'uploaded', 'failed')),
  processing_status  text not null default 'waiting'
                       check (processing_status in ('waiting', 'transcribing', 'summarizing', 'review', 'published', 'failed')),
  processing_error   text,
  transcript         text,
  summary            text check (length(summary) <= 20000),
  -- The note the student sees once published; removed with the recording (L9).
  note_id            uuid references golf_notes on delete set null,
  uploaded_at        timestamptz,
  processed_at       timestamptz,
  published_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index recordings_instructor on recordings (instructor_id, recorded_at desc);
create index recordings_student on recordings (student_id, recorded_at desc);

-- L7: search by a word in the title, transcript or summary.
alter table recordings add column search tsvector generated always as (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(transcript, '') || ' ' || coalesce(summary, ''))
) stored;
create index recordings_search on recordings using gin (search);
