// Markdown for agents: a page requested with `Accept: text/markdown` gets the
// Markdown copy the build writes next to it (index.md, see
// scripts/site-files.mjs); everyone else gets the HTML as usual. Both carry
// `Vary: Accept` so caches keep them apart. _routes.json limits this to pages
// and the API, so static assets never run through it.
export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const isPage = request.method === 'GET' && url.pathname.endsWith('/');
  if (isPage && /\btext\/markdown\b/i.test(request.headers.get('accept') ?? '')) {
    const md = await env.ASSETS.fetch(new URL(`${url.pathname}index.md`, url));
    if (md.ok) {
      return new Response(md.body, {
        headers: {
          'content-type': 'text/markdown; charset=utf-8',
          vary: 'Accept',
          'cache-control': 'public, max-age=300',
          link: `<${url.origin}${url.pathname}>; rel="canonical"`,
        },
      });
    }
  }
  const res = await next();
  if (!isPage) return res;
  const out = new Response(res.body, res);
  out.headers.append('vary', 'Accept');
  return out;
}
