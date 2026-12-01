// Basic flood guard: at most `perMinute` requests a minute per connection,
// kept in memory only (per worker instance; nothing is stored).
export function rateLimit(perMinute) {
  const recent = new Map();
  return (request) => {
    const key = request.headers.get('cf-connecting-ip') ?? 'local';
    const now = Date.now();
    const entry = recent.get(key);
    if (!entry || now > entry.reset) {
      if (recent.size > 10_000) recent.clear();
      recent.set(key, { n: 1, reset: now + 60_000 });
      return false;
    }
    return ++entry.n > perMinute;
  };
}
