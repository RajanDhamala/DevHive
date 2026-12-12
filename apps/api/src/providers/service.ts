import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";

export const providerName = z.enum(["deepseek", "openrouter"]);
type Provider = z.infer<typeof providerName>;
export const providerInput = z.strictObject({
  apiKey: z.string().trim().min(1).max(512).regex(/^[!-~]+$/),
});

const checks = {
  deepseek: {
    url: "https://api.deepseek.com/models",
    response: z.object({ data: z.array(z.object({ id: z.string().min(1) })) }),
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/key",
    response: z.object({ data: z.object({ label: z.string() }) }),
  },
};
const summary = { provider: true, verifiedAt: true } as const;

export class ProviderError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

function encrypt(key: Buffer, apiKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

function decrypt(key: Buffer, encryptedKey: string) {
  try {
    const data = Buffer.from(encryptedKey, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new ProviderError(409, "The saved key cannot be read. Reconnect this provider.");
  }
}

async function verifyKey(provider: Provider, apiKey: string, send: typeof fetch) {
  const check = checks[provider];
  const response = await send(check.url, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  }).catch(() => {
    throw new ProviderError(502, "Could not reach the provider. Try again.");
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) {
      throw new ProviderError(422, "The provider rejected this API key. Check the key and its permissions.");
    }
    if (response.status === 429) throw new ProviderError(429, "The provider rate limit was reached. Try again later.");
    throw new ProviderError(502, "The provider could not verify the key. Try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!check.response.safeParse(body).success) {
    throw new ProviderError(502, "The provider returned an unexpected response.");
  }
}

export function createProviderService(db: PrismaClient, secret: string, send: typeof fetch) {
  const connections = db.providerConnection;

  async function verify(ownerId: string, provider: Provider, newKey?: string) {
    const where = { ownerId, provider };
    const saved = await connections.findUnique({ where: { ownerId_provider: where }, select: { encryptedKey: true } });
    const key = Buffer.from(hkdfSync("sha256", secret, ownerId, `devhive/provider-key/v1/${provider}`, 32));
    const apiKey = newKey ?? (saved && decrypt(key, saved.encryptedKey));
    if (!apiKey) throw new ProviderError(404, "Connect this provider first.");
    await verifyKey(provider, apiKey, send);

    // An in-flight check must not restore a disconnected key or validate a replacement.
    const verifiedAt = new Date();
    const [connection] = saved
      ? await connections.updateManyAndReturn({
          where: { ...where, encryptedKey: saved.encryptedKey },
          data: { verifiedAt, encryptedKey: newKey ? encrypt(key, newKey) : undefined },
          select: summary,
        })
      : await connections.createManyAndReturn({
          data: { ...where, verifiedAt, encryptedKey: encrypt(key, apiKey) },
          skipDuplicates: true,
          select: summary,
        });
    if (!connection) throw new ProviderError(409, "The connection changed. Refresh and try again.");
    return connection;
  }

  return {
    list: (ownerId: string) => connections.findMany({ where: { ownerId }, select: summary, orderBy: { provider: "asc" } }),
    verify,
    disconnect: (ownerId: string, provider: Provider) => connections.deleteMany({ where: { ownerId, provider } }),
  };
}
