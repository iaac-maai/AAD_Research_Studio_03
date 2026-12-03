/* dc-lite: a very small runtime for the storyboard's design-component markup.
   It renders the <x-dc> template once, then on every state change updates only
   the attributes and text that use {{holes}}, and re-renders <sc-for>/<sc-if>
   blocks when their data changes. No build step, no dependencies. */
(function () {
  const HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g;
  const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const EVENTS = { onclick: 'click', onscroll: 'scroll', onpointerenter: 'pointerenter', onpointerdown: 'pointerdown', oninput: 'input', onchange: 'change' };

  let pending = false, instance = null, root = null, bindings = [], blocks = [];

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(o) { Object.assign(this.state, typeof o === 'function' ? o(this.state) : o); schedule(); }
  }
  window.DCLogic = DCLogic;

  function schedule() { if (!pending) { pending = true; requestAnimationFrame(update); } }

  // turn a block body into an HTML string for one item, events become data-ev ids
  let evReg = new Map(), evSeq = 0;
  function renderString(tpl, scope) {
    return tpl.replace(/(\s)(on[A-Z]\w*)="\{\{\s*([\w$.]+)\s*\}\}"/g, (m, sp, name, path) => {
      const fn = get(scope, path); const id = 'e' + (evSeq++); evReg.set(id, { type: EVENTS[name.toLowerCase()] || name.slice(2).toLowerCase(), fn });
      return `${sp}data-ev="${id}"`;
    }).replace(HOLE, (m, p) => { const v = get(scope, p); return v == null ? '' : esc(v); });
  }
  function wireEvents(el) {
    el.querySelectorAll('[data-ev]').forEach((n) => {
      const r = evReg.get(n.dataset.ev); if (!r) return; evReg.delete(n.dataset.ev);
      if (typeof r.fn === 'function') n.addEventListener(r.type, r.fn);
      n.removeAttribute('data-ev');
    });
  }
  const sig = (v) => JSON.stringify(v, (k, x) => (typeof x === 'function' ? '' : x));

  function mount(tplHtml, Comp, props) {
    // pull <sc-for>/<sc-if> blocks out into placeholders
    let html = tplHtml.replace(/<sc-(for|if)\s+([^>]*)>([\s\S]*?)<\/sc-\1>/g, (m, kind, attrs, body) => {
      const id = blocks.length;
      const list = (attrs.match(/list="\{\{\s*([\w$.]+)\s*\}\}"/) || [])[1];
      const as = (attrs.match(/as="(\w+)"/) || [])[1];
      const val = (attrs.match(/value="\{\{\s*([\w$.]+)\s*\}\}"/) || [])[1];
      blocks.push({ kind, list, as, val, body, el: null, last: undefined });
      return `<dc-blk data-b="${id}" style="display: contents"></dc-blk>`;
    });
    // park attributes that contain holes so the browser does not try to read "{{...}}"
    html = html.replace(/\s([A-Za-z_:][-\w:.]*)="([^"]*\{\{[^"]*)"/g, (m, name, v) => ` data-dch-${name.toLowerCase()}="${v}"`);
    root.innerHTML = html;
    blocks.forEach((b, i) => { b.el = root.querySelector(`dc-blk[data-b="${i}"]`); });
    // bind attributes and text with holes
    const walk = (n) => {
      if (n.nodeType === 3) { if (HOLE.test(n.data)) bindings.push({ node: n, kind: 'text', tpl: n.data, last: null }); HOLE.lastIndex = 0; return; }
      if (n.nodeType !== 1 || n.tagName === 'DC-BLK') return;
      for (const a of Array.from(n.attributes)) {
        HOLE.lastIndex = 0;
        if (!HOLE.test(a.value)) continue; HOLE.lastIndex = 0;
        if (!a.name.startsWith('data-dch-')) continue;
        const realName = a.name.slice(9), lname = realName;
        if (EVENTS[lname] || /^on/.test(lname)) {
          const path = a.value.replace(/[{}\s]/g, ''); const type = EVENTS[lname] || lname.slice(2);
          n.removeAttribute(a.name);
          n.addEventListener(type, (e) => { const f = get(vals, path); if (typeof f === 'function') f(e); }, { passive: type === 'scroll' });
        } else { n.removeAttribute(a.name); bindings.push({ node: n, kind: 'attr', name: realName, tpl: a.value, last: null }); }
      }
      n.childNodes.forEach(walk);
    };
    root.childNodes.forEach(walk);
    instance = new Comp(props || {});
    update();
  }

  let vals = {};
  function update() {
    pending = false;
    vals = instance.renderVals();
    for (const b of bindings) {
      const v = b.tpl.replace(HOLE, (m, p) => { const x = get(vals, p); return x == null ? '' : x; });
      if (v === b.last) continue; b.last = v;
      if (b.kind === 'text') b.node.data = v; else b.node.setAttribute(b.name, v);
    }
    for (const b of blocks) {
      if (b.kind === 'if') {
        if (get(vals, b.val)) refreshIf(b);
        else if (b.lastHtmlSrc !== '') { b.lastHtmlSrc = ''; b.el.innerHTML = ''; }
      } else {
        const list = get(vals, b.list) || [];
        const s = sig(list);
        if (s === b.last) continue; b.last = s;
        b.el.innerHTML = list.map((it) => renderString(b.body, Object.assign({}, vals, { [b.as]: it }))).join('');
        wireEvents(b.el);
      }
    }
  }
  function refreshIf(b) {
    const html = renderString(b.body, vals);
    if (html !== b.lastHtmlSrc) { b.lastHtmlSrc = html; b.el.innerHTML = html; wireEvents(b.el); }
  }

  window.DCLite = { mount: (el, tpl, Comp, props) => { root = el; mount(tpl, Comp, props); } };
})();
