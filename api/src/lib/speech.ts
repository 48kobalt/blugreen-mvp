import { DefaultAzureCredential } from '@azure/identity';
import { HttpError } from './errors.js';

// Speech to text for lesson recordings: Azure AI Speech fast transcription on the environment's
// Foundry (AI Services) account, signed in with the API's managed identity (Cognitive Services
// Speech User). A golf phrase list helps it get the terms right (L3).

export interface Transcript {
  text: string;
  durationMs: number;
}

export type Transcriber = (audio: Buffer, contentType: string) => Promise<Transcript>;

/** Words a golf lesson is full of, so they are heard right. */
export const GOLF_PHRASES = [
  'alignment stick', 'address', 'backswing', 'downswing', 'follow-through', 'takeaway', 'lag', 'release', 'shaft lean',
  'clubface', 'open face', 'closed face', 'square', 'draw', 'fade', 'slice', 'hook', 'push', 'pull', 'shank', 'thin',
  'fat', 'chunk', 'divot', 'ball position', 'grip', 'weak grip', 'strong grip', 'interlock', 'overlap', 'stance',
  'pitch', 'chip', 'flop shot', 'bump and run', 'bunker', 'greenside bunker', 'putter', 'wedge', 'sand wedge',
  'lob wedge', 'pitching wedge', 'hybrid', 'driver', '7 iron', 'fairway wood', 'tee box', 'green reading', 'break',
  'lie angle', 'loft', 'swing plane', 'over the top', 'early extension', 'hip turn', 'shoulder turn', 'weight shift',
  'lead foot', 'trail foot', 'lead arm', 'trail elbow', 'tempo', 'gate drill', 'up and down', 'handicap', 'yardage',
];

const fastTranscription: Transcriber = async (audio, contentType) => {
  const endpoint = process.env.AZURE_AI_SERVICES_ENDPOINT?.replace(/\/$/, '');
  if (!endpoint) throw new HttpError(503, 'speech_not_configured', 'Speech is not set up (AZURE_AI_SERVICES_ENDPOINT)');
  const token = await new DefaultAzureCredential({ managedIdentityClientId: process.env.AZURE_CLIENT_ID }).getToken(
    'https://cognitiveservices.azure.com/.default',
  );
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(audio)], { type: contentType }), 'lesson');
  form.append(
    'definition',
    JSON.stringify({
      locales: ['en-US'],
      diarization: { enabled: true, maxSpeakers: 3 },
      phraseList: { phrases: GOLF_PHRASES },
    }),
  );
  const res = await fetch(`${endpoint}/speechtotext/transcriptions:transcribe?api-version=2024-11-15`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}` },
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as {
    durationMilliseconds?: number;
    phrases?: { speaker?: number; text: string }[];
    combinedPhrases?: { text: string }[];
    error?: { message?: string };
    message?: string;
  };
  if (!res.ok) throw new Error(`Speech returned ${res.status}: ${data.error?.message ?? data.message ?? 'no detail'}`);
  // One line per change of speaker, so the summary can tell instructor from student.
  const lines: string[] = [];
  for (const p of data.phrases ?? []) {
    const who = p.speaker ? `Speaker ${p.speaker}` : '';
    const last = lines.at(-1);
    if (last && who && last.startsWith(`${who}:`)) lines[lines.length - 1] = `${last} ${p.text}`;
    else lines.push(who ? `${who}: ${p.text}` : p.text);
  }
  const text = lines.length ? lines.join('\n') : (data.combinedPhrases ?? []).map((c) => c.text).join('\n');
  return { text, durationMs: data.durationMilliseconds ?? 0 };
};

let current: Transcriber | undefined;
export const transcribe: Transcriber = (a, t) => (current ?? fastTranscription)(a, t);
export const setTranscriberForTests = (t: Transcriber | undefined) => void (current = t);
