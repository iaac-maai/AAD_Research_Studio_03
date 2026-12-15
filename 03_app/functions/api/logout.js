// POST /api/logout: ends the account session (if any) and clears both login cookies
import { endSession } from "../../lib/accounts.js";

export async function onRequestPost({ request, env }) {
  await endSession(env.DB, request);
  const headers = new Headers({ Location: new URL("/login", request.url).toString() });
  headers.append("Set-Cookie", "auth=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
  headers.append("Set-Cookie", "sess=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  return new Response(null, { status: 302, headers });
}
