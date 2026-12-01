import { t } from '../../shared/i18n.js';
import '../../shared/site.js';
import { trackEvent } from '../../shared/stats.js';
import { opaquePng, zip } from '../../shared/files.js';
import { buildFiles } from './export.js';
import { renderAt, renderIcon, SIZE } from './render.js';
import { SYMBOLS } from './symbols.js';
import { makeLayer, newId, TEMPLATES } from './templates.js';
import './style.css';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

// ---------- state ----------
const SAVE_KEY = 'icon-maker:project';
const state = {
  project: load() ?? TEMPLATES[0].make(),
  selected: null,
  appearance: 'default',
  mask: 'squircle',
  appName: '',
};
state.selected = state.project.layers.at(-1)?.id ?? null;
state.appName = state.project.appName ?? t('im.defaultName');

// Images used by image layers, by data URL.
const images = new Map();
function imageFor(src) {
  if (!src || images.has(src)) return;
  const img = new Image();
  img.onload = () => changed(false);
  img.src = src;
  images.set(src, img);
}

function load() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    return p?.version === 1 && Array.isArray(p.layers) ? p : null;
  } catch {
    return null;
  }
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ ...state.project, appName: state.appName }));
    } catch {
      setStatus(t('im.tooBig'));
    }
  }, 400);
}

const selected = () => state.project.layers.find((l) => l.id === state.selected) ?? null;

// Everything that changes the icon goes through here.
let frame = 0;
function changed(persist = true) {
  if (persist) save();
  if (!frame) frame = requestAnimationFrame(draw);
}

function setStatus(msg) {
  $('#status').textContent = msg;
}

// ---------- drawing ----------
const preview = $('#preview');
function draw() {
  frame = 0;
  for (const l of state.project.layers) if (l.kind === 'image') imageFor(l.image);
  const tint = state.appearance === 'tinted' ? state.project.tint : null;
  renderIcon(preview, state.project, { appearance: state.appearance, mask: state.mask, tint, images });
  drawHome();
  drawSizes();
}

// The home screen: the icon among neutral neighbours, on a wallpaper that
// matches the appearance.
const NEIGHBOURS = ['music', 'map', 'camera', 'mail', 'calendar', 'settings', 'book-open', 'heart', 'message-circle', 'cloud-sun', 'wallet'];
function drawHome() {
  const home = $('#home');
  home.dataset.look = state.appearance;
  if (!home.childElementCount) {
    const grid = el('div', { className: 'home-grid' });
    const mine = el('div', { className: 'home-app is-mine' }, el('canvas', { width: 120, height: 120 }), el('span', {}));
    grid.append(mine);
    for (const name of NEIGHBOURS) {
      const icon = el('div', { className: 'home-icon' });
      icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${SYMBOLS[name]}"/></svg>`;
      grid.append(el('div', { className: 'home-app' }, icon, el('span', { className: 'home-label' })));
    }
    home.append(grid, el('div', { className: 'home-dock' }));
  }
  const mine = home.querySelector('.is-mine canvas');
  const ctx = mine.getContext('2d');
  ctx.clearRect(0, 0, 120, 120);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(preview, 0, 0, 120, 120);
  home.querySelector('.is-mine span').textContent = state.appName || t('im.defaultName');
}

const SIZES = [180, 120, 87, 60, 40];
function drawSizes() {
  const box = $('#sizes');
  if (!box.childElementCount) {
    for (const s of SIZES) {
      const c = el('canvas', { width: s, height: s });
      c.style.width = c.style.height = `${Math.round(s / 2)}px`;
      box.append(el('figure', {}, c, el('figcaption', {}, `${s}px`)));
    }
  }
  for (const c of box.querySelectorAll('canvas')) {
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(preview, 0, 0, c.width, c.height);
  }
}

// ---------- templates ----------
function renderTemplates() {
  $('#templates').replaceChildren(
    ...TEMPLATES.map((tpl) => {
      const b = el('button', { type: 'button', className: 'template', title: t(`im.tpl.${tpl.id}`) });
      const c = renderAt(128, tpl.make(), { mask: 'squircle', images });
      c.className = 'template-thumb';
      b.append(c);
      b.addEventListener('click', () => {
        state.project = tpl.make();
        state.selected = state.project.layers.at(-1)?.id ?? null;
        renderAll();
        changed();
      });
      return b;
    }),
  );
}

// Reset: back to the first template, after a confirmation.
$('#reset').addEventListener('click', () => {
  if (!confirm(t('im.resetConfirm'))) return;
  state.project = TEMPLATES[0].make();
  state.selected = state.project.layers.at(-1)?.id ?? null;
  state.appName = t('im.defaultName');
  state.appearance = 'default';
  for (const x of $('#appearance').children) x.classList.toggle('is-active', x.dataset.appearance === 'default');
  $('#dark-bg-row').hidden = $('#tint-row').hidden = true;
  setStatus('');
  renderAll();
  changed();
});

// ---------- background ----------
const COLOR_COUNT = { solid: 1, linear: 2, radial: 2, mesh: 4 };

function renderBackground() {
  const bg = state.project.background;
  for (const b of document.querySelectorAll('#bg-type button')) b.classList.toggle('is-active', b.dataset.type === bg.type);
  $('#bg-colors').replaceChildren(
    ...bg.colors.slice(0, COLOR_COUNT[bg.type]).map((color, i) => {
      const input = el('input', { type: 'color', value: color, title: t('im.color') });
      input.addEventListener('input', () => {
        bg.colors[i] = input.value;
        changed();
      });
      return input;
    }),
  );
  $('#bg-angle-row').hidden = bg.type !== 'linear';
  $('#bg-angle').value = bg.angle ?? 180;
  $('#bg-angle-row output').textContent = `${bg.angle ?? 180}°`;
}

$('#bg-type').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.project.background.type = b.dataset.type;
  renderBackground();
  changed();
});
$('#bg-angle').addEventListener('input', (e) => {
  state.project.background.angle = Number(e.target.value);
  $('#bg-angle-row output').textContent = `${e.target.value}°`;
  changed();
});

// ---------- layers ----------
function layerName(layer) {
  if (layer.kind === 'symbol') return layer.symbol;
  if (layer.kind === 'shape') return t(`im.shape.${layer.shape}`);
  if (layer.kind === 'emoji') return layer.emoji;
  if (layer.kind === 'text') return `“${layer.text}”`;
  return t('im.kind.image');
}

function renderLayers() {
  // Top layer first, like design tools.
  $('#layer-list').replaceChildren(
    ...[...state.project.layers].reverse().map((layer) => {
      const li = el('li', { className: `layer${layer.id === state.selected ? ' is-selected' : ''}${layer.visible === false ? ' is-hidden' : ''}` });
      const eye = el('button', { type: 'button', className: 'eye', title: t('im.toggleVisible') }, layer.visible === false ? '○' : '●');
      eye.addEventListener('click', (e) => {
        e.stopPropagation();
        layer.visible = layer.visible === false;
        renderLayers();
        changed();
      });
      li.append(eye, el('span', { className: 'layer-kind' }, t(`im.kind.${layer.kind}`)), el('span', { className: 'layer-name' }, layerName(layer)));
      li.addEventListener('click', () => {
        state.selected = layer.id;
        renderLayers();
        renderEditor();
      });
      return li;
    }),
  );
}

function addLayer(kind, extra) {
  const layer = makeLayer(kind, extra);
  state.project.layers.push(layer);
  state.selected = layer.id;
  renderLayers();
  renderEditor();
  changed();
}

for (const b of document.querySelectorAll('[data-add]')) b.addEventListener('click', () => addLayer(b.dataset.add));

const imageInput = $('.add-image input');
imageInput.addEventListener('change', () => {
  const [file] = imageInput.files;
  imageInput.value = '';
  if (file) readImage(file, (src) => addLayer('image', { image: src }));
});

// Images are kept as data URLs (scaled down to 1024 at most) so projects
// save and reopen without the original file.
function readImage(file, done) {
  if (!file.type.startsWith('image/')) return setStatus(t('im.notImage'));
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const s = Math.min(1, SIZE / Math.max(img.naturalWidth || SIZE, img.naturalHeight || SIZE));
    const c = el('canvas', { width: Math.round((img.naturalWidth || SIZE) * s), height: Math.round((img.naturalHeight || SIZE) * s) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    done(c.toDataURL('image/png'));
  };
  img.onerror = () => setStatus(t('im.notImage'));
  img.src = url;
}

// ---------- the selected layer ----------
function slider(label, value, min, max, step, onInput, format = (v) => v) {
  const input = el('input', { type: 'range', min, max, step, value });
  const out = el('output', {}, format(value));
  input.addEventListener('input', () => {
    out.textContent = format(Number(input.value));
    onInput(Number(input.value));
    changed();
  });
  return el('label', { className: 'slider' }, el('span', {}, label), input, out);
}

function seg(options, current, onPick) {
  const box = el('div', { className: 'seg' });
  for (const [value, label] of options) {
    const b = el('button', { type: 'button' }, label);
    b.classList.toggle('is-active', value === current);
    b.addEventListener('click', () => {
      onPick(value);
      for (const x of box.children) x.classList.toggle('is-active', x === b);
      changed();
    });
    box.append(b);
  }
  return box;
}

const pct = (v) => `${Math.round(v * 100)}%`;

function renderEditor() {
  const box = $('#layer-editor');
  const layer = selected();
  box.hidden = !layer;
  if (!layer) return box.replaceChildren();
  const parts = [el('h2', {}, `${t('im.layer')}: ${t(`im.kind.${layer.kind}`)}`)];

  if (layer.kind === 'symbol') parts.push(symbolPicker(layer));
  if (layer.kind === 'shape') {
    parts.push(seg([['circle', t('im.shape.circle')], ['rounded', t('im.shape.rounded')], ['pill', t('im.shape.pill')]], layer.shape, (v) => {
      layer.shape = v;
      renderLayers();
    }));
  }
  if (layer.kind === 'emoji' || layer.kind === 'text') {
    const input = el('input', { type: 'text', className: 'text-input', value: layer.kind === 'emoji' ? layer.emoji : layer.text, maxLength: layer.kind === 'emoji' ? 8 : 3 });
    input.addEventListener('input', () => {
      layer[layer.kind] = input.value;
      renderLayers();
      changed();
    });
    parts.push(el('label', { className: 'field' }, el('span', {}, t(layer.kind === 'emoji' ? 'im.emoji' : 'im.text')), input));
  }
  if (layer.kind === 'text') {
    parts.push(seg([['sans', 'Sans'], ['rounded', t('im.font.rounded')], ['serif', 'Serif'], ['mono', 'Mono']], layer.font, (v) => (layer.font = v)));
  }
  if (layer.kind === 'image') {
    const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/svg+xml,image/webp', hidden: true });
    input.addEventListener('change', () => {
      const [file] = input.files;
      if (file) readImage(file, (src) => ((layer.image = src), changed()));
    });
    parts.push(el('label', { className: 'ghost file-button' }, input, t('im.replaceImage')));
  }

  // Fill colour (emoji and images bring their own).
  if (layer.kind !== 'emoji' && layer.kind !== 'image') {
    const colors = el('div', { className: 'colors' });
    const drawColors = () => {
      colors.replaceChildren(
        ...layer.fill.colors.slice(0, layer.fill.type === 'gradient' ? 2 : 1).map((c, i) => {
          const input = el('input', { type: 'color', value: c, title: t('im.color') });
          input.addEventListener('input', () => {
            layer.fill.colors[i] = input.value;
            changed();
          });
          return input;
        }),
      );
    };
    drawColors();
    parts.push(
      el(
        'div',
        { className: 'fill-row' },
        seg([['solid', t('im.bg.solid')], ['gradient', t('im.gradient')]], layer.fill.type, (v) => {
          layer.fill.type = v;
          drawColors();
        }),
        colors,
      ),
    );
  }

  if (layer.kind === 'symbol') {
    const filled = el('input', { type: 'checkbox', checked: !!layer.filled });
    filled.addEventListener('change', () => {
      layer.filled = filled.checked;
      changed();
    });
    parts.push(el('label', { className: 'toggle' }, filled, el('span', {}, t('im.filled'))));
    parts.push(slider(t('im.weight'), layer.weight ?? 2, 0.75, 4, 0.05, (v) => (layer.weight = v), (v) => v.toFixed(2)));
  }

  parts.push(
    el(
      'div',
      { className: 'sliders' },
      slider(t('im.size'), layer.size, 0.1, 1.2, 0.01, (v) => (layer.size = v), pct),
      slider(t('im.x'), layer.x, -0.5, 0.5, 0.005, (v) => (layer.x = v), pct),
      slider(t('im.y'), layer.y, -0.5, 0.5, 0.005, (v) => (layer.y = v), pct),
      slider(t('im.rotation'), layer.rotation ?? 0, -180, 180, 1, (v) => (layer.rotation = v), (v) => `${v}°`),
      slider(t('im.opacity'), layer.opacity ?? 1, 0, 1, 0.01, (v) => (layer.opacity = v), pct),
    ),
    el('h3', {}, t('im.glass')),
    el(
      'div',
      { className: 'sliders' },
      ...['highlight', 'frost', 'blur', 'shadow', 'depth'].map((k) => slider(t(`im.glass.${k}`), layer.glass[k] ?? 0, 0, 1, 0.01, (v) => (layer.glass[k] = v), pct)),
    ),
  );

  // Arrange: up, down, duplicate, delete.
  const i = state.project.layers.indexOf(layer);
  const action = (label, fn, disabled = false) => {
    const b = el('button', { type: 'button', className: 'ghost', disabled }, label);
    b.addEventListener('click', () => {
      fn();
      renderLayers();
      renderEditor();
      changed();
    });
    return b;
  };
  const layers = state.project.layers;
  parts.push(
    el(
      'div',
      { className: 'layer-actions' },
      action(t('im.up'), () => layers.splice(i + 1, 0, ...layers.splice(i, 1)), i === layers.length - 1),
      action(t('im.down'), () => layers.splice(i - 1, 0, ...layers.splice(i, 1)), i === 0),
      action(t('im.duplicate'), () => {
        const copy = { ...structuredClone(layer), id: newId(), x: layer.x + 0.04, y: layer.y + 0.04 };
        layers.splice(i + 1, 0, copy);
        state.selected = copy.id;
      }),
      action(t('im.delete'), () => {
        layers.splice(i, 1);
        state.selected = layers.at(Math.min(i, layers.length - 1))?.id ?? null;
      }),
    ),
  );
  box.replaceChildren(...parts);
}

// A searchable grid of the symbols.
function symbolPicker(layer) {
  const search = el('input', { type: 'search', className: 'text-input', placeholder: t('im.searchSymbols') });
  const grid = el('div', { className: 'symbol-grid' });
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    grid.replaceChildren(
      ...Object.keys(SYMBOLS)
        .filter((name) => !q || name.includes(q))
        .map((name) => {
          const b = el('button', { type: 'button', title: name, className: name === layer.symbol ? 'is-active' : '' });
          b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${SYMBOLS[name]}"/></svg>`;
          b.addEventListener('click', () => {
            layer.symbol = name;
            for (const x of grid.children) x.classList.toggle('is-active', x === b);
            renderLayers();
            changed();
          });
          return b;
        }),
    );
  };
  search.addEventListener('input', fill);
  fill();
  return el('div', { className: 'symbol-picker' }, search, grid);
}

// ---------- stage controls ----------
$('#appearance').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.appearance = b.dataset.appearance;
  for (const x of $('#appearance').children) x.classList.toggle('is-active', x === b);
  $('#dark-bg-row').hidden = state.appearance !== 'dark';
  $('#tint-row').hidden = state.appearance !== 'tinted';
  changed(false);
});
$('#mask').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.mask = b.dataset.mask;
  for (const x of $('#mask').children) x.classList.toggle('is-active', x === b);
  changed(false);
});
$('#dark-bg').addEventListener('input', (e) => {
  state.project.dark = { ...state.project.dark, background: e.target.value };
  changed();
});
$('#tint').addEventListener('input', (e) => {
  state.project.tint = e.target.value;
  changed();
});
$('#app-name').addEventListener('input', (e) => {
  state.appName = e.target.value;
  changed();
});

// Drag the preview to move the selected layer; scroll to resize it.
let drag = null;
preview.addEventListener('pointerdown', (e) => {
  const layer = selected();
  if (!layer) return;
  drag = { x: e.clientX, y: e.clientY, lx: layer.x, ly: layer.y, w: preview.getBoundingClientRect().width };
  preview.setPointerCapture(e.pointerId);
  preview.classList.add('is-dragging');
});
preview.addEventListener('pointermove', (e) => {
  const layer = selected();
  if (!drag || !layer) return;
  layer.x = Math.max(-0.5, Math.min(0.5, drag.lx + (e.clientX - drag.x) / drag.w));
  layer.y = Math.max(-0.5, Math.min(0.5, drag.ly + (e.clientY - drag.y) / drag.w));
  changed();
});
const endDrag = () => {
  if (!drag) return;
  drag = null;
  preview.classList.remove('is-dragging');
  renderEditor();
};
preview.addEventListener('pointerup', endDrag);
preview.addEventListener('pointercancel', endDrag);
preview.addEventListener(
  'wheel',
  (e) => {
    const layer = selected();
    if (!layer) return;
    e.preventDefault();
    layer.size = Math.max(0.1, Math.min(1.2, layer.size * Math.exp(-e.deltaY * 0.0015)));
    changed();
    clearTimeout(preview.wheelTimer);
    preview.wheelTimer = setTimeout(renderEditor, 200);
  },
  { passive: false },
);

// ---------- export ----------
const fileBase = () => (state.appName || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

$('#export-zip').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  setStatus(t('im.exporting'));
  try {
    const files = await buildFiles(state.project, images);
    download(zip(files), `${fileBase()}-icons.zip`);
    setStatus(t('im.exported', { n: files.length }));
    trackEvent('icon');
  } catch (err) {
    console.error(err);
    setStatus(t('im.exportFailed', { error: err.message }));
  } finally {
    btn.disabled = false;
  }
});

// The 1024 App Store file for the appearance in view (tinted as plain greyscale).
$('#export-png').addEventListener('click', async () => {
  const data = await opaquePng(renderAt(SIZE, state.project, { appearance: state.appearance, images }));
  download(new Blob([data], { type: 'image/png' }), `${fileBase()}-${state.appearance}-1024.png`);
});

$('#save-project').addEventListener('click', () => {
  const data = JSON.stringify({ ...state.project, appName: state.appName }, null, 2);
  download(new Blob([data], { type: 'application/json' }), `${fileBase()}.icon.json`);
});

const openInput = $('.open-project input');
openInput.addEventListener('change', async () => {
  const [file] = openInput.files;
  openInput.value = '';
  if (!file) return;
  try {
    const p = JSON.parse(await file.text());
    if (p?.version !== 1 || !Array.isArray(p.layers)) throw new Error('not an Icon Maker project');
    state.project = p;
    state.appName = p.appName ?? state.appName;
    state.selected = p.layers.at(-1)?.id ?? null;
    renderAll();
    changed();
  } catch {
    setStatus(t('im.badProject'));
  }
});

// ---------- start ----------
function renderAll() {
  renderBackground();
  renderLayers();
  renderEditor();
  $('#dark-bg').value = state.project.dark?.background ?? '#1c1c22';
  $('#tint').value = state.project.tint ?? '#3ddc97';
  $('#app-name').value = state.appName;
}

renderAll();
renderTemplates();
changed(false);
