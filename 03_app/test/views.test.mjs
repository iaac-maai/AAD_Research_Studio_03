// node --test test/  (no packages needed)
import assert from "node:assert/strict";
import test from "node:test";
import { actionIds, actions, hamming, headingSpread, integrity, light, route } from "../lib/views.js";

test("fingerprint distance", () => {
  assert.equal(hamming("0c1f1c1c1c1e0c1c", "0c1f0c1c1c1e0c0c"), 2);
  assert.equal(hamming("ffffffffffffffff", "0000000000000000"), 64);
});

test("walk-around spread wraps round north", () => {
  assert.equal(headingSpread([350, 10, 40]), 50);
  assert.equal(headingSpread([5]), null);
});

test("same photo, earlier photo and no walk are flagged", () => {
  const v = [{ view: "front", dhash: "0c1f1c1c1c1e0c1c", heading: 10 }, { view: "left", dhash: "0c1f0c1c1c1e0c0c", heading: 12 },
    { view: "right", dhash: "f0e0d0c0b0a09080", heading: 14 }];
  const f = integrity(v, [{ dhash: "f0e0d0c0b0a09081", element: "C2", created_at: "2026-12-01T10:00:00Z" }]).flags.join(" | ");
  assert.match(f, /front and left views look like the same photo/);
  assert.match(f, /right view matches a photo from an earlier check \(C2, 2026-12-01\)/);
  assert.match(f, /did not walk around/);
});

test("traffic light and three actions", () => {
  assert.equal(light({ checks: [{ status: "fail" }] }, [], []).colour, "red");
  assert.equal(light({ checks: [{ status: "pass" }] }, [], ["x"]).colour, "amber");
  assert.equal(light({ checks: [{ status: "pass" }] }, [], []).colour, "green");
  assert.deepEqual(actions({ fixes: ["a", "b", "c", "d"] }), ["a", "b", "c"]);
  assert.deepEqual(actionIds("Add a bar between bars 12 and 9 (gap 301 mm)"), [12, 9]);
  assert.deepEqual(actionIds("Check the 4 extra bars before removing anything"), []);
});

test("route: a fault seen in a second view is an order, a lone unsure one goes to the engineer", () => {
  const front = {
    detections: [{ track_id: 1, conf: 0.9 }, { track_id: 2, conf: 0.3 }, { track_id: 3, conf: 0.35 }],
    check: {
      checks: [
        { check: "bar_count", status: "fail", detail: "found 2 bars, need 3", track_ids: [] },
        { check: "spacing", status: "fail", detail: "gap 160 mm", measured: 160, track_ids: [2, 3] },
        { check: "cover", status: "pass", detail: "ok" },
      ],
      fixes: ["Add 1 bar (found 2, drawing needs 3).", "Move bars 2 and 3 apart."],
    },
  };
  const side = { check: { checks: [{ check: "bar_count", status: "fail" }, { check: "spacing", status: "fail", measured: 60 }] } };
  const r = route(front, [side]);
  assert.deepEqual(r.sure.map((i) => i.check), ["bar_count"]);
  assert.deepEqual(r.unsure.map((i) => i.check), ["spacing"]);
  assert.match(r.unsure[0].why, /seen in 1 of 2 views, model 30% sure/);
  assert.equal(light(front.check, [], [], r).colour, "red");
  assert.deepEqual(actions(front.check, 3, r), ["Add 1 bar (found 2, drawing needs 3)."]);
});

test("route: only unsure faults turn the light amber with no orders; one view alone keeps the old behaviour", () => {
  const front = { detections: [{ track_id: 4, conf: 0.4 }],
    check: { checks: [{ check: "spacing", status: "fail", detail: "gap", track_ids: [4] }], fixes: ["Move bar 4."] } };
  const r = route(front, [{ check: { checks: [] } }]);
  assert.equal(light(front.check, [], [], r).colour, "amber");
  assert.deepEqual(actions(front.check, 3, r), []);
  assert.equal(route(front, []).sure.length, 1);
});
