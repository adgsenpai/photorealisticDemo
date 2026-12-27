import { herd } from './springbok.js?v=6';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js?v=2';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js?v=2';
import { ground, river, height } from './terrain.js?v=6';
import { atmosphere } from './atmosphere.js?v=6';
import { creek } from './water.js?v=6';
import { vegetation } from './vegetation.js?v=6';
import { lens } from './lens.js?v=6';

const $ = (id) => document.getElementById(id);
const options = {};
for (const el of document.querySelectorAll('select,input')) {
  const read = () => (options[el.id] = isNaN(+el.value) ? el.value : +el.value);
  el.addEventListener('input', read);
  read();
}
document.querySelectorAll('button svg').forEach((el) => el.setAttribute('viewBox', '0 0 24 24'));
function progress(n, msg) {
  $('progress').value = n;
  $('status').textContent = msg;
}
const renderer = new T.WebGLRenderer({ powerPreference: 'high-performance' });
// The browser chooses the adapter. The same laptop can expose Intel in a
// regular window and NVIDIA under PRIME. Let users override the geometry path.
const gl = renderer.getContext();
const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
const adapter = debugInfo
  ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
  : gl.getParameter(gl.RENDERER);
const detail = new URL(location.href);
const profile = detail.searchParams.get('detail');
const compact =
  profile === 'compact' ||
  (profile !== 'full' &&
    (!debugInfo ||
      /Intel|SwiftShader|llvmpipe|Adreno|Mali|PowerVR|Apple GPU|Radeon\(TM\) Graphics/i.test(adapter)));
const deviceName = adapter
  .replace(/^ANGLE\s*\([^,]+, /, '')
  .replace(/, (OpenGL|D3D|Vulkan).*$/, '')
  .replace(/ Direct3D.*$/, '');
$('device').textContent = deviceName + (compact ? ' · Compact forest' : ' · Full forest');
detail.searchParams.set('detail', compact ? 'full' : 'compact');
$('detail').href = detail.href;
$('detail').textContent = compact
  ? 'Reload with full tree models'
  : 'Reload with compact trees for faster rendering';
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
document.body.append(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  report({ message: 'Graphics context lost. Waiting for recovery…' });
});
renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(53, 1, 0.1, 260);
camera.layers.enable(1);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enabled = false;
controls.enableDamping = true;
controls.maxDistance = 36;
controls.maxPolarAngle = 1.69;
const sky = atmosphere(scene),
  post = lens(renderer, scene, camera, sky, compact);
const maxScale = () => Math.min(1, Math.sqrt((compact ? 810000 : 2304000) / (innerWidth * innerHeight)));
let scale = maxScale(),
  paused = false,
  elapsed = 0,
  travel = 0,
  hours = options.hour;
let lastShadow = -1,
  frameCount = 0,
  lastStats = 0,
  fast = 0;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = options.mode === 'Springbok' ? Math.min(80, Math.max(35, 56 / camera.aspect)) : 53;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  scale = options.quality || maxScale();
  fast = 0;
  post.resize(scale);
}
resize();
addEventListener('resize', resize);
$('quality').addEventListener('input', resize);

const keys = new Set(),
  forward = new T.Vector3(),
  side = new T.Vector3(),
  look = new T.Vector3();
function updateCamera(dt) {
  if (controls.enabled) {
    camera.getWorldDirection(forward);
    side.crossVectors(forward, camera.up).normalize();
    const key = (a, b) => Number(keys.has(a)) - Number(keys.has(b));
    const speed = dt * (keys.has('ShiftLeft') ? 10 : 4);
    const move = forward.multiplyScalar(key('KeyW', 'KeyS')).addScaledVector(side, key('KeyD', 'KeyA'));
    move.y += key('KeyE', 'KeyQ');
    controls.target.addScaledVector(move, speed);
    camera.position.addScaledVector(move, speed);
    controls.update();
    const p = camera.position;
    p.x = T.MathUtils.clamp(p.x, -30, 30);
    p.z = T.MathUtils.clamp(p.z, -38, 38);
    p.y = T.MathUtils.clamp(p.y, Math.max(0.36, height(p.x, p.z) + 0.43), 23);
    return;
  }
  travel += dt * options.speed;
  const a = (travel * Math.PI) / 48 - 0.36;
  if (options.mode === 'Springbok') {
    const drift = Math.sin(a * 0.83);
    camera.position.set(-5.36 + drift * 0.82, 1.29 + 0.11 * Math.sin(a * 1.2), 3.86 + 0.27 * Math.cos(a));
    look.set(-6.31, 1.035, 0.38);
  } else if (options.mode === 'Orbit 360°') {
    const x = 5.65 * Math.sin(a) + 1.25 * Math.exp(-((Math.cos(a) * 3) ** 2)),
      z = 10.6 * Math.cos(a);
    const y = 1.56 + 1.96 * (0.5 - 0.5 * Math.cos(a + 0.52)) + 0.26 * Math.sin(3 * a);
    camera.position.set(x, Math.max(y, height(x, z) + 0.87), z);
    look.set(-0.92 * Math.cos(a), 1.4, 0);
  } else {
    const z = 23 * Math.cos(a + 1.2),
      dz = -Math.sin(a + 1.2);
    const x = river(z) + Math.cos(a + 1.2) * 0.76;
    camera.position.set(x, 1.22 + 1.65 * (1 - dz * dz), z);
    const next = z + dz * 8.6;
    look.set(river(next) - Math.cos(a + 1.2) * 7, 0.83, next);
  }
  camera.lookAt(look);
}
function mode() {
  camera.fov = options.mode === 'Springbok' ? Math.max(35, 56 / camera.aspect) : 53;
  camera.fov = Math.min(80, camera.fov);
  camera.updateProjectionMatrix();
  post.reset();
  lastShadow = -1;
  controls.enabled = options.mode === 'Free explore';
  $('hint').hidden = !controls.enabled;
  $('cam').querySelector('span').textContent = options.mode;
  if (controls.enabled) {
    controls.target.copy(camera.position).addScaledVector(camera.getWorldDirection(forward), 7);
    controls.update();
  }
}
$('mode').addEventListener('input', mode);
$('cam').onclick = () => {
  $('mode').selectedIndex = ($('mode').selectedIndex + 1) % $('mode').options.length;
  $('mode').dispatchEvent(new Event('input'));
};
const panel = document.querySelector('section');
function toggle(open = panel.hidden) {
  panel.hidden = !open;
  $('settings').setAttribute('aria-expanded', String(open));
}
let tab = 'display';
function showTab(id) {
  tab = id;
  document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== id));
  document
    .querySelectorAll('[data-page]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.page === id)));
  panel.scrollTop = 0;
}
for (const button of document.querySelectorAll('[data-page]'))
  button.onclick = () => showTab(button.dataset.page);
$('settings').onclick = () => toggle();
$('sky').onclick = () => {
  showTab('world');
  toggle(true);
};
const presets = {
  Adaptive: [0, 1024, 640, 12, 0.7],
  Performance: [0.67, 1024, 640, 12, 0.7],
  Balanced: [0.85, 2048, 896, 24, 0.9],
  High: [0, 2048, 1152, 24, 1.1],
  Ultra: [1, 4096, 1600, 40, 1.35],
};
function setValue(id, value) {
  $(id).value = value;
  $(id).dispatchEvent(new Event('input'));
}
$('focusMode').addEventListener('input', () => {
  $('focus').disabled = options.focusMode !== 'Manual';
  $('aperture').disabled = options.focusMode === 'Off';
});
$('focus').disabled = true;
let applying = false;
const qualityKeys = ['quality', 'shadows', 'reflection', 'steps', 'ao'];
$('preset').addEventListener('input', () => {
  const values = presets[options.preset];
  if (!values) return;
  const resetting = applying;
  applying = true;
  qualityKeys.forEach((key, i) => setValue(key, values[i]));
  setValue('upscale', 'gsr');
  setValue('aa', 'taa');
  applying = resetting;
});
for (const key of [...qualityKeys, 'upscale', 'aa']) {
  $(key).addEventListener('input', () => {
    if (!applying) $('preset').value = options.preset = 'Custom';
    $('edge').disabled = $('gsrSharp').disabled = options.upscale !== 'gsr';
    post.reset();
  });
}
$('reset').onclick = () => {
  applying = true;
  for (const el of $(tab).querySelectorAll('input,select')) {
    const value =
      el.tagName === 'INPUT'
        ? el.defaultValue
        : ([...el.options].find((o) => o.defaultSelected) || el.options[0]).value;
    setValue(el.id, value);
  }
  if (compact && tab === 'display') setValue('preset', 'Adaptive');
  applying = false;
};
for (const el of document.querySelectorAll('input[type=range]')) {
  const output = document.createElement('output');
  el.before(output);
  const update = () => {
    output.textContent =
      el.id === 'hour'
        ? document.querySelector('time').textContent
        : Number(el.value).toFixed(el.id === 'edge' ? 0 : 2);
  };
  el.addEventListener('input', update);
  update();
}
$('close').onclick = () => toggle(false);
renderer.domElement.addEventListener('pointerdown', () => toggle(false));
$('hour').addEventListener('input', () => {
  hours = options.hour;
  $('rate').value = '0';
  options.rate = 0;
  lastShadow = -1;
});
$('play').onclick = () => {
  paused = !paused;
  $('play').setAttribute('aria-label', paused ? 'Play' : 'Pause');
  $('playIcon').setAttribute('d', paused ? 'M7 5l11 7-11 7Z' : 'M8 5v14M16 5v14');
};
$('full').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
$('capture').onclick = () => {
  post.render(options);
  renderer.domElement.toBlob((blob) => {
    const a = document.createElement('a');
    a.download = 'Stillwater-' + document.querySelector('time').textContent.replace(':', '') + '.png';
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
};
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Escape') toggle(false);
  if (e.target.matches('input,select') && e.code.startsWith('Arrow')) return;
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyH') {
    $('ui').hidden = !$('ui').hidden;
    if ($('ui').hidden) document.activeElement.blur();
  }
  const id = { KeyP: 'capture', KeyC: 'cam', KeyF: 'full', Space: 'play' }[e.code];
  if (id) {
    e.preventDefault();
    $(id).click();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let icon = '';
$('weather').addEventListener('input', () => {
  if (paused) {
    sky.c.rain.value = Number(options.weather === 'Rain');
    sky.c.mist.value = Number(options.weather === 'Mist');
  }
});
function instrumentation(now) {
  const time = Math.floor(hours * 60);
  const text = [Math.floor(time / 60), time % 60].map((n) => String(n).padStart(2, '0')).join(':');
  if (document.querySelector('time').textContent !== text) {
    document.querySelector('time').textContent = text;
    $('hour').value = hours;
    $('hour').previousElementSibling.textContent = text;
  }
  const c = sky.c;
  const next =
    c.rain.value > 0.3 ? 'Rain' : c.mist.value > 0.4 ? 'Mist' : c.day.value < 0.42 ? 'Moon' : 'Sun';
  if (next !== icon) {
    icon = next;
    $('weatherIcon').innerHTML = {
      Rain: '<path d="M6 15a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 0 1 1 7H6Zm2 3-1 2m6-2-1 2m6-2-1 2"/>',
      Mist: '<path d="M5 6h14M2 10h17M6 14h16M4 18h13"/>',
      Moon: '<path d="M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z"/>',
      Sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
    }[next];
  }
  frameCount++;
  if (now - lastStats < 1000) return;
  const fps = (1000 * frameCount) / (now - lastStats);
  $('fps').textContent = Math.round(fps);
  $('stats').textContent =
    post.frame.width +
    ' × ' +
    post.frame.height +
    ' → ' +
    innerWidth +
    ' × ' +
    innerHeight +
    (post.frame.width === innerWidth
      ? ' · Native'
      : options.upscale === 'gsr'
        ? ' · GSR'
        : ' · Bilinear') +
    ' · ' +
    (renderer.info.render.triangles / 1e6).toFixed(2) +
    'M triangles incl. reflections';
  if (!options.quality && !document.hidden && now - lastStats < 1500) {
    const old = scale;
    if (fps < 55) {
      scale = Math.max(
        compact ? Math.min(0.46, 0.78 * maxScale()) : 0.52 * maxScale(),
        scale * (fps < 46 ? 0.84 : 0.94),
      );
      fast = 0;
    } else if (fps < 59) fast = 0;
    else if (++fast >= 5) {
      scale = Math.min(maxScale(), scale + 0.04);
      fast = 0;
    }
    if (scale !== old) post.resize(scale);
  }
  lastStats = now;
  frameCount = 0;
}
async function start() {
  if (compact) setValue('preset', 'Adaptive');
  progress(9, 'Preparing the riverbed');
  const lighting = new RGBELoader().loadAsync('../hdri/je_gray_02_2k_v2.hdr');
  const floor = ground(scene, sky.c, compact);
  const water = creek(scene, sky.c, sky.sun, compact);
  function resources() {
    const sh = sky.sun.shadow;
    if (sh.mapSize.x !== options.shadows) {
      sh.mapSize.setScalar(options.shadows);
      sh.map?.dispose();
      sh.map = null;
      lastShadow = -1;
    }
    water
      .getRenderTarget()
      .setSize(
        options.reflection,
        Math.max(1, Math.round(options.reflection / Math.max(0.85, camera.aspect))),
      );
  }
  $('reflection').addEventListener('input', resources);
  $('shadows').addEventListener('input', resources);
  addEventListener('resize', resources);
  resources();
  const [env, forest, wildlife] = await Promise.all([
    lighting,
    vegetation(
      scene,
      renderer,
      sky.c,
      (n) => progress(16 + n * 7, 'Growing the forest · ' + n + ' / 10'),
      compact,
    ),
    herd(scene, compact),
    floor,
  ]);
  env.mapping = T.EquirectangularReflectionMapping;
  scene.environment = env;
  progress(94, 'Warming up the lighting');
  let previous;
  function tick(now) {
    const dt = previous ? Math.min(0.075, (now - previous) * 0.001) : 0;
    const step = paused ? 0 : dt;
    elapsed += step;
    if (options.rate) hours = (hours + (step * 24) / options.rate) % 24;
    updateCamera(controls.enabled ? dt : step);
    camera.updateMatrixWorld();
    forest(camera);
    wildlife(elapsed, camera);
    sky.update(hours, elapsed, step, options, camera);
    if (
      elapsed - lastShadow >
      (compact ? (options.rate === 30 ? 0.09 : 0.22) : options.rate === 30 ? 0.03 : 0.095)
    ) {
      renderer.shadowMap.needsUpdate = true;
      lastShadow = elapsed;
    }
    post.render(options);
    if (!previous) {
      $('loading').style.display = 'none';
      lastStats = performance.now();
      frameCount = -1;
    }
    previous = now;
    instrumentation(now);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
start();
