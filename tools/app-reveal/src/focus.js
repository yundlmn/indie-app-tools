import * as THREE from 'three';

// Focus: after the frame is drawn, everything outside a circle is blurred and
// slightly dimmed, so the eye goes to one spot. The finished frame is copied
// off the canvas, blurred at half size (two Gaussian passes) and mixed back
// over it through a soft-edged circular mask.
//
// Works on the canvas's final pixels (tone mapped, sRGB, premultiplied when
// transparent), so every pass passes values through without colour conversion.

// Blur radius as a fraction of the frame height at full strength.
const BLUR = 0.022;
const TAPS = 12; // per side, per pass
const DIM = 0.12; // darkening outside the circle at full strength
const FEATHER = 0.45; // soft edge, as a share of the radius

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const copyShader = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(map, vUv);
  }
`;

// step: uv distance between taps, along one axis.
const blurShader = /* glsl */ `
  uniform sampler2D map;
  uniform vec2 step;
  varying vec2 vUv;
  void main() {
    float sigma = float(${TAPS}) / 2.5;
    vec4 sum = texture2D(map, vUv);
    float total = 1.0;
    for (int i = 1; i <= ${TAPS}; i++) {
      float w = exp(-float(i * i) / (2.0 * sigma * sigma));
      sum += (texture2D(map, vUv + step * float(i)) + texture2D(map, vUv - step * float(i))) * w;
      total += 2.0 * w;
    }
    gl_FragColor = sum / total;
  }
`;

// center in frame uv, radius and feather in frame heights.
const mixShader = /* glsl */ `
  uniform sampler2D sharp;
  uniform sampler2D blurred;
  uniform vec2 center;
  uniform float radius;
  uniform float feather;
  uniform float aspect;
  uniform float dim;
  varying vec2 vUv;
  void main() {
    float d = length((vUv - center) * vec2(aspect, 1.0));
    float m = smoothstep(radius, radius + feather, d);
    vec4 b = texture2D(blurred, vUv);
    b.rgb *= 1.0 - dim;
    gl_FragColor = mix(texture2D(sharp, vUv), b, m);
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

export function createFocus() {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const copyUniforms = { map: { value: null } };
  const blurUniforms = { map: { value: null }, step: { value: new THREE.Vector2() } };
  const mixUniforms = {
    sharp: { value: null },
    blurred: { value: null },
    center: { value: new THREE.Vector2() },
    radius: { value: 0 },
    feather: { value: 0 },
    aspect: { value: 1 },
    dim: { value: 0 },
  };
  const copyScene = pass(copyUniforms, copyShader);
  const blurScene = pass(blurUniforms, blurShader);
  const mixScene = pass(mixUniforms, mixShader);
  const size = new THREE.Vector2();
  let frame = null; // the drawn frame, copied off the canvas
  let half = null; // it at half size, then blurred across
  let across = null; // blurred across, then down
  let done = null;

  function fit(w, h) {
    if (frame?.image.width === w && frame?.image.height === h) return;
    frame?.dispose();
    for (const rt of [half, across, done]) rt?.dispose();
    frame = new THREE.FramebufferTexture(w, h);
    frame.minFilter = frame.magFilter = THREE.LinearFilter;
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    const target = () => new THREE.WebGLRenderTarget(hw, hh, { depthBuffer: false });
    half = target();
    across = target();
    done = target();
  }

  // Blurs the canvas outside the circle. x, y: its centre in frame uv (y up);
  // radius in frame heights; strength 0–1 scales the blur and the dimming.
  function render(renderer, { x, y, radius, strength }) {
    renderer.getDrawingBufferSize(size);
    fit(size.x, size.y);
    renderer.copyFramebufferToTexture(frame);
    const previous = renderer.getRenderTarget();

    copyUniforms.map.value = frame;
    renderer.setRenderTarget(half);
    renderer.render(copyScene, camera);

    const r = (BLUR * strength) / TAPS;
    blurUniforms.map.value = half.texture;
    blurUniforms.step.value.set((r * size.y) / size.x, 0);
    renderer.setRenderTarget(across);
    renderer.render(blurScene, camera);
    blurUniforms.map.value = across.texture;
    blurUniforms.step.value.set(0, r);
    renderer.setRenderTarget(done);
    renderer.render(blurScene, camera);

    mixUniforms.sharp.value = frame;
    mixUniforms.blurred.value = done.texture;
    mixUniforms.center.value.set(x, y);
    mixUniforms.radius.value = radius;
    mixUniforms.feather.value = radius * FEATHER;
    mixUniforms.aspect.value = size.x / size.y;
    mixUniforms.dim.value = DIM * strength;
    renderer.setRenderTarget(previous);
    renderer.render(mixScene, camera);
  }

  return { render };
}
