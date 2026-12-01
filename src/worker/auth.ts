export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function secretsMatch(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return equalDigest(providedHash, expectedHash);
}

function equalDigest(left: ArrayBuffer, right: ArrayBuffer): boolean {
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return diff === 0;
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function sessionCookie(token: string, request: Request, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:";
  const parts = [
    `amber_session=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function sessionPepper(env: Env): string {
  const bag = env as Env & { ADMIN_SESSION_SECRET?: string; ADMIN_PASSWORD?: string };
  return bag.ADMIN_SESSION_SECRET ?? "";
}

export function adminPassword(env: Env): string {
  const bag = env as Env & { ADMIN_PASSWORD?: string };
  return bag.ADMIN_PASSWORD ?? "";
}

async function tokenHash(env: Env, token: string): Promise<string> {
  return sha256Hex(`${sessionPepper(env)}:${token}`);
}

export async function createSession(env: Env, request: Request): Promise<string> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(new Date().toISOString()).run();
  await env.DB.prepare("INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)").bind(await tokenHash(env, token), expires).run();
  return sessionCookie(token, request, 14 * 24 * 60 * 60);
}

export async function hasSession(env: Env, request: Request): Promise<boolean> {
  const token = readCookie(request, "amber_session");
  if (!token) return false;
  const row = await env.DB.prepare("SELECT expires_at FROM sessions WHERE token_hash = ?")
    .bind(await tokenHash(env, token))
    .first<{ expires_at: string }>();
  return Boolean(row && row.expires_at > new Date().toISOString());
}

export async function clearSession(env: Env, request: Request): Promise<string> {
  const token = readCookie(request, "amber_session");
  if (token) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await tokenHash(env, token)).run();
  }
  return sessionCookie("", request, 0);
}

export async function loginBlocked(env: Env): Promise<boolean> {
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ok = 0 AND at > ?")
    .bind(since)
    .first<{ n: number }>();
  return (row?.n ?? 0) >= 8;
}

export async function recordLogin(env: Env, ok: boolean): Promise<void> {
  await env.DB.prepare("INSERT INTO login_attempts (at, ok) VALUES (?, ?)").bind(new Date().toISOString(), ok ? 1 : 0).run();
}
