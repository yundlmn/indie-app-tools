// Fetches the developer's apps from Apple's public lookup API into
// tools/shared/apps.json, with icons in public/apps/. Run with `npm run apps`;
// it also runs before every build. If Apple can't be reached, the last saved
// copy stays in place and the build carries on.
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { DEVELOPER } from '../tools/shared/tools.js';

const OUT = new URL('../tools/shared/apps.json', import.meta.url);
const ICONS = new URL('../public/apps/', import.meta.url);

async function lookup(country) {
  const url = `https://itunes.apple.com/lookup?id=${DEVELOPER.id}&entity=software&limit=200&country=${country}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Apple lookup failed: ${res.status}`);
  return (await res.json()).results;
}

try {
  // An app may not be in the US store (yet): a new one can show up in one
  // store's listing hours before another's. So the US and Ukrainian lists are
  // combined, US details first.
  const lists = await Promise.all(['us', 'ua'].map(lookup));
  const artist = lists.flat().find((r) => r.wrapperType === 'artist');
  const seen = new Set();
  const results = lists.flat().filter((r) => r.kind !== 'software' || (!seen.has(r.trackId) && seen.add(r.trackId)));
  const apps = [];
  await mkdir(ICONS, { recursive: true });
  for (const r of results.filter((x) => x.kind === 'software')) {
    const extra = DEVELOPER.apps[r.trackId] ?? {};
    if (extra.hide) continue;
    // App Store titles are usually "Name: Tagline".
    const [name, ...rest] = r.trackName.split(':');
    const icon = `${r.trackId}.png`;
    const art = await fetch(r.artworkUrl512.replace(/\/\d+x\d+bb\.\w+$/, '/256x256bb.png'));
    if (!art.ok) throw new Error(`Icon download failed for ${r.trackName}: ${art.status}`);
    await writeFile(new URL(icon, ICONS), Buffer.from(await art.arrayBuffer()));
    apps.push({
      id: String(r.trackId),
      name: name.trim(),
      tagline: extra.tagline ?? (rest.join(':').trim() || r.primaryGenreName),
      // No storefront in the link: Apple opens the visitor's own store.
      url: `https://apps.apple.com/app/id${r.trackId}`,
      icon: `/apps/${icon}`,
    });
  }
  const place = (a) => {
    const i = (DEVELOPER.order ?? []).indexOf(a.id);
    return i < 0 ? Infinity : i;
  };
  apps.sort((a, b) => place(a) - place(b));
  // Drop icons of apps no longer listed.
  const keep = new Set(apps.map((a) => a.icon.split('/').pop()));
  for (const f of await readdir(ICONS)) if (!keep.has(f)) await rm(new URL(f, ICONS));

  const data = {
    developer: { name: artist?.artistName ?? '', url: `https://apps.apple.com/developer/id${DEVELOPER.id}` },
    apps,
  };
  await writeFile(OUT, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`apps: saved ${apps.length} app(s) by ${data.developer.name}`);
} catch (err) {
  console.warn(`apps: ${err.message}; keeping the saved list`);
}
