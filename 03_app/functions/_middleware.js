// Runs before EVERY request: the gate, checked on the server.
// No sign-in screen: a visitor without a cookie who opens a page gets a fresh guest account of their own (a random id,
// no email or password), so the app starts straight on "Snap the drawing" and each phone still sees only its own work.
// The API stays locked: a call without a session cookie gets 401. The team password (/login?team=1) still works.
import { sessionUser, startGuest } from "../lib/accounts.js";

// The icons are public too, so the sign-in page and a phone's home screen can show them
const PUBLIC_PATHS = ["/login", "/login.html", "/api/login", "/api/signup", "/style.css", "/fig4.css", "/favicon.ico", "/icon.svg",
  "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png", "/manifest.webmanifest"];

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // One app, one look: the older pages open the three steps. The engineer's link to one check (/check?check=…) still works.
  if (isOldPage(request, url)) return Response.redirect(new URL("/capture", url).toString(), 302);

  if (PUBLIC_PATHS.includes(url.pathname)) {
    return next();
  }

  const cookie = request.headers.get("Cookie") || "";
  const token = cookie.match(/(?:^|;\s*)auth=([a-f0-9]+)/)?.[1];
  if (env.APP_PASSWORD && token && token === (await authToken(env.APP_PASSWORD))) {
    context.data.owner = "team"; // the team sees its own rows, and the rows from before accounts
    return next();
  }

  // A customer account (lib/accounts.js)
  const user = await sessionUser(env.DB, request);
  if (user) {
    context.data.owner = user.id; // every query below sees only this account's projects and checks
    context.data.user = user;
    return next();
  }

  if (url.pathname.startsWith("/api/")) {
    return Response.json({ error: "Not logged in" }, { status: 401 });
  }

  // Opening a page: make this phone a guest account and carry on, no sign-in. Other files (scripts, styles) are the
  // same for everyone, so they are served without one.
  const isPage = request.method === "GET" && (request.headers.get("Accept") || "").includes("text/html");
  if (!isPage) return next();
  const guest = await startGuest(env.DB, request);
  context.data.owner = guest.id;
  const res = await next();
  const out = new Response(res.body, res);
  out.headers.append("Set-Cookie", guest.cookie);
  return out;
}

const OLD_PAGES = ["/", "/index", "/index.html", "/project-new", "/project-new.html"];
export function isOldPage(request, url) {
  if (request.method !== "GET") return false;
  if (OLD_PAGES.includes(url.pathname)) return true;
  return ["/check", "/check.html"].includes(url.pathname) && !url.searchParams.has("check");
}

// The cookie holds a hash of the password, never the password itself
export async function authToken(password) {
  const bytes = new TextEncoder().encode(`concrete-evidence:${password}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
