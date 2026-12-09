import { Inject, Injectable } from '@nestjs/common';
import * as oidc from 'openid-client';
import { CONFIG, type Config, publicUrl } from '../config.js';

const CACHE_MS = 60 * 60 * 1000;

/** Sign-in with Google (OpenID Connect). On when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. */
@Injectable()
export class GoogleService {
  private cached: { at: number; config: oidc.Configuration } | null = null;
  /** Seals the short-lived sign-in cookie (SSO_SECRET_KEY). */
  readonly key: Buffer;

  constructor(@Inject(CONFIG) private readonly appConfig: Config) {
    this.key = Buffer.from(appConfig.SSO_SECRET_KEY, 'base64');
  }

  get enabled() {
    return !!(this.appConfig.GOOGLE_CLIENT_ID && this.appConfig.GOOGLE_CLIENT_SECRET);
  }

  get redirectUri() {
    return publicUrl(this.appConfig, '/auth/google/callback');
  }

  async config(): Promise<oidc.Configuration> {
    if (!this.cached || Date.now() - this.cached.at > CACHE_MS) {
      const c = this.appConfig;
      const config = await oidc.discovery(new URL(c.GOOGLE_ISSUER), c.GOOGLE_CLIENT_ID!, undefined, oidc.ClientSecretPost(c.GOOGLE_CLIENT_SECRET!), {
        execute: c.SSO_ALLOW_HTTP ? [oidc.allowInsecureRequests] : [],
        timeout: 10,
      });
      this.cached = { at: Date.now(), config };
    }
    return this.cached.config;
  }
}

/**
 * Whether Google vouches for who owns this address, so it may open an existing account with it:
 * Google runs gmail.com, and for a Google Workspace school or company the hd claim names the domain.
 * Any other address on a Google account was only checked once, when it was added.
 */
export function googleAuthoritative(email: string, hd: unknown) {
  const domain = email.split('@')[1] ?? '';
  return domain === 'gmail.com' || domain === 'googlemail.com' || (typeof hd === 'string' && hd.toLowerCase() === domain);
}
