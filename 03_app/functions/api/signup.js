// POST /api/signup with form fields name, email, password: makes an account and signs the phone in
import { hashPassword, randomHex, startSession } from "../../lib/accounts.js";

export async function onRequestPost({ request, env }) {
  const form = await request.formData();
  const name = String(form.get("name") || "").trim().slice(0, 80);
  const email = String(form.get("email") || "").trim().toLowerCase().slice(0, 200);
  const password = String(form.get("password") || "");
  const back = (why) => Response.redirect(new URL(`/login?new=1&${why}=1`, request.url), 302);

  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back("bad");
  if (password.length < 8) return back("short");

  const taken = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (taken) return back("taken");

  const id = crypto.randomUUID();
  const salt = randomHex(16);
  await env.DB.prepare("INSERT INTO users (id, email, name, salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, email, name, salt, await hashPassword(password, salt), new Date().toISOString()).run();

  return new Response(null, {
    status: 302,
    headers: { Location: "/capture", "Set-Cookie": await startSession(env.DB, id, request) },
  });
}
