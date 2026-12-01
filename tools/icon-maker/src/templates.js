// Starting points: a new project begins as the first template.
let next = 1;
export const newId = () => `l${Date.now().toString(36)}${(next++).toString(36)}`;

const glass = (g = {}) => ({ highlight: 0.5, frost: 0, blur: 0.5, shadow: 0.35, depth: 0.25, ...g });

export const layerDefaults = {
  symbol: () => ({ kind: 'symbol', symbol: 'star', filled: false, weight: 2, fill: { type: 'gradient', colors: ['#ffffff', '#e6e9f2'] }, size: 0.56 }),
  shape: () => ({ kind: 'shape', shape: 'circle', fill: { type: 'solid', colors: ['#ffffff', '#dfe4ee'] }, size: 0.72, opacity: 0.9, glass: glass({ frost: 0.8, shadow: 0.25, depth: 0 }) }),
  emoji: () => ({ kind: 'emoji', emoji: '🚀', fill: { type: 'solid', colors: ['#ffffff', '#ffffff'] }, size: 0.6, glass: glass({ highlight: 0, depth: 0 }) }),
  text: () => ({ kind: 'text', text: 'A', font: 'rounded', fill: { type: 'gradient', colors: ['#ffffff', '#e6e9f2'] }, size: 0.62 }),
  image: () => ({ kind: 'image', image: null, fill: { type: 'solid', colors: ['#ffffff', '#ffffff'] }, size: 0.7, glass: glass({ highlight: 0, depth: 0 }) }),
};

export function makeLayer(kind, extra = {}) {
  return { id: newId(), visible: true, x: 0, y: 0, rotation: 0, opacity: 1, glass: glass(), ...layerDefaults[kind](), ...extra };
}

const project = (background, layers, extra = {}) => ({
  version: 1,
  background,
  dark: { background: '#1c1c22' },
  tint: '#3ddc97',
  layers,
  ...extra,
});

export const TEMPLATES = [
  {
    id: 'bolt',
    make: () =>
      project({ type: 'linear', colors: ['#7b5cff', '#3a1fa8', '#000000', '#000000'], angle: 160 }, [
        makeLayer('shape', { shape: 'circle', size: 0.7, fill: { type: 'solid', colors: ['#ffffff', '#ffffff'] }, opacity: 0.95 }),
        makeLayer('symbol', { symbol: 'zap', filled: true, weight: 1.6, size: 0.46, glass: glass({ highlight: 0.6, shadow: 0.45 }) }),
      ]),
  },
  {
    id: 'leaf',
    make: () =>
      project({ type: 'linear', colors: ['#38e0a4', '#0b8f6e', '#000000', '#000000'], angle: 165 }, [
        makeLayer('symbol', { symbol: 'leaf', filled: false, weight: 2.2, size: 0.6 }),
      ]),
  },
  {
    id: 'camera',
    make: () =>
      project({ type: 'radial', colors: ['#ffb347', '#ff3d6e', '#000000', '#000000'], angle: 180 }, [
        makeLayer('symbol', { symbol: 'camera', weight: 1.8, size: 0.58 }),
      ]),
  },
  {
    id: 'terminal',
    make: () =>
      project({ type: 'solid', colors: ['#0f1114', '#0f1114', '#000000', '#000000'], angle: 180 }, [
        makeLayer('symbol', { symbol: 'square-terminal', weight: 1.8, size: 0.62, fill: { type: 'gradient', colors: ['#6cf0b4', '#2fbf7f'] }, glass: glass({ highlight: 0.4, shadow: 0.2 }) }),
      ]),
  },
  {
    id: 'emoji',
    make: () =>
      project({ type: 'mesh', colors: ['#ffd1e8', '#c9d7ff', '#c8f7e1', '#fff1c2'], angle: 180 }, [makeLayer('emoji', { emoji: '🚀', size: 0.62 })]),
  },
  {
    id: 'letter',
    make: () =>
      project({ type: 'linear', colors: ['#3b82f6', '#1e3a8a', '#000000', '#000000'], angle: 170 }, [
        makeLayer('text', { text: 'A', font: 'serif', size: 0.66 }),
      ]),
  },
];
