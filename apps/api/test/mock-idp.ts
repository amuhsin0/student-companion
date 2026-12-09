// A minimal OpenID Connect provider for tests: discovery, JWKS, authorize (signs in
// whoever `nextLogin` says, without a login page) and a token endpoint with PKCE.
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

export interface Login {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  amr?: string[];
  /** Google Workspace domain (Google only). */
  hd?: string;
}

export async function startMockIdp(client: { id: string; secret: string }) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'idp-key', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { login: Login; nonce?: string; challenge: string; redirectUri: string }>();
  const state = { nextLogin: { sub: 'u1', email: 'someone@a.example.edu', amr: ['pwd'] } as Login };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', issuer);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_post'],
        code_challenge_methods_supported: ['S256'],
      });
    }
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] });

    if (url.pathname === '/authorize') {
      const p = url.searchParams;
      if (p.get('client_id') !== client.id || p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256') {
        return json(400, { error: 'invalid_request' });
      }
      const code = randomBytes(16).toString('hex');
      codes.set(code, {
        login: state.nextLogin,
        nonce: p.get('nonce') ?? undefined,
        challenge: p.get('code_challenge')!,
        redirectUri: p.get('redirect_uri')!,
      });
      const back = new URL(p.get('redirect_uri')!);
      back.searchParams.set('code', code);
      back.searchParams.set('state', p.get('state') ?? '');
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }

    if (url.pathname === '/token' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const p = new URLSearchParams(body);
      const entry = codes.get(p.get('code') ?? '');
      codes.delete(p.get('code') ?? '');
      const verifier = p.get('code_verifier') ?? '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (
        !entry ||
        p.get('grant_type') !== 'authorization_code' ||
        p.get('client_id') !== client.id ||
        p.get('client_secret') !== client.secret ||
        p.get('redirect_uri') !== entry.redirectUri ||
        challenge !== entry.challenge
      ) {
        return json(400, { error: 'invalid_grant' });
      }
      const { sub, ...rest } = entry.login;
      const idToken = await new SignJWT({ ...rest, nonce: entry.nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'idp-key' })
        .setIssuer(issuer)
        .setAudience(client.id)
        .setSubject(sub)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);
      return json(200, { access_token: randomBytes(8).toString('hex'), token_type: 'Bearer', expires_in: 300, id_token: idToken });
    }
    json(404, { error: 'not_found' });
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { issuer, state, close: () => new Promise<void>((r) => server.close(() => r())) };
}
