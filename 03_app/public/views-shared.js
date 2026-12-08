// Shared by the page (capture.js) and the server (functions/api/check-views.js via lib/views.js).
// A guided walk-around of one cage (front, two side views, a corner), merged into one answer for the worker.
// Same rules as concrete_evidence/views.py on the model server, so the app works with the server as it runs now.

export const SAME_PHOTO_BITS = 5; // fingerprints this close: the same photo (resized, re-saved, or with lines drawn on)
export const MIN_WALK_DEG = 50; // compass spread over 3+ views below this: the phone did not walk around the cage

export function hamming(a, b) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

// The smallest arc of the compass holding every heading, in degrees (null with fewer than two headings)
export function headingSpread(headings) {
  const h = headings.filter((x) => typeof x === "number" && Number.isFinite(x)).map((x) => ((x % 360) + 360) % 360)
    .sort((a, b) => a - b);
  if (h.length < 2) return null;
  const gaps = h.slice(1).map((v, i) => v - h[i]);
  gaps.push(360 - h[h.length - 1] + h[0]);
  return Math.round((360 - Math.max(...gaps)) * 10) / 10;
}

// Flags for the engineer, never a pass or fail on their own
export function integrity(views, earlier = []) {
  const flags = [];
  for (let i = 0; i < views.length; i++) {
    for (let j = i + 1; j < views.length; j++) {
      if (views[i].dhash && views[j].dhash && hamming(views[i].dhash, views[j].dhash) <= SAME_PHOTO_BITS) {
        flags.push(`the ${views[i].view} and ${views[j].view} views look like the same photo`);
      }
    }
  }
  for (const v of views) {
    const hit = earlier.find((e) => v.dhash && e.dhash && hamming(v.dhash, e.dhash) <= SAME_PHOTO_BITS);
    if (hit) {
      flags.push(`the ${v.view} view matches a photo from an earlier check (${hit.element || "element ?"}, ` +
        `${String(hit.created_at || "").slice(0, 10)})`);
    }
  }
  const walk = headingSpread(views.map((v) => v.heading));
  if (walk !== null && views.length >= 3 && walk < MIN_WALK_DEG) {
    flags.push(`the views were taken within ${walk}° of each other: the phone did not walk around the cage`);
  }
  return { flags, walk_deg: walk, ok: flags.length === 0 };
}

// What the worker reads first. Green never means "pour": the engineer still signs off.
export function light(check, retake, flags) {
  const items = check?.checks || [];
  const fails = items.filter((c) => c.status === "fail").length;
  if (fails) {
    const more = fails > 3 ? " · the first 3 are below" : "";
    return { colour: "red", headline: `${fails} thing${fails === 1 ? "" : "s"} to fix before the pour${more}` };
  }
  if (flags.length || retake.length || items.some((c) => c.status === "unknown")) {
    return { colour: "amber", headline: "The engineer needs to look at this one" };
  }
  return { colour: "green", headline: "No faults found: the engineer signs off" };
}

export function actions(check, limit = 3) {
  return (check?.fixes || []).slice(0, limit);
}

// Which pieces an action names ("Add a bar between bars 12 and 9" -> [12, 9]): the marker goes between them
export function actionIds(text) {
  const m = /\b(?:bars?|hook|tie)\s+(\d+(?:\s+and\s+\d+)*)/.exec(text);
  return m ? m[1].match(/\d+/g).map(Number) : [];
}
