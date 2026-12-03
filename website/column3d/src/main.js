import { start, TEXT } from './core.js';
const cl = (x) => Math.max(0, Math.min(1, x));
start({ canvas: document.getElementById('view'), assets: window.ASSETS,
  getP: () => { const m = document.documentElement.scrollHeight - innerHeight; return m > 0 ? cl(scrollY / m) : 0; },
  onStage: (k, v) => {
    if (k === 'ready') document.body.classList.add('ready');
    if (k === 'load') document.getElementById('load').textContent = v + '%';
    if (k === 'stage') { const t = TEXT[v];
      document.getElementById('n').textContent = t[0]; document.getElementById('h').textContent = t[1]; document.getElementById('l').textContent = t[2];
      document.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('on', i === v));
      const cap = document.getElementById('cap'); cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); }
  } });
