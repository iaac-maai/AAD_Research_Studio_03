import { start } from './core.js';
const cl = (x) => Math.max(0, Math.min(1, x));
const lerp = (x, a, b, pa, pb) => pa + (pb - pa) * cl((x - a) / (b - a));
function deepFind(root) {
  const hit = root.querySelector && root.querySelector('#ce-col3d'); if (hit) return hit;
  const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
  for (const n of all) { if (n.shadowRoot) { const f = deepFind(n.shadowRoot); if (f) return f; } }
  for (const f of document.querySelectorAll('iframe')) { try { const d = f.contentDocument; if (d && d !== root) { const g = deepFind(d); if (g) return g; } } catch (e) {} }
  return null;
}
const up = (n) => n.parentElement || (n.parentNode && n.parentNode.host) || null;
function boot() {
  const c = deepFind(document);
  if (!c || c.dataset.on) return false;
  c.dataset.on = '1';
  let sc = up(c); while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = up(sc);
  console.log('[col3d] canvas found, scroller', !!sc);
  const lab = c.parentNode.querySelector ? c.parentNode.querySelector('#ce-col3d-lab') : null;
  const ctx = lab && lab.getContext('2d');
  const BC = 0.1025, TC = 0.12, R = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const SETS = {
    bar: { name: 'bar', pts: R.map(([a, b]) => [a * BC, b * BC, 0.86]) },
    stirrup: { name: 'stirrup', pts: [0.56, 0.77, 0.98].map((z) => [0, -TC, z]) },
    hook: { name: 'hook_135', pts: [[-TC, -TC, 0.56], [TC, -TC, 0.77], [TC, TC, 0.98]] },
  };
  const SHOW = [[], [], ['bar'], ['stirrup'], ['zone'], ['hook'], ['bar', 'stirrup', 'hook']];
  const stageOf = () => { if (!sc) return 0; const v = sc.scrollTop / 800 - 3.6; return Math.min(6, Math.max(0, Math.floor((v - 10.8) / 0.5))); };
  const drawLabels = (project, w, h) => {
    if (!ctx) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (lab.width !== Math.round(w * dpr)) { lab.width = Math.round(w * dpr); lab.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ededea'; ctx.fillStyle = '#ededea'; ctx.lineWidth = 1.5;
    ctx.font = "400 12px 'Archivo', sans-serif";
    const tag = (x, y, text) => { // leader line out to the left, label at its end
      const lx = x - 70, ly = y - 34;
      ctx.beginPath(); ctx.moveTo(x - 7, y - 4); ctx.lineTo(lx + 4, ly); ctx.lineTo(lx - 30, ly); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(text.toUpperCase().split('').join(String.fromCharCode(8202)), lx - 36, ly + 4);
    };
    for (const k of SHOW[stageOf()]) {
      if (k === 'zone') {
        const a = project(TC + 0.02, -TC, 0.56), b = project(TC + 0.02, -TC, 0.77);
        if (!a.ok || !b.ok) continue;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + 10, a.y); ctx.lineTo(b.x + 10, b.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.textAlign = 'left'; ctx.fillText('S = TIE SPACING', Math.max(a.x, b.x) + 18, (a.y + b.y) / 2 + 4);
        continue;
      }
      const set = SETS[k]; let first = null;
      for (const p of set.pts) {
        const q = project(p[0], p[1], p[2]); if (!q.ok) continue;
        ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(q.x, q.y, 2, 0, Math.PI * 2); ctx.fill();
        if (!first || q.x < first.x) first = q;
      }
      if (first) tag(first.x, first.y, set.name);
    }
  };
  start({ canvas: c, bg: 0x0e0e0e, offsetX: 0.17, onDraw: drawLabels, assets: { glb: '/_blob/5f78a0afdb090a9f733690b734057e12', concA: '/_blob/50cd98d3a5bd8527ebe18708101a2b70', concN: '/_blob/4e3074d9671e7bafaab2c460212aa9f2', brokA: '/_blob/d5d6b765accb20c277f76de96fb1f8b1', brokN: '/_blob/38e8000be040dd913faff4d23e2684c4' }, offsetWide: false,
    getP: () => {
      if (!sc) return 0;
      const v = sc.scrollTop / 800 - 3.6;          // story time in the column section
      if (v < 10.4 || v > 14.6) return null;         // section hidden: no rendering
      if (v > 12.8) return 0.92 + 0.0002 * Math.floor((v - 10.8) / 0.5);   // held view; nudge so labels refresh per step
      // follows the text: column, concrete, main bars, ties, then hold
      return v < 11.3 ? lerp(v, 10.8, 11.3, 0, 0.12) : v < 11.8 ? lerp(v, 11.3, 11.8, 0.12, 0.42)
        : v < 12.3 ? lerp(v, 11.8, 12.3, 0.42, 0.74) : lerp(v, 12.3, 12.8, 0.74, 0.92);
    } });
  return true;
}
setInterval(() => { boot(); }, 300);
console.log('[col3d] embed loaded');
