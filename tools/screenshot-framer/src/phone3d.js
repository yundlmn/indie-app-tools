// The 3D iPhone: App Reveal's bundled model (CC-BY, see THIRD_PARTY.md)
// rendered to a still with a transparent background, then placed on the slide
// like a flat device. Loaded only when 3D is picked (three.js + a 4 MB model).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadGlbPhone, MODELS } from '../../app-reveal/src/glbPhone.js';
import { PHONE } from '../../app-reveal/src/phone.js';

const FOV = 18;
// The render is this much larger than the phone, so turned corners fit.
const ROOM = { w: 1.75, h: 1.25 };
// Flat frame colours → the model's finishes.
const FINISH = { black: 'black', silver: 'silver', glacier: 'glacier', burgundy: 'burgundy' };

export async function createPhone3d() {
  const spec = MODELS.builtin;
  const model = await loadGlbPhone(spec, spec.variants.burgundy.url);
  const phone = model.instance(0);

  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(-12, 22, 30);
  scene.add(key, phone.group);

  const camera = new THREE.PerspectiveCamera(FOV, ROOM.w * (PHONE.W / PHONE.H) / ROOM.h, 1, 1000);
  camera.position.z = (PHONE.H * ROOM.h) / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));

  // Screenshots become textures once each (as canvases: WebGL won't flip an
  // ImageBitmap, and three.js expects flipped images).
  const textures = new WeakMap();
  function texture(img) {
    if (!textures.has(img)) {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textures.set(img, tex);
    }
    return textures.get(img);
  }

  let finish = null;
  return {
    // Renders the phone `dw` pixels wide; returns the canvas.
    // pose: { frame, tilt, yaw, pitch } (degrees)
    render(img, dw, pose) {
      const dh = dw * (PHONE.H / PHONE.W);
      renderer.setSize(Math.round(dw * ROOM.w), Math.round(dh * ROOM.h), false);
      const f = FINISH[pose.frame] ?? 'burgundy';
      if (f !== finish) {
        model.setTint(spec.variants[f].tint);
        finish = f;
      }
      phone.setScreenTexture(texture(img), img.width / img.height);
      phone.group.rotation.set(
        THREE.MathUtils.degToRad(pose.pitch ?? 0),
        THREE.MathUtils.degToRad(pose.yaw ?? 0),
        THREE.MathUtils.degToRad(-(pose.tilt ?? 0)),
      );
      renderer.render(scene, camera);
      return canvas;
    },
  };
}
