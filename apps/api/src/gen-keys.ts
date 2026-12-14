// Prints a new access-token signing key, sign-in cookie key (SSO_SECRET_KEY), website-to-API secret (PROXY_SECRET, online only)
// and push notification key pair (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY).
// Usage: npm run gen:keys
import { randomBytes, randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair } from 'jose';
import webpush from 'web-push';

const { privateKey } = await generateKeyPair('ES256', { extractable: true });
const jwk = { ...(await exportJWK(privateKey)), kid: randomUUID(), alg: 'ES256' };
console.log(`AUTH_SIGNING_KEY='${JSON.stringify(jwk)}'`);
console.log(`SSO_SECRET_KEY=${randomBytes(32).toString('base64')}`);
console.log(`PROXY_SECRET=${randomBytes(32).toString('base64url')}`);
const vapid = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${vapid.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${vapid.privateKey}`);
console.log(`CRON_SECRET=${randomBytes(32).toString('base64url')}`);
