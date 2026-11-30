const te = new TextEncoder();
const td = new TextDecoder();

function asBufferSource(u8: Uint8Array): Uint8Array<ArrayBuffer> {
  return u8 as Uint8Array<ArrayBuffer>;
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(b64u: string): Uint8Array {
  const b64 = b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? te.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", asBufferSource(data));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function sha256Base64Url(input: string | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? te.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", asBufferSource(data));
  return toBase64Url(new Uint8Array(digest));
}

export function randomTokenBase64Url(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signHmacPayload(payload: object, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    te.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const body = toBase64Url(te.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", key, te.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyHmacPayload<T>(token: string, secret: string): Promise<T | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sigB64] = parts as [string, string];
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      te.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify("HMAC", key, asBufferSource(fromBase64Url(sigB64)), te.encode(body));
    if (!valid) return null;
    return JSON.parse(td.decode(fromBase64Url(body))) as T;
  } catch {
    return null;
  }
}

export async function signEd25519Token(payload: object, privateJwkB64u: string): Promise<string> {
  const jwk = JSON.parse(td.decode(fromBase64Url(privateJwkB64u))) as JsonWebKey;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["sign"]);
  const header = toBase64Url(te.encode(JSON.stringify({ alg: "EdDSA", typ: "JWT" })));
  const body = toBase64Url(te.encode(JSON.stringify(payload)));
  const signingInput = `${header}.${body}`;
  const sig = await crypto.subtle.sign("Ed25519", key, te.encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyEd25519Token<T extends { exp?: number }>(
  jwt: string,
  publicJwkB64u: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<T | null> {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts as [string, string, string];
  try {
    const jwk = JSON.parse(td.decode(fromBase64Url(publicJwkB64u))) as JsonWebKey;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify(
      "Ed25519",
      key,
      asBufferSource(fromBase64Url(sig)),
      te.encode(`${header}.${body}`),
    );
    if (!ok) return null;
    const decoded = JSON.parse(td.decode(fromBase64Url(body))) as T;
    if (typeof decoded.exp === "number" && decoded.exp <= nowSec) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function verifyEs256Signature(
  publicKeyJwkJson: string,
  authenticatorData: Uint8Array,
  clientDataJsonBytes: Uint8Array,
  derSignature: Uint8Array,
): Promise<boolean> {
  try {
    const jwk = JSON.parse(publicKeyJwkJson) as JsonWebKey;
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const clientHash = new Uint8Array(await crypto.subtle.digest("SHA-256", asBufferSource(clientDataJsonBytes)));
    const signedData = new Uint8Array(authenticatorData.length + clientHash.length);
    signedData.set(authenticatorData, 0);
    signedData.set(clientHash, authenticatorData.length);

    const rawSig = derToP1363(derSignature);
    if (!rawSig) return false;
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      asBufferSource(rawSig),
      asBufferSource(signedData),
    );
  } catch {
    return false;
  }
}

function derToP1363(der: Uint8Array): Uint8Array | null {
  if (der.length === 64) return der;
  if (der.length < 8 || der[0] !== 0x30) return null;
  let offset = 2;
  if ((der[1]! & 0x80) !== 0) offset = 2 + (der[1]! & 0x7f);
  if (der[offset] !== 0x02) return null;
  const rLen = der[offset + 1]!;
  const rStart = offset + 2;
  const r = der.slice(rStart, rStart + rLen);
  offset = rStart + rLen;
  if (der[offset] !== 0x02) return null;
  const sLen = der[offset + 1]!;
  const sStart = offset + 2;
  const s = der.slice(sStart, sStart + sLen);

  const out = new Uint8Array(64);
  const rTrim = r.length > 32 ? r.slice(r.length - 32) : r;
  const sTrim = s.length > 32 ? s.slice(s.length - 32) : s;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}
