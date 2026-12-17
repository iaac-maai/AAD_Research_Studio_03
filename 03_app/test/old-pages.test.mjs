// The older pages open the three steps; the engineer's link to one check stays (functions/_middleware.js)
import assert from "node:assert/strict";
import test from "node:test";
import { isOldPage } from "../functions/_middleware.js";

const old = (path, method = "GET") => isOldPage({ method }, new URL(path, "https://app.test"));

test("old pages are closed, the three steps and one check's page are not", () => {
  for (const p of ["/", "/index.html", "/project-new", "/check", "/check.html?project=1"]) assert.ok(old(p), p);
  for (const p of ["/capture", "/capture?demo=off", "/check?check=abc", "/login", "/api/checks", "/style.css"]) assert.ok(!old(p), p);
});
