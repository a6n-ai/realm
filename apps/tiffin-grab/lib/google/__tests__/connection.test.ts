import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateKeyB64 } from "@foundry/commons/secret-box";
import { shelvesFor, PLUGIN_METAS } from "@/lib/plugins";
import { createGoogleConnection, googleStatusLabel } from "../connection";
import type { ServiceAccount } from "../service-account";
import { testKey } from "./test-key";

let sa: ServiceAccount;
beforeAll(async () => {
  sa = { projectId: "tg-project", clientEmail: "bot@tg-project.iam.gserviceaccount.com", privateKey: (await testKey()).pem };
});

function setup(masterKey: string | null = generateKeyB64(), installed = true) {
  let blob: Record<string, unknown> = { clover: { installed: true }, google: { installed } };
  let master = masterKey;
  const store = {
    get: async () => structuredClone(blob),
    set: async (next: Record<string, unknown>) => {
      blob = next;
    },
  };
  const google = createGoogleConnection({ store, masterKey: () => master });
  return { google, blob: () => blob, rekey: (k: string | null) => (master = k) };
}

describe("google connection", () => {
  it("seals the key and returns the same account", async () => {
    const { google, blob } = setup();
    await google.save(sa);
    await expect(google.account()).resolves.toEqual(sa);
    expect(JSON.stringify(blob())).not.toContain("PRIVATE KEY");
    expect(blob().clover).toEqual({ installed: true });
    const status = await google.status();
    expect(status).toEqual({
      installed: true,
      projectId: "tg-project",
      clientEmail: sa.clientEmail,
      hasKey: true,
      keyReadable: true,
      hasEncryptionKey: true,
    });
    expect(JSON.stringify(status)).not.toContain("PRIVATE KEY");
  });

  it("stores nothing without a master key", async () => {
    const { google, blob } = setup(null);
    await expect(google.save(sa)).rejects.toThrow("INTEGRATIONS_ENCRYPTION_KEY");
    expect(blob()).toEqual({ clover: { installed: true }, google: { installed: true } });
  });

  it("reports an unreadable key after the master key changes", async () => {
    const { google, rekey } = setup();
    await google.save(sa);
    rekey(generateKeyB64());
    await expect(google.status()).resolves.toMatchObject({ hasKey: true, keyReadable: false });
    await expect(google.account()).resolves.toBeNull();
  });

  it("mints no token while uninstalled", async () => {
    const { google } = setup();
    await google.save(sa);
    await google.slice.update({ installed: false });
    const fetchImpl = vi.fn();
    await expect(google.accessToken(["s"], fetchImpl as unknown as typeof fetch)).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("mints a token once installed", async () => {
    const { google } = setup();
    await google.save(sa);
    const fetchImpl = (async () => Response.json({ access_token: "tok" })) as unknown as typeof fetch;
    await expect(google.accessToken(["s"], fetchImpl)).resolves.toBe("tok");
  });

  it("saves an uploaded file and hands back only what may be logged", async () => {
    const { google } = setup();
    const raw = JSON.stringify({ type: "service_account", project_id: sa.projectId, client_email: sa.clientEmail, private_key: sa.privateKey });
    await expect(google.saveFile(raw)).resolves.toEqual({ projectId: sa.projectId, clientEmail: sa.clientEmail });
    await expect(google.account()).resolves.toEqual(sa);
  });

  it("stores nothing when the file's key cannot be read", async () => {
    const { google, blob } = setup();
    const raw = JSON.stringify({
      type: "service_account",
      project_id: sa.projectId,
      client_email: sa.clientEmail,
      private_key: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n",
    });
    await expect(google.saveFile(raw)).rejects.toThrow("cannot be read");
    expect(blob()).toEqual({ clover: { installed: true }, google: { installed: true } });
  });

  it("reads the saved key past a stale cache, so a removed key stops at once", async () => {
    let blob: Record<string, unknown> = {};
    const store = {
      get: async () => structuredClone(blob),
      set: async (next: Record<string, unknown>) => {
        blob = next;
      },
    };
    let cached: Record<string, unknown> = {};
    const readStore = { ...store, get: async () => structuredClone(cached) };
    const master = generateKeyB64();
    const google = createGoogleConnection({ store, readStore, masterKey: () => master });

    await google.slice.update({ installed: true });
    await google.save(sa);
    await expect(google.account()).resolves.toEqual(sa);
    await expect(google.status()).resolves.toMatchObject({ hasKey: true });

    cached = structuredClone(blob);
    await google.clear();
    await expect(google.account()).resolves.toBeNull();
    await expect(google.status()).resolves.toMatchObject({ hasKey: false });
  });

  it("is configured only while the saved key can be opened", async () => {
    const { google, rekey } = setup();
    await expect(google.configured()).resolves.toBe(false);
    await google.save(sa);
    await expect(google.configured()).resolves.toBe(true);
    rekey(generateKeyB64());
    await expect(google.configured()).resolves.toBe(false);
    rekey(null);
    await expect(google.configured()).resolves.toBe(false);
  });

  it("does not install the plugin by saving a key", async () => {
    const { google } = setup(generateKeyB64(), false);
    await google.save(sa);
    await expect(google.status()).resolves.toMatchObject({ installed: false, hasKey: true });
    await expect(google.account()).resolves.toBeNull();
  });

  it("explains a master key of the wrong length instead of failing generically", async () => {
    const { google, blob } = setup(Buffer.from("too short").toString("base64"));
    await expect(google.save(sa)).rejects.toThrow("INTEGRATIONS_ENCRYPTION_KEY is not a valid 32-byte base64 key");
    expect(blob()).toEqual({ clover: { installed: true }, google: { installed: true } });
    await expect(google.status()).resolves.toMatchObject({ hasEncryptionKey: false });
  });

  it("clear removes the key and keeps the plugin installed", async () => {
    const { google } = setup();
    await google.save(sa);
    await google.clear();
    await expect(google.status()).resolves.toMatchObject({ installed: true, hasKey: false, projectId: null, clientEmail: null });
  });
});

describe("googleStatusLabel", () => {
  const status = { installed: true, projectId: "p", clientEmail: "e", hasKey: true, keyReadable: true, hasEncryptionKey: true };

  it.each([
    ["Connected", status],
    ["Key not readable", { ...status, keyReadable: false }],
    ["Key missing", { ...status, hasKey: false, keyReadable: false }],
  ])("says %s", (label, s) => {
    expect(googleStatusLabel(s)).toBe(label);
  });
});

describe("marketplace shelves", () => {
  const installed = (m: { id: string }) => m.id === "google-analytics" || m.id === "clover";

  it("leads with one Google shelf and leaves its plugins out of the others", () => {
    const shelves = shelvesFor(PLUGIN_METAS, installed, true);
    expect(shelves.map((s) => s.title)).toEqual(["Google", "Installed", "Available"]);
    expect(shelves[0].items.map((m) => m.label)).toEqual(["Google", "Google Merchant Center", "Google Reviews", "Google Analytics"]);
    expect(shelves.slice(1).flatMap((s) => s.items).some((m) => m.family === "Google")).toBe(false);
    expect(shelves.flatMap((s) => s.items)).toHaveLength(PLUGIN_METAS.length);
  });

  it("drops empty shelves", () => {
    expect(shelvesFor(PLUGIN_METAS, () => false, true).map((s) => s.title)).toEqual(["Google", "Available"]);
  });

  it("shows one untitled shelf while filtering", () => {
    expect(shelvesFor(PLUGIN_METAS.slice(0, 2), installed, false)).toEqual([{ title: null, items: PLUGIN_METAS.slice(0, 2) }]);
  });
});
