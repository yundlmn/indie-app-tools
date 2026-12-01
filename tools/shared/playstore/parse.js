// Reading Google Play's answers (see requests.js). Pure functions: the relay,
// the website and the command-line tool all use them. Each throws if the
// answer isn't what Google Play usually sends.

const unexpected = () => Object.assign(new Error('unexpected answer from Google Play'), { play: true });
const icon = (u, size) => (u ? `${u}=w${size}` : '');

// "batchexecute" answers: length-prefixed lines; ours starts with ["wrb.fr","<rpc>".
function rpcPayload(text, rpc) {
  const line = text.split('\n').find((l) => l.startsWith(`[["wrb.fr","${rpc}"`));
  if (!line) throw unexpected();
  const payload = JSON.parse(line)[0][2];
  return payload ? JSON.parse(payload) : null;
}

// An app's store page carries its details as schema.org data.
export function parseApp(html, id) {
  const start = html.indexOf('<script type="application/ld+json"');
  let d = null;
  try {
    const open = html.indexOf('>', start) + 1;
    d = JSON.parse(html.slice(open, html.indexOf('</script>', open)));
  } catch {}
  if (start < 0 || d?.['@type'] !== 'SoftwareApplication') throw unexpected();
  return {
    id,
    name: d.name,
    developer: d.author?.name ?? '',
    icon: icon(d.image, 256),
    url: `https://play.google.com/store/apps/details?id=${id}`,
    rating: d.aggregateRating ? Number(d.aggregateRating.ratingValue) : null,
    ratings: d.aggregateRating ? Number(d.aggregateRating.ratingCount) : 0,
    free: !d.offers?.some((o) => Number(o.price) > 0),
    genre: d.applicationCategory ?? '',
    description: d.description ?? '',
  };
}

// A top chart, in rank order: [{ id, name, developer, icon, url }].
export function parseChart(text) {
  let list;
  try {
    list = rpcPayload(text, 'vyAe2')?.[0]?.[1]?.[0]?.[28]?.[0] ?? [];
  } catch {
    throw unexpected();
  }
  return list.map((a) => ({
    id: a[0][0][0],
    name: a[0][3],
    developer: a[0][14] ?? '',
    icon: icon(a[0][1]?.[3]?.[2], 128),
    url: `https://play.google.com/store/apps/details?id=${a[0][0][0]}`,
  }));
}

// Web search results, in order (about the first 20–30): [{ id, name, developer, icon, score }].
export function parseSearch(html) {
  const key = html.indexOf("AF_initDataCallback({key: 'ds:4'");
  if (key < 0) return [];
  let sections;
  try {
    const start = html.indexOf('data:', key) + 5;
    sections = JSON.parse(html.slice(start, html.indexOf(', sideChannel:', start)))?.[0]?.[1] ?? [];
  } catch {
    throw unexpected();
  }
  let apps = [];
  for (const s of sections) {
    const list = s?.[22]?.[0];
    if (Array.isArray(list) && list.length) {
      apps = list.map((a) => ({ id: a[0][0][0], name: a[0][3], developer: a[0][14] ?? '', icon: icon(a[0][1]?.[3]?.[2], 128), score: a[0][4]?.[1] ?? null }));
      break;
    }
  }
  // An exact match (searching an app's name) is a separate card, shown first.
  for (const s of sections) {
    const c = s?.[23]?.[16];
    const id = c?.[3]?.[12]?.[0]?.[0] ?? c?.[11]?.[0]?.[0];
    if (!id) continue;
    if (!apps.some((a) => a.id === id)) {
      apps.unshift({ id, name: c[2][0][0], developer: c[2][68]?.[0] ?? '', icon: icon(c[2][95]?.[0]?.[3]?.[2], 128), score: c[2][51]?.[0]?.[1] ?? null });
    }
    break;
  }
  return apps;
}

// A page of reviews: { reviews: [{ id, author, rating, date, text, version, likes, reply }], next }.
export function parseReviews(text) {
  let data;
  try {
    data = rpcPayload(text, 'UsvDTd') ?? [[], null];
  } catch {
    throw unexpected();
  }
  const iso = (t) => (t?.[0] ? new Date(t[0] * 1000).toISOString() : '');
  return {
    reviews: (data[0] ?? []).map((r) => ({
      id: r[0],
      author: r[1]?.[0] ?? '',
      rating: r[2],
      date: iso(r[5]),
      text: r[4] ?? '',
      version: r[10] ?? '',
      likes: r[6] ?? 0,
      reply: r[7]?.[1] ? { text: r[7][1], date: iso(r[7][2]) } : null,
    })),
    next: data[1]?.[1] ?? null,
  };
}

// HEALTH_AND_FITNESS → "Health & Fitness" (Google Play's ids, in English).
export const categoryName = (id) =>
  id
    .replace(/^GAME_/, '')
    .split('_')
    .map((w) => (w === 'AND' ? '&' : w.charAt(0) + w.slice(1).toLowerCase()))
    .join(' ');

// The overall chart a category belongs to: games have their own.
export const overallChart = (category) => (category?.startsWith('GAME') ? 'GAME' : 'APPLICATION');
