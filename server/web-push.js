// Web Push with Web Crypto only (no packages), for Cloudflare Functions:
//   payload encryption   RFC 8291 (aes128gcm, RFC 8188)
//   sender identity      VAPID, RFC 8292 (an ES256-signed JWT)
// The keys are a P-256 pair, both base64url: VAPID_PUBLIC is the raw public
// key (65 bytes; browsers need it to subscribe), VAPID_PRIVATE the private
// scalar "d" (32 bytes). Make a pair with: node scripts/vapid-keys.mjs

const enc = new TextEncoder();

export const b64url = {
  encode(bytes) {
    let s = '';
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
};

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// The encrypted body for one subscription ({ p256dh, auth }, base64url).
export async function encrypt(payload, { p256dh, auth }) {
  const uaPublic = b64url.decode(p256dh);
  const authSecret = b64url.decode(auth);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));

  // HKDF steps from RFC 8291 §3.4, written out with HMAC.
  const prkKey = await hmac(authSecret, ecdhSecret);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, [1]));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);

  // One record: the payload, then the 0x02 "last record" delimiter.
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), [2])));
  const header = new Uint8Array(21);
  new DataView(header.buffer).setUint32(16, 4096); // record size
  header.set(salt);
  header[20] = asPublic.length;
  return concat(header, asPublic, sealed);
}

// Signs VAPID tokens; one token per push service per run is enough.
export function vapid({ publicKey, privateKey, subject }) {
  const pub = b64url.decode(publicKey);
  const jwk = { kty: 'EC', crv: 'P-256', d: privateKey, x: b64url.encode(pub.slice(1, 33)), y: b64url.encode(pub.slice(33, 65)) };
  const signing = crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const tokens = new Map();
  return async (endpoint) => {
    const aud = new URL(endpoint).origin;
    if (!tokens.has(aud)) {
      const part = (o) => b64url.encode(enc.encode(JSON.stringify(o)));
      const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
      // Web Crypto's ECDSA signature is r‖s, the format JWTs use.
      const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signing, enc.encode(unsigned));
      tokens.set(aud, `vapid t=${unsigned}.${b64url.encode(sig)}, k=${publicKey}`);
    }
    return tokens.get(aud);
  };
}

// Sends one notification. Returns the push service's status: 201 delivered,
// 404/410 the subscription is gone for good.
export async function sendPush(sub, payload, authorize, { ttl = 24 * 3600 } = {}) {
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: await authorize(sub.endpoint),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(ttl),
      urgency: 'normal',
    },
    body: await encrypt(JSON.stringify(payload), sub),
  });
  return res.status;
}
