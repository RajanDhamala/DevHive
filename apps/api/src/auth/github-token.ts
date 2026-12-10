import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

function encryptionKey(secret: string) {
  return Buffer.from(hkdfSync("sha256", secret, "", "devhive/github-contribution-token/v1", 32));
}

export function encryptGitHubToken(secret: string, sessionId: string, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  cipher.setAAD(Buffer.from(sessionId));
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

export function decryptGitHubToken(secret: string, sessionId: string, encrypted: string) {
  const parts = encrypted.split(".");
  if (parts.length !== 3) return undefined;

  try {
    const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(sessionId));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}
