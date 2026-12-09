import * as THREE from 'three';

// Full-frame backdrop drawn in its own pass behind the 3D scene.
// Cover-fits the image and keeps a small overscan margin for parallax.
const OVERSCAN = 1.12;
// Blur radius as a fraction of the frame height (~58px at 1920).
// Taps are Gaussian-weighted, so the visible softness is about a third of this.
const BLUR = 0.03;
const TAPS = 96;
// Longest side of the pre-blurred copy; the blur hides the lower resolution.
const BLURRED_MAX = 2048;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Golden-angle disc with Gaussian weights. Each tap reads a lower mip level
// sized to the gap between taps, so wide radii stay smooth instead of grainy.
// Run once per image, format and blur setting, into a texture: the parallax
// only shifts the backdrop, and a shifted blur is the blur shifted.
const blurShader = /* glsl */ `
  uniform sampler2D map;
  uniform vec2 radius;
  varying vec2 vUv;
  void main() {
    float texels = radius.y * float(textureSize(map, 0).y);
    float lod = log2(max(1.0, texels * sqrt(3.14159 / float(${TAPS}))));
    vec4 sum = vec4(0.0);
    float total = 0.0;
    for (int i = 0; i < ${TAPS}; i++) {
      float f = (float(i) + 0.5) / float(${TAPS});
      float a = float(i) * 2.39996323;
      float w = exp(-4.0 * f);
      sum += textureLod(map, vUv + vec2(cos(a), sin(a)) * sqrt(f) * radius, lod) * w;
      total += w;
    }
    gl_FragColor = sum / total;
    #include <colorspace_fragment>
  }
`;

// Per frame: the visible, parallax-shifted crop of the (blurred) image.
const showShader = /* glsl */ `
  uniform sampler2D map;
  uniform vec2 repeat;
  uniform vec2 offset;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(map, vUv * repeat + offset);
    #include <colorspace_fragment>
  }
`;

const pass = (uniforms, fragmentShader) => {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  return scene;
};

export function createBackground() {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurUniforms = { map: { value: null }, radius: { value: new THREE.Vector2() } };
  const showUniforms = { map: { value: null }, repeat: { value: new THREE.Vector2(1, 1) }, offset: { value: new THREE.Vector2() } };
  const blurScene = pass(blurUniforms, blurShader);
  const showScene = pass(showUniforms, showShader);
  let source = null;
  let texAspect = 1;
  let blur = true;
  let blurred = null; // render target holding the blurred image
  let blurredFor = ''; // what it was blurred for; redone when that changes

  function setTexture(tex, aspect) {
    source?.dispose();
    tex.colorSpace = THREE.SRGBColorSpace;
    source = tex;
    texAspect = aspect;
    blurredFor = '';
  }

  // shift: [-1, 1] on each axis, mapped onto the available overscan margin.
  function update(canvasAspect, shiftX = 0, shiftY = 0) {
    if (!source) return;
    let rx = 1;
    let ry = 1;
    if (texAspect > canvasAspect) rx = canvasAspect / texAspect;
    else ry = texAspect / canvasAspect;
    rx /= OVERSCAN;
    ry /= OVERSCAN;
    const mx = (1 - rx) / 2;
    const my = (1 - ry) / 2;
    showUniforms.repeat.value.set(rx, ry);
    showUniforms.offset.value.set(mx + mx * shiftX, my + my * shiftY);
    // The radius is in image uv, so it depends on how the image is cropped.
    blurUniforms.radius.value.set((BLUR / canvasAspect) * rx, BLUR * ry);
  }

  function setBlur(on) {
    blur = on;
  }

  // Draws the backdrop, blurring the image first if anything changed.
  function render(renderer) {
    if (!source) return;
    if (!blur) {
      showUniforms.map.value = source;
    } else {
      const key = `${source.id}|${blurUniforms.radius.value.x}|${blurUniforms.radius.value.y}`;
      if (key !== blurredFor) {
        const img = source.image;
        const k = Math.min(1, BLURRED_MAX / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * k));
        const h = Math.max(1, Math.round(img.height * k));
        if (!blurred || blurred.width !== w || blurred.height !== h) {
          blurred?.dispose();
          // sRGB storage: 8 bits without banding in the dark gradients.
          blurred = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, colorSpace: THREE.SRGBColorSpace });
        }
        blurUniforms.map.value = source;
        const previous = renderer.getRenderTarget();
        renderer.setRenderTarget(blurred);
        renderer.render(blurScene, camera);
        renderer.setRenderTarget(previous);
        blurredFor = key;
      }
      showUniforms.map.value = blurred.texture;
    }
    renderer.render(showScene, camera);
  }

  return { setTexture, update, setBlur, render };
}

// The built-in Light and Dark backgrounds: soft overlapping glows, drawn so
// the repo ships no third-party images.
const DRAWN = {
  // [x, y, radius] as fractions of the width, then the colour.
  light: {
    base: '#a39484',
    glows: [
      [0.08, 0.5, 0.45, 'rgba(196, 164, 112, 0.95)'],
      [0.3, 0.2, 0.35, 'rgba(214, 196, 172, 0.85)'],
      [0.52, 0.05, 0.3, 'rgba(120, 98, 82, 0.6)'],
      [0.98, 0.45, 0.4, 'rgba(206, 202, 196, 0.95)'],
      [0.62, 0.95, 0.4, 'rgba(98, 112, 140, 0.85)'],
      [0.38, 1.0, 0.3, 'rgba(66, 64, 90, 0.9)'],
      [0.02, 1.0, 0.25, 'rgba(104, 88, 74, 0.8)'],
    ],
  },
  dark: {
    base: '#1d1e30',
    glows: [
      [0.25, 0.4, 0.4, 'rgba(48, 46, 74, 0.9)'],
      [0.6, 0.3, 0.35, 'rgba(46, 48, 76, 0.8)'],
      [1.0, 0.7, 0.35, 'rgba(60, 72, 104, 0.95)'],
      [0.42, 0.98, 0.35, 'rgba(14, 15, 24, 0.9)'],
      [0.05, 0.05, 0.3, 'rgba(22, 22, 36, 0.8)'],
    ],
  },
};

export function drawnBackgroundCanvas(id) {
  const spec = DRAWN[id] ?? DRAWN.dark;
  const c = document.createElement('canvas');
  c.width = 2400;
  c.height = 1650;
  const ctx = c.getContext('2d');
  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, c.width, c.height);
  for (const [x, y, r, color] of spec.glows) {
    const g = ctx.createRadialGradient(x * c.width, y * c.height, 0, x * c.width, y * c.height, r * c.width);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  return c;
}

// line: what to drop, under "Your app here".
export function placeholderScreenCanvas(line) {
  const c = document.createElement('canvas');
  c.width = 600;
  c.height = 1302;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 600, 1302);
  g.addColorStop(0, '#1d1b3a');
  g.addColorStop(1, '#0f2b3a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.roundRect(40, 200, 520, 300, 36);
  ctx.roundRect(40, 530, 250, 250, 32);
  ctx.roundRect(310, 530, 250, 250, 32);
  ctx.roundRect(40, 810, 520, 120, 28);
  ctx.roundRect(40, 950, 520, 120, 28);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '600 44px -apple-system, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Your app here', 300, 340);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '400 26px -apple-system, system-ui, sans-serif';
  ctx.fillText(line, 300, 390);
  return c;
}
