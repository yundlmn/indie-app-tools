import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createShadow, PHONE } from './phone.js';
import { createBackground, drawnBackgroundCanvas, placeholderScreenCanvas } from './background.js';
import { FOCUS_KEYS, MOTION_DEFAULTS, motionAt, POSE_KEYS, PRESETS, recordingTime, STILL, STOP_KEYS, timelineTime } from './presets.js';
import { customModel, MissingModelError, MODELS, loadGlbPhone } from './glbPhone.js';
import savedModelFiles from 'virtual:phone-models';
import { canExport, exportVideo } from './exporter.js';
import { createFocus } from './focus.js';
import { openFrames } from './frames.js';
import { t, translate } from '../../shared/i18n.js';
import { trackEvent } from '../../shared/stats.js';
import '../../shared/site.js';
import './style.css';

// Output size, switched by Portrait / Square / Landscape.
const FORMATS = { portrait: [1080, 1920], square: [1080, 1080], landscape: [1920, 1080] };
let [OUT_W, OUT_H] = FORMATS.portrait;
const FALLBACK_DURATION = 8;
const FOV = 30;
const PHONE_FILL = 0.7; // phone height as a share of frame height at zoom 1

const $ = (s) => document.querySelector(s);
const canvas = $('#canvas');

// ---------- renderer & scene ----------
// Alpha for transparent PNGs; the video always draws an opaque backdrop.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(OUT_W, OUT_H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight(0xffffff, 1.4);
key.position.set(-12, 22, 30);
scene.add(key);

const camera = new THREE.PerspectiveCamera(FOV, OUT_W / OUT_H, 1, 500);
const baseDistance = PHONE.H / PHONE_FILL / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));

// Phones on stage. Landscape can show up to three, each with its own screen
// recording ("slot"). Slot 0 is the lead: centre with three phones, left with
// two. Layout offsets are added to each phone's preset pose; side phones turn
// in toward the middle.
const LAYOUTS = {
  1: [{ x: 0, z: 0, ry: 0 }],
  2: [
    { x: -5.2, z: 0, ry: 0.18 },
    { x: 5.2, z: 0, ry: -0.18 },
  ],
  3: [
    { x: 0, z: 1.5, ry: 0 },
    { x: -9.5, z: 0, ry: 0.22 },
    { x: 9.5, z: 0, ry: -0.22 },
  ],
};
// Slot positions by phone count (labels in the locale files: ar.slot.*).
const SLOT_LABELS = { 1: [''], 2: ['left', 'right'], 3: ['centre', 'left', 'right'] };
const STAGGER = 0.15; // seconds between phones popping in

const look = { model: 'builtin', variant: 'burgundy' };
let template = null; // the loaded model; template.instance(i) is phone i
let phones = [];

const placeholderTexture = (line) => {
  const tex = new THREE.CanvasTexture(placeholderScreenCanvas(line));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};
const placeholder = placeholderTexture('Drop a screen recording');
const stillPlaceholder = { tex: placeholderTexture('Drop a screenshot'), aspect: 600 / 1302, recording: false };

// A slot: one phone's recording, trim and island setting, and its screenshot
// for image mode.
const slots = [0, 1, 2].map(() => ({
  video: null,
  duration: 0,
  tex: null,
  trimStart: 0,
  trimEnd: 0,
  heal: true,
  screen: { tex: placeholder, aspect: 600 / 1302, recording: false },
  image: null, // { tex, aspect, url }
  el: null,
}));

const shadows = slots.map(() => {
  const s = createShadow();
  scene.add(s);
  return s;
});

const phoneCount = () => (state.format === 'landscape' ? state.count : 1);

// Puts phoneCount() phones of the current model on stage.
function placePhones() {
  for (const p of phones) scene.remove(p.group);
  phones = [];
  if (template) {
    for (let i = 0; i < phoneCount(); i++) {
      const p = template.instance(i);
      scene.add(p.group);
      applySlot(p, slots[i]);
      phones.push(p);
    }
  }
  shadows.forEach((s, i) => (s.visible = i < phones.length));
}

function applySlot(p, slot) {
  const screen = state.mode === 'image' ? (slot.image ?? stillPlaceholder) : slot.screen;
  p.setHeal(slot.heal);
  p.setScreenTexture(screen.tex, screen.aspect, { heal: !!screen.recording });
}

function setSlotScreen(i, tex, aspect, recording) {
  slots[i].screen = { tex, aspect, recording };
  if (phones[i]) applySlot(phones[i], slots[i]);
}

const bg = createBackground();
const focus = createFocus();

// ---------- state ----------
const state = {
  mode: 'video', // or 'image': a still PNG of the posed phone
  preset: PRESETS[0],
  fps: 30,
  playing: true,
  exporting: false,
  clockStart: performance.now(),
  pausedAt: 0,
  scrubbing: false,
  format: 'portrait',
  count: 1, // phones in landscape
  motion: { ...MOTION_DEFAULTS },
  stops: [], // [{ t, values }] sorted by t; see motionAt in presets.js
  still: { ...MOTION_DEFAULTS }, // image mode's pose, kept apart from the video's
  transparent: false, // image mode: leave the background out
  scale: 1, // image mode: 1× or 2× the format's size
  // Where focus keeps sharp: a point on one phone's screen, in the screen's
  // own uv (0–1 from its bottom-left as seen from the front), so it follows
  // the phone around. One spot for the whole video and the image.
  focusSpot: { phone: 0, u: 0.5, v: 0.6 },
  outTrim: { start: 0, end: 0 }, // seconds cut off the exported video's start and end
};

const activeSlots = () => slots.slice(0, phoneCount());
const slotLength = (s) => Math.max(0.5, s.duration - s.trimStart - s.trimEnd);

// The timeline is as long as the longest recording on stage takes to play at
// the chosen speeds; shorter ones hold their last frame.
const duration = () => {
  const lengths = activeSlots()
    .filter((s) => s.video && Number.isFinite(s.duration) && s.duration > 0)
    .map(slotLength);
  return lengths.length ? timelineTime(Math.max(...lengths), state.motion, state.stops) : FALLBACK_DURATION;
};

// The part of the timeline that's exported, [from, to]: the timeline less the
// output trims, at least half a second long.
function outRange() {
  const D = duration();
  const from = Math.min(state.outTrim.start, Math.max(0, D - 0.5));
  return [from, Math.min(D, Math.max(from + 0.5, D - state.outTrim.end))];
}

// Recording seconds played by timeline time t (speed-adjusted).
const playedAt = (t) => recordingTime(t, state.motion, state.stops);

// Timeline time t maps to video time played + trimStart, held at the trimmed end.
const videoTime = (s, t) => Math.min(playedAt(t) + s.trimStart, s.duration - s.trimEnd, s.duration - 0.001);

// The clock runs the timeline; videos follow it. Playback loops over the
// exported part (it starts earlier only if the playhead was put there).
function getTime() {
  if (!state.playing) return state.pausedAt;
  const [from, to] = outRange();
  const t = (performance.now() - state.clockStart) / 1000;
  return t < to ? t : from + ((t - from) % (to - from));
}

function setTime(t) {
  state.pausedAt = t;
  state.clockStart = performance.now() - t * 1000;
  syncVideos(t, true);
}

// Keeps each video on the timeline: playing while the timeline plays, paused
// on its last frame once past its end, and re-seeked if it drifts.
function syncVideos(t, exact = false) {
  const rate = motionAt(t, state.motion, state.stops).rate;
  for (const s of activeSlots()) {
    const v = s.video;
    if (!v || !Number.isFinite(v.duration)) continue;
    const target = videoTime(s, t);
    const ended = playedAt(t) + s.trimStart >= v.duration - s.trimEnd;
    const run = state.playing && !ended;
    if (v.playbackRate !== rate) v.playbackRate = rate;
    if (run && v.paused) v.play().catch(() => {});
    if (!run && !v.paused) v.pause();
    const tolerance = exact || !run ? 0.02 : 0.15;
    if (!v.seeking && Math.abs(v.currentTime - target) > tolerance) v.currentTime = target;
  }
}

function play() {
  if (state.mode === 'image') return;
  state.clockStart = performance.now() - state.pausedAt * 1000;
  state.playing = true;
  syncPlayButton();
}

function pause() {
  state.pausedAt = getTime();
  state.playing = false;
  for (const s of slots) s.video?.pause();
  syncPlayButton();
}

function restart() {
  setTime(outRange()[0]);
  play();
}

// ---------- drawing ----------
// Phone i runs the preset STAGGER × i seconds late (and finishes on time),
// so they pop in one after another. The lead phone sets the camera and
// backdrop moves. Image mode poses every phone at rest instead.
function draw(t) {
  const still = state.mode === 'image';
  const m = still ? state.still : motionAt(t, state.motion, state.stops);
  const D = duration();
  const rad = THREE.MathUtils.degToRad;
  const layout = LAYOUTS[phones.length] ?? LAYOUTS[1];
  const lead = still ? STILL : state.preset.at(t, D, m);
  phones.forEach((p, i) => {
    const delay = i * STAGGER;
    const s = i === 0 || still ? lead : state.preset.at(Math.max(0, t - delay), Math.max(0.5, D - delay), m);
    const L = layout[i];
    const px = s.px + m.x + L.x;
    const py = s.py + m.y;
    const pz = s.pz + L.z;
    p.group.position.set(px, py, pz);
    p.group.rotation.set(s.rx + rad(m.tilt), s.ry + rad(m.turn) + L.ry, s.rz + rad(m.roll));
    fitShadow(shadows[i], p.group.rotation);
    shadows[i].position.set(px * 0.9, py - 0.9, pz - 4);
  });
  camera.position.set(0, 0, (baseDistance * lead.zoom) / m.size);
  camera.lookAt(0, 0, 0);
  bg.update(OUT_W / OUT_H, lead.bgx, lead.bgy);

  renderer.clear();
  if (!(still && state.transparent)) bg.render(renderer);
  renderer.clearDepth();
  renderer.render(scene, camera);
  if (m.focus > 0) drawFocus(m);
}

// Blurs the frame outside the focus spot. The circle is sized to the phone,
// so it grows and shrinks as the phone comes closer or moves away, and the
// blur fades out while the screen is turned away from the camera.
const focusPoint = new THREE.Vector3();
const toCamera = new THREE.Vector3();
const screenNormal = new THREE.Vector3();
function drawFocus(m) {
  const p = phones[state.focusSpot.phone] ?? phones[0];
  if (!p) return;
  p.screenPoint(state.focusSpot.u, state.focusSpot.v, focusPoint);
  screenNormal.set(0, 0, 1).applyQuaternion(p.group.quaternion);
  toCamera.subVectors(camera.position, focusPoint);
  const dist = toCamera.length();
  const facing = THREE.MathUtils.smoothstep(screenNormal.dot(toCamera) / dist, 0.05, 0.35);
  const strength = m.focus * facing;
  if (strength <= 0.001) return;
  focusPoint.project(camera);
  const radius = (m.focusSize * PHONE.W) / (2 * dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  focus.render(renderer, { x: (focusPoint.x + 1) / 2, y: (focusPoint.y + 1) / 2, radius, strength });
}

// The shadow is a flat soft patch behind the phone. Shape it like the phone's
// outline as the camera sees it: narrow when the phone turns edge-on, short
// when it tips forward, and tilted with its roll.
const axisX = new THREE.Vector3();
const axisY = new THREE.Vector3();
function fitShadow(shadow, rotation) {
  axisX.set(1, 0, 0).applyEuler(rotation);
  axisY.set(0, 1, 0).applyEuler(rotation);
  const along = Math.hypot(axisY.x, axisY.y);
  shadow.scale.set(Math.max(0.12, Math.hypot(axisX.x, axisX.y)), Math.max(0.12, along), 1);
  shadow.rotation.z = along > 1e-3 ? Math.atan2(-axisY.x, axisY.y) : 0;
}

function tick() {
  if (state.exporting) {
    // The export draws its own frames.
  } else if (state.mode === 'image') {
    draw(0);
  } else {
    const t = getTime();
    syncVideos(t);
    draw(t);
    if (!state.scrubbing) $('#scrub').value = String(Math.round((t / duration()) * 1000));
    $('#time').textContent = `${fmt(t)} / ${fmt(duration())}`;
    syncStops(t);
  }
  requestAnimationFrame(tick);
}

const fmt = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- inputs ----------
function setupDrop(el, onFile) {
  const input = el.querySelector('input');
  input.addEventListener('change', () => input.files[0] && onFile(input.files[0]));
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('is-over');
  });
  el.addEventListener('dragleave', () => el.classList.remove('is-over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('is-over');
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  });
}

function setDropText(el, title, sub) {
  el.querySelector('strong').textContent = title;
  el.querySelector('span').textContent = sub;
  el.classList.add('is-filled');
}

// Backgrounds: drawn Light and Dark, plus "Yours" once an image is added.
const BACKGROUNDS = { custom: null };
let bgRequest = 0;

function markBackground(id) {
  $('#bg-pick')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('is-active', b.dataset.bg === id));
}

function selectBackground(id) {
  const request = ++bgRequest;
  if (id !== 'custom') {
    const c = drawnBackgroundCanvas(id);
    bg.setTexture(new THREE.CanvasTexture(c), c.width / c.height);
    markBackground(id);
    return Promise.resolve(c);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (request !== bgRequest) return;
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      bg.setTexture(tex, img.naturalWidth / img.naturalHeight);
      markBackground(id);
      resolve(img);
    };
    img.onerror = () => request === bgRequest && reject(new Error('Unreadable image'));
    img.src = BACKGROUNDS.custom;
  });
}

$('#bg-pick').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.exporting) return;
  selectBackground(b.dataset.bg).catch(() => setStatus(t('ar.err.bgLoad'), true));
});

setupDrop($('#drop-bg'), (file) => {
  if (!file.type.startsWith('image/')) return setStatus(t('ar.err.notImage'), true);
  if (state.exporting) return;
  const url = URL.createObjectURL(file);
  const previous = BACKGROUNDS.custom;
  BACKGROUNDS.custom = url;
  selectBackground('custom')
    .then((img) => {
      if (previous) URL.revokeObjectURL(previous);
      $('#bg-pick [data-bg="custom"]').hidden = false;
      $('#drop-bg .drop-thumb').style.backgroundImage = `url(${url})`;
      setDropText($('#drop-bg'), file.name, `${img.naturalWidth} × ${img.naturalHeight}`);
    })
    .catch(() => {
      BACKGROUNDS.custom = previous;
      URL.revokeObjectURL(url);
      setStatus(t('ar.err.imageRead'), true);
    });
});
selectBackground('light');

// Screen recordings: one panel block per slot, shown for the phones on stage.
function buildSlotUi(i) {
  const el = document.createElement('div');
  el.className = 'slot';
  el.innerHTML = `
    <h3 class="slot-label"></h3>
    <label class="drop slot-image image-only">
      <input type="file" accept="image/*" hidden />
      <div class="drop-thumb drop-thumb--video"></div>
      <div class="drop-text">
        <strong data-i18n="ar.dropScreenshot"></strong>
        <span data-i18n="ar.screenshotHint"></span>
      </div>
    </label>
    <div class="video-only">
    <label class="drop slot-video">
      <input type="file" accept="video/*" hidden />
      <div class="drop-thumb drop-thumb--video"></div>
      <div class="drop-text">
        <strong data-i18n="ar.dropVideo"></strong>
        <span data-i18n="ar.videoHint"></span>
      </div>
    </label>
    <div class="trim">
      <label><span data-i18n="ar.trimStart"></span> <input type="number" data-trim="start" min="0" step="0.1" value="0.0" /> <span data-i18n="ar.seconds"></span></label>
      <label><span data-i18n="ar.trimEnd"></span> <input type="number" data-trim="end" min="0" step="0.1" value="0.0" /> <span data-i18n="ar.seconds"></span></label>
    </div>
    <label class="toggle">
      <input type="checkbox" data-heal checked />
      <span data-i18n="ar.heal"></span>
    </label>
    </div>`;
  translate(el);
  setupDrop(el.querySelector('.slot-video'), (file) => loadVideoFile(file, i));
  setupDrop(el.querySelector('.slot-image'), (file) => loadImageFile(file, i));
  for (const input of el.querySelectorAll('[data-trim]')) {
    input.addEventListener('change', () => {
      setTrim(i, Number(el.querySelector('[data-trim="start"]').value) || 0, Number(el.querySelector('[data-trim="end"]').value) || 0);
      renderStops();
      restart();
    });
  }
  el.querySelector('[data-heal]').addEventListener('change', (e) => {
    slots[i].heal = e.target.checked;
    phones[i]?.setHeal(slots[i].heal);
  });
  $('#slots').append(el);
  return el;
}
slots.forEach((s, i) => (s.el = buildSlotUi(i)));

// Shows one block per phone on stage, labelled by position when there are several.
function syncSlotUi() {
  const n = phoneCount();
  slots.forEach((s, i) => {
    s.el.hidden = i >= n;
    const label = s.el.querySelector('.slot-label');
    label.textContent = SLOT_LABELS[n][i] ? t(`ar.slot.${SLOT_LABELS[n][i]}`) : '';
    label.hidden = n < 2;
  });
}

function loadVideoFile(file, i) {
  if (!file.type.startsWith('video/') && !/\.(mov|mp4|m4v|webm)$/i.test(file.name)) {
    return setStatus(t('ar.err.notVideo'), true);
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = URL.createObjectURL(file);
  video.load();
  // Export unloads the preview video (see openDecoders), which isn't an error.
  // A recording that already loaded only fails when export unloads or reloads
  // it (iOS can still be releasing the export's decoder), so retry quietly.
  video.onerror = () => {
    if (state.exporting) return;
    if (slots[i].video === video) return retryPreview(slots[i]);
    const e = video.error;
    setStatus(`${t('ar.err.decode')}${e ? ` (${e.code}${e.message ? `: ${e.message}` : ''})` : ''}`, true);
  };
  // Metadata, not loadeddata: iOS Safari doesn't load frames of a video that
  // isn't playing, so loadeddata never fires there. Size and duration are all
  // this needs; the texture fills in once syncVideos starts playback. Once
  // only: export unloads and reloads the video, which fires it again.
  video.addEventListener('loadedmetadata', () => {
    const slot = slots[i];
    if (slot.video) {
      slot.video.pause();
      URL.revokeObjectURL(slot.video.src);
      URL.revokeObjectURL(slot.firstUrl);
    }
    slot.tex?.dispose();

    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    slot.video = video;
    // Kept here because export unloads the video, which clears its duration.
    slot.duration = video.duration;
    slot.file = file;
    slot.firstUrl = video.src;
    slot.retries = 0;
    slot.tex = tex;
    setSlotScreen(i, tex, video.videoWidth / video.videoHeight, true);
    // iOS recordings open and close with the expanded recording island.
    const ios = /^ScreenRecording/i.test(file.name);
    setTrim(i, ios ? 1 : 0, ios ? 0.6 : 0);
    setOutTrim(0, 0);

    const drop = slot.el.querySelector('.slot-video');
    const thumb = drop.querySelector('.drop-thumb');
    thumb.replaceChildren();
    const mini = document.createElement('video');
    // The #t fragment shows that frame without seeking, which iOS Safari
    // won't do for a video that hasn't loaded data.
    mini.src = `${video.src}#t=0.5`;
    mini.muted = true;
    mini.playsInline = true;
    mini.preload = 'metadata';
    thumb.append(mini);
    setDropText(drop, file.name, `${fmt(video.duration)} · ${video.videoWidth} × ${video.videoHeight}`);
    setStatus(formatLine());
    renderStops();
    restart();
  }, { once: true });
}

// Screenshots for image mode, one per phone.
function loadImageFile(file, i) {
  if (!file.type.startsWith('image/')) return setStatus(t('ar.err.notImage'), true);
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const slot = slots[i];
    if (slot.image) {
      slot.image.tex.dispose();
      URL.revokeObjectURL(slot.image.url);
    }
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    slot.image = { tex, aspect: img.naturalWidth / img.naturalHeight, url };
    if (phones[i]) applySlot(phones[i], slot);
    const drop = slot.el.querySelector('.slot-image');
    drop.querySelector('.drop-thumb').style.backgroundImage = `url(${url})`;
    setDropText(drop, file.name, `${img.naturalWidth} × ${img.naturalHeight}`);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    setStatus(t('ar.err.imageRead'), true);
  };
  img.src = url;
}

// Trim: the slot plays [trimStart, duration - trimEnd] of its video.
function setTrim(i, start, end) {
  const s = slots[i];
  const d = s.video ? s.duration : 0;
  s.trimStart = Math.min(Math.max(0, start), Math.max(0, d - 1));
  s.trimEnd = Math.min(Math.max(0, end), Math.max(0, d - s.trimStart - 1));
  s.el.querySelector('[data-trim="start"]').value = s.trimStart.toFixed(1);
  s.el.querySelector('[data-trim="end"]').value = s.trimEnd.toFixed(1);
}

$('#bg-blur').addEventListener('change', (e) => bg.setBlur(e.target.checked));

// Phone models. The bundled built-in always works; the others appear once
// their files are in public/app-reveal/models/ or added from disk. Colour ids are
// shared, so switching models keeps the colour.
const ALL_MODELS = { ...MODELS };
const modelFiles = {}; // `${model}/${variant}` → URL of a file we know is there
const loadedFiles = {}; // URL → loading phone
let userPickedModel = false;

const modelSeg = $('#model');
modelSeg.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.exporting) return;
  userPickedModel = true;
  selectModel(b.dataset.model);
});

const variantsWithFiles = (id) =>
  ALL_MODELS[id].bundled
    ? Object.keys(ALL_MODELS[id].variants)
    : Object.keys(ALL_MODELS[id].variants).filter((v) => modelFiles[`${id}/${v}`]);

// Model and colour names as shown: built-in and colour names are translated,
// file-based models keep their own name.
const COLOURS = ['burgundy', 'glacier', 'black', 'silver'];
const modelLabel = (id) => (id === 'builtin' ? t('ar.model.builtin') : ALL_MODELS[id].label);
const colourLabel = (id, variant) => (COLOURS.includes(id) ? t(`ar.color.${id}`) : variant.label);

function renderModelSwitch() {
  const ids = Object.keys(ALL_MODELS).filter((id) => variantsWithFiles(id).length);
  modelSeg.replaceChildren(
    ...ids.map((id) => {
      const b = document.createElement('button');
      b.dataset.model = id;
      b.textContent = modelLabel(id);
      b.classList.toggle('is-active', id === look.model);
      return b;
    }),
  );
  modelSeg.hidden = ids.length < 2;
}

function selectModel(id) {
  const spec = ALL_MODELS[id];
  look.model = id;
  renderModelSwitch();
  $('#model-credit').textContent = spec.credit ? t('ar.credit', spec.credit) : '';
  const ids = variantsWithFiles(id);
  buildSwatches(spec, ids);
  if (!ids.length) return; // files not found yet; keep the chosen colour
  return selectVariant(ids.includes(look.variant) ? look.variant : ids.includes(spec.defaultVariant) ? spec.defaultVariant : ids[0]);
}

async function selectVariant(id) {
  look.variant = id;
  swatchesEl.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('is-active', x.dataset.id === id));
  const model = look.model;
  const spec = ALL_MODELS[model];
  const url = spec.bundled ? spec.variants[id].url : modelFiles[`${model}/${id}`];
  loadedFiles[url] ??= loadGlbPhone(spec, url);
  const loading = t('ar.loadingModel');
  const prev = $('#status').textContent;
  setStatus(loading);
  try {
    const p = await loadedFiles[url];
    if (look.model === model && look.variant === id) {
      p.setTint(spec.variants[id].tint);
      if (template !== p) {
        template = p;
        placePhones();
      }
    }
    if ($('#status').textContent === loading) setStatus(prev === loading || !prev ? formatLine() : prev);
  } catch (err) {
    delete loadedFiles[url];
    if (err instanceof MissingModelError) return setStatus(t('ar.err.modelFile', { file: spec.variants[id].url }), true);
    console.error(err);
    setStatus(t('ar.err.model', { error: err.message }), true);
  }
}

// A model file, saved in public/app-reveal/models/ or added from disk. Files named like
// a known model's colour (iphone-18-pro-max-black.glb) join that model; any
// other file becomes a model of its own. Returns [model id, colour id].
function addModelFile(name, url) {
  for (const [id, spec] of Object.entries(MODELS)) {
    if (spec.bundled) continue;
    for (const [v, variant] of Object.entries(spec.variants)) {
      if (variant.url === `/app-reveal/models/${name}`) {
        modelFiles[`${id}/${v}`] = url;
        return [id, v];
      }
    }
  }
  const id = `file:${name}`;
  ALL_MODELS[id] = customModel(name);
  modelFiles[`${id}/default`] = url;
  return [id, 'default'];
}

for (const name of savedModelFiles) {
  if (!Object.values(MODELS).some((m) => m.bundled && Object.values(m.variants).some((v) => v.url === `/app-reveal/models/${name}`))) {
    addModelFile(name, `/app-reveal/models/${name}`);
  }
}

// Prefer a real model as soon as one is available, unless the user chose.
function modelFilesChanged() {
  const real = Object.keys(ALL_MODELS).find((id) => !ALL_MODELS[id].bundled && variantsWithFiles(id).length);
  if (real && !userPickedModel) return selectModel(real);
  selectModel(look.model);
}

// "Replace with your own .glb": loads straight from disk and switches to it.
const addInput = $('#add-model input');
addInput.addEventListener('change', () => {
  const [file] = addInput.files;
  addInput.value = '';
  if (!file || state.exporting) return;
  if (!file.name.toLowerCase().endsWith('.glb')) return setStatus(t('ar.err.notGlb'), true);
  const [id, variant] = addModelFile(file.name, URL.createObjectURL(file));
  look.variant = variant;
  userPickedModel = true;
  selectModel(id);
});

// Presets
const presetsEl = $('#presets');
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.className = 'preset';
  b.dataset.id = p.id;
  b.innerHTML = '<strong></strong><span></span>';
  b.querySelector('strong').textContent = t(`ar.preset.${p.id}`);
  b.querySelector('span').textContent = t(`ar.preset.${p.id}.desc`);
  b.addEventListener('click', () => {
    state.preset = p;
    presetsEl.querySelectorAll('.preset').forEach((x) => x.classList.toggle('is-active', x === b));
    syncMotionRows();
    restart();
  });
  presetsEl.append(b);
}
presetsEl.firstElementChild.classList.add('is-active');

// ---------- adjust motion ----------
const deg = (v) => `${Math.round(v)}°`;
const MOTION_CONTROLS = [
  // Labels are in the locale files: ar.slider.<key>.
  { key: 'turn', min: -45, max: 45, step: 1, fmt: deg },
  { key: 'tilt', min: -30, max: 30, step: 1, fmt: deg },
  { key: 'roll', min: -20, max: 20, step: 1, fmt: deg },
  { key: 'x', min: -4, max: 4, step: 0.1, fmt: (v) => v.toFixed(1) },
  { key: 'y', min: -6, max: 6, step: 0.1, fmt: (v) => v.toFixed(1) },
  { key: 'size', min: 0.6, max: 1.4, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'speed', min: 0.5, max: 2, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'sway', min: 0, max: 2, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'spins', min: 0.25, max: 2.25, step: 0.25, fmt: (v) => v.toFixed(2), only: 'spin' },
  { key: 'rate', min: 0.25, max: 4, step: 0.25, fmt: (v) => `${v}×` },
  // In the Focus section.
  { key: 'focus', min: 0, max: 1, step: 0.01, fmt: (v) => (v > 0 ? `${Math.round(v * 100)}%` : t('ar.off')), section: 'focus' },
  { key: 'focusSize', min: 0.1, max: 0.8, step: 0.01, fmt: (v) => `${Math.round(v * 200)}%`, section: 'focus' },
];
// Landscape has room to slide the phone much further sideways.
const X_RANGE = { portrait: 4, square: 7, landscape: 14 };
const MOTION_KEY = 'app-reveal:motion';
const STOPS_KEY = 'app-reveal:stops';
const STILL_KEY = 'app-reveal:still';
const FOCUS_SPOT_KEY = 'app-reveal:focus-spot';
const STOP_SNAP = 0.1; // seconds: a playhead this close to a stop is on it
const motionEl = $('#motion');
const motionRows = {};
let lastStopUi = null; // see syncStops

const currentMotion = () => (state.mode === 'image' ? state.still : motionAt(getTime(), state.motion, state.stops));
const stopNear = (t) => state.stops.find((s) => Math.abs(s.t - t) <= STOP_SNAP);

// With stops, a pose or recording-speed change belongs to the stop at the
// playhead (made there if needed, and playback pauses so it stays put).
// Without stops, and for intro speed/sway/spins, it applies to the whole
// video. Image mode has its own pose.
function setMotion(key, value, save = true) {
  const c = MOTION_CONTROLS.find((x) => x.key === key);
  const v = Math.min(c.max, Math.max(c.min, value));
  if (state.mode === 'image') {
    state.still[key] = v;
  } else if (state.stops.length && STOP_KEYS.includes(key)) {
    if (state.playing) pause();
    const now = getTime();
    let stop = stopNear(now);
    if (!stop) stop = addStop(now);
    else if (stop.t !== now) setTime(stop.t);
    stop.values[key] = v;
  } else if (key === 'rate') {
    // Keep the recording where it is; the playhead moves to match.
    const played = playedAt(getTime());
    state.motion.rate = v;
    setTime(timelineTime(played, state.motion, state.stops));
  } else {
    state.motion[key] = v;
  }
  showMotion(key, v);
  if (key === 'rate' && state.mode === 'video') timingChanged();
  if (save) saveMotion();
}

// After the recording speed changes the video's length: stop markers and the
// size line.
function timingChanged() {
  renderStops();
  const status = $('#status').textContent;
  if (/^\d+ × \d+ ·/.test(status)) setStatus(formatLine());
}

function showMotion(key, v) {
  const c = MOTION_CONTROLS.find((x) => x.key === key);
  const row = motionRows[key];
  row.shown = v;
  row.input.value = String(v);
  row.out.textContent = c.fmt(v);
  row.el.classList.toggle('is-changed', v !== MOTION_DEFAULTS[key]);
}

function saveMotion() {
  try {
    localStorage.setItem(MOTION_KEY, JSON.stringify(state.motion));
    localStorage.setItem(STOPS_KEY, JSON.stringify(state.stops));
    localStorage.setItem(STILL_KEY, JSON.stringify(state.still));
    localStorage.setItem(FOCUS_SPOT_KEY, JSON.stringify(state.focusSpot));
  } catch {}
}

for (const c of MOTION_CONTROLS) {
  const el = document.createElement('label');
  el.className = 'slider';
  el.title = t('ar.dblclickReset');
  el.innerHTML = `<span></span><input type="range" min="${c.min}" max="${c.max}" step="${c.step}" /><output></output>`;
  el.querySelector('span').textContent = t(`ar.slider.${c.key}`);
  const input = el.querySelector('input');
  const out = el.querySelector('output');
  input.addEventListener('input', () => setMotion(c.key, Number(input.value)));
  el.addEventListener('dblclick', () => setMotion(c.key, MOTION_DEFAULTS[c.key]));
  motionRows[c.key] = { el, input, out };
  (c.section === 'focus' ? $('#focus') : motionEl).append(el);
}

// Image mode shows only the pose.
function syncMotionRows() {
  for (const c of MOTION_CONTROLS) {
    motionRows[c.key].el.hidden =
      state.mode === 'image' ? ![...POSE_KEYS, ...FOCUS_KEYS].includes(c.key) : c.only && c.only !== state.preset.id;
  }
}

// Resets the motion; focus has its own Off.
$('#motion-reset').addEventListener('click', () => {
  if (state.mode === 'video') state.stops = [];
  for (const c of MOTION_CONTROLS) if (!c.section) setMotion(c.key, MOTION_DEFAULTS[c.key], false);
  renderStops();
  saveMotion();
});

{
  let saved = null;
  let stops = null;
  let still = null;
  let spot = null;
  try {
    saved = JSON.parse(localStorage.getItem(MOTION_KEY) || 'null');
    stops = JSON.parse(localStorage.getItem(STOPS_KEY) || 'null');
    still = JSON.parse(localStorage.getItem(STILL_KEY) || 'null');
    spot = JSON.parse(localStorage.getItem(FOCUS_SPOT_KEY) || 'null');
  } catch {}
  if ([spot?.phone, spot?.u, spot?.v].every(Number.isFinite)) state.focusSpot = { phone: spot.phone, u: spot.u, v: spot.v };
  for (const c of MOTION_CONTROLS) {
    const v = Number(saved?.[c.key]);
    setMotion(c.key, Number.isFinite(v) ? v : MOTION_DEFAULTS[c.key], false);
    const sv = Number(still?.[c.key]);
    state.still[c.key] = Number.isFinite(sv) ? Math.min(c.max, Math.max(c.min, sv)) : MOTION_DEFAULTS[c.key];
  }
  if (Array.isArray(stops)) {
    state.stops = stops
      .filter((s) => Number.isFinite(s?.t) && POSE_KEYS.every((k) => Number.isFinite(s.values?.[k])))
      // Stops saved before recording speed or focus existed get the defaults.
      .map((s) => ({
        t: s.t,
        values: Object.fromEntries(STOP_KEYS.map((k) => [k, Number.isFinite(s.values[k]) ? s.values[k] : MOTION_DEFAULTS[k]])),
      }))
      .sort((a, b) => a.t - b.t);
  }
}

// ---------- stops ----------
// A stop holds the pose (turn, tilt, roll, x, y, size) at one moment, and the
// recording speed from there on; the phone glides between stops. A new stop
// starts from the pose and speed at that time.
function addStop(t) {
  const m = currentMotion();
  const stop = { t, values: Object.fromEntries(STOP_KEYS.map((k) => [k, m[k]])) };
  state.stops.push(stop);
  state.stops.sort((a, b) => a.t - b.t);
  renderStops();
  return stop;
}

// Removing the last stop keeps its pose and focus as the whole-video setting
// (the speed before it already is).
function removeStop(stop) {
  if (state.stops.length === 1) for (const k of [...POSE_KEYS, ...FOCUS_KEYS]) state.motion[k] = stop.values[k];
  state.stops = state.stops.filter((s) => s !== stop);
  if (!state.stops.length) for (const k of STOP_KEYS) showMotion(k, state.motion[k]);
  renderStops();
}

$('#stop-toggle').addEventListener('click', () => {
  if (state.exporting) return;
  pause();
  const t = getTime();
  const near = stopNear(t);
  if (near) removeStop(near);
  else addStop(t);
  saveMotion();
});

// Also run whenever the video's length may have changed, so it redraws the
// output trims too.
function renderStops() {
  renderOutTrim();
  const D = duration();
  $('#stops').replaceChildren(
    ...state.stops.map((stop) => {
      const b = document.createElement('button');
      b.className = 'stop';
      b.title = t('ar.stopMarkerTitle');
      b.style.setProperty('--p', Math.min(1, stop.t / D));
      b.addEventListener('pointerdown', (e) => startStopDrag(e, stop, b));
      return b;
    }),
  );
  lastStopUi = null;
}

// Press a stop to jump to it; drag to move it along the timeline.
function startStopDrag(e, stop, el) {
  if (state.exporting) return;
  e.preventDefault();
  pause();
  setTime(stop.t);
  el.setPointerCapture(e.pointerId);
  const track = $('#stops').getBoundingClientRect();
  const thumb = parseFloat(getComputedStyle($('.timeline')).getPropertyValue('--thumb'));
  const move = (ev) => {
    const p = Math.min(1, Math.max(0, (ev.clientX - track.left - thumb / 2) / (track.width - thumb)));
    stop.t = p * duration();
    el.style.setProperty('--p', p);
    setTime(stop.t);
  };
  const end = () => {
    el.removeEventListener('pointermove', move);
    state.stops.sort((a, b) => a.t - b.t);
    saveMotion();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end, { once: true });
  el.addEventListener('pointercancel', end, { once: true });
}

// Per frame: highlight the stop under the playhead, follow the pose on the
// sliders while stops animate it, and say what an edit will change.
function syncStops(time) {
  const m = state.stops.length ? motionAt(time, state.motion, state.stops) : null;
  if (m) for (const k of STOP_KEYS) if (motionRows[k].shown !== m[k]) showMotion(k, m[k]);
  const near = stopNear(time);
  const ui = `${state.stops.length}|${near ? state.stops.indexOf(near) : -1}|${near ? '' : time.toFixed(1)}`;
  if (ui === lastStopUi) return;
  lastStopUi = ui;
  $('#stops')
    .querySelectorAll('.stop')
    .forEach((el, i) => el.classList.toggle('is-active', state.stops[i] === near));
  const btn = $('#stop-toggle');
  btn.textContent = near ? t('ar.stopRemove') : t('ar.stopAdd');
  btn.title = near ? t('ar.stopRemoveTitle') : t('ar.stopAddTitle');
  $('#motion-scope').textContent = !state.stops.length
    ? t('ar.scope.whole')
    : near
      ? t('ar.scope.editing', { t: near.t.toFixed(1) })
      : t('ar.scope.adds', { t: time.toFixed(1) });
}

// Direct manipulation on the preview: drag to angle, Shift-drag to move,
// scroll to resize, click or tap the screen to place the focus spot.
// Sensitivity is set so the phone roughly follows the cursor. On phones the
// page scrolls over the preview (touch-action: pan-y in style.css), so a
// vertical swipe scrolls and a sideways one turns the phone.
const VIEW_H = PHONE.H / PHONE_FILL; // world units visible top-to-bottom at zoom 1
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state.exporting || !e.isPrimary) return;
  drag = {
    x: e.clientX,
    y: e.clientY,
    move: e.shiftKey,
    start: { ...currentMotion() },
    // Pixels a press may wander and still be a tap; fingers wander more.
    slop: e.pointerType === 'touch' ? 10 : 4,
    active: false,
  };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || !e.isPrimary) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < drag.slop) return;
    drag.active = true;
    canvas.classList.add('is-dragging');
  }
  const r = canvas.getBoundingClientRect();
  const dx = (e.clientX - drag.x) / r.width;
  const dy = (e.clientY - drag.y) / r.height;
  if (drag.move) {
    setMotion('x', drag.start.x + (dx * VIEW_H * OUT_W) / OUT_H, false);
    setMotion('y', drag.start.y - dy * VIEW_H, false);
  } else {
    setMotion('turn', drag.start.turn + dx * 120, false);
    setMotion('tilt', drag.start.tilt + dy * 80, false);
  }
});
const endDrag = () => {
  if (!drag) return;
  drag = null;
  canvas.classList.remove('is-dragging');
  saveMotion();
};
canvas.addEventListener('pointerup', (e) => {
  if (drag && !drag.active && e.isPrimary) placeFocus(e);
  endDrag();
});
// The browser took the gesture over to scroll the page: undo whatever the
// first few pixels of it turned.
canvas.addEventListener('pointercancel', () => {
  if (drag?.active) for (const k of drag.move ? ['x', 'y'] : ['turn', 'tilt']) setMotion(k, drag.start[k], false);
  endDrag();
});

// A click or tap on a phone's screen moves the focus spot there, while
// focus is on.
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
function placeFocus(e) {
  if (!(currentMotion().focus > 0)) return;
  const r = canvas.getBoundingClientRect();
  pointerNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointerNdc, camera);
  let best = null;
  phones.forEach((p, i) => {
    const [hit] = raycaster.intersectObject(p.screenMesh, false);
    if (hit?.uv && (!best || hit.distance < best.hit.distance)) best = { hit, i };
  });
  if (!best) return;
  state.focusSpot = { phone: best.i, u: best.hit.uv.x, v: best.hit.uv.y };
  saveMotion();
}
canvas.addEventListener(
  'wheel',
  (e) => {
    if (state.exporting) return;
    e.preventDefault();
    setMotion('size', currentMotion().size * Math.exp(-e.deltaY * 0.0015));
  },
  { passive: false },
);

// Colour swatches for the selected model (only colours it has files for)
const swatchesEl = $('#swatches');
function buildSwatches(spec, ids) {
  swatchesEl.replaceChildren();
  for (const id of ids) {
    const v = spec.variants[id];
    if (v.swatch === undefined) continue; // single-file model, nothing to pick
    const b = document.createElement('button');
    b.className = 'swatch';
    b.dataset.id = id;
    b.title = colourLabel(id, v);
    b.style.setProperty('--c', `#${v.swatch.toString(16).padStart(6, '0')}`);
    b.innerHTML = '<i></i><span></span>';
    b.querySelector('span').textContent = colourLabel(id, v);
    b.addEventListener('click', () => !state.exporting && selectVariant(id));
    swatchesEl.append(b);
  }
}
modelFilesChanged();

// FPS
$('#fps').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.exporting) return;
  state.fps = Number(b.dataset.fps);
  $('#fps').querySelectorAll('button').forEach((x) => x.classList.toggle('is-active', x === b));
});

// Portrait / Square / Landscape. Every visit starts in portrait with one phone.
function formatLine() {
  const n = phoneCount();
  const phonesNote = n > 1 ? ` · ${t('ar.phones', { n })}` : '';
  if (state.mode === 'image') return `${OUT_W * state.scale} × ${OUT_H * state.scale} · PNG${phonesNote}`;
  const hasVideo = activeSlots().some((s) => s.video);
  const [from, to] = outRange();
  return `${OUT_W} × ${OUT_H} · H.264${phonesNote}${hasVideo || to - from < duration() ? ` · ${fmt(to - from)}` : ''}`;
}

// ---------- output trim ----------
// Cuts seconds off the start and end of the exported video (the recordings'
// own trims cut the recordings instead). The cut parts are shaded on the
// timeline.
function setOutTrim(start, end) {
  state.outTrim = { start: Math.max(0, start) || 0, end: Math.max(0, end) || 0 };
  renderStops();
  const [from, to] = outRange();
  const t = getTime();
  if (t < from || t > to) setTime(from);
  const status = $('#status').textContent;
  if (!status || /^\d+ × \d+ ·/.test(status)) setStatus(formatLine());
}

// Shows the trims in effect, which the video's length may have clamped.
function renderOutTrim() {
  const D = duration();
  const [from, to] = outRange();
  $('#out-start').value = from.toFixed(1);
  $('#out-end').value = (D - to).toFixed(1);
  const timeline = $('.timeline');
  timeline.style.setProperty('--from', from / D);
  timeline.style.setProperty('--to', to / D);
}

for (const input of [$('#out-start'), $('#out-end')]) {
  input.addEventListener('change', () => setOutTrim(Number($('#out-start').value), Number($('#out-end').value)));
}
$('#out-start-here').addEventListener('click', () => !state.exporting && setOutTrim(getTime(), state.outTrim.end));
$('#out-end-here').addEventListener('click', () => !state.exporting && setOutTrim(state.outTrim.start, duration() - getTime()));

function setFormat(id) {
  state.format = FORMATS[id] ? id : 'portrait';
  [OUT_W, OUT_H] = FORMATS[state.format];
  renderer.setSize(OUT_W, OUT_H, false);
  camera.aspect = OUT_W / OUT_H;
  camera.updateProjectionMatrix();
  $('.canvas-wrap').style.setProperty('--ar', OUT_W / OUT_H);
  $('#format')
    .querySelectorAll('button')
    .forEach((x) => x.classList.toggle('is-active', x.dataset.format === state.format));
  const x = MOTION_CONTROLS.find((c) => c.key === 'x');
  x.min = -X_RANGE[state.format];
  x.max = X_RANGE[state.format];
  motionRows.x.input.min = x.min;
  motionRows.x.input.max = x.max;
  showMotion('x', currentMotion().x);
  $('#count').hidden = state.format !== 'landscape';
  stageChanged();
}

// Phones in landscape: 1, 2 or 3.
function setCount(n) {
  state.count = [1, 2, 3].includes(n) ? n : 1;
  $('#count')
    .querySelectorAll('button')
    .forEach((x) => x.classList.toggle('is-active', Number(x.dataset.count) === state.count));
  stageChanged();
}

// "1 phone", "2 phones"… in the interface language (plural forms differ).
for (const b of $('#count').querySelectorAll('button')) b.textContent = t('ar.phones', { n: Number(b.dataset.count) });

$('#count').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.exporting) return;
  setCount(Number(b.dataset.count));
});

// After the number of phones on stage changes: phones, recording blocks,
// timeline length and the size line. Recordings taken off stage stop playing.
function stageChanged() {
  placePhones();
  slots.slice(phoneCount()).forEach((s) => s.video?.pause());
  syncSlotUi();
  renderStops();
  setTime(Math.min(getTime(), duration()));
  // Refresh the size line, but leave other messages (errors, loading) alone.
  const status = $('#status').textContent;
  if (!status || /^\d+ × \d+ ·/.test(status)) setStatus(formatLine());
}

$('#format').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.exporting) return;
  setFormat(b.dataset.format);
});

setCount(1);
setFormat('portrait');
renderStops();

// Transport
function syncPlayButton() {
  const btn = $('#play');
  btn.textContent = state.playing ? t('ar.pause') : t('ar.play');
  btn.setAttribute('aria-label', btn.textContent);
}
$('#play').addEventListener('click', () => (state.playing ? pause() : play()));
const scrub = $('#scrub');
scrub.addEventListener('pointerdown', () => {
  state.scrubbing = true;
  pause();
});
scrub.addEventListener('input', () => setTime((Number(scrub.value) / 1000) * duration()));
scrub.addEventListener('pointerup', () => (state.scrubbing = false));
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.target === document.body && state.mode === 'video') {
    e.preventDefault();
    state.playing ? pause() : play();
  }
});

// ---------- video / image ----------
// Image mode swaps the recordings for screenshots, the animation for a still
// pose and the MP4 for a PNG. Panel parts marked video-only / image-only are
// shown by the body class.
function setMode(id) {
  if (state.exporting) return;
  state.mode = id === 'image' ? 'image' : 'video';
  const still = state.mode === 'image';
  document.body.classList.toggle('is-image', still);
  $('#mode')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('is-active', b.dataset.mode === state.mode));
  if (still) pause();
  else play();
  syncPlayButton();
  phones.forEach((p, i) => applySlot(p, slots[i]));
  syncMotionRows();
  const m = currentMotion();
  for (const c of MOTION_CONTROLS) showMotion(c.key, m[c.key]);
  lastStopUi = null;
  $('#export').textContent = exportLabel();
  // A PNG needs no video encoder, so that warning is for video mode only.
  const status = $('#status').textContent;
  if (!status || /^\d+ × \d+ ·/.test(status) || status === t('ar.err.previewOnly')) {
    if (!still && !canExport()) setStatus(t('ar.err.previewOnly'), true);
    else setStatus(formatLine());
  }
  // Remember the mode in the address, so a reload or a shared link keeps it.
  const url = new URL(location.href);
  if (still) url.searchParams.set('mode', 'image');
  else url.searchParams.delete('mode');
  history.replaceState(null, '', url);
}

const exportLabel = () => (state.mode === 'image' ? t('ar.exportImage') : t('ar.exportBtn'));

$('#mode').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setMode(b.dataset.mode);
});

$('#bg-none').addEventListener('change', (e) => {
  state.transparent = e.target.checked;
  document.body.classList.toggle('is-transparent', state.transparent);
});

$('#scale').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.exporting) return;
  state.scale = Number(b.dataset.scale);
  $('#scale').querySelectorAll('button').forEach((x) => x.classList.toggle('is-active', x === b));
  setStatus(formatLine());
});

// ---------- export ----------
function setStatus(msg, isError = false) {
  const el = $('#status');
  el.textContent = msg;
  el.classList.toggle('is-error', isError);
}

function seekVideo(video, t) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    video.addEventListener(
      'seeked',
      () => {
        // Wait for the decoded frame to be presented, with a fallback.
        if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(finish);
        setTimeout(finish, 120);
      },
      { once: true },
    );
    video.currentTime = t;
  });
}

// Export reads each recording with its own decoder (frames.js) and uploads
// its frames straight to the phone's screen texture; browsers that can't
// upload a VideoFrame get them drawn into a canvas first (slow on iOS).
// Recordings it can't read are seeked frame by frame instead, which is much
// slower but always works.
// ?debug: how each recording was read in the last export.
const exportPaths = [];
const debug = new URLSearchParams(location.search).has('debug');
const onePixel = new Uint8Array(4);

// ?debug: where an export's time went, in ms per frame. frames: reading the
// recordings; draw: setting up the 3D scene; gpu: waiting for the GPU to
// draw it (measuring this stalls the pipeline a little); capture: the canvas into a VideoFrame and the encode call; encode: waiting
// for the encoder to catch up.
function exportReport(stats, total, count) {
  const per = (ms) => ((ms ?? 0) / count).toFixed(1);
  const steps = ['frames', 'draw', 'gpu', 'capture', 'encode'].map((k) => `${k} ${per(stats[k])}`).join(', ');
  return `${(total / 1000).toFixed(1)} s, ${per(total)} ms/frame (${steps}) · ${exportPaths.filter(Boolean).join('; ') || 'no recording'}`;
}

async function openDecoders() {
  exportPaths.length = 0;
  return Promise.all(
    activeSlots().map(async (s, i) => {
      if (!s.file || !phones[i]) return null;
      let source;
      try {
        source = await openFrames(s.file);
      } catch (err) {
        console.warn(`Export: seeking ${s.file.name} frame by frame (${err.message})`);
        exportPaths[i] = `seeking (${err.message})`;
        return null;
      }
      let first = null;
      try {
        first = await source.frameAt(videoTime(s, 0));
      } catch {}
      const direct = !!first && canUploadFrame(first);
      exportPaths[i] = `decoder ${source.codec} → ${direct ? 'texture' : 'canvas'}`;
      let c = null;
      let tex;
      if (direct) {
        // Uploaded as is, top row first; the screen material flips it.
        tex = new THREE.Texture();
        tex.flipY = false;
      } else {
        c = document.createElement('canvas');
        c.width = source.width;
        c.height = source.height;
        tex = new THREE.CanvasTexture(c);
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      // No mipmaps, like the preview's VideoTexture: the island patch samples
      // its edges at a different mip level than the pixels beside them, which
      // shows the patch's outline.
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      phones[i].setScreenTexture(tex, source.width / source.height, { heal: true });
      // Unload the preview's <video> meanwhile: iOS has few hardware decoders
      // and the paused player holding one can fail the export's, or lose its own.
      s.video.removeAttribute('src');
      s.video.load();
      return { source, direct, canvas: c, ctx: c?.getContext('2d'), tex, drawn: null };
    }),
  );
}

// Whether WebGL here takes a decoded frame as a texture source, tried with a
// real frame the way three.js uploads an sRGB texture.
function canUploadFrame(frame) {
  const gl = renderer.getContext();
  const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
  const tex = gl.createTexture();
  let ok = false;
  try {
    while (gl.getError() !== gl.NO_ERROR);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.SRGB8_ALPHA8, frame.displayWidth, frame.displayHeight);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame);
    ok = gl.getError() === gl.NO_ERROR;
  } catch {}
  gl.bindTexture(gl.TEXTURE_2D, previous);
  gl.deleteTexture(tex);
  return ok;
}

function closeDecoders(decoded) {
  decoded.forEach((d, i) => {
    if (!d) return;
    d.source.close();
    d.tex.dispose();
    slots[i].retries = 0;
    reloadPreview(slots[i]);
    if (phones[i]) applySlot(phones[i], slots[i]);
  });
}

// A fresh URL each time: iOS Safari refuses to load a blob URL a second time
// (MEDIA_ERR_SRC_NOT_SUPPORTED). The first one stays for the thumbnail.
function reloadPreview(slot) {
  const v = slot.video;
  if (v.src !== slot.firstUrl) URL.revokeObjectURL(v.src);
  v.src = URL.createObjectURL(slot.file);
  v.load();
}

// Tries the reload again a few times, each a little later; gives up silently,
// since the export it followed has already been saved.
function retryPreview(slot) {
  if (!slot.file || slot.retries >= 3) return console.warn('Preview video could not be reloaded');
  slot.retries = (slot.retries ?? 0) + 1;
  const v = slot.video;
  setTimeout(() => slot.video === v && !state.exporting && reloadPreview(slot), 400 * slot.retries);
}

const download = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

// Image mode: one frame at 1× or 2× the format's size, as a PNG. Transparent
// leaves the backdrop out; the phone's shadow stays, half see-through.
async function exportImage() {
  if (!template) return setStatus(t('ar.err.modelLoading'), true);
  state.exporting = true;
  renderer.setSize(OUT_W * state.scale, OUT_H * state.scale, false);
  try {
    draw(0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(`${OUT_W * state.scale} × ${OUT_H * state.scale} is too large for this browser`);
    const name = `app-reveal-${state.format}${state.transparent ? '-transparent' : ''}${state.scale > 1 ? `@${state.scale}x` : ''}.png`;
    download(blob, name);
    setStatus(t('ar.saved', { file: name, mb: (blob.size / 1e6).toFixed(1) }));
  } catch (err) {
    console.error(err);
    setStatus(t('ar.failed', { error: err.message }), true);
  } finally {
    renderer.setSize(OUT_W, OUT_H, false);
    state.exporting = false;
  }
}

let abort = null;
$('#export').addEventListener('click', async () => {
  if (state.exporting) {
    abort?.abort();
    return;
  }
  if (state.mode === 'image') return exportImage();
  if (!canExport()) return setStatus(t('ar.err.noEncoder'), true);
  if (!template) return setStatus(t('ar.err.modelLoading'), true);

  const btn = $('#export');
  const bar = $('#progress > div');
  const wasPlaying = state.playing;
  const resumeAt = getTime();
  pause();
  state.exporting = true;
  abort = new AbortController();
  btn.textContent = t('ar.cancel');
  btn.classList.add('is-busy');
  $('#progress').classList.add('is-on');
  document.body.classList.add('is-exporting');
  const [from, to] = outRange();
  const D = to - from;
  let decoded = [];
  const stats = {};
  const started = performance.now();

  try {
    setStatus(t('ar.preparing'));
    decoded = await openDecoders();
    const blob = await exportVideo({
      width: OUT_W,
      height: OUT_H,
      fps: state.fps,
      duration: D,
      signal: abort.signal,
      stats,
      renderFrame: async (frameTime) => {
        const t = from + frameTime;
        let t0 = performance.now();
        await Promise.all(
          activeSlots().map(async (s, i) => {
            if (!s.video) return;
            const d = decoded[i];
            if (d) {
              const frame = await d.source.frameAt(videoTime(s, t));
              if (frame && frame !== d.drawn) {
                if (d.direct) d.tex.image = frame;
                else d.ctx.drawImage(frame, 0, 0, d.canvas.width, d.canvas.height);
                d.tex.needsUpdate = true;
                d.drawn = frame;
              }
            } else {
              await seekVideo(s.video, videoTime(s, t));
              s.tex.needsUpdate = true;
            }
          }),
        );
        stats.frames = (stats.frames ?? 0) + performance.now() - t0;
        t0 = performance.now();
        draw(t);
        stats.draw = (stats.draw ?? 0) + performance.now() - t0;
        if (debug) {
          // Wait for the GPU, so its time shows here rather than in capture.
          t0 = performance.now();
          renderer.getContext().readPixels(0, 0, 1, 1, WebGL2RenderingContext.RGBA, WebGL2RenderingContext.UNSIGNED_BYTE, onePixel);
          stats.gpu = (stats.gpu ?? 0) + performance.now() - t0;
        }
        return canvas;
      },
      onProgress: (p) => {
        bar.style.width = `${(p * 100).toFixed(1)}%`;
        setStatus(t('ar.rendering', { p: Math.round(p * 100) }));
      },
    });
    const name = `app-reveal-${state.preset.id}-${state.format}.mp4`;
    download(blob, name);
    setStatus(t('ar.saved', { file: name, mb: (blob.size / 1e6).toFixed(1) }));
    if (debug) setStatus(`${$('#status').textContent} · ${exportReport(stats, performance.now() - started, Math.round(D * state.fps))}`);
    trackEvent('video');
  } catch (err) {
    if (err.name === 'AbortError') setStatus(t('ar.cancelled'));
    else {
      console.error(err);
      setStatus(t('ar.failed', { error: err.message }), true);
    }
  } finally {
    closeDecoders(decoded);
    state.exporting = false;
    abort = null;
    btn.textContent = exportLabel();
    btn.classList.remove('is-busy');
    $('#progress').classList.remove('is-on');
    bar.style.width = '0%';
    document.body.classList.remove('is-exporting');
    setTime(resumeAt);
    if (wasPlaying) play();
  }
});

if (!canExport()) setStatus(t('ar.err.previewOnly'), true);
setMode(new URLSearchParams(location.search).get('mode'));

// Debug: ?preset=side&model=builtin&finish=glacier&t=1.2 freezes the preview on one frame.
const params = new URLSearchParams(location.search);
const urlPreset = PRESETS.find((p) => p.id === params.get('preset'));
if (urlPreset) presetsEl.querySelector(`[data-id="${urlPreset.id}"]`).click();
if (params.has('finish')) look.variant = params.get('finish');
if (params.get('model') in ALL_MODELS) userPickedModel = true;
selectModel(params.get('model') in ALL_MODELS ? params.get('model') : look.model);
if (params.has('t')) {
  pause();
  setTime(Number(params.get('t')));
}

syncPlayButton();
tick();
