// The drawing endpoint with a pretend Workers AI: photo and PDF paths, a scan with no text, and a stuck model
import assert from "node:assert/strict";
import test from "node:test";
import { onRequestPost } from "../functions/api/schedule-from-drawing.js";

const ANSWER = { response: '{"columns":[{"kind":"mat","element":"M1","bar_diameter_mm":6,"bar_spacing_mm":145}]}' };

function post(file, name, type) {
  const form = new FormData();
  form.append("drawing", new Blob([file], { type }), name);
  return new Request("http://x/api/schedule-from-drawing", { method: "POST", body: form });
}

function fakeAI({ markdown = "MAT M1 Ø6 @ 145 both ways", hang = false } = {}) {
  const calls = [];
  return {
    calls,
    toMarkdown: async (files) => { calls.push(["toMarkdown", files[0].name]); return [{ data: markdown }]; },
    run: async (model, input) => {
      calls.push(["run", typeof input.messages[1].content === "string" ? "text" : "image"]);
      if (hang) return new Promise(() => {});
      return ANSWER;
    },
  };
}

test("a photo goes to the vision model as an image", async () => {
  const AI = fakeAI();
  const r = await (await onRequestPost({ request: post(new Uint8Array([0xff, 0xd8, 1, 2]), "d.jpg", "image/jpeg"), env: { AI } })).json();
  assert.deepEqual(AI.calls, [["run", "image"]]);
  assert.equal(r.columns[0].values.bar_spacing_mm, 145);
});

test("a PDF is turned into text, then read as text", async () => {
  const AI = fakeAI();
  const pdf = new TextEncoder().encode("%PDF-1.4 ...");
  const r = await (await onRequestPost({ request: post(pdf, "plan.pdf", "application/pdf"), env: { AI } })).json();
  assert.deepEqual(AI.calls, [["toMarkdown", "plan.pdf"], ["run", "text"]]);
  assert.equal(r.columns[0].kind, "mat");
});

test("a PDF the phone mislabels is still found by its first bytes", async () => {
  const AI = fakeAI();
  await onRequestPost({ request: post(new TextEncoder().encode("%PDF-1.7"), "file", "application/octet-stream"), env: { AI } });
  assert.equal(AI.calls[0][0], "toMarkdown");
});

test("a scanned PDF with no text asks for a photo", async () => {
  const AI = fakeAI({ markdown: "" });
  const r = await (await onRequestPost({ request: post(new TextEncoder().encode("%PDF-1.4"), "scan.pdf", "application/pdf"), env: { AI } })).json();
  assert.equal(r.columns.length, 0);
  assert.match(r.note, /no text/);
  assert.equal(AI.calls.length, 1);
});
