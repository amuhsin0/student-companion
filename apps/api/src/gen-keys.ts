// Prints a new access-token signing key, sign-in cookie key (SSO_SECRET_KEY) and website-to-API secret (PROXY_SECRET, online only).
// Usage: npm run gen:keys
import { randomBytes, randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair } from 'jose';

const { privateKey } = await generateKeyPair('ES256', { extractable: true });
const jwk = { ...(await exportJWK(privateKey)), kid: randomUUID(), alg: 'ES256' };
console.log(`AUTH_SIGNING_KEY='${JSON.stringify(jwk)}'`);
console.log(`SSO_SECRET_KEY=${randomBytes(32).toString('base64')}`);
console.log(`PROXY_SECRET=${randomBytes(32).toString('base64url')}`);
