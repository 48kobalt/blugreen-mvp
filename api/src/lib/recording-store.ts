import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import { QueueClient } from '@azure/storage-queue';
import { HttpError } from './errors.js';

// Where lesson audio lives (the private "recordings" container) and how processing is started
// (the "recordings" queue). Both use the API's managed identity; tests use in-memory versions.

export interface RecordingStore {
  /** Saves one numbered piece of an upload. Pieces can arrive more than once. */
  putBlock(path: string, index: number, data: Buffer): Promise<void>;
  /** The piece numbers already received and not yet joined. */
  blocks(path: string): Promise<number[]>;
  /** Joins pieces 0..count-1 into the file. */
  commit(path: string, count: number, contentType: string): Promise<void>;
  get(path: string): Promise<{ data: Buffer; contentType: string } | null>;
  remove(path: string): Promise<void>;
}

const blockId = (i: number) => Buffer.from(`b${String(i).padStart(6, '0')}`).toString('base64');
const blockIndex = (id: string) => Number(Buffer.from(id, 'base64').toString().slice(1));

const credential = () => new DefaultAzureCredential({ managedIdentityClientId: process.env.AZURE_CLIENT_ID });

let container: ContainerClient | undefined;
function recordingsContainer(): ContainerClient {
  if (container) return container;
  const endpoint = process.env.STORAGE_BLOB_ENDPOINT;
  if (!endpoint) throw new HttpError(503, 'storage_not_configured', 'File storage is not set up (STORAGE_BLOB_ENDPOINT)');
  container = new BlobServiceClient(endpoint, credential()).getContainerClient('recordings');
  return container;
}

const azureStore: RecordingStore = {
  async putBlock(path, index, data) {
    await recordingsContainer().getBlockBlobClient(path).stageBlock(blockId(index), data, data.length);
  },
  async blocks(path) {
    try {
      const list = await recordingsContainer().getBlockBlobClient(path).getBlockList('uncommitted');
      return (list.uncommittedBlocks ?? []).map((b) => blockIndex(b.name)).sort((a, b) => a - b);
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 404) return [];
      throw err;
    }
  },
  async commit(path, count, contentType) {
    const ids = Array.from({ length: count }, (_, i) => blockId(i));
    await recordingsContainer().getBlockBlobClient(path).commitBlockList(ids, { blobHTTPHeaders: { blobContentType: contentType } });
  },
  async get(path) {
    try {
      const b = recordingsContainer().getBlobClient(path);
      const props = await b.getProperties();
      return { data: await b.downloadToBuffer(), contentType: props.contentType ?? 'application/octet-stream' };
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 404) return null;
      throw err;
    }
  },
  async remove(path) {
    await recordingsContainer().getBlobClient(path).deleteIfExists();
  },
};

let store: RecordingStore | undefined;
export const recordingStore = () => store ?? azureStore;
export const setRecordingStoreForTests = (s: RecordingStore | undefined) => void (store = s);

export function memoryRecordingStore(): RecordingStore & { files: Map<string, { data: Buffer; contentType: string }> } {
  const staged = new Map<string, Map<number, Buffer>>();
  const files = new Map<string, { data: Buffer; contentType: string }>();
  return {
    files,
    putBlock: async (p, i, d) => void (staged.get(p) ?? staged.set(p, new Map()).get(p)!).set(i, d),
    blocks: async (p) => [...(staged.get(p)?.keys() ?? [])].sort((a, b) => a - b),
    async commit(p, count, contentType) {
      const parts = staged.get(p) ?? new Map();
      const missing = Array.from({ length: count }, (_, i) => i).filter((i) => !parts.has(i));
      if (missing.length) throw new Error(`Missing blocks ${missing.join(',')}`);
      files.set(p, { data: Buffer.concat(Array.from({ length: count }, (_, i) => parts.get(i)!)), contentType });
      staged.delete(p);
    },
    get: async (p) => files.get(p) ?? null,
    remove: async (p) => void files.delete(p),
  };
}

// The processing queue.

export const QUEUE = 'recordings';
export type Enqueue = (recordingId: string) => Promise<void>;

let queue: QueueClient | undefined;
const azureEnqueue: Enqueue = async (id) => {
  if (!queue) {
    const endpoint = process.env.STORAGE_BLOB_ENDPOINT?.replace('.blob.', '.queue.');
    if (!endpoint) throw new HttpError(503, 'storage_not_configured', 'File storage is not set up (STORAGE_BLOB_ENDPOINT)');
    queue = new QueueClient(`${endpoint.replace(/\/$/, '')}/${QUEUE}`, credential());
    await queue.createIfNotExists();
  }
  // The Functions queue trigger expects base64 by default.
  await queue.sendMessage(Buffer.from(JSON.stringify({ recordingId: id })).toString('base64'));
};

let enqueuer: Enqueue | undefined;
export const enqueue: Enqueue = (id) => (enqueuer ?? azureEnqueue)(id);
export const setEnqueueForTests = (e: Enqueue | undefined) => void (enqueuer = e);
