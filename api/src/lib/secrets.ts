import { DefaultAzureCredential } from '@azure/identity';
import { SecretClient } from '@azure/keyvault-secrets';
import { config } from './config.js';
import { HttpError } from './errors.js';

// Key Vault secrets the API itself writes and reads. Today that is only the Dev sample people's
// test-login passwords, which the API identity can write in Dev only (Key Vault Secrets Officer).

export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
}

let client: SecretClient | undefined;

const keyVaultStore: SecretStore = {
  async get(name) {
    client ??= vaultClient();
    try {
      return (await client.getSecret(name)).value ?? null;
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 404) return null;
      throw err;
    }
  },
  async set(name, value) {
    client ??= vaultClient();
    await client.setSecret(name, value, { contentType: 'application/json' });
  },
};

function vaultClient(): SecretClient {
  const uri = config().keyVaultUri;
  if (!uri) throw new HttpError(503, 'key_vault_not_configured', 'KEY_VAULT_URI is not set');
  return new SecretClient(uri, new DefaultAzureCredential({ managedIdentityClientId: config().managedIdentityClientId }));
}

let current: SecretStore | undefined;

export function secrets(): SecretStore {
  return current ?? keyVaultStore;
}

/** Tests keep secrets in memory. */
export function setSecretsForTests(s: SecretStore | undefined): void {
  current = s;
}

export function memorySecrets(): SecretStore {
  const m = new Map<string, string>();
  return {
    get: async (n) => m.get(n) ?? null,
    set: async (n, v) => void m.set(n, v),
  };
}
