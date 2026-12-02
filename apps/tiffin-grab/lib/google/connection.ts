import { z } from "zod";
import { ValidationError } from "@foundry/commons";
import { envelopeSchema, integrationSlice, type SliceStores } from "@foundry/commons/plugin-kit";
import { sealedSecret } from "@foundry/commons/secret-box";
import { parseServiceAccount, type ServiceAccount } from "./service-account";
import { fetchAccessToken, signAssertion } from "./token";

export const GOOGLE_KEY = "google";

const googleSchema = z.object({
  installed: z.boolean().default(false),
  projectId: z.string().nullable().default(null),
  clientEmail: z.string().nullable().default(null),
  privateKey: envelopeSchema.nullable().default(null),
});

/** The marketplace badge. A saved key that cannot be opened reads as a problem, not as connected. */
export function googleStatusLabel(s: Pick<GoogleStatus, "hasKey" | "keyReadable">): string {
  return !s.hasKey ? "Key missing" : s.keyReadable ? "Connected" : "Key not readable";
}

export type GoogleStatus = {
  installed: boolean;
  projectId: string | null;
  clientEmail: string | null;
  hasKey: boolean;
  keyReadable: boolean;
  hasEncryptionKey: boolean;
};

/** One Google Cloud service account for every Google plugin. The private key is sealed and only leaves as a signature. */
export function createGoogleConnection(deps: SliceStores & { masterKey: () => string | null | undefined }) {
  const slice = integrationSlice(GOOGLE_KEY, googleSchema, deps);
  // The key is read uncached: a removed or replaced key must stop working at once on every instance.
  const fresh = integrationSlice(GOOGLE_KEY, googleSchema, { store: deps.store });
  const secret = sealedSecret("google.serviceAccount", deps.masterKey);

  // An encryption key of the wrong length makes sealing throw, so probe it once instead of failing deep inside a save.
  const usableKey = (): boolean => {
    try {
      return secret.seal("probe") !== null;
    } catch {
      return false;
    }
  };

  const account = async (): Promise<ServiceAccount | null> => {
    const cfg = await fresh.get();
    const privateKey = secret.open(cfg.privateKey);
    if (!cfg.installed || !cfg.projectId || !cfg.clientEmail || !privateKey) return null;
    return { projectId: cfg.projectId, clientEmail: cfg.clientEmail, privateKey };
  };

  const save = async (sa: ServiceAccount): Promise<void> => {
    if (!usableKey()) {
      throw new ValidationError(
        secret.hasKey()
          ? "INTEGRATIONS_ENCRYPTION_KEY is not a valid 32-byte base64 key, so the key cannot be stored safely"
          : "Server is missing INTEGRATIONS_ENCRYPTION_KEY, so the key cannot be stored safely",
      );
    }
    // Saving a key does not install the plugin: that is the marketplace's job.
    await slice.update({ projectId: sa.projectId, clientEmail: sa.clientEmail, privateKey: secret.seal(sa.privateKey)! });
  };

  return {
    slice,
    account,
    save,
    /** An uploaded key file. Returns only the fields that may be logged. */
    async saveFile(raw: string): Promise<{ projectId: string; clientEmail: string }> {
      const sa = parseServiceAccount(raw);
      // Signing proves the key can be read before it replaces the saved one.
      await signAssertion(sa, [], 0);
      await save(sa);
      return { projectId: sa.projectId, clientEmail: sa.clientEmail };
    },
    async status(): Promise<GoogleStatus> {
      const cfg = await fresh.get();
      return {
        installed: cfg.installed,
        projectId: cfg.projectId,
        clientEmail: cfg.clientEmail,
        hasKey: cfg.privateKey != null,
        keyReadable: secret.open(cfg.privateKey) != null,
        hasEncryptionKey: usableKey(),
      };
    },
    /** For gating public pages: a cached read, and the saved key must open (a rotated encryption key leaves it unusable). */
    async configured(): Promise<boolean> {
      const cfg = await slice.get();
      return Boolean(cfg.installed && cfg.projectId && secret.open(cfg.privateKey));
    },
    clear: () => slice.update({ projectId: null, clientEmail: null, privateKey: null }),
    /** Null while uninstalled or without a readable key: callers then skip Google. */
    async accessToken(scopes: string[], fetchImpl?: typeof fetch): Promise<string | null> {
      const sa = await account();
      return sa ? fetchAccessToken(sa, scopes, fetchImpl) : null;
    },
  };
}
