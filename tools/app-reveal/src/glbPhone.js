import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PHONE, createGlareMaterial, createScreenMaterial } from './phone.js';

// Phone models.
//   screen  material name of the display, which gets the recording
//   island  node or material names forming the Dynamic Island; covered with
//           a plain black pill so the selfie lens doesn't show
//   glass   cover-glass materials to swap for glare-only glass (optional)
//   tint    material name → part; each variant's `tint` gives the part
//           colours (linear RGB). Models without it use each file as-is.
//   bundled true when the file ships with the app, so every colour is
//           always available
//
// Real-world finishes, from the extraakash 18 Pro Max files: colours in
// linear RGB for the body aluminium, back glass, antenna lines and logo, plus
// the roughness of the body and back glass.
const COLOURS = {
  burgundy: {
    frame: [0.122, 0.0582, 0.0677],
    panel: [0.0582, 0.0104, 0.0161],
    antenna: [0.0738, 0.0199, 0.0242],
    logo: [0.0987, 0.0329, 0.0415],
    roughness: { frame: 0.27, panel: 0.3 },
  },
  glacier: {
    frame: [0.3736, 0.4423, 0.5418],
    panel: [0.2888, 0.344, 0.4151],
    antenna: [0.3021, 0.3736, 0.5114],
    logo: [0.5174, 0.5924, 0.7519],
    roughness: { frame: 0.41, panel: 0.3 },
  },
  black: {
    frame: [0.0415, 0.043, 0.0446],
    panel: [0.0097, 0.0097, 0.0104],
    antenna: [0.005, 0.005, 0.0055],
    logo: [0.0316, 0.0329, 0.0342],
    roughness: { frame: 0.275, panel: 0.45 },
  },
  silver: {
    frame: [0.7083, 0.7012, 0.687],
    panel: [0.5295, 0.5295, 0.5114],
    antenna: [0.5668, 0.5605, 0.5356],
    logo: [0.8355, 0.8355, 0.7893],
    roughness: { frame: 0.37, panel: 0.3 },
  },
};

export const MODELS = {
  // Ships with the app: "iPhone 18 Pro Max" by Ranguel, CC-BY 4.0, tinted to
  // each colour. (Copy slimmed: wallpaper removed, normal map at 1024 px.)
  builtin: {
    label: 'Built-in',
    credit: { model: 'iPhone 18 Pro Max', author: 'Ranguel', license: 'CC-BY 4.0' },
    bundled: true,
    screen: /^OLED$/,
    island: /^OLED_off$/,
    // Front cover glass is 78% opaque black in the file and would darken the
    // recording, so it becomes glare-only glass.
    glass: ['Glass'],
    // Tinted parts lose their grain normal map: at video sizes it reads as
    // glitter, and the real finish looks smooth.
    tint: {
      Anodized_aluminum: 'frame',
      Metal_Screw: 'frame',
      Metal_tint: 'frame', // the metal seen through the back glass
      Frosted_glass: 'panel',
      Plastic_antena: 'antenna',
      Tinted_glass: 'logo',
    },
    defaultVariant: 'burgundy',
    variants: {
      burgundy: { label: 'Burgundy', swatch: 0x4d1821, url: '/app-reveal/models/builtin-18-pro-max.glb', tint: COLOURS.burgundy },
      glacier: { label: 'Glacier', swatch: 0xe8f2ff, url: '/app-reveal/models/builtin-18-pro-max.glb', tint: COLOURS.glacier },
      black: { label: 'Black', swatch: 0x3c3c3c, url: '/app-reveal/models/builtin-18-pro-max.glb', tint: COLOURS.black },
      silver: { label: 'Silver', swatch: 0xf7f7f7, url: '/app-reveal/models/builtin-18-pro-max.glb', tint: COLOURS.silver },
    },
  },
  // One file per colour, used as-is. Sketchfab Standard license: fine for
  // making videos, not for redistribution, so they're kept out of git.
  '18-pro-max': {
    label: '18 Pro Max',
    credit: { model: 'iPhone 18 Pro Max', author: 'extraakash', license: 'Sketchfab Standard license' },
    screen: /_Screen$/,
    island: /^Front_(Sensor|Cam)/,
    defaultVariant: 'burgundy',
    // Recognised by file name in public/app-reveal/models/; download links in README.
    variants: {
      burgundy: {
        label: 'Burgundy',
        swatch: 0x4d1821,
        url: '/app-reveal/models/iphone-18-pro-max-burgundy.glb',
      },
      glacier: {
        label: 'Glacier',
        swatch: 0xe8f2ff,
        url: '/app-reveal/models/iphone-18-pro-max-glacier.glb',
      },
      black: {
        label: 'Black',
        swatch: 0x3c3c3c,
        url: '/app-reveal/models/iphone-18-pro-max-black.glb',
      },
      silver: {
        label: 'Silver',
        swatch: 0xf7f7f7,
        url: '/app-reveal/models/iphone-18-pro-max-silver.glb',
      },
    },
  },
};

// Any other .glb in public/app-reveal/models/ becomes a model of its own, used as-is.
// Its screen is found by name: the largest part whose material or object name
// contains Screen, Display, OLED or LCD.
export function customModel(file) {
  const label = file
    .replace(/\.glb$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    label,
    credit: null,
    screen: /screen|display|oled|lcd/i,
    defaultVariant: 'default',
    variants: { default: { label, url: `/app-reveal/models/${file}` } },
  };
}

// Thrown when a model file hasn't been downloaded yet. The dev server answers
// a missing file with its HTML page, so check for the GLB signature.
export class MissingModelError extends Error {}

export async function loadGlbPhone(spec, url) {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(4, buf.byteLength)));
  if (!res.ok || magic !== 'glTF') throw new MissingModelError(url);
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const byMaterial = [];
  const byObject = [];
  const materialNames = new Set();
  const tinted = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name;
    materialNames.add(name);
    if (spec.screen.test(name)) byMaterial.push(o);
    else if (spec.screen.test(o.name)) byObject.push(o);
    if (spec.glass?.includes(name)) o.material = createGlareMaterial();
    if (spec.tint?.[name]) {
      o.material.normalMap = null;
      o.material.needsUpdate = true;
      tinted.push([o.material, spec.tint[name]]);
    }
  });
  const candidates = byMaterial.length ? byMaterial : byObject;
  if (!candidates.length) {
    const names = [...materialNames].filter(Boolean).join(', ');
    throw new Error(`Could not find the screen in the 3D model (materials: ${names || 'none named'}).`);
  }
  // Largest front-facing area wins, so a "Screen_Border" doesn't beat the screen.
  const faceArea = (o) => {
    const b = new THREE.Box3().setFromObject(o);
    return (b.max.x - b.min.x) * (b.max.y - b.min.y);
  };
  const screenMesh = candidates.reduce((a, b) => (faceArea(b) > faceArea(a) ? b : a));

  // Work in model space, whatever orientation the file uses: the phone stands
  // along y, and the screen faces +z or -z. The screen sits on the face it
  // looks out of, so compare its depth with the middle of the whole phone
  // (vertex normals aren't reliable for this).
  const geo = screenMesh.geometry;
  const pos = geo.attributes.position;
  const toModel = screenMesh.matrixWorld;
  const modelBox = new THREE.Box3().setFromObject(root);
  const sb = new THREE.Box3().setFromObject(screenMesh);
  const facesBack = (sb.min.z + sb.max.z) / 2 < (modelBox.min.z + modelBox.max.z) / 2;

  // Planar UVs over the screen bounds. Seen from the front of a screen that
  // faces -z, +x is the viewer's left, so u is mirrored.
  const sw = sb.max.x - sb.min.x;
  const sh = sb.max.y - sb.min.y;
  const uv = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
    uv[i * 2] = facesBack ? (sb.max.x - v.x) / sw : (v.x - sb.min.x) / sw;
    uv[i * 2 + 1] = (v.y - sb.min.y) / sh;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // The front of the screen at (u, v) of those UVs, in the screen mesh's own
  // space, for the focus spot.
  const toMesh = toModel.clone().invert();
  const screenLocal = (u, v, target) =>
    target.set(facesBack ? sb.max.x - u * sw : sb.min.x + u * sw, sb.min.y + v * sh, facesBack ? sb.min.z : sb.max.z).applyMatrix4(toMesh);
  const newScreen = () => {
    const screen = createScreenMaterial(sw / sh);
    // Models don't agree on the screen's winding; draw it from either side.
    screen.material.side = THREE.DoubleSide;
    // Some models put the screen exactly level with the black front glass;
    // pull it forward in depth so it always wins instead of flickering.
    screen.material.polygonOffset = true;
    screen.material.polygonOffsetFactor = -1;
    screen.material.polygonOffsetUnits = -4;
    return screen;
  };
  const screen = newScreen();
  screenMesh.material = screen.material;

  if (spec.island) {
    const ib = new THREE.Box3();
    root.traverse((o) => {
      if (spec.island.test(o.name) || (o.isMesh && spec.island.test(o.material.name))) {
        ib.union(new THREE.Box3().setFromObject(o));
      }
    });
    if (!ib.isEmpty()) root.add(islandPill(ib, sb, modelBox, facesBack));
  }

  // Centre, scale to the shared phone height and turn the screen to +z.
  const center = modelBox.getCenter(new THREE.Vector3());
  const size = modelBox.getSize(new THREE.Vector3());
  root.position.sub(center);
  const pivot = new THREE.Group();
  if (facesBack) pivot.rotation.y = Math.PI;
  pivot.scale.setScalar(PHONE.H / size.y);
  pivot.add(root);

  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  group.add(pivot);

  // Colours a tintable model; parts the variant doesn't list are left alone.
  function setTint(colours) {
    if (!colours) return;
    for (const [material, part] of tinted) {
      if (colours[part]) material.color.setRGB(...colours[part]);
      if (colours.roughness?.[part] !== undefined) material.roughness = colours.roughness[part];
    }
  }

  // Phones on stage: instance(0) is the loaded model itself, later ones are
  // clones sharing its geometry and body materials (so setTint colours them
  // all) with a screen of their own. screenPoint(u, v, target) gives a point
  // on the screen in world space (as of the last matrix update).
  const phone = (g, mesh, own) => ({
    group: g,
    screenMesh: mesh,
    screenPoint: (u, v, target) => screenLocal(u, v, target).applyMatrix4(mesh.matrixWorld),
    setScreenTexture: own.setTexture,
    setHeal: own.setHeal,
  });
  const instances = [phone(group, screenMesh, screen)];
  function instance(i) {
    while (instances.length <= i) {
      const g = group.clone(true);
      const own = newScreen();
      let mesh = null;
      g.traverse((o) => {
        if (o.isMesh && o.material === screen.material) {
          o.material = own.material;
          mesh = o;
        }
      });
      instances.push(phone(g, mesh, own));
    }
    return instances[i];
  }

  return { instance, setTint };
}

// Black capsule over the island bounds, just in front of the screen.
function islandPill(ib, screenBox, modelBox, facesBack) {
  const w = ib.max.x - ib.min.x;
  const h = ib.max.y - ib.min.y;
  const r = Math.min(w, h) / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.absarc(w / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.absarc(-w / 2 + r, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  const pill = new THREE.Mesh(
    new THREE.ShapeGeometry(shape, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }),
  );
  const eps = (modelBox.max.z - modelBox.min.z) * 0.002;
  const z = facesBack ? Math.min(ib.min.z, screenBox.min.z) - eps : Math.max(ib.max.z, screenBox.max.z) + eps;
  pill.position.set((ib.min.x + ib.max.x) / 2, (ib.min.y + ib.max.y) / 2, z);
  return pill;
}
