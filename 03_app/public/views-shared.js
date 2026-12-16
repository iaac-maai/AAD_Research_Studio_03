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

// Confidence routing: a fault becomes an order for the crew only when it is backed up, either a second view
// shows the same kind of fault, or the model is sure of every piece it names. The rest go to the engineer.
// 0.5: on the real mat (8 Dec), best.onnx gives clear bars 0.5-0.75, median 0.6; at 0.6 only 52% count as sure, at 0.5, 83%.
export const SURE_CONF = 0.5;

// Two views agree on a fault when it is the same check and, if both measured it, about the same number (25%)
function agree(a, b) {
  if (a.check !== b.check) return false;
  const x = Number(a.measured), y = Number(b.measured);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
  return Math.abs(x - y) <= 0.25 * Math.max(Math.abs(x), Math.abs(y), 1);
}

export function route(front, sides = []) {
  const dets = new Map((front?.detections || []).map((d) => [d.track_id, d]));
  const readable = sides.filter((s) => s && !s.error && s.check);
  const sure = [], unsure = [];
  for (const item of (front?.check?.checks || []).filter((c) => c.status === "fail")) {
    const confs = (item.track_ids || []).map((t) => dets.get(t)?.conf).filter(Number.isFinite);
    const conf = confs.length ? Math.min(...confs) : null;
    const seen = readable.filter((s) => (s.check.checks || []).some((c) => c.status === "fail" && agree(c, item))).length;
    const backed = seen > 0 || (conf !== null && conf >= SURE_CONF) || readable.length === 0;
    const why = `seen in ${seen + 1} of ${readable.length + 1} views` + (conf === null ? "" : `, model ${Math.round(conf * 100)}% sure`);
    (backed ? sure : unsure).push({ ...item, conf, seen_in: seen + 1, why });
  }
  return { sure, unsure };
}

// What the worker reads first. Green never means "pour": the engineer still signs off.
export function light(check, retake, flags, routed = null) {
  const items = check?.checks || [];
  const fails = routed ? routed.sure.length : items.filter((c) => c.status === "fail").length;
  if (fails) {
    const more = fails > 3 ? " · the first 3 are below" : "";
    return { colour: "red", headline: `${fails} thing${fails === 1 ? "" : "s"} to fix before the pour${more}` };
  }
  if (flags.length || retake.length || routed?.unsure.length || items.some((c) => c.status === "unknown")) {
    return { colour: "amber", headline: "The engineer needs to look at this one" };
  }
  return { colour: "green", headline: "No faults found: the engineer signs off" };
}

export function actions(check, limit = 3, routed = null) {
  let fixes = check?.fixes || [];
  if (routed) {
    if (!routed.sure.length) return [];
    const doubtful = new Set(routed.unsure.flatMap((u) => u.track_ids || []));
    fixes = fixes.filter((f) => !actionIds(f).some((id) => doubtful.has(id)));
  }
  return fixes.slice(0, limit);
}

// Which pieces an action names ("Add a bar between bars 12 and 9" -> [12, 9]): the marker goes between them
export function actionIds(text) {
  const m = /\b(?:bars?|hook|tie)\s+(\d+(?:\s+and\s+\d+)*)/.exec(text);
  return m ? m[1].match(/\d+/g).map(Number) : [];
}
