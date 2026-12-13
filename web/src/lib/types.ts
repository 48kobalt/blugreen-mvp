// The API's JSON shapes (see api/README.md).

export type Role = 'student' | 'instructor' | 'admin';

export interface Me {
  id: string;
  email: string | null;
  displayName: string;
  birthday: string | null;
  /** LGL-01: the Disclaimer and terms version to accept, and what this account accepted. */
  terms: { current: string; accepted: string | null; acceptedAt: string | null };
  phone: string | null;
  roles: Role[];
  instructorKey: { issued: boolean; lockedUntil: string | null };
  instructorPortalOpen: boolean;
  /** False for admins, who open the instructor portal without a key. */
  instructorKeyRequired: boolean;
  photoUpdatedAt: string | null;
  createdAt: string;
}

export interface StudentProfile {
  handicap: number | null;
  dominantHand: 'right' | 'left' | null;
  homeCourse: string | null;
  goals: string | null;
  bio: string | null;
}

export interface InstructorProfile {
  bio: string | null;
  location: string | null;
  city: string | null;
  region: string | null;
  specialties: string[];
  certifications: string | null;
  listed: boolean;
  timeZone: string | null;
}

export interface Person {
  id: string;
  displayName: string;
  /** When their photo last changed; null or missing when they have none. */
  photoUpdatedAt?: string | null;
  /** Set on a lesson's instructor who has deleted their account (A5). */
  former?: boolean;
}

export interface LessonType {
  id: string;
  title: string;
  description: string | null;
  /** L1: what it covers, e.g. putting. */
  category?: string | null;
  durationMinutes: number;
  priceCents: number | null;
  currency: string;
  active: boolean;
}

export type LessonStatus = 'requested' | 'scheduled' | 'completed' | 'cancelled' | 'declined';

export interface Lesson {
  id: string;
  status: LessonStatus;
  requestNote: string | null;
  preferredTimes: string | null;
  scheduledStart: string | null;
  /** The open time the student picked (ST4). */
  requestedStart: string | null;
  location: string | null;
  createdAt: string;
  updatedAt: string;
  student: Person;
  instructor: Person;
  lessonType: { id: string | null; title: string; durationMinutes: number | null } | null;
}

export interface Note {
  id: string;
  studentId: string;
  lessonId: string | null;
  source: 'speech' | 'typed';
  body: string;
  recordingBlob: string | null;
  createdAt: string;
  updatedAt: string;
  author: Person | null;
}

export interface InstructorSummary extends Person {
  bio: string | null;
  location: string | null;
  city: string | null;
  region: string | null;
  specialties: string[] | null;
  certifications: string | null;
  listed: boolean;
}

export interface InstructorDetail extends InstructorSummary {
  lessonTypes: LessonType[];
  /** The instructor has set weekly hours, so students can pick a time. */
  sharesAvailability: boolean;
}

export interface MyInstructor {
  status: 'pending' | 'active';
  requestedAt: string;
  acceptedAt: string | null;
  instructor: Person & { location: string | null };
}

export interface StudentLink {
  lastLessonAt: string | null;
  sharesHistory: boolean;
  id: string;
  displayName: string;
  photoUpdatedAt: string | null;
  email: string | null;
  phone: string | null;
  status: 'pending' | 'active';
  requestedAt: string;
  acceptedAt: string | null;
  profile: StudentProfile;
}

export interface Application {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  message: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  adminNotified: boolean;
  applicant: Person & { email: string | null };
}

export interface Contact extends Person {
  relation: 'instructor' | 'student' | 'site-admin';
}

export interface Conversation {
  with: Person;
  lastMessage: { id: string; body: string; createdAt: string };
  unread: number;
}

export interface Message {
  id: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  mine: boolean;
  from: Person;
}

export interface AdminUser {
  id: string;
  email: string | null;
  displayName: string;
  isSeed: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  roles: Role[];
  instructorKey: { issuedAt: string; failedAttempts: number; lockedUntil: string | null } | null;
  /** False for a sample account no test login has claimed yet. */
  hasLogin: boolean;
  createdBy: Person | null;
  accessCode: { id: string; label: string } | null;
}

export interface KeyDelivery {
  keyEmailed: boolean;
  /** Shown to the admin once, to copy. */
  instructorKey: string;
}

export interface CreatedAccount {
  user: AdminUser;
  welcomeEmailed: boolean;
  keyEmailed?: boolean;
  instructorKey?: string;
}

export interface AccessCode {
  id: string;
  code: string;
  label: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  usedAt: string | null;
  usedBy: (Person & { email: string | null }) | null;
  status: 'open' | 'used' | 'revoked' | 'expired';
}

export interface TestLogin {
  key: string;
  name: string;
  role: 'instructor' | 'student';
  email: string;
  login: { email: string; password: string } | null;
  account: { id: string; displayName: string; linked: boolean; instructorKeyIssued: boolean } | null;
}

export interface SeedResult {
  env: string;
  created: boolean;
  removedAccounts: number;
  accounts: { name: string; email: string; role: 'instructor' | 'student'; instructorKey?: string }[];
  superUser: { name: string; externalId: string; instructorKey?: string } | null;
}

export const SITE_ADMIN = 'site-admin';

export type Portal = 'student' | 'instructor';

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  /** IANA zone; null means the device's own. */
  timeZone: string | null;
  notifyMessages: boolean;
  notifyLessons: boolean;
  notifyPlatform: boolean;
}

export type CoachKind = 'notes' | 'not_in_notes' | 'general' | 'faq' | 'action' | 'settings' | 'off_topic' | 'students';

export interface NoteSource {
  noteId: string;
  lessonId: string | null;
  lessonTitle: string | null;
  date: string;
  author: string | null;
  ownNote: boolean;
}

export interface FaqSource {
  faqId: string;
  title: string;
}

export interface CoachAction {
  id: string;
  kind: string;
  summary: string;
  status: 'proposed' | 'done' | 'cancelled' | 'failed';
  result: string | null;
}

export interface CoachMessage {
  id: string;
  portal: Portal;
  role: 'user' | 'coach';
  body: string;
  kind: CoachKind | null;
  sources: (NoteSource | FaqSource)[];
  offerGeneral: boolean;
  link: string | null;
  createdAt: string;
  actions: CoachAction[];
}

export interface HelpArticle {
  id: string;
  title: string;
  body: string;
}

export interface AppNotification {
  id: string;
  kind: 'message' | 'lesson' | 'summary' | 'invitation' | 'student' | 'platform';
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Availability {
  timeZone: string | null;
  weekly: { weekday: number; start: string; end: string }[];
  timeOff: { id: string; startsAt: string; endsAt: string; note: string | null }[];
}

export interface Invitation {
  id: string;
  token: string;
  link: string;
  method: 'qr' | 'link' | 'email' | 'sms' | 'contacts';
  email: string | null;
  phone: string | null;
  note: string | null;
  createdAt: string;
  expiresAt: string;
  sentAt: string | null;
  acceptedAt: string | null;
  acceptedBy: Person | null;
  status: 'pending' | 'accepted' | 'cancelled' | 'expired';
}

export interface Transfer {
  id: string;
  status: 'pending' | 'completed' | 'declined' | 'cancelled';
  createdAt: string;
  studentAcceptedAt: string | null;
  instructorAcceptedAt: string | null;
  student: Person;
  from: Person | null;
  to: Person;
}

/** A recorded or uploaded lesson (L1-L10). */
export interface Recording {
  id: string;
  title: string;
  source: 'recorded' | 'uploaded';
  recordedAt: string;
  contentType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  uploadStatus: 'uploading' | 'uploaded' | 'failed';
  processingStatus: 'waiting' | 'transcribing' | 'summarizing' | 'review' | 'published' | 'failed';
  processingError: string | null;
  publishedAt: string | null;
  lessonId: string | null;
  student: Person;
  lessonType: { id: string; title: string; category: string | null } | null;
  transcript?: string | null;
  summary?: string | null;
}
