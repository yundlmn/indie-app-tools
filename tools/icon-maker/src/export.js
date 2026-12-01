// Export: every icon file in one zip.
//   ios/AppIcon.appiconset/   1024 default, dark and tinted + Contents.json
//                             (Xcode 16+: one size, with dark and tinted appearances)
//   app-store/                the same three 1024 PNGs, square, no transparency
//   android/                  mipmap-*/ic_launcher(.png, _round.png) + Play Store 512
//   web/                      favicon.ico (16/32/48), apple-touch-icon 180, 192, 512
import { opaquePng, text } from '../../shared/files.js';
import { renderAt } from './render.js';

const ANDROID = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

const png = (canvas) => new Promise((resolve) => canvas.toBlob((b) => resolve(b.arrayBuffer()), 'image/png'));

export async function buildFiles(project, images) {
  const files = [];
  const add = async (path, size, options) => files.push([path, new Uint8Array(await png(renderAt(size, project, { images, ...options })))]);
  const addOpaque = async (path, options) => files.push([path, await opaquePng(renderAt(1024, project, { images, ...options }))]);

  await addOpaque('ios/AppIcon.appiconset/icon-1024.png', {});
  await addOpaque('ios/AppIcon.appiconset/icon-1024-dark.png', { appearance: 'dark' });
  await addOpaque('ios/AppIcon.appiconset/icon-1024-tinted.png', { appearance: 'tinted' });
  files.push(['ios/AppIcon.appiconset/Contents.json', text(JSON.stringify(contentsJson(), null, 2))]);
  for (const [name, data] of files.slice(0, 3)) files.push([name.replace('ios/AppIcon.appiconset/', 'app-store/'), data]);

  for (const [density, size] of Object.entries(ANDROID)) {
    await add(`android/mipmap-${density}/ic_launcher.png`, size, { mask: 'squircle' });
    await add(`android/mipmap-${density}/ic_launcher_round.png`, size, { mask: 'circle' });
  }
  await add('android/play-store-512.png', 512, {});

  const icoSizes = [16, 32, 48];
  const icoPngs = [];
  for (const s of icoSizes) icoPngs.push(new Uint8Array(await png(renderAt(s, project, { images, mask: 'squircle' }))));
  files.push(['web/favicon.ico', ico(icoSizes, icoPngs)]);
  await add('web/apple-touch-icon.png', 180, {});
  await add('web/icon-192.png', 192, {});
  await add('web/icon-512.png', 512, {});
  files.push(['README.txt', text(README)]);
  return files;
}

function contentsJson() {
  const entry = (filename, appearance) => ({
    ...(appearance ? { appearances: [{ appearance: 'luminosity', value: appearance }] } : {}),
    filename,
    idiom: 'universal',
    platform: 'ios',
    size: '1024x1024',
  });
  return {
    images: [entry('icon-1024.png'), entry('icon-1024-dark.png', 'dark'), entry('icon-1024-tinted.png', 'tinted')],
    info: { author: 'xcode', version: 1 },
  };
}

const README = `Icon files from Indie App Tools (indieapptools.com/icon-maker/)

ios/AppIcon.appiconset   Drag into your Xcode asset catalog (replace AppIcon).
                         One 1024 size with dark and tinted versions (Xcode 16+).
app-store/               The 1024 PNGs on their own.
android/                 Copy the mipmap-* folders into app/src/main/res/.
                         play-store-512.png is for the Play Console listing.
web/                     favicon.ico, apple-touch-icon.png (180),
                         icon-192.png and icon-512.png for a web manifest.
`;


// ICO with PNG entries (supported by every current browser).
function ico(sizes, pngs) {
  const header = 6 + 16 * sizes.length;
  const total = header + pngs.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, sizes.length, true);
  let offset = header;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    out[e] = s >= 256 ? 0 : s;
    out[e + 1] = s >= 256 ? 0 : s;
    v.setUint16(e + 4, 1, true); // colour planes
    v.setUint16(e + 6, 32, true); // bits per pixel
    v.setUint32(e + 8, pngs[i].length, true);
    v.setUint32(e + 12, offset, true);
    out.set(pngs[i], offset);
    offset += pngs[i].length;
  });
  return out;
}
