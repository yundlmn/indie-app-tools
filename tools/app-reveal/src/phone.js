import * as THREE from 'three';

// Shared pieces for the phone models: screen and glass materials and the
// drop shadow. Models and their colour finishes live in glbPhone.js.

// Size every phone model is scaled to, in centimetres. Framing and the
// drag-to-move sensitivity are derived from it.
export const PHONE = { W: 7.06, H: 14.66 };

// Area of the recording that gets painted out when hiding the recorded island,
// in points on a 393pt-wide frame. Measured on an iPhone screen recording: the
// recording pill (red dot) spans 109–277 × 14–49pt, the clock ends ~100pt and
// the status icons start ~283pt. The edges must sit in those gaps, because
// whatever is on an edge gets smeared across the patch.
const HEAL_PT = { left: 104.5, right: 280, top: 5, bottom: 53 };

const screenVertex = /* glsl */ `
  uniform vec2 uvRepeat;
  uniform vec2 uvOffset;
  varying vec2 vUv;
  void main() {
    vUv = uv * uvRepeat + uvOffset;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Inside the heal rect the recording is replaced by a Coons patch: a blend
// that matches the real pixels on all four edges, so gradients running in
// any direction continue through the painted-out island without a seam.
const screenFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec4 heal; // x0, y0, x1, y1 in texture uv (y0 = bottom edge)
  uniform float healOn;
  uniform float decodeSRGB;
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(map, vUv);
    if (healOn > 0.5 && vUv.x > heal.x && vUv.x < heal.z && vUv.y > heal.y && vUv.y < heal.w) {
      float u = (vUv.x - heal.x) / (heal.z - heal.x);
      float v = (vUv.y - heal.y) / (heal.w - heal.y);
      vec4 l = texture2D(map, vec2(heal.x, vUv.y));
      vec4 r = texture2D(map, vec2(heal.z, vUv.y));
      vec4 b = texture2D(map, vec2(vUv.x, heal.y));
      vec4 t = texture2D(map, vec2(vUv.x, heal.w));
      vec4 bl = texture2D(map, heal.xy);
      vec4 br = texture2D(map, heal.zy);
      vec4 tl = texture2D(map, heal.xw);
      vec4 tr = texture2D(map, heal.zw);
      c = mix(l, r, u) + mix(b, t, v)
        - mix(mix(bl, br, u), mix(tl, tr, u), v);
    }
    // three.js leaves sRGB video textures encoded and decodes them only in its
    // built-in materials, so a custom shader has to do it itself.
    if (decodeSRGB > 0.5) c = sRGBTransferEOTF(c);
    gl_FragColor = c;
    #include <colorspace_fragment>
  }
`;

// Video screen. screenAspect is width / height of the mesh the material is
// applied to; its UVs must span 0..1 across it.
export function createScreenMaterial(screenAspect) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      uvRepeat: { value: new THREE.Vector2(1, 1) },
      uvOffset: { value: new THREE.Vector2(0, 0) },
      heal: { value: new THREE.Vector4() },
      healOn: { value: 0 },
      decodeSRGB: { value: 0 },
    },
    vertexShader: screenVertex,
    fragmentShader: screenFragment,
  });
  let healWanted = true;
  let healAllowed = false;

  // Cover-fit the source into the screen, cropping whichever side overflows.
  // heal: whether this source may contain a recorded Dynamic Island.
  function setTexture(tex, srcAspect, { heal = false } = {}) {
    const u = material.uniforms;
    u.uvRepeat.value.set(1, 1);
    u.uvOffset.value.set(0, 0);
    if (srcAspect > screenAspect) {
      const r = screenAspect / srcAspect;
      u.uvRepeat.value.x = r;
      u.uvOffset.value.x = (1 - r) / 2;
    } else {
      const r = srcAspect / screenAspect;
      u.uvRepeat.value.y = r;
      u.uvOffset.value.y = (1 - r) / 2;
    }
    // Texture uv has y = 1 at the top of the frame, unless the texture isn't
    // flipped on upload (decoded video frames): then the top is at y = 0.
    const top = tex.flipY !== false;
    if (!top) {
      u.uvRepeat.value.y *= -1;
      u.uvOffset.value.y = 1 - u.uvOffset.value.y;
    }
    const frameHeightPt = 393 / srcAspect;
    const y = (pt) => (top ? 1 - pt / frameHeightPt : pt / frameHeightPt);
    u.heal.value.set(HEAL_PT.left / 393, Math.min(y(HEAL_PT.top), y(HEAL_PT.bottom)), HEAL_PT.right / 393, Math.max(y(HEAL_PT.top), y(HEAL_PT.bottom)));
    u.map.value = tex;
    u.decodeSRGB.value = tex.isVideoTexture && tex.colorSpace === THREE.SRGBColorSpace ? 1 : 0;
    healAllowed = heal;
    u.healOn.value = healWanted && healAllowed ? 1 : 0;
  }

  function setHeal(on) {
    healWanted = on;
    material.uniforms.healOn.value = healWanted && healAllowed ? 1 : 0;
  }

  return { material, setTexture, setHeal };
}


// Cover-glass glare: additive, and zero when the screen faces the camera, so
// the recording keeps its true colours head-on and only catches light as the
// phone turns (Fresnel falloff).
export function createGlareMaterial({ strength = 0.55, power = 3 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { strength: { value: strength }, power: { value: power } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float strength;
      uniform float power;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        // Fade out again when fully edge-on, so rims don't glow as white lines.
        float glare = pow(1.0 - facing, power) * smoothstep(0.0, 0.3, facing) * strength;
        gl_FragColor = vec4(vec3(glare), 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

// Soft blurred rounded rect, used as a drop shadow behind the phone.
export function createShadow() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.shadowColor = 'rgba(0,0,0,1)';
  ctx.shadowBlur = 90;
  ctx.shadowOffsetX = 2000;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.roundRect(140 - 2000, 170, 232, 684, 50);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(PHONE.W * 2.2, PHONE.H * 1.5),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }),
  );
  return mesh;
}
