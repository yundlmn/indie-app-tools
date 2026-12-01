import { t } from '../../shared/i18n.js';
import '../../shared/site.js';
import { trackEvent } from '../../shared/stats.js';
import { opaquePng, text, zip } from '../../shared/files.js';
import { DEVICES } from './devices.js';
import { CAROUSEL, FORMATS, MAX_SLIDES } from './mode.js';
import { pdf } from '../../shared/pdf.js';
import { DEFAULT_POSE, newCarousel, newId, newProject, newSlide, PRESETS } from './presets.js';
import { FONTS, renderSlide } from './render.js';
import { EMOJIS, stickerAt, SYMBOLS } from './stickers.js';
import { store } from './store.js';
import './style.css';

const $ = (s) => document.querySelector(s);
const THUMB_W = 520; // slide previews render at this width (shown at half)

// ---------- state ----------
const state = { project: null, selected: 0, phone3d: null, sticker: null, stickerTab: 'emoji' };
const images = new Map(); // image id → ImageBitmap
const project = () => state.project;
const slide = () => project().slides[state.selected];

// Per-slide settings. A slide's own value wins; otherwise the project's (the
// one "Apply to all slides" sets) is used. Editing gives the selected slide
// its own value.
const STYLE = ['bg', 'text', 'preset'];
const POSE = ['layout', 'scale', 'tilt', 'yaw', 'pitch'];
const PER_SLIDE = [...STYLE, ...POSE];
const own = (k) => slide()[k] ?? project()[k];
const bg = () => own('bg');
const txt = () => own('text');
// Changing the background or text gives the slide its own copy, no longer a preset.
function editStyle(key, fn) {
  const s = slide();
  s[key] ??= structuredClone(project()[key]);
  fn(s[key]);
  s.preset = ''; // '' (not null), so the project's preset doesn't show through
}
const editBg = (fn) => editStyle('bg', fn);
const editText = (fn) => editStyle('text', fn);
function applyToAll(keys) {
  const p = project();
  const s = slide();
  for (const k of keys) {
    if (s[k] != null) p[k] = structuredClone(s[k]);
    for (const other of p.slides) delete other[k];
  }
  changed({ controls: true });
}
// A new slide starts out looking like the last one.
function nextSlide() {
  const p = project();
  const last = p.slides.at(-1);
  const s = newSlide(t, p.slides.length);
  for (const k of PER_SLIDE) if (last?.[k] != null) s[k] = structuredClone(last[k]);
  return s;
}
const imagesInUse = (p) => [p.bg.image, ...p.slides.flatMap((s) => [s.image, s.bg?.image])].filter(Boolean);

async function loadImage(id) {
  if (!id || images.has(id)) return;
  const blob = await store.loadImage(id);
  if (blob) images.set(id, await createImageBitmap(blob));
}

async function addImage(file) {
  const bitmap = await createImageBitmap(file);
  const id = newId();
  images.set(id, bitmap);
  await store.saveImage(id, file);
  return id;
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
}
function flush() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = 0;
  store.saveProject(project());
  store.prune(new Set(imagesInUse(project())));
}
// Leaving the page (closing, reloading, switching tabs) saves right away.
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());

// Everything that changes the slides goes through here.
let frame = 0;
function changed({ persist = true, controls = false } = {}) {
  if (persist) save();
  if (controls) syncControls();
  if (!frame) frame = requestAnimationFrame(draw);
}

function setStatus(msg) {
  $('#status').textContent = msg;
}

// ---------- 3D (loaded on demand) ----------
// The model's license (CC BY) asks for credit where the images are published.
const CREDIT_3D = { model: 'iPhone 18 Pro Max', author: 'Ranguel', license: 'CC BY 4.0' };
let loading3d = null;
function ensure3d() {
  loading3d ??= import('./phone3d.js')
    .then((m) => m.createPhone3d())
    .then((p) => {
      state.phone3d = p;
      changed({ persist: false, controls: true });
    })
    .catch((err) => {
      loading3d = null;
      $('#mode-hint').textContent = t('sf.3dFailed', { error: err.message });
    });
  $('#mode-hint').hidden = false;
  $('#mode-hint').textContent = t('sf.3dLoading');
  return loading3d;
}
const uses3d = () => project().mode === '3d' && project().device === 'iphone';

// ---------- the slides ----------
// The size slides are shown and exported at: the carousel format, or the
// device's first (required) store size.
const slideSize = () => (CAROUSEL ? FORMATS[project().format] ?? FORMATS.post : DEVICES[project().device].sizes[0]);
const previewSize = () => {
  const s = slideSize();
  return { w: THUMB_W, h: Math.round((THUMB_W * s.h) / s.w) };
};

function draw() {
  frame = 0;
  const strip = $('#strip');
  const { w, h } = previewSize();
  const p = project();
  const phone3d = uses3d() ? state.phone3d : null;
  // One tile per slide, plus "add".
  while (strip.children.length - 1 < p.slides.length) strip.insertBefore(tile(), strip.lastElementChild);
  while (strip.children.length - 1 > p.slides.length) strip.lastElementChild.previousElementSibling.remove();
  p.slides.forEach((s, i) => {
    const el = strip.children[i];
    el.classList.toggle('is-selected', i === state.selected);
    el.querySelector('.num').textContent = i + 1;
    const c = el.querySelector('canvas');
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    renderSlide(c, p, s, { images, index: i, count: p.slides.length, phone3d: uses3d() ? phone3d : null, highlight: i === state.selected ? state.sticker : null });
  });
  strip.lastElementChild.hidden = p.slides.length >= MAX_SLIDES;
}

function tile() {
  const el = document.createElement('figure');
  el.className = 'slide';
  el.innerHTML = '<canvas></canvas><figcaption class="num"></figcaption>';
  el.addEventListener('click', () => select([...el.parentNode.children].indexOf(el)));
  dragStickers(el.querySelector('canvas'));
  // Dropping a screenshot on a slide replaces its screenshot.
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('is-over');
  });
  el.addEventListener('dragleave', () => el.classList.remove('is-over'));
  el.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('is-over');
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    const i = [...el.parentNode.children].indexOf(el);
    project().slides[i].image = await addImage(file);
    select(i);
  });
  return el;
}

function addTile() {
  const el = document.createElement('button');
  el.className = 'slide add-slide';
  el.type = 'button';
  el.textContent = t('sf.addSlide');
  el.addEventListener('click', () => {
    const p = project();
    if (p.slides.length >= MAX_SLIDES) return;
    p.slides.push(nextSlide());
    select(p.slides.length - 1);
  });
  return el;
}

function select(i) {
  if (i !== state.selected) state.sticker = null;
  state.selected = Math.max(0, Math.min(i, project().slides.length - 1));
  changed({ controls: true });
}

// ---------- stickers ----------
const sticker = () => slide().stickers?.find((s) => s.id === state.sticker) ?? null;

function addSticker(kind, value) {
  const s = slide();
  s.stickers ??= [];
  const n = s.stickers.length;
  const item = {
    id: newId(),
    kind,
    value,
    x: 0.78 - (n % 3) * 0.12,
    y: 0.4 + (n % 4) * 0.08,
    size: kind === 'emoji' ? 0.16 : 0.12,
    rotate: kind === 'emoji' ? -8 : 0,
    color: txt().accent,
  };
  s.stickers.push(item);
  state.sticker = item.id;
  changed({ controls: true });
}

function editSticker(fn) {
  const s = sticker();
  if (s) fn(s);
}

function removeSticker() {
  const s = slide();
  s.stickers = (s.stickers ?? []).filter((x) => x.id !== state.sticker);
  state.sticker = null;
  changed({ controls: true });
}

// Pressing on a sticker of the selected slide picks it up; moving drags it.
function dragStickers(canvas) {
  let drag = null;
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, aspect: r.width / r.height };
  };
  canvas.addEventListener('pointerdown', (e) => {
    const i = [...canvas.closest('.strip').children].indexOf(canvas.parentNode);
    if (i !== state.selected) return; // the click selects the slide first
    const p = at(e);
    const hit = stickerAt(slide().stickers, p.x, p.y, p.aspect);
    state.sticker = hit?.id ?? null;
    if (hit) {
      drag = { dx: p.x - hit.x, dy: p.y - hit.y };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
    changed({ persist: false, controls: true });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = at(e);
    editSticker((s) => {
      s.x = Math.min(1, Math.max(0, p.x - drag.dx));
      s.y = Math.min(1, Math.max(0, p.y - drag.dy));
    });
    changed();
  });
  const end = () => (drag = null);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

const svgIcon = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${SYMBOLS[name]}"/></svg>`;

function renderStickerGrid() {
  const grid = $('#sticker-grid');
  grid.dataset.tab = state.stickerTab;
  const items = state.stickerTab === 'emoji' ? EMOJIS : Object.keys(SYMBOLS);
  grid.replaceChildren(
    ...items.map((v) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (state.stickerTab === 'emoji') b.textContent = v;
      else {
        b.innerHTML = svgIcon(v);
        b.title = v;
      }
      b.addEventListener('click', () => addSticker(state.stickerTab, v));
      return b;
    }),
  );
}
$('#sticker-tab').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.stickerTab = b.dataset.tab;
  renderStickerGrid();
  syncControls();
});
$('#sticker-delete').addEventListener('click', removeSticker);
$('#sticker-color').addEventListener('input', (e) => {
  editSticker((s) => (s.color = e.target.value));
  changed();
});
// Delete / Backspace removes the selected sticker (unless typing).
addEventListener('keydown', (e) => {
  if (!state.sticker || !['Delete', 'Backspace'].includes(e.key)) return;
  if (e.target.closest('input, textarea, select')) return;
  e.preventDefault();
  removeSticker();
});

function syncStickers() {
  $('#sticker-tab').querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === state.stickerTab));
  const list = slide().stickers ?? [];
  if (!list.some((s) => s.id === state.sticker)) state.sticker = null;
  $('#sticker-editor').hidden = !list.length;
  $('#sticker-chips').replaceChildren(
    ...list.map((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `chip${s.id === state.sticker ? ' is-active' : ''}`;
      if (s.kind === 'emoji') b.textContent = s.value;
      else b.innerHTML = svgIcon(s.value);
      b.addEventListener('click', () => {
        state.sticker = s.id;
        changed({ persist: false, controls: true });
      });
      return b;
    }),
  );
  const s = sticker();
  for (const id of ['#sticker-size', '#sticker-rotate', '#sticker-delete']) $(id).disabled = !s;
  $('#sticker-color-row').hidden = !s || s.kind !== 'symbol';
  if (s) $('#sticker-color').value = s.color;
}

// Screenshots from the picker or a drop: fill empty slides first, then add.
async function addFiles(files) {
  const p = project();
  const list = [...files].filter((f) => f.type.startsWith('image/') || /\.heic$/i.test(f.name));
  let added = 0;
  let first = null;
  for (const file of list) {
    // The first empty slide that shows a device (big-text slides don't).
    let target = p.slides.findIndex((s) => !s.image && (s.layout ?? p.layout) !== 'text');
    if (target < 0) {
      if (p.slides.length >= MAX_SLIDES) break;
      p.slides.push(nextSlide());
      target = p.slides.length - 1;
    }
    try {
      p.slides[target].image = await addImage(file);
      first ??= target;
      added++;
    } catch {
      setStatus(t('sf.badImage', { name: file.name }));
    }
  }
  if (list.length > added && p.slides.length >= MAX_SLIDES) setStatus(t(CAROUSEL ? 'cm.tooMany' : 'sf.tooMany', { n: MAX_SLIDES }));
  if (first !== null) select(first);
}

// ---------- controls ----------
function seg(id, attr, get, set) {
  const root = $(id);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    set(b.dataset[attr]);
    changed({ controls: true });
  });
  return () => root.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset[attr] === String(get() ?? '')));
}

function slider(id, get, set, format = (v) => v) {
  const input = $(id);
  const out = input.nextElementSibling;
  input.addEventListener('input', () => {
    set(Number(input.value));
    out.textContent = format(Number(input.value));
    changed();
  });
  return () => {
    input.value = get();
    out.textContent = format(get());
  };
}

function color(id, get, set) {
  const input = $(id);
  input.addEventListener('input', () => {
    set(input.value);
    changed({ controls: true });
  });
  return () => (input.value = get());
}

const pct = (v) => `${Math.round(v * 100)}%`;
const deg = (v) => `${v}°`;

const syncs = [
  seg('#slide-layout', 'layout', () => own('layout'), (v) => (slide().layout = v)),
  seg('#bg-type', 'type', () => bg().type, (v) => {
    editBg((b) => (b.type = v));
    if (v === 'image' && !bg().image) $('#bg-file').click();
  }),
  seg('#font', 'font', () => txt().font, (v) => editText((x) => (x.font = v))),
  seg('#align', 'align', () => txt().align, (v) => editText((x) => (x.align = v))),
  seg('#device', 'device', () => project().device, (v) => {
    const p = project();
    p.device = v;
    if (!DEVICES[v].frames[p.frame]) p.frame = Object.keys(DEVICES[v].frames)[0];
  }),
  seg('#mode', 'mode', () => project().mode, (v) => {
    project().mode = v;
    if (v === '3d') ensure3d();
  }),
  slider('#bg-angle', () => bg().angle, (v) => editBg((b) => (b.angle = v)), deg),
  slider('#text-size', () => txt().size, (v) => editText((x) => (x.size = v)), pct),
  slider('#sticker-size', () => sticker()?.size ?? 0.15, (v) => editSticker((s) => (s.size = v)), pct),
  slider('#sticker-rotate', () => sticker()?.rotate ?? 0, (v) => editSticker((s) => (s.rotate = v)), deg),
  slider('#text-weight', () => txt().weight, (v) => editText((x) => (x.weight = v))),
  // The device's pose is per slide (falling back to the project's).
  ...['scale', 'tilt', 'yaw', 'pitch'].map((k) => slider(`#${k}`, () => slide()[k] ?? project()[k], (v) => (slide()[k] = v), k === 'scale' ? pct : deg)),
  slider('#shadow', () => project().shadow, (v) => (project().shadow = v), pct),
  color('#bg-a', () => bg().colors[0], (v) => editBg((b) => (b.colors[0] = v))),
  color('#bg-b', () => bg().colors[1], (v) => editBg((b) => (b.colors[1] = v))),
  color('#text-color', () => txt().color, (v) => editText((x) => (x.color = v))),
  color('#sub-color', () => txt().subColor, (v) => editText((x) => (x.subColor = v))),
  color('#accent-color', () => txt().accent, (v) => editText((x) => (x.accent = v))),
];

function syncControls() {
  const p = project();
  const s = slide();
  for (const sync of syncs) sync();
  syncStickers();
  $('#slide-title').textContent = t('sf.slideN', { n: state.selected + 1, total: p.slides.length });
  if (document.activeElement !== $('#slide-headline')) $('#slide-headline').value = s.title;
  if (document.activeElement !== $('#slide-sub')) $('#slide-sub').value = s.sub;
  $('#slide-left').disabled = state.selected === 0;
  $('#slide-right').disabled = state.selected === p.slides.length - 1;
  $('#slide-delete').disabled = p.slides.length === 1;

  const b = bg();
  $('#bg-b').hidden = b.type !== 'linear';
  $('#bg-a').hidden = b.type === 'image';
  $('#bg-file-row').hidden = b.type !== 'image';
  $('#bg-angle-row').hidden = b.type !== 'linear';

  const is3d = uses3d();
  $('#mode').hidden = p.device !== 'iphone';
  $('#yaw-row').hidden = !is3d;
  $('#pitch-row').hidden = !is3d;
  if (state.phone3d || !loading3d) {
    $('#mode-hint').hidden = !is3d;
    $('#mode-hint').textContent = t('ar.credit', CREDIT_3D);
  }

  $('#frames').replaceChildren(
    ...Object.entries(DEVICES[p.device].frames).map(([id, f]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `swatch${id === p.frame ? ' is-active' : ''}`;
      b.style.background = f.body;
      b.title = t(`sf.frame.${id}`);
      b.addEventListener('click', () => {
        p.frame = id;
        changed({ controls: true });
      });
      return b;
    }),
  );

  $('#presets').replaceChildren(
    ...PRESETS.map((preset) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `preset${preset.id === own('preset') ? ' is-active' : ''}`;
      const [a, c] = preset.bg.colors;
      b.style.background = preset.bg.type === 'linear' ? `linear-gradient(${preset.bg.angle}deg, ${a}, ${c})` : a;
      b.style.color = preset.text.color;
      b.style.fontFamily = FONTS[preset.text.font];
      b.innerHTML = '<span>Aa</span>';
      b.querySelector('span').style.color = preset.text.accent;
      b.title = t(`sf.preset.${preset.id}`);
      b.addEventListener('click', () => {
        // Styles the selected slide ("Apply to all slides" spreads it).
        const s = slide();
        s.bg = { ...structuredClone(preset.bg), image: bg().image };
        s.text = { ...structuredClone(txt()), ...preset.text };
        s.preset = preset.id;
        changed({ controls: true });
      });
      return b;
    }),
  );

  if (CAROUSEL) {
    $('#format').querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.format === p.format));
    $('#numbers').checked = !!p.numbers;
    if (document.activeElement !== $('#handle')) $('#handle').value = p.handle ?? '';
    return;
  }
  $('#sizes').replaceChildren(
    ...DEVICES[p.device].sizes.map((size) => {
      const label = document.createElement('label');
      label.className = 'toggle';
      label.innerHTML = '<input type="checkbox" /><span></span><small></small>';
      const box = label.querySelector('input');
      box.checked = p.exports[size.id] !== false;
      box.addEventListener('change', () => {
        p.exports[size.id] = box.checked;
        save();
      });
      label.querySelector('span').textContent = `${size.label} · ${size.w}×${size.h}`;
      label.querySelector('small').textContent = t(`sf.size.${size.id}`);
      return label;
    }),
  );
}

$('#slide-headline').addEventListener('input', (e) => {
  slide().title = e.target.value;
  changed();
});
$('#slide-sub').addEventListener('input', (e) => {
  slide().sub = e.target.value;
  changed();
});
$('#pose-all').addEventListener('click', () => applyToAll(POSE));
$('#style-all').addEventListener('click', () => applyToAll(STYLE));
// Puts this slide's device back where it starts (layout and the rest stay).
$('#pose-reset').addEventListener('click', () => {
  Object.assign(slide(), DEFAULT_POSE);
  changed({ controls: true });
});
$('#slide-left').addEventListener('click', () => move(-1));
$('#slide-right').addEventListener('click', () => move(1));
function move(by) {
  const list = project().slides;
  const i = state.selected;
  const j = i + by;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  select(j);
}
$('#slide-delete').addEventListener('click', () => {
  const list = project().slides;
  if (list.length <= 1) return;
  list.splice(state.selected, 1);
  select(Math.min(state.selected, list.length - 1));
});
$('#slide-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  slide().image = await addImage(file);
  changed({ controls: true });
});
$('#add-files').addEventListener('change', (e) => {
  addFiles(e.target.files);
  e.target.value = '';
});
$('#bg-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const id = await addImage(file);
  editBg((b) => Object.assign(b, { image: id, type: 'image' }));
  changed({ controls: true });
});

// Drops anywhere on the page add screenshots (a drop on a slide replaces its own).
for (const target of [$('#drop'), $('#stage')]) {
  target.addEventListener('dragover', (e) => {
    e.preventDefault();
    target.classList.add('is-over');
  });
  target.addEventListener('dragleave', () => target.classList.remove('is-over'));
  target.addEventListener('drop', (e) => {
    e.preventDefault();
    target.classList.remove('is-over');
    addFiles(e.dataTransfer.files);
  });
}

$('#reset').addEventListener('click', () => {
  if (!confirm(t('sf.resetConfirm'))) return;
  state.project = CAROUSEL ? newCarousel(t) : newProject(t);
  state.selected = 0;
  setStatus('');
  changed({ controls: true });
});

// ---------- export ----------
const fileName = (i) => `${String(i + 1).padStart(2, '0')}.png`;

async function renderFull(size, s, i) {
  if (uses3d()) await ensure3d();
  const c = document.createElement('canvas');
  c.width = size.w;
  c.height = size.h;
  renderSlide(c, project(), s, { images, index: i, count: project().slides.length, phone3d: uses3d() ? state.phone3d : null });
  return c;
}

$('#export-zip').addEventListener('click', async (e) => {
  const p = project();
  if (CAROUSEL) return exportCarousel(e.currentTarget, 'zip');
  const sizes = DEVICES[p.device].sizes.filter((s) => p.exports[s.id] !== false);
  if (!sizes.length) return setStatus(t('sf.pickSize'));
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const files = [];
    const total = sizes.length * p.slides.length;
    for (const size of sizes) {
      for (const [i, s] of p.slides.entries()) {
        setStatus(t('sf.exporting', { done: files.length, total }));
        // App Store Connect refuses screenshots with an alpha channel.
        files.push([`${size.id}-${size.w}x${size.h}/${fileName(i)}`, await opaquePng(await renderFull(size, s, i))]);
      }
    }
    files.push(['README.txt', text(readme(p, sizes))]);
    download(zip(files), `screenshots-${p.device}.zip`);
    setStatus(t('sf.exported', { n: total }));
    trackEvent('screenshots');
  } catch (err) {
    setStatus(t('sf.exportFailed', { error: err.message }));
  } finally {
    btn.disabled = false;
  }
});

// Carousels: numbered PNGs in a zip, or one PDF (LinkedIn posts carousels as documents).
async function exportCarousel(btn, kind) {
  const p = project();
  const size = slideSize();
  btn.disabled = true;
  try {
    const out = [];
    for (const [i, s] of p.slides.entries()) {
      setStatus(t('sf.exporting', { done: i, total: p.slides.length }));
      const c = await renderFull(size, s, i);
      if (kind === 'pdf') {
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
        out.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: size.w, h: size.h });
      } else out.push([fileName(i), await opaquePng(c)]);
    }
    download(kind === 'pdf' ? pdf(out) : zip(out), `carousel-${size.id}.${kind}`);
    setStatus(t('sf.exported', { n: p.slides.length }));
    trackEvent('carousels');
  } catch (err) {
    setStatus(t('sf.exportFailed', { error: err.message }));
  } finally {
    btn.disabled = false;
  }
}

if (CAROUSEL) {
  $('#export-pdf').addEventListener('click', (e) => exportCarousel(e.currentTarget, 'pdf'));
  $('#format').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    project().format = b.dataset.format;
    changed({ controls: true });
  });
  $('#numbers').addEventListener('change', (e) => {
    project().numbers = e.target.checked;
    changed();
  });
  $('#handle').addEventListener('input', (e) => {
    project().handle = e.target.value.slice(0, 40);
    changed();
  });
}

$('#export-one').addEventListener('click', async () => {
  const size = slideSize();
  const c = await renderFull(size, slide(), state.selected);
  download(new Blob([await opaquePng(c)], { type: 'image/png' }), `${size.id}-${fileName(state.selected)}`);
});

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

const readme = (p, sizes) => `Screenshots from Indie App Tools (indieapptools.com/screenshot-framer/)

${sizes.map((s) => `${`${s.id}-${s.w}x${s.h}/`.padEnd(26)} ${s.label}, ${s.w}×${s.h}`).join('\n')}

PNG without transparency, as App Store Connect requires. Upload them in order
(01, 02, …): the first three show in search results.
`;

// ---------- start ----------
$('#strip').append(addTile());
renderStickerGrid();
const saved = await store.loadProject();
state.project = saved?.version === 1 && saved.slides?.length ? saved : CAROUSEL ? newCarousel(t) : newProject(t);
await Promise.all(imagesInUse(project()).map(loadImage));
if (uses3d()) ensure3d();
changed({ persist: false, controls: true });
