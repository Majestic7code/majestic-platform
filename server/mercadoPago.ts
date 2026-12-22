import crypto from 'crypto';
import {
  MP_RECEIVER_REFERENCE,
  brlDecimalToCents,
  buildMercadoPagoManifest,
  mapMercadoPagoStatus,
  parseMercadoPagoXSignature,
  timingSafeEqualHex,
  type MpEnvironment,
  type MpVerifiedPayment,
} from '../src/domain/pix.ts';

const MP_API_BASE = 'https://api.mercadopago.com';
const SAFE_BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;

export interface MercadoPagoConfig {
  accessToken: string;
  publicKey: string;
  webhookSecret: string;
  environment: MpEnvironment;
  notificationUrl: string;
}

export interface MercadoPagoPublicStatus {
  provider: 'mercadopago';
  enabled: boolean;
  configured: boolean;
  webhookConfigured: boolean;
  environment: MpEnvironment;
  publicKeyConfigured: boolean;
  publicKey?: string;
  notificationUrlConfigured: boolean;
  receiverReference: typeof MP_RECEIVER_REFERENCE;
  missingVars: string[];
  policyNotice: string;
}

export interface MpCreatePixPaymentInput {
  orderId: string;
  externalReference: string;
  idempotencyKey: string;
  amountCents: number;
  description: string;
  expiresAtIso: string;
  payerEmail: string;
  payerFirstName: string;
  payerLastName?: string;
  payerCpf: string;
}

export type MpCreatePixResult =
  | {
      ok: true;
      payment: MpVerifiedPayment;
      httpStatus: number;
    }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      message: string;
      retryable: boolean;
    };

export type MpGetPaymentResult =
  | {
      ok: true;
      payment: MpVerifiedPayment;
      httpStatus: number;
    }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      message: string;
      retryable: boolean;
    };

export type FetchLike = typeof fetch;

export function readMercadoPagoConfig(env: NodeJS.ProcessEnv = process.env): MercadoPagoConfig {
  const accessToken = (env.MP_ACCESS_TOKEN || '').trim();
  const publicKey = (env.MP_PUBLIC_KEY || '').trim();
  const webhookSecret = (env.MP_WEBHOOK_SECRET || '').trim();
  const rawEnv = (env.MP_ENVIRONMENT || '').trim().toLowerCase();
  const environment: MpEnvironment =
    rawEnv === 'production'
      ? 'production'
      : rawEnv === 'test'
        ? 'test'
        : accessToken.startsWith('APP_USR-') && !accessToken.startsWith('TEST-')
          ? 'production'
          : 'test';

  const baseAppUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');
  const explicitWebhook = (env.MP_NOTIFICATION_URL || '').trim();
  const notificationUrl =
    explicitWebhook || (baseAppUrl && /^https:\/\//i.test(baseAppUrl) ? `${baseAppUrl}/api/pix/webhooks/mercadopago` : '');

  return {
    accessToken,
    publicKey,
    webhookSecret,
    environment,
    notificationUrl,
  };
}

/**
 * Returns non-secret status metadata safe for `/api/config/public` and Admin UI.
 * Never returns `MP_ACCESS_TOKEN` or `MP_WEBHOOK_SECRET`.
 */
export function getMercadoPagoPublicStatus(env: NodeJS.ProcessEnv = process.env): MercadoPagoPublicStatus {
  const cfg = readMercadoPagoConfig(env);
  const missingVars: string[] = [];
  if (!cfg.accessToken) missingVars.push('MP_ACCESS_TOKEN');
  if (!cfg.webhookSecret) missingVars.push('MP_WEBHOOK_SECRET');
  if (!cfg.notificationUrl) missingVars.push('MP_NOTIFICATION_URL');

  const configured = Boolean(cfg.accessToken);
  const webhookConfigured = Boolean(cfg.webhookSecret);

  return {
    provider: 'mercadopago',
    enabled: configured,
    configured,
    webhookConfigured,
    environment: cfg.environment,
    publicKeyConfigured: Boolean(cfg.publicKey),
    // Public Key is intentionally public per Mercado Pago specification
    publicKey: cfg.publicKey || undefined,
    notificationUrlConfigured: Boolean(cfg.notificationUrl),
    receiverReference: MP_RECEIVER_REFERENCE,
    missingVars,
    policyNotice:
      'Mercado Pago proíbe o uso de suas ferramentas para rifas/sorteios sem autorização legal expressa. Confirme a elegibilidade regulatória da atividade e da conta METALBRAS METALURGICA LTDA (CNPJ 52.858.764/0001-16) antes de ativar cobranças em produção.',
  };
}

export function getMercadoPagoDiagnosticsConfig(env: NodeJS.ProcessEnv = process.env) {
  const cfg = readMercadoPagoConfig(env);
  return {
    provider: 'mercadopago' as const,
    environment: cfg.environment,
    accessTokenConfigured: Boolean(cfg.accessToken),
    publicKeyConfigured: Boolean(cfg.publicKey),
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    notificationUrl: cfg.notificationUrl || null,
    missingVars: [
      !cfg.accessToken && 'MP_ACCESS_TOKEN',
      !cfg.publicKey && 'MP_PUBLIC_KEY',
      !cfg.webhookSecret && 'MP_WEBHOOK_SECRET',
      !cfg.notificationUrl && 'MP_NOTIFICATION_URL',
    ].filter(Boolean) as string[],
    receiverReference: MP_RECEIVER_REFERENCE,
  };
}

function sanitizeBase64(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const compact = val.replace(/\s+/g, '');
  if (!compact || compact.length > 65536 || !SAFE_BASE64_RE.test(compact)) return undefined;
  return compact;
}

function sanitizeTicketUrl(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  try {
    const u = new URL(val);
    if (u.protocol !== 'https:') return undefined;
    if (!u.hostname.endsWith('mercadopago.com.br') && !u.hostname.endsWith('mercadopago.com')) return undefined;
    return u.toString().slice(0, 500);
  } catch {
    return undefined;
  }
}

export function normalizeMercadoPagoPaymentResponse(raw: unknown): MpVerifiedPayment | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const idRaw = rec.id;
  if (typeof idRaw !== 'number' && typeof idRaw !== 'string') return null;
  const mpPaymentId = String(idRaw).trim();
  if (!mpPaymentId) return null;

  const amountCents = brlDecimalToCents(rec.transaction_amount);
  const currencyId = typeof rec.currency_id === 'string' ? rec.currency_id.toUpperCase() : 'BRL';
  const rawStatus = typeof rec.status === 'string' ? rec.status : '';
  const poi = rec.point_of_interaction as Record<string, unknown> | undefined;
  const txData = poi?.transaction_data as Record<string, unknown> | undefined;

  return {
    mpPaymentId,
    externalReference: typeof rec.external_reference === 'string' ? rec.external_reference.trim() : '',
    status: mapMercadoPagoStatus(rawStatus),
    rawStatus,
    statusDetail: typeof rec.status_detail === 'string' ? rec.status_detail : undefined,
    amountCents,
    currencyId,
    dateApproved: typeof rec.date_approved === 'string' ? rec.date_approved : undefined,
    dateOfExpiration: typeof rec.date_of_expiration === 'string' ? rec.date_of_expiration : undefined,
    qrCode: typeof txData?.qr_code === 'string' ? txData.qr_code.trim() : undefined,
    qrCodeBase64: sanitizeBase64(txData?.qr_code_base64),
    ticketUrl: sanitizeTicketUrl(txData?.ticket_url),
    liveMode: typeof rec.live_mode === 'boolean' ? rec.live_mode : undefined,
  };
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Cliente', lastName: 'Majestic' };
  if (parts.length === 1) return { firstName: parts[0], lastName: 'Majestic' };
  return {
    firstName: parts[0].slice(0, 60),
    lastName: parts.slice(1).join(' ').slice(0, 60),
  };
}

/**
 * Verifies official Mercado Pago webhook `x-signature` header using HMAC-SHA256
 * against the documented manifest: `id:{data.id_lowercase};request-id:{x-request-id};ts:{ts};`.
 */
export function verifyMercadoPagoWebhookSignature(params: {
  xSignatureHeader: string | undefined;
  xRequestIdHeader: string | undefined;
  dataIdQueryParam: string | undefined;
  webhookSecret: string;
}): boolean {
  const { xSignatureHeader, xRequestIdHeader, dataIdQueryParam, webhookSecret } = params;
  if (!webhookSecret || !xSignatureHeader) return false;
  const parsed = parseMercadoPagoXSignature(xSignatureHeader);
  if (!parsed) return false;

  const manifest = buildMercadoPagoManifest({
    dataId: dataIdQueryParam,
    requestId: xRequestIdHeader,
    ts: parsed.ts,
  });
  if (!manifest) return false;

  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(manifest)
    .digest('hex')
    .toLowerCase();

  return timingSafeEqualHex(parsed.v1.toLowerCase(), expectedHex);
}

/**
 * Extracts `data.id` / payment ID and event metadata from an incoming Mercado Pago webhook.
 * Per official docs, signature validation ALWAYS uses query param `data.id` (falling back to body only for payment lookup).
 */
export function parseMercadoPagoWebhookInput(params: {
  query: Record<string, unknown>;
  body: unknown;
  xRequestId?: string;
}): {
  dataIdForSignature: string | undefined;
  paymentId: string | null;
  action: string | undefined;
  type: string | undefined;
  eventId: string;
} {
  const queryDataId =
    typeof params.query['data.id'] === 'string'
      ? params.query['data.id'].trim()
      : typeof params.query.id === 'string'
        ? params.query.id.trim()
        : undefined;

  const bodyObj = params.body && typeof params.body === 'object' ? (params.body as Record<string, unknown>) : {};
  const dataObj = bodyObj.data && typeof bodyObj.data === 'object' ? (bodyObj.data as Record<string, unknown>) : {};
  const bodyDataId =
    typeof dataObj.id === 'string' || typeof dataObj.id === 'number' ? String(dataObj.id).trim() : undefined;

  const action = typeof bodyObj.action === 'string' ? bodyObj.action.trim() : undefined;
  const type =
    typeof bodyObj.type === 'string'
      ? bodyObj.type.trim()
      : typeof params.query.topic === 'string'
        ? params.query.topic.trim()
        : typeof params.query.type === 'string'
          ? params.query.type.trim()
          : undefined;

  const paymentId = queryDataId || bodyDataId || null;
  const rawEventId =
    typeof bodyObj.id === 'string' || typeof bodyObj.id === 'number'
      ? `mp_${String(bodyObj.id).trim()}_${action || type || 'event'}`
      : params.xRequestId
        ? `req_${params.xRequestId.trim()}_${paymentId || 'unknown'}`
        : `pay_${paymentId || 'unknown'}_${action || 'update'}`;

  return {
    dataIdForSignature: queryDataId,
    paymentId: paymentId && /^[a-zA-Z0-9_-]{1,64}$/.test(paymentId) ? paymentId : null,
    action,
    type,
    eventId: rawEventId.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 120),
  };
}

/**
 * Creates a real PIX charge on Mercado Pago `POST /v1/payments`.
 * Requires valid `MP_ACCESS_TOKEN` and uses unique `X-Idempotency-Key`.
 */
export async function createMercadoPagoPixPayment(
  input: MpCreatePixPaymentInput,
  options?: { config?: MercadoPagoConfig; fetchImpl?: FetchLike },
): Promise<MpCreatePixResult> {
  const cfg = options?.config ?? readMercadoPagoConfig();
  const fetchFn = options?.fetchImpl ?? fetch;

  if (!cfg.accessToken) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'MP_NOT_CONFIGURED',
      message: 'PIX Mercado Pago ainda não está habilitado neste ambiente (MP_ACCESS_TOKEN ausente).',
      retryable: false,
    };
  }

  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_AMOUNT',
      message: 'Valor da cobrança inválido.',
      retryable: false,
    };
  }

  const { firstName, lastName } = splitName(input.payerFirstName);
  const cpfDigits = input.payerCpf.replace(/\D/g, '');
  const payload: Record<string, unknown> = {
    transaction_amount: Number((input.amountCents / 100).toFixed(2)),
    description: input.description.slice(0, 180),
    payment_method_id: 'pix',
    external_reference: input.externalReference,
    date_of_expiration: input.expiresAtIso,
    payer: {
      email: input.payerEmail.trim().toLowerCase(),
      first_name: firstName,
      last_name: input.payerLastName?.trim() || lastName,
      identification: {
        type: 'CPF',
        number: cpfDigits,
      },
    },
    metadata: {
      order_id: input.orderId,
      environment: cfg.environment,
    },
  };

  if (cfg.notificationUrl && /^https:\/\//i.test(cfg.notificationUrl)) {
    payload.notification_url = cfg.notificationUrl;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetchFn(`${MP_API_BASE}/v1/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': input.idempotencyKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const bodyText = await res.text().catch(() => '');
    let parsed: Record<string, unknown> = {};
    try {
      parsed = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const apiMsg =
        typeof parsed.message === 'string'
          ? parsed.message
          : typeof parsed.error === 'string'
            ? parsed.error
            : `HTTP ${res.status}`;
      return {
        ok: false,
        httpStatus: res.status >= 500 || res.status === 429 ? 502 : res.status,
        code: 'MP_API_ERROR',
        message: `Mercado Pago recusou a criação da cobrança PIX (${res.status}): ${apiMsg}`,
        retryable: res.status >= 500 || res.status === 429,
      };
    }

    const normalized = normalizeMercadoPagoPaymentResponse(parsed);
    if (!normalized) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'MP_INVALID_RESPONSE',
        message: 'Resposta inesperada da API do Mercado Pago ao criar pagamento PIX.',
        retryable: true,
      };
    }

    if (!normalized.qrCode || !normalized.qrCodeBase64) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'MP_MISSING_QR',
        message: 'Mercado Pago retornou o pagamento sem qr_code ou qr_code_base64.',
        retryable: true,
      };
    }

    return { ok: true, payment: normalized, httpStatus: res.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha de rede ao comunicar com o Mercado Pago.';
    return {
      ok: false,
      httpStatus: 502,
      code: 'MP_NETWORK_ERROR',
      message: `Erro temporário ao comunicar com o Mercado Pago: ${msg}`,
      retryable: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches authoritative payment state directly from Mercado Pago `GET /v1/payments/{id}`.
 */
export async function getMercadoPagoPaymentById(
  paymentId: string,
  options?: { config?: MercadoPagoConfig; fetchImpl?: FetchLike },
): Promise<MpGetPaymentResult> {
  const cfg = options?.config ?? readMercadoPagoConfig();
  const fetchFn = options?.fetchImpl ?? fetch;

  if (!cfg.accessToken) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'MP_NOT_CONFIGURED',
      message: 'MP_ACCESS_TOKEN não configurado no servidor.',
      retryable: false,
    };
  }

  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(paymentId)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_PAYMENT_ID',
      message: 'Identificador de pagamento Mercado Pago inválido.',
      retryable: false,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetchFn(`${MP_API_BASE}/v1/payments/${encodeURIComponent(paymentId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const bodyText = await res.text().catch(() => '');
    let parsed: Record<string, unknown> = {};
    try {
      parsed = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const apiMsg = typeof parsed.message === 'string' ? parsed.message : `HTTP ${res.status}`;
      return {
        ok: false,
        httpStatus: res.status >= 500 || res.status === 429 ? 502 : res.status,
        code: res.status === 404 ? 'MP_PAYMENT_NOT_FOUND' : 'MP_API_ERROR',
        message: `Consulta Mercado Pago falhou (${res.status}): ${apiMsg}`,
        retryable: res.status >= 500 || res.status === 429,
      };
    }

    const normalized = normalizeMercadoPagoPaymentResponse(parsed);
    if (!normalized) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'MP_INVALID_RESPONSE',
        message: 'Resposta inválida ao consultar pagamento no Mercado Pago.',
        retryable: true,
      };
    }

    return { ok: true, payment: normalized, httpStatus: res.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro de rede';
    return {
      ok: false,
      httpStatus: 502,
      code: 'MP_NETWORK_ERROR',
      message: `Erro temporário ao consultar pagamento no Mercado Pago: ${msg}`,
      retryable: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Searches payments by `external_reference` using official `GET /v1/payments/search`.
 */
export async function searchMercadoPagoPaymentsByReference(
  externalReference: string,
  options?: { config?: MercadoPagoConfig; fetchImpl?: FetchLike },
): Promise<{ ok: true; payments: MpVerifiedPayment[] } | { ok: false; message: string }> {
  const cfg = options?.config ?? readMercadoPagoConfig();
  const fetchFn = options?.fetchImpl ?? fetch;
  if (!cfg.accessToken) {
    return { ok: false, message: 'MP_ACCESS_TOKEN não configurado.' };
  }

  const url = new URL(`${MP_API_BASE}/v1/payments/search`);
  url.searchParams.set('external_reference', externalReference);
  url.searchParams.set('sort', 'date_created');
  url.searchParams.set('criteria', 'desc');
  url.searchParams.set('range', 'date_created');
  url.searchParams.set('limit', '10');
  url.searchParams.set('offset', '0');

  try {
    const res = await fetchFn(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return { ok: false, message: `Busca Mercado Pago falhou (${res.status}).` };
    }
    const data = (await res.json()) as { results?: unknown[] };
    const payments = (data.results || [])
      .map((item) => normalizeMercadoPagoPaymentResponse(item))
      .filter((p): p is MpVerifiedPayment => Boolean(p));
    return { ok: true, payments };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Erro de rede na busca Mercado Pago.' };
  }
}

/**
 * Lightweight connectivity check (`GET /users/me`) for the Admin MP Diagnostics panel.
 * Returns only non-sensitive status metadata (never leaks token or account credentials).
 */
export async function checkMercadoPagoConnectivity(options?: {
  config?: MercadoPagoConfig;
  fetchImpl?: FetchLike;
}): Promise<{
  reachable: boolean;
  authenticated: boolean;
  siteId?: string;
  accountIdMasked?: string;
  checkedAt: string;
  error?: string;
}> {
  const cfg = options?.config ?? readMercadoPagoConfig();
  const fetchFn = options?.fetchImpl ?? fetch;
  const checkedAt = new Date().toISOString();

  if (!cfg.accessToken) {
    return {
      reachable: false,
      authenticated: false,
      checkedAt,
      error: 'MP_ACCESS_TOKEN não configurado no servidor.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(`${MP_API_BASE}/users/me`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        reachable: true,
        authenticated: false,
        checkedAt,
        error: `API respondeu HTTP ${res.status} (verifique validade do MP_ACCESS_TOKEN).`,
      };
    }
    const data = (await res.json()) as { id?: number | string; site_id?: string };
    const rawId = data.id ? String(data.id) : '';
    const masked = rawId.length > 4 ? `***${rawId.slice(-4)}` : rawId ? '****' : undefined;
    return {
      reachable: true,
      authenticated: true,
      siteId: data.site_id,
      accountIdMasked: masked,
      checkedAt,
    };
  } catch (err) {
    return {
      reachable: false,
      authenticated: false,
      checkedAt,
      error: err instanceof Error ? err.message : 'Falha ao conectar em api.mercadopago.com.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
