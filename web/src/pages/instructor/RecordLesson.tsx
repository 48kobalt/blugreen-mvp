import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, ErrorNote, Field, Modal, Notice, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { addChunk, newLocalId, removeLocal, saveMeta, type LocalRecording } from '../../lib/local-recordings';
import { uploadRecording } from '../../lib/upload-recording';
import type { LessonType, StudentLink } from '../../lib/types';

const MAX_SECONDS = 60 * 60;
const MAX_UPLOAD_BYTES = 300 * 1024 * 1024;

function pickMime(): string {
  for (const t of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return '';
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

type Phase = 'setup' | 'recording' | 'paused' | 'ended';

/**
 * L2: record a lesson. Pick the student and the lesson, test the microphone (with a level), then
 * start, pause, resume and end. The screen stays awake, recording stops at 60 minutes, and
 * everything is saved to this device as it goes: if a call comes in or the page is left, what was
 * recorded is kept and the instructor is told. L4: or upload a voice memo.
 */
export default function RecordLesson() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const students = useLoad(() => api.get<StudentLink[]>('instructor/students?status=active'), []);
  const types = useLoad(() => api.get<LessonType[]>('instructor/lesson-types'), []);
  const [studentId, setStudentId] = useState(params.get('student') ?? '');
  const [typeId, setTypeId] = useState('');
  const [title, setTitle] = useState('');
  const [phase, setPhase] = useState<Phase>('setup');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [micOn, setMicOn] = useState(false);
  const [interrupted, setInterrupted] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [upload, setUpload] = useState<{ fraction: number } | null>(null);
  const [mode, setMode] = useState<'record' | 'file'>(params.get('upload') ? 'file' : 'record');

  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const local = useRef<LocalRecording | null>(null);
  const seq = useRef(0);
  const userStopped = useRef(false);
  const wake = useRef<WakeLockSentinel | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const meterRaf = useRef<number | undefined>(undefined);
  const audioCtx = useRef<AudioContext | null>(null);
  const startedAt = useRef(0);
  const pausedTotal = useRef(0);
  const pausedSince = useRef(0);

  const student = students.data?.find((s) => s.id === studentId);
  const lessonTitle = title.trim() || types.data?.find((t) => t.id === typeId)?.title || '';

  // Mic test: open the microphone and show a level.
  const openMic = async () => {
    setError(undefined);
    try {
      stream.current ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
      audioCtx.current ??= new AudioContext();
      const analyser = audioCtx.current.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.current.createMediaStreamSource(stream.current).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
        setLevel(Math.min(1, peak / 64));
        meterRaf.current = requestAnimationFrame(tick);
      };
      tick();
      setMicOn(true);
    } catch {
      setError(new Error('BluGreen AI could not use the microphone. Allow microphone access for this site and try again.'));
    }
  };

  const keepAwake = async () => {
    try {
      wake.current = await navigator.wakeLock?.request('screen');
    } catch {
      // Not supported, or refused: recording still works while the screen stays on.
    }
  };

  const elapsedNow = () => (Date.now() - startedAt.current - pausedTotal.current - (pausedSince.current ? Date.now() - pausedSince.current : 0)) / 1000;

  const start = async () => {
    if (!student || !lessonTitle) return;
    if (!stream.current) await openMic();
    if (!stream.current) return;
    const mime = pickMime();
    const rec = new MediaRecorder(stream.current, mime ? { mimeType: mime } : undefined);
    const meta: LocalRecording = {
      localId: newLocalId(),
      studentId: student.id,
      studentName: student.displayName,
      title: lessonTitle,
      lessonTypeId: typeId || undefined,
      contentType: rec.mimeType || mime || 'audio/webm',
      startedAt: new Date().toISOString(),
      durationSeconds: 0,
      status: 'recording',
      source: 'recorded',
    };
    await saveMeta(meta);
    local.current = meta;
    seq.current = 0;
    userStopped.current = false;
    rec.ondataavailable = (e) => {
      if (e.data.size && local.current) void addChunk(local.current.localId, seq.current++, e.data);
    };
    rec.onstop = () => void finish(!userStopped.current);
    rec.onerror = () => void finish(true);
    stream.current.getAudioTracks()[0]?.addEventListener('ended', () => rec.state !== 'inactive' && rec.stop());
    recorder.current = rec;
    rec.start(5000); // a piece every 5 seconds, saved straight away
    startedAt.current = Date.now();
    pausedTotal.current = 0;
    pausedSince.current = 0;
    setElapsed(0);
    setPhase('recording');
    void keepAwake();
    timer.current = window.setInterval(() => {
      const s = elapsedNow();
      setElapsed(s);
      if (s >= MAX_SECONDS && recorder.current?.state !== 'inactive') {
        userStopped.current = true;
        recorder.current?.stop();
      }
    }, 500);
  };

  /** Recording ended, by the instructor or not. Saves what was captured. */
  const finish = async (cutOff: boolean) => {
    window.clearInterval(timer.current);
    void wake.current?.release().catch(() => {});
    const meta = local.current;
    if (!meta) return;
    const updated: LocalRecording = { ...meta, status: 'saved', durationSeconds: Math.round(elapsedNow()) };
    local.current = updated;
    await saveMeta(updated);
    if (cutOff) setInterrupted(`Recording stopped at ${clock(updated.durationSeconds)} (a call, the screen locking or leaving the page). Everything up to then is saved.`);
    setPhase('ended');
  };

  const pause = () => {
    recorder.current?.pause();
    pausedSince.current = Date.now();
    setPhase('paused');
  };
  const resume = () => {
    recorder.current?.resume();
    pausedTotal.current += Date.now() - pausedSince.current;
    pausedSince.current = 0;
    setPhase('recording');
    void keepAwake();
  };
  const end = () => {
    userStopped.current = true;
    if (pausedSince.current) {
      pausedTotal.current += Date.now() - pausedSince.current;
      pausedSince.current = 0;
    }
    recorder.current?.stop();
  };
  const cancel = async () => {
    userStopped.current = true;
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
    if (local.current) await removeLocal(local.current.localId);
    local.current = null;
    setConfirmCancel(false);
    setPhase('setup');
    setElapsed(0);
  };

  const uploadNow = async (meta: LocalRecording) => {
    setError(undefined);
    setUpload({ fraction: 0 });
    try {
      const rec = await uploadRecording(meta, (fraction) => setUpload({ fraction }));
      navigate(`/instructor/recorded/${rec.id}`);
    } catch (err) {
      setError(err);
      setUpload(null);
    }
  };

  // Leaving the page or the screen locking: stop and keep what was recorded.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && recorder.current?.state === 'recording') recorder.current.requestData();
    };
    const onLeave = () => {
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && recorder.current?.state === 'recording') void keepAwake();
    };
    document.addEventListener('visibilitychange', onHide);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onLeave);
      onLeave();
      window.clearInterval(timer.current);
      if (meterRaf.current) cancelAnimationFrame(meterRaf.current);
      stream.current?.getTracks().forEach((t) => t.stop());
      void audioCtx.current?.close().catch(() => {});
    };
  }, []);

  const recording = phase === 'recording' || phase === 'paused';

  return (
    <div className="page narrow-page record">
      <PageHeader title="Record new lesson" subtitle="Record on the range; BluGreen AI writes the transcript and a summary for you to check." />
      {phase === 'setup' ? (
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'record'} className={`tab${mode === 'record' ? ' active' : ''}`} onClick={() => setMode('record')}>
            Record now
          </button>
          <button type="button" role="tab" aria-selected={mode === 'file'} className={`tab${mode === 'file' ? ' active' : ''}`} onClick={() => setMode('file')}>
            Upload a voice memo
          </button>
        </div>
      ) : null}

      <Card>
        <div className="form">
          <Field label="Student">
            {(id) => (
              <select id={id} value={studentId} disabled={phase !== 'setup'} onChange={(e) => setStudentId(e.target.value)}>
                <option value="">Choose a student</option>
                {(students.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="grid2">
            <Field label="Lesson from your catalogue (optional)">
              {(id) => (
                <select id={id} value={typeId} disabled={phase !== 'setup'} onChange={(e) => setTypeId(e.target.value)}>
                  <option value="">None</option>
                  {(types.data ?? []).filter((t) => t.active).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Lesson name">
              {(id) => (
                <input id={id} maxLength={200} disabled={phase !== 'setup'} value={title} placeholder={types.data?.find((t) => t.id === typeId)?.title ?? 'e.g. Short game tune-up'} onChange={(e) => setTitle(e.target.value)} />
              )}
            </Field>
          </div>
          {!students.data?.length && students.data ? (
            <Notice>
              You have no current students yet. <Link to="/instructor/students">Invite one</Link> first.
            </Notice>
          ) : null}
        </div>
      </Card>

      {mode === 'file' && phase === 'setup' ? (
        <VoiceMemo studentId={studentId} studentName={student?.displayName ?? ''} title={lessonTitle} lessonTypeId={typeId || undefined} onUpload={uploadNow} busy={!!upload} />
      ) : (
        <Card className="recorder">
          {phase === 'setup' ? (
            <>
              <div className="meter" aria-label="Microphone level" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                <span style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
              <p className="muted small">{micOn ? 'Talk normally: the bar should move. Keep the phone in a pocket or on the bag, microphone up.' : 'Test the microphone before you start.'}</p>
              <div className="row">
                <Button variant="secondary" onClick={() => void openMic()}>
                  {micOn ? 'Microphone on' : 'Test microphone'}
                </Button>
                <Button disabled={!student || !lessonTitle} onClick={() => void start()}>
                  Start recording
                </Button>
              </div>
              <p className="muted small">Keep BluGreen AI open while recording: the screen stays on. Up to 60 minutes.</p>
            </>
          ) : recording ? (
            <>
              <div className={`rec-clock${phase === 'paused' ? ' paused' : ''}`} aria-live="polite">
                <span className="rec-dot" aria-hidden /> {clock(elapsed)} <span className="muted small">/ 60:00</span>
              </div>
              <div className="meter" aria-hidden>
                <span style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
              <p className="muted small">
                {phase === 'paused' ? 'Paused.' : 'Recording'} {student?.displayName} · {lessonTitle}
              </p>
              <div className="row">
                {phase === 'recording' ? (
                  <Button variant="secondary" onClick={pause}>
                    Pause
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={resume}>
                    Resume
                  </Button>
                )}
                <Button onClick={end}>End recording</Button>
                <Button variant="ghost" className="btn-ghost-danger" onClick={() => setConfirmCancel(true)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              {interrupted ? <Notice kind="warn">{interrupted}</Notice> : null}
              <dl className="facts">
                <dt>Student</dt>
                <dd>{local.current?.studentName}</dd>
                <dt>Lesson</dt>
                <dd>{local.current?.title}</dd>
                <dt>Length</dt>
                <dd>{clock(local.current?.durationSeconds ?? 0)}</dd>
              </dl>
              {upload ? (
                <div className="upload-progress">
                  <progress max={1} value={upload.fraction} /> <span className="muted small">Uploading… {Math.round(upload.fraction * 100)}%</span>
                </div>
              ) : (
                <div className="row">
                  <Button onClick={() => local.current && void uploadNow(local.current)}>Finalize and upload now</Button>
                  <Button variant="secondary" onClick={() => navigate('/instructor/recorded')}>
                    Upload later
                  </Button>
                  <Button variant="ghost" className="btn-ghost-danger" onClick={() => setConfirmCancel(true)}>
                    Delete recording
                  </Button>
                </div>
              )}
              <p className="muted small">Upload later keeps it on this device; find it under Recorded lessons, even after closing the browser.</p>
            </>
          )}
        </Card>
      )}
      <ErrorNote error={error ?? students.error} />

      <Modal open={confirmCancel} title="Cancel recording?" onClose={() => setConfirmCancel(false)}>
        <p>Are you sure? You will lose this lesson. This cannot be undone.</p>
        <div className="row">
          <Button variant="danger" onClick={() => void cancel()}>
            Cancel and delete recording
          </Button>
          <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
            Keep it
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** L4: an existing audio file of up to 60 minutes goes through the same steps. */
function VoiceMemo({
  studentId,
  studentName,
  title,
  lessonTypeId,
  onUpload,
  busy,
}: {
  studentId: string;
  studentName: string;
  title: string;
  lessonTypeId?: string;
  onUpload: (r: LocalRecording) => void;
  busy: boolean;
}) {
  const [file, setFile] = useState<File>();
  const [duration, setDuration] = useState<number>();
  const [error, setError] = useState<string>();

  const pick = (f: File | undefined) => {
    setError(undefined);
    setFile(undefined);
    setDuration(undefined);
    if (!f) return;
    if (!f.type.startsWith('audio/') && !/\.(m4a|mp3|wav|aac|ogg|webm|flac|amr)$/i.test(f.name)) return setError('Choose an audio file, such as a voice memo.');
    if (f.size > MAX_UPLOAD_BYTES) return setError('The file must be 300 MB or smaller.');
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      URL.revokeObjectURL(a.src);
      if (Number.isFinite(a.duration) && a.duration > MAX_SECONDS + 120) return setError('A lesson recording can be up to 60 minutes.');
      setDuration(Number.isFinite(a.duration) ? a.duration : undefined);
      setFile(f);
    };
    a.onerror = () => setFile(f); // can't read the length here; the server checks it
    a.src = URL.createObjectURL(f);
  };

  const go = async () => {
    if (!file || !studentId || !title) return;
    const meta: LocalRecording = {
      localId: newLocalId(),
      studentId,
      studentName,
      title,
      lessonTypeId,
      contentType: file.type || (file.name.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : 'audio/mpeg'),
      startedAt: new Date(file.lastModified || Date.now()).toISOString(),
      durationSeconds: Math.round(duration ?? 0),
      status: 'saved',
      source: 'uploaded',
    };
    await saveMeta(meta);
    await addChunk(meta.localId, 0, file);
    onUpload(meta);
  };

  return (
    <Card title="Upload a voice memo">
      <div className="form">
        <input type="file" accept="audio/*,.m4a,.mp3,.wav,.aac" aria-label="Audio file" onChange={(e) => pick(e.target.files?.[0])} />
        {file ? (
          <p className="muted small">
            {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB{duration ? ` · ${clock(duration)}` : ''}
          </p>
        ) : null}
        {error ? <div className="alert alert-error">{error}</div> : null}
        <Button busy={busy} disabled={!file || !studentId || !title} onClick={() => void go()}>
          Upload
        </Button>
      </div>
    </Card>
  );
}
