// The API's JSON shapes (see api/README.md).

export type Role = 'student' | 'instructor' | 'admin';

export interface Me {
  id: string;
  email: string | null;
  displayName: string;
  birthday: string | null;
  phone: string | null;
  roles: Role[];
  instructorKey: { issued: boolean; lockedUntil: string | null };
  instructorPortalOpen: boolean;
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
  specialties: string[];
  certifications: string | null;
}

export interface Person {
  id: string;
  displayName: string;
}

export interface LessonType {
  id: string;
  title: string;
  description: string | null;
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
  location: string | null;
  createdAt: string;
  updatedAt: string;
  student: Person;
  instructor: Person;
  lessonType: { id: string; title: string; durationMinutes: number } | null;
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
  specialties: string[] | null;
  certifications: string | null;
}

export interface InstructorDetail extends InstructorSummary {
  lessonTypes: LessonType[];
}

export interface MyInstructor {
  status: 'pending' | 'active';
  requestedAt: string;
  acceptedAt: string | null;
  instructor: Person & { location: string | null };
}

export interface StudentLink {
  id: string;
  displayName: string;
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
}

export interface KeyDelivery {
  keyEmailed: boolean;
  instructorKey?: string;
}

export interface SeedResult {
  env: string;
  created: boolean;
  removedAccounts: number;
  accounts: { name: string; email: string; role: 'instructor' | 'student'; instructorKey?: string }[];
  superUser: { name: string; externalId: string; instructorKey?: string } | null;
}

export const SITE_ADMIN = 'site-admin';
