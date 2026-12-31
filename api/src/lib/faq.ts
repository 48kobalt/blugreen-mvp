// Help articles. The Help screen shows them, and the coach answers how-to and troubleshooting
// questions only from them, linking the article it used (AI5). Edit here; both pick it up.

export interface Article {
  id: string;
  title: string;
  body: string;
  /** Extra words people might use, to help the coach find it. */
  tags: string[];
}

export const FAQ: Article[] = [
  {
    id: 'what-is-blugreen',
    title: 'What is BluGreen AI?',
    body:
      'BluGreen AI is your personal golf coach. It remembers what your instructor told you in lessons and answers your questions in real time, on the range or mid-round, using your own lesson notes. When your notes do not cover a question, it says so and can offer general golf advice, clearly labeled as not from your instructor.',
    tags: ['about', 'coach', 'how it works', 'mission'],
  },
  {
    id: 'ask-the-coach',
    title: 'Asking the coach',
    body:
      'Type a question on the home screen, for example "What did Michael tell me about my grip?" The coach answers from your lesson notes and names the lesson and date each point came from. Tap a source to open that lesson. Your recent questions and answers are under Recent responses in the menu, on any device you sign in on.',
    tags: ['question', 'chat', 'home', 'history', 'recent responses'],
  },
  {
    id: 'general-advice',
    title: 'Why does the coach say my notes do not cover something?',
    body:
      'The coach only gives you your instructor\'s advice when it is in your notes, so it never puts words in your instructor\'s mouth. If the notes do not cover your question, tap "Get general advice" to see general golf tips. Those are labeled as not from your instructor.',
    tags: ['not in notes', 'general advice', 'no answer'],
  },
  {
    id: 'coach-actions',
    title: 'Letting the coach do things for you',
    body:
      'The coach can send a message to your instructor, request or cancel a lesson, and change your profile or settings. It always shows you exactly what it will do and waits for you to tap Confirm. It never changes your email, password or two-step sign-in, and never deletes your account; for those it opens Settings > Security.',
    tags: ['actions', 'send message', 'cancel lesson', 'confirm'],
  },
  {
    id: 'invite-code',
    title: 'I need an invite code to create an account',
    body:
      'BluGreen AI is invitation-only while we test it with friends and family. Ask the person who invited you for a code. Each code works for one account. If yours says it is not valid, it may have been used or revoked; ask for a new one.',
    tags: ['sign up', 'create account', 'access code', 'invitation'],
  },
  {
    id: 'sign-in-trouble',
    title: 'I cannot sign in',
    body:
      'Sign in with the email address you signed up with, not a user name. If you forgot your password, choose "Forgot password?" on the sign-in page and follow the code sent to your email. Check your junk folder for the code. If you still cannot get in, use Contact us.',
    tags: ['login', 'password', 'forgot password', 'locked out', 'reset password'],
  },
  {
    id: 'change-password-email',
    title: 'Changing your password or email',
    body:
      'Go to Settings > Security. Change password signs you out and back in through "Forgot password?", where you set a new one. To change your email address, use Change email in the same place. For your safety the coach cannot make these changes for you.',
    tags: ['security', 'password', 'email', 'mfa', 'two-step'],
  },
  {
    id: 'find-instructor',
    title: 'Finding and connecting with an instructor',
    body:
      'Open Instructor from the menu. Search by name or place, open an instructor to see their bio, location and lessons, and ask to become their student. When they accept, their lesson notes start feeding your coach. You can use the coach without an instructor, too.',
    tags: ['instructor', 'connect', 'join', 'catalogue', 'search'],
  },
  {
    id: 'request-lesson',
    title: 'Requesting a lesson',
    body:
      'Once you are connected to an instructor, open Lessons and choose Request a lesson. Pick the lesson from their catalogue (it shows the length and price), say when works for you, and send. You will see the request until your instructor schedules or declines it. You can cancel a requested or scheduled lesson.',
    tags: ['book', 'schedule', 'lesson', 'cancel lesson', 'price'],
  },
  {
    id: 'instructor-key',
    title: 'The instructor key',
    body:
      'Instructors switch from the student portal to the instructor portal with their own 6-digit instructor key, once per browser session. Paste it or type it. Five wrong tries lock it for 15 minutes. If you lost it, or it never arrived (check junk mail), choose "Ask for a new key" on the key screen.',
    tags: ['instructor portal', 'key', 'switch', 'locked', 'lost key'],
  },
  {
    id: 'time-zone',
    title: 'Lesson times look wrong',
    body:
      'Lesson times are shown in your device\'s time zone. To see them in another zone, for example when traveling, choose it in Settings > Time zone.',
    tags: ['time', 'time zone', 'calendar', 'wrong time'],
  },
  {
    // LGL-01. PLACEHOLDER wording pending legal review; keep in step with web/src/pages/TermsPage.tsx.
    id: 'disclaimer-terms',
    title: 'Is the advice guaranteed? (Disclaimer and terms)',
    body:
      'No. The whole BluGreen AI service, including the app, accounts, scheduling, messages, lesson recordings, transcripts and summaries, and coach answers, is provided as is, with no warranties of any kind. BluGreen AI does not guarantee any improvement in your golf game, your experience or your enjoyment; results vary from person to person. Coach answers are written by AI and can be wrong or incomplete, so check anything important with your instructor. Nothing in BluGreen AI is medical advice: for pain or injury, see a qualified health professional. Read the full Disclaimer and terms from Help, Settings, or the link under the coach.',
    tags: ['disclaimer', 'terms', 'warranty', 'guarantee', 'improvement', 'results', 'accurate', 'liability', 'legal', 'medical', 'wrong answer'],
  },
  {
    id: 'privacy',
    title: 'Who can see my notes?',
    body:
      'Only you and your current instructor see your golf notes and lessons. Other students never see them, and the coach only ever reads your own notes. If you change instructors, your past lesson notes stay with you.',
    tags: ['privacy', 'data', 'notes', 'security'],
  },
  {
    id: 'contact-us',
    title: 'Contact us',
    body:
      'Message Site Admin from Messages, or choose Contact us in the menu. We read every message.',
    tags: ['help', 'support', 'contact', 'problem', 'bug'],
  },
];

/** The articles that best match the words in a question, best first. */
export function searchFaq(query: string, limit = 3): Article[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return [];
  const scored = FAQ.map((a) => {
    const hay = `${a.title} ${a.tags.join(' ')}`.toLowerCase();
    const body = a.body.toLowerCase();
    const score = words.reduce((s, w) => s + (hay.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0);
    return { a, score };
  });
  return scored
    .filter((x) => x.score > 1)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map((x) => x.a);
}

const STOP = new Set(['the', 'and', 'how', 'can', 'what', 'why', 'does', 'for', 'with', 'you', 'your', 'are', 'not', 'this', 'that']);
