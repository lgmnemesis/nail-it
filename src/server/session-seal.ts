import { createHmac, timingSafeEqual } from "node:crypto";

/** Bind a session token to the server secret. The database still stores the token. */
export function sealToken(token: string, secret: string): string {
  const mac = createHmac("sha256", secret).update(token).digest("base64url");
  return `${token}.${mac}`;
}

/** Return the token when the MAC matches. Anything else is not a session. */
export function openToken(sealed: string, secret: string): string | null {
  const dot = sealed.lastIndexOf(".");
  if (dot <= 0) {
    return null;
  }
  const token = sealed.slice(0, dot);
  const mac = sealed.slice(dot + 1);
  const expected = createHmac("sha256", secret).update(token).digest("base64url");
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return null;
  }
  return token;
}
