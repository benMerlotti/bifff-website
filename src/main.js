import * as THREE from 'three';
import '@fontsource/unifrakturmaguntia';
import '@fontsource/im-fell-english/400-italic.css';
import './style.css';
import { vertexShader, fragmentShader } from './shaders.js';

const PANO_URL = '/pano/alps_field.jpg';
const DEFAULT_HALF_FOV = THREE.MathUtils.degToRad(92);
const MIN_HALF_FOV = THREE.MathUtils.degToRad(55);
const MAX_HALF_FOV = THREE.MathUtils.degToRad(110);
const PITCH_LIMIT = THREE.MathUtils.degToRad(80);

const canvas = document.getElementById('stage');
const hint = document.getElementById('hint');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (err) {
  document.querySelector('h1').classList.remove('visually-hidden');
  throw err;
}
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(dpr());

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const textCanvas = document.createElement('canvas');
const textTexture = new THREE.CanvasTexture(textCanvas);
textTexture.colorSpace = THREE.NoColorSpace;
textTexture.minFilter = THREE.LinearMipmapLinearFilter;

const uniforms = {
  uPano: { value: null },
  uText: { value: textTexture },
  uRes: { value: new THREE.Vector2() },
  uDpr: { value: 1 },
  uCenter: { value: new THREE.Vector2() },
  uRadius: { value: 1 },
  uHalfFov: { value: DEFAULT_HALF_FOV },
  uRight: { value: new THREE.Vector3(1, 0, 0) },
  uUp: { value: new THREE.Vector3(0, 1, 0) },
  uForward: { value: new THREE.Vector3(0, 0, -1) },
  uSunPx: { value: new THREE.Vector2(-9999, -9999) },
  uSunVis: { value: 0 },
  uTime: { value: 0 },
  uFrame: { value: 0 },
  uWeave: { value: new THREE.Vector2() },
  uFade: { value: 0 },
};

const material = new THREE.ShaderMaterial({
  uniforms,
  vertexShader,
  fragmentShader,
  depthTest: false,
  depthWrite: false,
});
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

// -------------------------------------------------------------------- layout
const layout = { cx: 0, cy: 0, radius: 0, titleY: 0, titleSize: 0, w: 0, h: 0 };

function computeLayout() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const portrait = h > w * 1.1;
  const radius = portrait ? Math.min(w * 0.45, h * 0.3) : Math.min(w * 0.36, h * 0.32);
  const titleSize = portrait ? Math.min(w * 0.3, h * 0.13) : Math.min(w * 0.17, h * 0.17);
  const titleBlock = titleSize * 1.25;
  const gap = titleSize * 0.35;
  // centre title + lens as one block, a little above the middle
  const top = Math.max(12, (h - (titleBlock + gap + radius * 2)) * 0.45);
  Object.assign(layout, {
    w,
    h,
    cx: w / 2,
    cy: top + titleBlock + gap + radius, // CSS px from top
    radius,
    titleSize,
    titleY: top + titleSize * 0.55,
  });
}

function drawTitle() {
  const ratio = dpr();
  textCanvas.width = Math.round(layout.w * ratio);
  textCanvas.height = Math.round(layout.h * ratio);
  const ctx = textCanvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, layout.w, layout.h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = `${layout.titleSize}px "UnifrakturMaguntia", serif`;
  // A thin stroke fattens the letters a little, like ink spreading on paper.
  ctx.save();
  ctx.translate(layout.cx, layout.titleY);
  ctx.scale(1.04, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = layout.titleSize * 0.012;
  ctx.strokeText('bifff', 0, 0);
  ctx.fillText('bifff', 0, 0);
  ctx.restore();

  // small ornamental rule under the title
  const ruleY = layout.titleY + layout.titleSize * 0.52;
  const half = layout.titleSize * 0.55;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(layout.cx - half, ruleY, half * 2, Math.max(1, layout.titleSize * 0.012));
  ctx.beginPath();
  ctx.arc(layout.cx, ruleY + 0.5, layout.titleSize * 0.028, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  textTexture.needsUpdate = true;
}

function resize() {
  computeLayout();
  const ratio = dpr();
  renderer.setPixelRatio(ratio);
  renderer.setSize(layout.w, layout.h, false);
  uniforms.uRes.value.set(layout.w * ratio, layout.h * ratio);
  uniforms.uDpr.value = ratio;
  uniforms.uCenter.value.set(layout.cx * ratio, (layout.h - layout.cy) * ratio);
  uniforms.uRadius.value = layout.radius * ratio;
  hint.style.top = `${layout.cy + layout.radius + Math.min(28, Math.max(6, (layout.h - layout.cy - layout.radius) * 0.3))}px`;
  drawTitle();
}

// ------------------------------------------------------------------ view state
const view = {
  yaw: 0,
  pitch: 0.06,
  halfFov: DEFAULT_HALF_FOV,
  vYaw: 0,
  vPitch: 0,
  dragging: false,
  lastX: 0,
  lastY: 0,
  lastMove: 0,
  lastInteract: -Infinity,
};
const sunDir = new THREE.Vector3(0, 1, 0);

function basis() {
  const { yaw, pitch } = view;
  const f = uniforms.uForward.value.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw));
  const r = uniforms.uRight.value.set(Math.cos(yaw), 0, Math.sin(yaw));
  uniforms.uUp.value.crossVectors(r, f);
}

function updateSun() {
  const f = uniforms.uForward.value;
  const r = uniforms.uRight.value;
  const u = uniforms.uUp.value;
  const z = sunDir.dot(f);
  const theta = Math.acos(THREE.MathUtils.clamp(z, -1, 1));
  const rho = theta / view.halfFov;
  const phi = Math.atan2(sunDir.dot(u), sunDir.dot(r));
  const R = uniforms.uRadius.value;
  const c = uniforms.uCenter.value;
  uniforms.uSunPx.value.set(c.x + Math.cos(phi) * rho * R, c.y + Math.sin(phi) * rho * R);
  uniforms.uSunVis.value = 1 - THREE.MathUtils.smoothstep(rho, 0.82, 0.99);
}

// Find the sun in the panorama so the star flare sits on it.
function locateSun(image) {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  let best = 0;
  for (let i = 0; i < data.length; i += 4) best = Math.max(best, data[i] + data[i + 1] + data[i + 2]);
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < h / 2; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i] + data[i + 1] + data[i + 2] >= best * 0.985) {
        sx += x;
        sy += y;
        n++;
      }
    }
  }
  if (!n) return null;
  const lon = ((sx / n + 0.5) / w - 0.5) * Math.PI * 2;
  const lat = (0.5 - (sy / n + 0.5) / h) * Math.PI;
  sunDir.set(Math.cos(lat) * Math.sin(lon), Math.sin(lat), -Math.cos(lat) * Math.cos(lon));
  return { lon, lat };
}

// ------------------------------------------------------------------- input
function sensitivity() {
  return view.halfFov / layout.radius;
}

canvas.addEventListener('pointerdown', (e) => {
  view.dragging = true;
  view.lastX = e.clientX;
  view.lastY = e.clientY;
  view.lastMove = performance.now();
  view.vYaw = 0;
  view.vPitch = 0;
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('dragging');
  hint.classList.remove('show');
});

canvas.addEventListener('pointermove', (e) => {
  if (!view.dragging) return;
  const now = performance.now();
  const dt = Math.max(16, now - view.lastMove) / 1000;
  const dYaw = -(e.clientX - view.lastX) * sensitivity();
  const dPitch = (e.clientY - view.lastY) * sensitivity();
  view.yaw += dYaw;
  view.pitch = THREE.MathUtils.clamp(view.pitch + dPitch, -PITCH_LIMIT, PITCH_LIMIT);
  const maxV = 2.5; // rad/s, so a flick glides instead of spinning
  view.vYaw = THREE.MathUtils.clamp(THREE.MathUtils.lerp(view.vYaw, dYaw / dt, 0.5), -maxV, maxV);
  view.vPitch = THREE.MathUtils.clamp(THREE.MathUtils.lerp(view.vPitch, dPitch / dt, 0.5), -maxV, maxV);
  view.lastX = e.clientX;
  view.lastY = e.clientY;
  view.lastMove = now;
  view.lastInteract = now;
});

function endDrag(e) {
  if (!view.dragging) return;
  view.dragging = false;
  canvas.classList.remove('dragging');
  if (performance.now() - view.lastMove > 80) {
    view.vYaw = 0;
    view.vPitch = 0;
  }
  if (e && canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    view.halfFov = THREE.MathUtils.clamp(view.halfFov * Math.exp(e.deltaY * 0.0012), MIN_HALF_FOV, MAX_HALF_FOV);
    view.lastInteract = performance.now();
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  const step = 0.08;
  if (e.key === 'ArrowLeft') view.vYaw = -step * 12;
  else if (e.key === 'ArrowRight') view.vYaw = step * 12;
  else if (e.key === 'ArrowUp') view.vPitch = step * 8;
  else if (e.key === 'ArrowDown') view.vPitch = -step * 8;
  else return;
  view.lastInteract = performance.now();
});

// -------------------------------------------------------------------- loop
let last = performance.now();
let start = last;
let filmClock = 0;

function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = (now - start) / 1000;

  if (!view.dragging) {
    view.yaw += view.vYaw * dt;
    view.pitch = THREE.MathUtils.clamp(view.pitch + view.vPitch * dt, -PITCH_LIMIT, PITCH_LIMIT);
    const decay = Math.exp(-dt * 3.2);
    view.vYaw *= decay;
    view.vPitch *= decay;
    // idle: a slow drift, as if the camera is being turned by hand
    const idle = THREE.MathUtils.smoothstep((now - view.lastInteract) / 1000, 4, 9);
    if (!reducedMotion) view.yaw += 0.012 * idle * dt;
  }

  basis();
  updateSun();
  uniforms.uHalfFov.value = view.halfFov;

  if (!reducedMotion) {
    uniforms.uTime.value = t;
    filmClock += dt;
    if (filmClock > 1 / 12) {
      filmClock = 0;
      uniforms.uFrame.value = (uniforms.uFrame.value + 1) % 10000;
      const r = dpr();
      uniforms.uWeave.value.set((Math.random() - 0.5) * 0.7 * r, (Math.random() - 0.5) * 0.9 * r);
    }
  }
  uniforms.uFade.value = Math.min(1, uniforms.uFade.value + dt / 2.4);

  renderer.render(scene, camera);
}

// -------------------------------------------------------------------- boot
async function boot() {
  resize();
  window.addEventListener('resize', resize);

  const fontReady = document.fonts
    .load(`100px "UnifrakturMaguntia"`)
    .then(() => document.fonts.load(`italic 16px "IM Fell English"`))
    .catch(() => {});
  const texture = await new THREE.TextureLoader().loadAsync(PANO_URL);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  uniforms.uPano.value = texture;

  const sun = locateSun(texture.image);
  if (sun) {
    // Frame it like an old album cover: sun high on the left, horizon low.
    view.yaw = sun.lon + 0.55;
  }

  await fontReady;
  drawTitle();
  canvas.classList.add('ready');
  renderer.setAnimationLoop(tick);
  setTimeout(() => {
    if (view.lastInteract < 0) hint.classList.add('show');
  }, 2600);
}

boot();
