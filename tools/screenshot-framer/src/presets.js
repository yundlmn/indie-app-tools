// Starting styles: background and text only; devices, layout and the slides
// are kept when switching.
export const PRESETS = [
  {
    id: 'midnight',
    bg: { type: 'linear', colors: ['#1d2550', '#0a0c18'], angle: 180 },
    text: { font: 'sans', color: '#ffffff', subColor: '#b9c0e0', accent: '#7cc4ff' },
    frame: 'black',
  },
  {
    id: 'sunrise',
    bg: { type: 'linear', colors: ['#ffb38a', '#ff5e7e'], angle: 160 },
    text: { font: 'rounded', color: '#ffffff', subColor: '#fff1ea', accent: '#3b1340' },
    frame: 'silver',
  },
  {
    id: 'mint',
    bg: { type: 'solid', colors: ['#dcf5e8', '#dcf5e8'], angle: 180 },
    text: { font: 'rounded', color: '#0d3b2a', subColor: '#3f6b5a', accent: '#12a06e' },
    frame: 'black',
  },
  {
    id: 'paper',
    bg: { type: 'solid', colors: ['#f3efe6', '#f3efe6'], angle: 180 },
    text: { font: 'serif', color: '#1d1d1f', subColor: '#5d5a54', accent: '#d9472b' },
    frame: 'black',
  },
  {
    id: 'grape',
    bg: { type: 'linear', colors: ['#8b5cff', '#d66bff'], angle: 135 },
    text: { font: 'sans', color: '#ffffff', subColor: '#f1e6ff', accent: '#ffe27a' },
    frame: 'silver',
  },
  {
    id: 'terminal',
    bg: { type: 'solid', colors: ['#0a0b0d', '#0a0b0d'], angle: 180 },
    text: { font: 'mono', color: '#e8eaed', subColor: '#8b9098', accent: '#3ddc97' },
    frame: 'black',
  },
];

import { CAROUSEL } from './mode.js';

// Example captions for new slides, from the locale files (sf.sample.0–4.*,
// or cm.sample.0–4.* for carousels).
export const SAMPLES = 5;
const SAMPLE_KEY = CAROUSEL ? 'cm.sample' : 'sf.sample';

let n = 0;
export const newId = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

// t: the page's translate function.
export function newSlide(t, i = 0) {
  const k = i % SAMPLES;
  return { id: newId(), title: t(`${SAMPLE_KEY}.${k}.title`), sub: t(`${SAMPLE_KEY}.${k}.sub`), image: null };
}

// Where the device sits by default (size as a share of the width, degrees).
export const DEFAULT_POSE = { scale: 0.8, tilt: 0, yaw: -18, pitch: 6 };

export function newProject(t) {
  const p = PRESETS[0];
  return {
    version: 1,
    device: 'iphone',
    frame: p.frame,
    mode: 'flat',
    layout: 'top',
    ...DEFAULT_POSE,
    shadow: 0.6,
    bg: { ...p.bg, colors: [...p.bg.colors] },
    text: { ...p.text, weight: 800, size: 1, align: 'center' },
    preset: p.id,
    exports: { 'iphone-6.9': true, 'iphone-6.5': true, 'ipad-13': true, 'play-phone': true },
    slides: [0, 1, 2].map((i) => newSlide(t, i)),
    // Carousels: format, numbered slides and a handle on every slide; the
    // first slide is a big-text cover.
    ...(CAROUSEL && { format: 'post', numbers: true, handle: '', scale: 0.7 }),
  };
}

export function newCarousel(t) {
  const p = newProject(t);
  p.slides = [0, 1, 2, 3].map((i) => newSlide(t, i));
  p.slides[0].layout = 'text';
  p.slides[3].layout = 'text';
  return p;
}
