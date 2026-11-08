import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import { HttpError } from './errors.js';

// Private files in the environment's storage account (no public access, no shared keys): the API
// reads and writes them with its managed identity and serves them only to signed-in people
// allowed to see them (X5).

export interface BlobStore {
  put(path: string, data: Buffer, contentType: string): Promise<void>;
  get(path: string): Promise<{ data: Buffer; contentType: string } | null>;
  remove(path: string): Promise<void>;
}

const containers = new Map<string, ContainerClient>();

function container(name: string): ContainerClient {
  const existing = containers.get(name);
  if (existing) return existing;
  const endpoint = process.env.STORAGE_BLOB_ENDPOINT;
  if (!endpoint) throw new HttpError(503, 'storage_not_configured', 'File storage is not set up (STORAGE_BLOB_ENDPOINT)');
  const service = new BlobServiceClient(endpoint, new DefaultAzureCredential({ managedIdentityClientId: process.env.AZURE_CLIENT_ID }));
  const c = service.getContainerClient(name);
  containers.set(name, c);
  return c;
}

function azureStore(name: string): BlobStore {
  return {
    async put(path, data, contentType) {
      await container(name).getBlockBlobClient(path).uploadData(data, { blobHTTPHeaders: { blobContentType: contentType } });
    },
    async get(path) {
      try {
        const blob = container(name).getBlobClient(path);
        const props = await blob.getProperties();
        return { data: await blob.downloadToBuffer(), contentType: props.contentType ?? 'application/octet-stream' };
      } catch (err) {
        if ((err as { statusCode?: number }).statusCode === 404) return null;
        throw err;
      }
    },
    async remove(path) {
      await container(name).getBlobClient(path).deleteIfExists();
    },
  };
}

let current: BlobStore | undefined;

/** The "uploads" container: profile photos and files people add. */
export function uploads(): BlobStore {
  return current ?? azureStore('uploads');
}

export function setUploadsForTests(s: BlobStore | undefined): void {
  current = s;
}

export function memoryBlobs(): BlobStore & { size: () => number } {
  const m = new Map<string, { data: Buffer; contentType: string }>();
  return {
    put: async (p, data, contentType) => void m.set(p, { data, contentType }),
    get: async (p) => m.get(p) ?? null,
    remove: async (p) => void m.delete(p),
    size: () => m.size,
  };
}
