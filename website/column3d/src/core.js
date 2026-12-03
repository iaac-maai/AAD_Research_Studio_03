import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Blender (x, y, z) -> three (x, z, -y)
const B = (x, y, z) => new THREE.Vector3(x, z, -y);
const BC = 0.1025; // main bar centre offset (m)
const STAGES = [
  { cam: B(-1.1, -2.6, 0.45), tgt: B(0, 0, 0.75), lens: 55 },          // 1 full column
  { cam: B(-0.42, -0.98, 0.80), tgt: B(0, 0, 0.77), lens: 55 },         // 3 zoom into opening
  { cam: B(-BC - 0.53, -BC - 0.53, 0.80), tgt: B(-BC, -BC, 0.77), lens: 50 }, // 4 main bar centred
  { cam: B(-0.42, -0.62, 1.22), tgt: B(-0.02, -0.02, 0.74), lens: 50 },  // 5 top angle on the tie
];
export const TEXT = [
  ['01', 'A column', 'What everyone sees.'],
  ['02', 'Concrete', 'Carries the load. Hides everything else.'],
  ['03', 'Inside', 'The steel cage the camera has to find.'],
  ['04', 'Main bar', 'Vertical steel that holds the column together.'],
  ['05', 'Tie', 'The loop that holds the bars. Both ends bent 135° into the core.'],
];

const cl = (x) => Math.max(0, Math.min(1, x));
const band = (p, a, b) => cl((p - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);

export function start({ canvas: el, assets: A, getP, onStage, offsetWide = true, bg = 0x000000, offsetX = null, onDraw = null }) {
const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(bg);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.copy(B(-1.6, -2.2, 2.6));
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
Object.assign(key.shadow.camera, { left: -0.6, right: 0.6, top: 1.2, bottom: -0.2, near: 0.5, far: 6 });
key.target.position.copy(B(0, 0, 0.75)); scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xffffff, 2.0); rim.position.copy(B(1.0, 2.2, 2.4)); scene.add(rim);
const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.copy(B(2.2, -1.2, 1.2)); scene.add(fill);

const model = new THREE.Group(); scene.add(model);
const pivot = B(0, 0, 0.75);

const tl = new THREE.TextureLoader();
const tex = (u, srgb) => { const t = tl.load(u); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const mats = {
  Concrete: new THREE.MeshStandardMaterial({ map: tex(A.concA, true), normalMap: tex(A.concN), normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.95, metalness: 0, color: 0xc4c4c1 }),
  ConcreteBroken: new THREE.MeshStandardMaterial({ map: tex(A.brokA, true), normalMap: tex(A.brokN), normalScale: new THREE.Vector2(2.0, 2.0), roughness: 1, metalness: 0, color: 0xb0b0ad }),
  Steel: new THREE.MeshStandardMaterial({ color: 0x5e534c, roughness: 0.34, metalness: 0.9 }),
};

let mixer = null, clipDur = 1, ready = false, root = null;
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
loader.load(A.glb, (g) => {
  g.scene.traverse((o) => {
    if (o.isMesh) {
      const n = o.material && o.material.name; if (mats[n]) o.material = mats[n];
      o.castShadow = true; o.receiveShadow = true;
    }
  });
  g.scene.position.sub(pivot); model.position.copy(pivot); model.add(g.scene); root = g.scene;
  mixer = new THREE.AnimationMixer(g.scene);
  g.animations.forEach((c) => { const a = mixer.clipAction(c); a.play(); clipDur = Math.max(clipDur, c.duration); });
  ready = true; onStage && onStage('ready'); draw();
}, (e) => { if (e.total) onStage && onStage('load', Math.round(e.loaded / e.total * 100)); });

let p = 0;
// ---------- drag to rotate (any stage) ----------
let yaw = 0, pitch = 0, tyaw = 0, tpitch = 0, drag = null;
el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: tyaw, pitch: tpitch }; el.setPointerCapture(e.pointerId); document.body.classList.add('dragging'); });
el.addEventListener('pointermove', (e) => { if (!drag) return; tyaw = drag.yaw + (e.clientX - drag.x) * 0.008; tpitch = Math.max(-0.5, Math.min(0.5, drag.pitch + (e.clientY - drag.y) * 0.005)); });
const end = () => { drag = null; document.body.classList.remove('dragging'); };
el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
el.addEventListener('dblclick', () => { tyaw = 0; tpitch = 0; });

function camAt(p) {
  // 0-.12 hold | .12-.42 explode | .42-.58 zoom | .58-.74 turn | .74-.9 rise | .9-1 hold
  const seg = [[0.42, 0.58], [0.58, 0.74], [0.74, 0.9]];
  let i = 0, t = 0;
  for (let k = 0; k < seg.length; k++) { if (p >= seg[k][0]) { i = k; t = ease(band(p, seg[k][0], seg[k][1])); } }
  if (p < seg[0][0]) { i = 0; t = 0; }
  const a = STAGES[i], b = STAGES[i + 1];
  // move around the target on an arc rather than a straight line
  const tgt = a.tgt.clone().lerp(b.tgt, t);
  const va = a.cam.clone().sub(a.tgt), vb = b.cam.clone().sub(b.tgt);
  const sa = new THREE.Spherical().setFromVector3(va), sb = new THREE.Spherical().setFromVector3(vb);
  let dth = sb.theta - sa.theta; if (dth > Math.PI) dth -= 2 * Math.PI; if (dth < -Math.PI) dth += 2 * Math.PI;
  const s = new THREE.Spherical(sa.radius + (sb.radius - sa.radius) * t, sa.phi + (sb.phi - sa.phi) * t, sa.theta + dth * t);
  return { pos: new THREE.Vector3().setFromSpherical(s).add(tgt), tgt, lens: a.lens + (b.lens - a.lens) * t };
}
function stageIndex(p) { return p < 0.12 ? 0 : p < 0.42 ? 1 : p < 0.58 ? 2 : p < 0.74 ? 3 : 4; }

let lastStage = -1;
function draw() {
  const w = el.clientWidth, h = el.clientHeight;
  if (el.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); }
  camera.aspect = w / h;
  const c = camAt(p);
  camera.fov = 2 * Math.atan(18 / c.lens) * 180 / Math.PI * (w / h < 0.9 ? 1.25 : 1);
  if (offsetX !== null) camera.setViewOffset(w, h, w * offsetX, 0, w, h); else if (offsetWide && w / h > 1.1) camera.setViewOffset(w, h, -w * 0.12, 0, w, h); else camera.clearViewOffset();
  camera.position.copy(c.pos); camera.lookAt(c.tgt); camera.updateProjectionMatrix();
  // rotate the model about its own axis, centred on what the camera looks at
  model.rotation.set(0, 0, 0);
  model.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  if (mixer) mixer.setTime(ease(band(p, 0.12, 0.42)) * clipDur * 0.999);
  const si = stageIndex(p);
  if (si !== lastStage) { lastStage = si; onStage && onStage('stage', si); }
  renderer.render(scene, camera);
  if (onDraw && root) {
    model.updateMatrixWorld(true);
    const project = (x, y, z) => { const v = root.localToWorld(B(x, y, z)); const front = v.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3())) > 0; v.project(camera); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, ok: front }; };
    onDraw(project, w, h);
  }
}
function loop() {
  requestAnimationFrame(loop);
  if (!ready) return;
  const np = getP();
  if (np === null) return;            // not visible: skip work
  if (Math.abs(np - p) > 1e-5 || el.clientWidth * renderer.getPixelRatio() !== el.width) { p = np; draw(); }
  const dy = tyaw - yaw, dp = tpitch - pitch;
  if (Math.abs(dy) > 1e-4 || Math.abs(dp) > 1e-4) { yaw += dy * 0.12; pitch += dp * 0.12; draw(); }
}
addEventListener('resize', () => ready && draw());
loop();
}
