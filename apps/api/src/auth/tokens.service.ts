import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { exportJWK, importJWK, jwtVerify, SignJWT, type CryptoKey, type JWK } from 'jose';
import { CONFIG, type Config } from '../config.js';

export interface AccessClaims {
  sub: string;
  email: string;
  mfa: boolean;
  sid: string;
}

export const ACCESS_TTL_SECONDS = 15 * 60;

/** Signs and checks this API's own short-lived access tokens (ES256). */
@Injectable()
export class TokensService implements OnModuleInit {
  private privateKey!: CryptoKey;
  private publicKey!: CryptoKey;
  private kid!: string;
  publicJwk!: JWK;

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async onModuleInit() {
    const jwk = JSON.parse(this.config.AUTH_SIGNING_KEY) as JWK;
    this.kid = jwk.kid ?? 'default';
    this.privateKey = (await importJWK(jwk, 'ES256')) as CryptoKey;
    const { d: _private, ...pub } = jwk;
    this.publicKey = (await importJWK(pub, 'ES256')) as CryptoKey;
    this.publicJwk = { ...(await exportJWK(this.publicKey)), kid: this.kid, alg: 'ES256', use: 'sig' };
  }

  sign(c: AccessClaims): Promise<string> {
    return new SignJWT({ email: c.email, mfa: c.mfa, sid: c.sid })
      .setProtectedHeader({ alg: 'ES256', kid: this.kid })
      .setSubject(c.sub)
      .setIssuer(this.config.AUTH_ISSUER)
      .setAudience(this.config.AUTH_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
      .sign(this.privateKey);
  }

  async verify(token: string): Promise<AccessClaims> {
    const { payload } = await jwtVerify(token, this.publicKey, {
      issuer: this.config.AUTH_ISSUER,
      audience: this.config.AUTH_AUDIENCE,
      algorithms: ['ES256'],
    });
    if (typeof payload.sub !== 'string' || typeof payload.email !== 'string' || typeof payload.sid !== 'string') {
      throw new Error('malformed token');
    }
    return { sub: payload.sub, email: payload.email, mfa: payload.mfa === true, sid: payload.sid };
  }
}
