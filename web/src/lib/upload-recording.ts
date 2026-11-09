import { api, ApiError, request } from './api';
import { accessToken } from './auth';
import { config } from './config';
import { portalSession } from './portal';
import { audioOf, removeLocal, saveMeta, type LocalRecording } from './local-recordings';
import type { Recording } from './types';

// L6: uploads a recording in 4 MB pieces. If the connection drops, the next try asks which
// pieces arrived and sends only the rest. The local copy is deleted once the server has it all.

async function putPiece(id: string, index: number, piece: Blob): Promise<void> {
  const h: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
  if (config.devUser) h['X-Dev-User'] = config.devUser;
  else h.Authorization = `Bearer ${await accessToken()}`;
  const portal = portalSession();
  if (portal) h['X-Portal-Session'] = portal;
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`/api/instructor/recordings/${id}/blocks/${index}`, { method: 'PUT', headers: h, body: piece });
      if (res.ok) return;
      const data = await res.json().catch(() => undefined);
      throw new ApiError(res.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `Upload failed (${res.status})`);
    } catch (err) {
      last = err;
      if (err instanceof ApiError && err.status < 500) throw err;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw last;
}

export async function uploadRecording(local: LocalRecording, onProgress: (fraction: number) => void): Promise<Recording> {
  const audio = await audioOf(local);
  if (!audio.size) throw new Error('This recording has no audio.');
  let id = local.serverId;
  let blockBytes = 4 * 1024 * 1024;
  if (!id) {
    const created = await api.post<Recording & { blockBytes: number }>('instructor/recordings', {
      studentId: local.studentId,
      title: local.title,
      lessonTypeId: local.lessonTypeId,
      source: local.source,
      contentType: local.contentType,
      sizeBytes: audio.size,
      durationSeconds: Math.round(local.durationSeconds),
      recordedAt: local.startedAt,
    });
    id = created.id;
    blockBytes = created.blockBytes;
    await saveMeta({ ...local, serverId: id });
  }
  const count = Math.ceil(audio.size / blockBytes);
  const have = new Set((await api.get<{ blocksReceived: number[]; uploadStatus: string }>(`instructor/recordings/${id}/blocks`)).blocksReceived);
  let done = have.size;
  onProgress(done / count);
  for (let i = 0; i < count; i++) {
    if (have.has(i)) continue;
    await putPiece(id, i, audio.slice(i * blockBytes, Math.min(audio.size, (i + 1) * blockBytes)));
    onProgress(++done / count);
  }
  const rec = await request<Recording>('POST', `instructor/recordings/${id}/complete`, { blockCount: count });
  await removeLocal(local.localId);
  return rec;
}
