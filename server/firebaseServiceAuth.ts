import crypto from 'crypto';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
  project_id?: string;
}

let cachedToken: { token: string; expiresAtMs: number } | null = null;
let lastAuthError: string | null = null;

function parseServiceAccountFromEnv(): ServiceAccountCreds | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
    if (!parsed.client_email || !parsed.private_key) {
      lastAuthError = 'FIREBASE_SERVICE_ACCOUNT_JSON sem client_email ou private_key.';
      return null;
    }
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
      token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
      project_id: parsed.project_id,
    };
  } catch {
    lastAuthError = 'FIREBASE_SERVICE_ACCOUNT_JSON não é um JSON válido.';
    return null;
  }
}

export function isServerFirestoreAdminConfigured(): boolean {
  return Boolean(parseServiceAccountFromEnv());
}

export function getServerFirestoreAdminStatus(): {
  configured: boolean;
  lastError: string | null;
} {
  const creds = parseServiceAccountFromEnv();
  return {
    configured: Boolean(creds),
    lastError: creds ? lastAuthError : null,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/**
 * Exchanges a server-only Google Service Account JWT (from FIREBASE_SERVICE_ACCOUNT_JSON)
 * for an OAuth2 access token scoped to Cloud Datastore/Firestore.
 * Zero private keys or service-account files are ever committed or exposed to clients.
 */
export async function getServerFirestoreAccessToken(): Promise<string | null> {
  const creds = parseServiceAccountFromEnv();
  if (!creds) return null;

  const nowMs = Date.now();
  if (cachedToken && cachedToken.expiresAtMs - 60_000 > nowMs) {
    return cachedToken.token;
  }

  try {
    const nowSec = Math.floor(nowMs / 1000);
    const tokenUri = creds.token_uri || 'https://oauth2.googleapis.com/token';
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: creds.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    );

    const unsigned = `${header}.${payload}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = base64UrlEncode(signer.sign(creds.private_key));
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      lastAuthError = `Falha OAuth2 da conta de serviço (${res.status}): ${errText.slice(0, 180)}`;
      return null;
    }

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      lastAuthError = 'Resposta OAuth2 sem access_token.';
      return null;
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    cachedToken = {
      token: data.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
    };
    lastAuthError = null;
    return data.access_token;
  } catch (err) {
    lastAuthError = err instanceof Error ? err.message : 'Erro ao assinar JWT da conta de serviço.';
    return null;
  }
}
