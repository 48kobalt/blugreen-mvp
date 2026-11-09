import functions from '@azure/functions';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { created, FileReply, id, route } from '../lib/http.js';
import { QUEUE } from '../lib/recording-store.js';
import {
  completeUpload,
  createRecording,
  editRecording,
  getRecording,
  listRecordings,
  processRecording,
  publishRecording,
  putBlock,
  receivedBlocks,
  recordingAudio,
  removeRecording,
  retryProcessing,
} from '../lib/recordings.js';

// Recorded lessons (L1-L10). See lib/recordings.ts.

route('instructor-recordings', 'instructor/recordings', {
  // ?studentId= and ?q= (student, lesson, date YYYY-MM-DD, or a word in the transcript).
  GET: {
    access: 'instructor',
    handler: async (ctx) =>
      listRecordings(ctx.user.id, {
        studentId: /^[0-9a-f-]{36}$/i.test(ctx.query.get('studentId') ?? '') ? ctx.query.get('studentId')! : undefined,
        q: ctx.query.get('q') ?? undefined,
      }),
  },
  // Starts an upload.
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({
          studentId: z.uuid(),
          title: z.string().trim().min(1).max(200),
          lessonTypeId: z.uuid().optional(),
          lessonId: z.uuid().optional(),
          source: z.enum(['recorded', 'uploaded']),
          contentType: z.string().max(100),
          sizeBytes: z.number().int().positive(),
          durationSeconds: z.number().int().min(0).optional(),
          recordedAt: z.iso.datetime({ offset: true }).optional(),
        }),
      );
      return created(await createRecording(ctx.user, b));
    },
  },
});

route('instructor-recording', 'instructor/recordings/{id}', {
  GET: { access: 'instructor', handler: async (ctx) => getRecording(ctx.user.id, id(ctx)) },
  // L5: correct the summary or title.
  PATCH: {
    access: 'instructor',
    handler: async (ctx) =>
      editRecording(
        ctx.user.id,
        id(ctx),
        await ctx.body(z.object({ summary: z.string().trim().min(1).max(20000).optional(), title: z.string().trim().min(1).max(200).optional() })),
      ),
  },
  // L9: remove, after one confirmation in the app.
  DELETE: { access: 'instructor', handler: async (ctx) => removeRecording(ctx.user.id, id(ctx)) },
});

// L6: pieces of the upload. The body is the bytes themselves.
route('instructor-recording-blocks', 'instructor/recordings/{id}/blocks', {
  GET: { access: 'instructor', handler: async (ctx) => receivedBlocks(ctx.user.id, id(ctx)) },
});

route('instructor-recording-block', 'instructor/recordings/{id}/blocks/{index}', {
  PUT: {
    access: 'instructor',
    handler: async (ctx) => {
      const index = Number(ctx.params.index);
      return putBlock(ctx.user.id, id(ctx), index, Buffer.from(await ctx.req.arrayBuffer()));
    },
  },
});

route('instructor-recording-complete', 'instructor/recordings/{id}/complete', {
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const { blockCount } = await ctx.body(z.object({ blockCount: z.number().int().min(1).max(10_000) }));
      return completeUpload(ctx.user.id, id(ctx), blockCount);
    },
  },
});

route('instructor-recording-retry', 'instructor/recordings/{id}/retry', {
  POST: { access: 'instructor', handler: async (ctx) => retryProcessing(ctx.user.id, id(ctx)) },
});

route('instructor-recording-publish', 'instructor/recordings/{id}/publish', {
  POST: { access: 'instructor', handler: async (ctx) => publishRecording(ctx.user, id(ctx)) },
});

// X5: the audio, for the instructor (any time) or the student (once published).
route('recording-audio', 'recordings/{id}/audio', {
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const a = await recordingAudio(ctx.user.id, id(ctx));
      return new FileReply(a.data, a.contentType);
    },
  },
});

// Processing: one queue message per uploaded recording.
functions.app.storageQueue('process-recording', {
  queueName: QUEUE,
  connection: 'AzureWebJobsStorage',
  handler: async (message, context) => {
    const m = typeof message === 'string' ? JSON.parse(message) : (message as { recordingId?: string });
    if (!m?.recordingId) {
      context.error('Queue message without recordingId', message);
      return;
    }
    await processRecording(m.recordingId);
  },
});

