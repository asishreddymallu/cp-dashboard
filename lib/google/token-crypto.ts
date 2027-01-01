import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/*
 * The Google refresh token is sealed before it's stored (pl_google_connection,
 * Planner part 3), so the database alone, or a leaked backup, never holds a
 * usable token: opening it also needs GOOGLE_TOKEN_KEY, which only Vercel has.
 * AES-256-GCM, Node's own: a random 12-byte IV per seal, and a fixed label as
 * associated data, so a value sealed for anything else won't open as a token.
 */

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const LABEL = Buffer.from("kernel:pl_google_connection.refresh_token:v1");
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function checkKey(key: Buffer): void {
  if (key.length !== KEY_BYTES) throw new Error(`The token key must be ${KEY_BYTES} bytes.`);
}

/** `token` sealed with `key`: v1.<iv>.<tag>.<ciphertext>, each part base64url. */
export function sealToken(token: string, key: Buffer): string {
  checkKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(LABEL);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [VERSION, ...[iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url"))].join(".");
}

/** The token `sealed` holds, or null when it's malformed, was changed, or was sealed with another key. */
export function openToken(sealed: string, key: Buffer): string | null {
  checkKey(key);
  const [version, iv, tag, data, ...rest] = sealed.split(".");
  if (version !== VERSION || rest.length > 0 || !iv || !tag || !data) return null;
  if (![iv, tag, data].every((part) => BASE64URL.test(part))) return null;
  const ivBytes = Buffer.from(iv, "base64url");
  const tagBytes = Buffer.from(tag, "base64url");
  if (ivBytes.length !== IV_BYTES || tagBytes.length !== TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, ivBytes, { authTagLength: TAG_BYTES });
    decipher.setAAD(LABEL);
    decipher.setAuthTag(tagBytes);
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // GCM refuses a changed ciphertext, tag or label, and another key: nothing to open.
    return null;
  }
}
