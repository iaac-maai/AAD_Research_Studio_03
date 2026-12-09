// GET /api/wake: start the model server waking up the moment the page opens, so it is warm by the time the
// worker has walked round the cage (the free Render server sleeps after 15 minutes and takes about a minute to wake).
// Answers at once whether it was already awake; never waits the full minute.
// STIRRUP_URL (optional): the stirrup model's own server; nudged too, without waiting for it.
export async function onRequestGet({ env, waitUntil }) {
  const started = Date.now();
  if (env.STIRRUP_URL) waitUntil(fetch(`${env.STIRRUP_URL}/`).catch(() => {}));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${env.MODEL_URL}/`, { signal: controller.signal });
    return Response.json({ awake: res.ok, ms: Date.now() - started });
  } catch {
    return Response.json({ awake: false, ms: Date.now() - started }); // still waking: the request has nudged it
  } finally {
    clearTimeout(timer);
  }
}
