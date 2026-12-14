// Keeps the two free Render servers awake during working hours, so the first check of the day does not wait
// about a minute for them to wake. Render's free plan sleeps a server after 15 min without requests; this pings
// both every 10 min. Hours are limited (see wrangler.toml) to stay inside Render's 750 free hours a month.
const SERVERS = [
  "https://concrete-evidence-model.onrender.com/",
  "https://concrete-evidence-stirrups.onrender.com/",
];

async function ping(url) {
  const t = Date.now();
  try {
    const r = await fetch(url, { headers: { "user-agent": "keep-awake" } });
    return `${url} ${r.status} ${Date.now() - t} ms`;
  } catch (e) {
    return `${url} failed: ${e.message}`;
  }
}

export default {
  async scheduled(_event, _env, ctx) {
    ctx.waitUntil(Promise.all(SERVERS.map(ping)).then((lines) => console.log(lines.join(" | "))));
  },
  async fetch() { // visiting the worker's address pings once and shows the result
    return new Response((await Promise.all(SERVERS.map(ping))).join("\n") + "\n", { headers: { "content-type": "text/plain" } });
  },
};
