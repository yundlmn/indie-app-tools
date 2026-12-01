// Makes a VAPID key pair for rank alerts (see server/web-push.js) and prints
// the two values to add to the Cloudflare Pages project (Settings →
// Variables and Secrets): VAPID_PUBLIC as text, VAPID_PRIVATE as a secret.
import { b64url } from '../server/web-push.js';

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log(`VAPID_PUBLIC=${b64url.encode(raw)}`);
console.log(`VAPID_PRIVATE=${d}`);
