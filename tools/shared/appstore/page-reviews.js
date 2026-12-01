// The reviews on an app's public App Store page (about 10 per country,
// Apple's pick): every { $kind: 'Review' } in the page's data, once each.
// Used by the site's relay (functions/api/appstore/reviews.js) and by the
// command-line tool, while Apple's review feed returns none for many stores.
export const pageUrl = (id, country) => `https://apps.apple.com/${country}/app/id${id}?see-all=reviews`;

function collect(node, out) {
  if (Array.isArray(node)) for (const v of node) collect(v, out);
  else if (node && typeof node === 'object') {
    if (node.$kind === 'Review' && !out.has(node.id)) out.set(node.id, node);
    for (const v of Object.values(node)) collect(v, out);
  }
  return out;
}

// → [{ id, title, text, rating, author, date }]; throws if the page has no data.
export function parsePageReviews(html) {
  const marker = html.indexOf('id="serialized-server-data"');
  if (marker < 0) throw new Error('unexpected answer from the App Store');
  const open = html.indexOf('>', marker) + 1;
  const data = JSON.parse(html.slice(open, html.indexOf('</script>', open)));
  return [...collect(data, new Map()).values()].map((r) => ({
    id: String(r.id),
    title: r.title ?? '',
    text: r.contents ?? '',
    rating: Number(r.rating) || 0,
    author: r.reviewerName ?? '',
    date: r.date ?? '',
  }));
}
