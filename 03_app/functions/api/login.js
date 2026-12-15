// POST /api/login: either email + password (a customer account) or the team password. Sets the login cookie.
import { authToken } from "../_middleware.js";
import { hashPassword, sameHex, startSession } from "../../lib/accounts.js";

export async function onRequestPost({ request, env }) {
  const form = await request.formData();
  const email = String(form.get("email") || "").trim().toLowerCase();
  const password = String(form.get("password") || "");

  if (email) {
    const user = await env.DB.prepare("SELECT id, salt, pass_hash FROM users WHERE email = ?").bind(email).first();
    if (!user || !sameHex(await hashPassword(password, user.salt), user.pass_hash)) {
      return Response.redirect(new URL("/login?wrong=1", request.url), 302);
    }
    return new Response(null, {
      status: 302,
      headers: { Location: "/capture", "Set-Cookie": await startSession(env.DB, user.id, request) },
    });
  }

  if (!env.APP_PASSWORD || password !== env.APP_PASSWORD) {
    return Response.redirect(new URL("/login?team=1&wrong=1", request.url), 302);
  }

  const token = await authToken(env.APP_PASSWORD);
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/capture", // straight to the 3 steps: drawing, cage, result
      // HttpOnly: page scripts can't read it; SameSite=Strict: other sites can't send it; 7 days
      "Set-Cookie": `auth=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secure}`,
    },
  });
}
