// Customer accounts: password hashing and sessions (users and sessions tables in schema.sql).
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const SESSION_DAYS = 30; // a phone keeps its work for a month

export function randomHex(bytes) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

// 100 000 rounds is the most Workers allow
export async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return hex(bits);
}

// Compares two hex strings without stopping at the first difference
export function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Makes a session row and returns the Set-Cookie header for it
export async function startSession(db, userId, request) {
  const token = randomHex(32);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 864e5);
  await db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), userId, now.toISOString(), expires.toISOString()).run();
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `sess=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

// The signed-in user for a request, or null
export async function sessionUser(db, request) {
  const token = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)sess=([a-f0-9]{64})/)?.[1];
  if (!token || !db) return null;
  return db.prepare(
    "SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?")
    .bind(await sha256(token), new Date().toISOString()).first();
}

export async function endSession(db, request) {
  const token = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)sess=([a-f0-9]{64})/)?.[1];
  if (token && db) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
}

// A guest account for a phone that opens the app without one: no email or password, just its own space
export async function startGuest(db, request) {
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO users (id, email, name, salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, `guest-${id}`, "Guest", randomHex(16), "guest", new Date().toISOString()).run();
  return { id, cookie: await startSession(db, id, request) };
}
