import { adoptAccessToken, api } from './auth';

// Two-step sign-in with an authenticator app. Admin actions need it.

export interface MfaStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  /** This session already passed the second step. */
  thisSession: boolean;
}
export interface MfaSetup {
  secret: string;
  otpauthUrl: string;
  qrSvg: string;
}

const post = <T>(path: string, body: object = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const mfaApi = {
  status: () => api<MfaStatus>('/me/mfa'),
  setup: () => post<MfaSetup>('/me/mfa/setup'),
  async confirm(code: string) {
    const r = await post<{ recoveryCodes: string[]; accessToken: string }>('/me/mfa/confirm', { code });
    adoptAccessToken(r.accessToken);
    return r;
  },
  async verify(code: string) {
    const r = await post<{ recoveryCodesLeft: number; usedRecovery: boolean; accessToken: string }>('/me/mfa/verify', { code });
    adoptAccessToken(r.accessToken);
    return r;
  },
  newRecoveryCodes: (code: string) => post<{ recoveryCodes: string[] }>('/me/mfa/recovery-codes', { code }),
  disable: (code: string) => post<{ enabled: false }>('/me/mfa/disable', { code }),
};
