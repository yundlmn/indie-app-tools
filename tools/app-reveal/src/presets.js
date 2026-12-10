// Each preset maps (t, duration, motion) → a pose for the phone, camera and backdrop.
// Poses are pure functions of time so preview and export render identically.
//
// pose: px, py, pz   phone position
//       rx, ry, rz   phone rotation (radians, YXZ order)
//       zoom         camera distance multiplier (<1 = closer)
//       bgx, bgy     backdrop parallax shift in [-1, 1]

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// Damped spring from 0 to 1: overshoots once or twice, lands exactly on 1.
const settle = (p) => (p >= 1 ? 1 : 1 - Math.exp(-6 * p) * Math.cos(9 * p) * (1 - p));
const phase = (t, start, len) => clamp01((t - start) / Math.max(len, 1e-3));

// User adjustments layered on top of every preset (the "Adjust motion" panel).
// turn/tilt/roll in degrees, x/y in cm, size as a scale; speed/sway/spins are
// passed into the presets, the rest are applied to the finished pose.
export const MOTION_DEFAULTS = {
  turn: 0,
  tilt: 0,
  roll: 0,
  x: 0,
  y: 0,
  size: 1,
  speed: 1,
  sway: 1,
  spins: 0.75,
  rate: 1, // playback speed of the screen recordings
  focus: 0, // blur outside the focus spot, 0–1; 0 is off
  focusSize: 0.3, // focus spot radius as a share of the phone's width
};

// Pose keys can change during the video through stops on the timeline; the
// others (speed, sway, spins) shape the preset and apply throughout.
export const POSE_KEYS = ['turn', 'tilt', 'roll', 'x', 'y', 'size'];
// Focus glides between stops like the pose, so it can fade in and out.
export const FOCUS_KEYS = ['focus', 'focusSize'];
const GLIDE_KEYS = [...POSE_KEYS, ...FOCUS_KEYS];
// Stops also hold the recording speed, which doesn't glide: each stop's rate
// runs until the next stop, and before the first stop the panel's rate applies.
export const STOP_KEYS = [...GLIDE_KEYS, 'rate'];

// The adjustments in effect at time t. stops: [{ t, values }] sorted by t,
// values holding the STOP_KEYS. Without stops the panel values apply
// throughout; with stops the pose glides from one to the next and holds
// before the first and after the last.
export function motionAt(t, motion, stops) {
  if (!stops.length) return motion;
  let i = 0;
  while (i < stops.length - 1 && stops[i + 1].t <= t) i++;
  const a = stops[i];
  const b = stops[i + 1];
  const p = b && t > a.t ? easeInOutCubic((t - a.t) / (b.t - a.t)) : 0;
  const m = { ...motion };
  for (const k of GLIDE_KEYS) m[k] = b ? lerp(a.values[k], b.values[k], p) : a.values[k];
  m.rate = a.t <= t ? a.values.rate : motion.rate;
  return m;
}

// Recording speed as runs: [{ t, rate }] from t until the next run.
function rateRuns(motion, stops) {
  const runs = [{ t: 0, rate: motion.rate }];
  for (const s of [...stops].sort((a, b) => a.t - b.t)) {
    if (s.t <= 0) runs[0].rate = s.values.rate;
    else runs.push({ t: s.t, rate: s.values.rate });
  }
  return runs;
}

// Seconds of recording played by timeline time t.
export function recordingTime(t, motion, stops) {
  const runs = rateRuns(motion, stops);
  let r = 0;
  for (let i = 0; i < runs.length && runs[i].t < t; i++) {
    r += (Math.min(t, runs[i + 1]?.t ?? Infinity) - runs[i].t) * runs[i].rate;
  }
  return r;
}

// The timeline time at which r seconds of recording have played.
export function timelineTime(r, motion, stops) {
  const runs = rateRuns(motion, stops);
  for (let i = 0; ; i++) {
    const next = runs[i + 1];
    const span = next ? (next.t - runs[i].t) * runs[i].rate : Infinity;
    if (r <= span) return runs[i].t + r / runs[i].rate;
    r -= span;
  }
}

// Image mode: the phone at rest, square to the camera; the panel's pose is
// layered on top as in the video.
export const STILL = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, zoom: 0.95, bgx: 0, bgy: 0 };

// Each preset's name and description are in the locale files: ar.preset.<id>.
const pose = () => ({ px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, zoom: 1, bgx: 0, bgy: 0 });

export const PRESETS = [
  {
    id: 'spin',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(2.6 / m.speed, D * 0.6);
      const p = easeOutCubic(phase(t, 0, intro));
      s.ry = lerp(-Math.PI * 2 * m.spins, 0, p);
      s.rx = lerp(0.5, 0, p);
      s.rz = lerp(-0.3, 0, p);
      s.pz = lerp(-34, 0, p);
      s.py = lerp(-3, 0, p);
      // Idle sway fades in as the spin lands so there is no seam.
      const idle = m.sway * easeInOutCubic(phase(t, intro * 0.75, 1.6));
      const tt = t - intro;
      s.ry += idle * 0.16 * Math.sin(tt * 0.5);
      s.rx += idle * 0.05 * Math.sin(tt * 0.7 + 0.6);
      s.py += idle * 0.15 * Math.sin(tt * 0.9);
      s.zoom = lerp(1.0, 0.9, easeInOutCubic(phase(t, intro, D - intro)));
      s.bgx = -s.ry * 0.5;
      s.bgy = lerp(0.6, 0, p);
      return s;
    },
  },
  {
    id: 'rise',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(2.2 / m.speed, D * 0.6);
      const p = easeOutQuart(phase(t, 0, intro));
      s.py = lerp(-24, 0, p);
      s.rx = lerp(-0.95, 0, p);
      s.ry = lerp(0.35, 0, p);
      s.rz = lerp(0.18, 0, p);
      const idle = m.sway * easeInOutCubic(phase(t, intro * 0.6, 1.4));
      const tt = t - intro;
      s.py += idle * 0.28 * Math.sin(tt * 1.1);
      s.rx += idle * 0.045 * Math.sin(tt * 0.9 + 0.4);
      s.ry += idle * 0.1 * Math.sin(tt * 0.45);
      s.zoom = lerp(1.05, 0.95, easeInOutCubic(phase(t, 0, D)));
      s.bgy = lerp(-0.8, 0, p) + idle * 0.06 * Math.sin(tt * 1.1);
      return s;
    },
  },
  {
    id: 'hero',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(1.8 / m.speed, D * 0.5);
      const p = easeOutCubic(phase(t, 0, intro));
      const whole = easeInOutCubic(phase(t, 0, D));
      s.pz = lerp(-10, 0, p);
      s.ry = lerp(0.95, 0.45, p) - 0.25 * whole;
      s.rx = 0.1 + m.sway * 0.03 * Math.sin(t * 0.8);
      s.rz = -0.05 + m.sway * 0.02 * Math.sin(t * 0.6);
      s.py = m.sway * 0.3 * Math.sin(t * 1.0);
      s.zoom = lerp(1.14, 0.95, whole);
      s.bgx = lerp(0.6, -0.6, whole);
      return s;
    },
  },
  {
    id: 'side',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(2.0 / m.speed, D * 0.5);
      const outro = Math.min(1.8 / m.speed, D * 0.25);
      const p = easeOutCubic(phase(t, 0, intro));
      const mid = easeInOutCubic(phase(t, intro, D - intro - outro));
      const o = easeInOutCubic(phase(t, D - outro, outro));
      s.px = lerp(22, 0, p);
      s.ry = lerp(lerp(-1.15, -0.4, p), -0.26, mid);
      s.rz = lerp(0.14, 0.04, p);
      s.rx = 0.06;
      s.ry = lerp(s.ry, 0, o);
      s.rz = lerp(s.rz, 0, o);
      s.rx = lerp(s.rx, 0, o);
      s.zoom = lerp(lerp(1.02, 0.97, mid), 0.86, o);
      s.bgx = lerp(-1, -0.3, p) + 0.5 * mid;
      return s;
    },
  },
  {
    id: 'drop',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(1.8 / m.speed, D * 0.5);
      const p = phase(t, 0, intro);
      // Accelerates down for the first 40%, then two shrinking bounces.
      const fall = phase(t, 0, intro * 0.4);
      const b = phase(t, intro * 0.4, intro * 0.6);
      s.py = fall < 1 ? 26 * (1 - fall * fall) : 1.8 * Math.exp(-3 * b) * Math.abs(Math.sin(2 * Math.PI * b));
      s.rx = lerp(0.45, 0, easeOutCubic(p));
      s.rz = 0.1 * Math.exp(-4 * b) * Math.sin(4 * Math.PI * b);
      const idle = m.sway * easeInOutCubic(phase(t, intro * 0.8, 1.4));
      const tt = t - intro;
      s.py += idle * 0.22 * Math.sin(tt * 1.0);
      s.ry += idle * 0.12 * Math.sin(tt * 0.5);
      s.rx += idle * 0.04 * Math.sin(tt * 0.8 + 0.5);
      s.zoom = lerp(1.0, 0.94, easeInOutCubic(phase(t, intro, D - intro)));
      s.bgy = lerp(0.7, 0, easeOutCubic(p));
      return s;
    },
  },
  {
    id: 'flip',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(2.0 / m.speed, D * 0.55);
      const p = easeOutCubic(phase(t, 0, intro));
      s.rx = lerp(-Math.PI, 0, p);
      s.pz = lerp(-14, 0, p);
      s.py = lerp(-5, 0, p);
      s.ry = lerp(-0.25, 0, p);
      const idle = m.sway * easeInOutCubic(phase(t, intro * 0.75, 1.4));
      const tt = t - intro;
      s.rx += idle * 0.05 * Math.sin(tt * 0.7);
      s.ry += idle * 0.14 * Math.sin(tt * 0.45 + 0.3);
      s.py += idle * 0.2 * Math.sin(tt * 0.9);
      s.zoom = lerp(1.0, 0.93, easeInOutCubic(phase(t, intro, D - intro)));
      s.bgy = lerp(-0.6, 0, p);
      return s;
    },
  },
  {
    id: 'turntable',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(1.2 / m.speed, D * 0.3);
      const p = easeOutCubic(phase(t, 0, intro));
      // One full left–right swing over the video, so it ends facing front.
      const swing = Math.sin(2 * Math.PI * easeInOutCubic(phase(t, 0, D)));
      s.pz = lerp(-8, 0, p);
      s.ry = -0.6 * m.sway * swing;
      s.rx = 0.08;
      s.py = 0.15 * m.sway * Math.sin(t * 0.9);
      s.zoom = lerp(1.04, 0.96, easeInOutCubic(phase(t, 0, D)));
      s.bgx = -s.ry * 0.6;
      return s;
    },
  },
  {
    id: 'punch',
    at(t, D, m = MOTION_DEFAULTS) {
      const s = pose();
      const intro = Math.min(1.1 / m.speed, D * 0.4);
      const p = phase(t, 0, intro);
      s.zoom = lerp(2.4, 0.95, settle(p));
      s.ry = lerp(0.35, 0, easeOutCubic(p));
      s.rz = lerp(0.22, 0, easeOutCubic(p));
      const idle = m.sway * easeInOutCubic(phase(t, intro * 0.8, 1.4));
      const tt = t - intro;
      s.ry += idle * 0.12 * Math.sin(tt * 0.5);
      s.rx += idle * 0.04 * Math.sin(tt * 0.8);
      s.py += idle * 0.18 * Math.sin(tt * 1.0);
      s.zoom -= 0.05 * easeInOutCubic(phase(t, intro, D - intro));
      s.bgx = lerp(0.4, 0, easeOutCubic(p));
      return s;
    },
  },
];
