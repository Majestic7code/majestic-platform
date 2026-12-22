import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  checkMercadoPagoConnectivity,
  createMercadoPagoPixPayment,
  getMercadoPagoDiagnosticsConfig,
  getMercadoPagoPaymentById,
  getMercadoPagoPublicStatus,
  parseMercadoPagoWebhookInput,
  readMercadoPagoConfig,
  verifyMercadoPagoWebhookSignature,
} from './server/mercadoPago.ts';
import {
  getServerFirestoreAccessToken,
  getServerFirestoreAdminStatus,
  isServerFirestoreAdminConfigured,
} from './server/firebaseServiceAuth.ts';
import {
  computeMetricsFromDocs,
  extractBearerToken,
  fsApplyMercadoPagoPaymentTransactional,
  fsCheckModeratorPermission,
  fsCreateOrderAndBindNumbersTransactional,
  fsFindOrderByExternalReference,
  fsGetMpDiagnostics,
  fsGetOrderById,
  fsGetRaffle,
  fsListAllRafflesAdmin,
  fsListOrdersForStaff,
  fsListOrdersForUser,
  fsListPaymentExceptions,
  fsListPendingMpOrders,
  fsListPublicRaffles,
  fsListRaffleNumbers,
  fsListRecentWebhookEvents,
  fsRecordWebhookEvent,
  fsReleaseNumbersTransactional,
  fsReserveNumbersTransactional,
  fsUpdateMpDiagnostics,
  getFirebasePublicMeta,
  hashHolderKey,
  resolveEffectiveState,
  verifyFirebaseIdToken,
  type PersistedNumberDoc,
} from './server/firestoreRest.ts';
import {
  calculateOrderTotalCents,
  isValidCpf,
  maskCpf,
  type OrderEventRecord,
} from './src/domain/raffles.ts';
import { isSuperAdminIdentity } from './src/domain/permissions.ts';
import { resolveEffectiveMpStatus } from './src/domain/pix.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

// In-memory rate limiter only (ephemeral abuse protection — NOT database state).
// Note: for multi-instance horizontal scaling on Render, pair with edge/Redis rate limiting.
const MAX_RATE_BUCKETS = 10_000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const pruneInterval = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 60_000);
pruneInterval.unref();

function rateLimit(maxRequests = 200, windowMs = 60_000, scope = 'api') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${scope}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      if (rateBuckets.size >= MAX_RATE_BUCKETS) {
        const firstKey = rateBuckets.keys().next().value;
        if (firstKey) rateBuckets.delete(firstKey);
      }
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Limite de requisições excedido. Tente novamente em instantes.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(
  express.json({
    limit: '1mb',
    verify: (req: Request & { rawBody?: string }, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  }),
);

app.use('/api', rateLimit(200, 60_000));

app.get('/api/health', (_req, res) => {
  const mpPublic = getMercadoPagoPublicStatus();
  res.json({
    status: 'ok',
    service: 'majestic-rifas',
    persistence: 'firestore',
    paymentProvider: 'mercadopago',
    mercadoPagoConfigured: mpPublic.configured,
    mercadoPagoEnvironment: mpPublic.environment,
    serverFirestoreAdminConfigured: isServerFirestoreAdminConfigured(),
    firebase: getFirebasePublicMeta(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/config/public', (_req, res) => {
  const mp = getMercadoPagoPublicStatus();
  res.json({
    brandName: 'MAJESTIC',
    mode: mp.enabled ? (mp.environment === 'production' ? 'production' : 'mp_test') : 'not_configured',
    persistence: 'firestore',
    livePaymentsAllowed: mp.enabled && mp.environment === 'production',
    complianceNotice: mp.policyNotice,
    mercadoPago: mp,
    serverFirestoreAdminConfigured: isServerFirestoreAdminConfigured(),
    storageBucket: getFirebasePublicMeta().storageBucket,
  });
});

// ---------- Public Storefront Catalog (Single Source of Truth: Firestore) ----------
app.get('/api/raffles', async (_req, res) => {
  try {
    const raffles = await fsListPublicRaffles();
    const nowMs = Date.now();
    const withMetrics = await Promise.all(
      raffles.map(async (r) => {
        try {
          const docs = await fsListRaffleNumbers(r.id);
          return { ...r, metrics: computeMetricsFromDocs(r.totalNumbers, docs, nowMs) };
        } catch {
          return { ...r, metrics: computeMetricsFromDocs(r.totalNumbers, [], nowMs) };
        }
      }),
    );
    res.json({
      raffles: withMetrics,
      source: 'firestore',
      isEmpty: withMetrics.length === 0,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao consultar catálogo no Firestore.',
      source: 'firestore',
    });
  }
});

app.get('/api/raffles/:id/numbers', async (req, res) => {
  if (!SAFE_ID_RE.test(req.params.id)) {
    res.status(400).json({ error: 'Identificador de rifa inválido.' });
    return;
  }
  try {
    const raffle = await fsGetRaffle(req.params.id);
    if (!raffle || !['active', 'coming_soon', 'finished'].includes(raffle.status)) {
      res.status(404).json({ error: 'Rifa não encontrada ou indisponível.' });
      return;
    }
    const rawHolder = String(req.header('x-holder-key') || '').trim().slice(0, 128);
    const callerHash = rawHolder.length >= 8 ? hashHolderKey(rawHolder) : '';
    const docs = await fsListRaffleNumbers(raffle.id);
    const byNum = new Map<number, PersistedNumberDoc>();
    for (const d of docs) byNum.set(d.number, d);

    const nowMs = Date.now();
    const numbers: { number: number; state: 'available' | 'reserved' | 'sold'; ownedByMe: boolean; reservedUntil?: string }[] = [];
    for (let i = 0; i < raffle.totalNumbers; i += 1) {
      const entry = byNum.get(i);
      const eff = resolveEffectiveState(entry, nowMs);
      numbers.push({
        number: i,
        state: eff,
        ownedByMe: Boolean(callerHash && eff === 'reserved' && entry?.holderHash === callerHash),
        reservedUntil: eff === 'reserved' ? entry?.reservedUntil : undefined,
      });
    }

    res.json({
      raffleId: raffle.id,
      totalNumbers: raffle.totalNumbers,
      pricePerNumberCents: raffle.pricePerNumberCents,
      reservationMinutes: raffle.reservationMinutes,
      metrics: computeMetricsFromDocs(raffle.totalNumbers, docs, nowMs),
      numbers,
      source: 'firestore',
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao consultar números no Firestore.',
    });
  }
});

const ReserveSchema = z.object({
  numbers: z.array(z.number().int().min(0).max(100_000)).min(1).max(50),
  holderKey: z.string().trim().min(8).max(128),
});

app.post('/api/raffles/:id/reserve', rateLimit(30, 60_000, 'reserve'), async (req, res) => {
  if (!SAFE_ID_RE.test(req.params.id)) {
    res.status(400).json({ error: 'Identificador de rifa inválido.' });
    return;
  }
  const parsed = ReserveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados de reserva inválidos.' });
    return;
  }
  const bearerToken = extractBearerToken(req.header('authorization'));
  try {
    const raffle = await fsGetRaffle(req.params.id, bearerToken);
    if (!raffle) {
      res.status(404).json({ error: 'Rifa não encontrada.' });
      return;
    }
    if (raffle.status !== 'active') {
      res.status(409).json({ error: 'Esta rifa não está aberta para reservas no momento.' });
      return;
    }

    const result = await fsReserveNumbersTransactional({
      raffle,
      requestedNumbers: parsed.data.numbers,
      holderKey: parsed.data.holderKey,
      bearerToken,
    });

    if (!result.ok) {
      res.status(result.status).json({
        error: result.reason,
        conflictNumbers: result.conflictNumbers,
      });
      return;
    }

    const totalCents = calculateOrderTotalCents(raffle.pricePerNumberCents, result.numbers);
    res.json({
      ok: true,
      raffleId: raffle.id,
      numbers: result.numbers,
      reservedUntil: result.reservedUntil,
      unitPriceCents: raffle.pricePerNumberCents,
      totalCents,
      source: 'firestore',
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao processar reserva transacional.',
    });
  }
});

const ReleaseSchema = z.object({
  numbers: z.array(z.number().int().min(0)).min(1).max(50),
  holderKey: z.string().trim().min(8).max(128),
});

app.post('/api/raffles/:id/release', rateLimit(30, 60_000, 'release'), async (req, res) => {
  if (!SAFE_ID_RE.test(req.params.id)) {
    res.status(400).json({ error: 'Identificador de rifa inválido.' });
    return;
  }
  const parsed = ReleaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Requisição inválida.' });
    return;
  }
  const bearerToken = extractBearerToken(req.header('authorization'));
  const result = await fsReleaseNumbersTransactional({
    raffleId: req.params.id,
    numbers: parsed.data.numbers,
    holderKey: parsed.data.holderKey,
    bearerToken,
  });
  res.status(result.ok ? 200 : 409).json(result);
});

const CreateOrderSchema = z.object({
  raffleId: z.string().min(1).max(128),
  numbers: z.array(z.number().int().min(0).max(100_000)).min(1).max(50),
  holderKey: z.string().trim().min(8).max(128),
  buyerName: z.string().trim().min(3).max(120),
  buyerCpf: z.string().trim().min(11).max(18),
  buyerPhone: z.string().trim().min(8).max(32),
  buyerEmail: z.string().trim().email().max(180),
  acceptedTerms: z.literal(true),
  referralCode: z.string().trim().max(24).optional(),
});

// Shared handler for creating a real Mercado Pago PIX order
async function handleCreateMercadoPagoOrder(req: Request, res: Response): Promise<void> {
  const parsed = CreateOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Verifique os dados informados no checkout.' });
    return;
  }
  if (!SAFE_ID_RE.test(parsed.data.raffleId)) {
    res.status(400).json({ error: 'Identificador de rifa inválido.' });
    return;
  }
  if (!isValidCpf(parsed.data.buyerCpf)) {
    res.status(400).json({ error: 'CPF inválido. Confira os dígitos verificadores.' });
    return;
  }

  const mpConfig = readMercadoPagoConfig();
  if (!mpConfig.accessToken) {
    res.status(503).json({
      error:
        'O pagamento via PIX (Mercado Pago) ainda não está habilitado neste ambiente. Configure MP_ACCESS_TOKEN e demais credenciais oficiais no servidor.',
      code: 'MP_NOT_CONFIGURED',
      missingVars: getMercadoPagoDiagnosticsConfig().missingVars,
    });
    return;
  }

  const bearerToken = extractBearerToken(req.header('authorization'));
  const verifiedUser = bearerToken ? await verifyFirebaseIdToken(bearerToken) : null;

  try {
    const raffle = await fsGetRaffle(parsed.data.raffleId, bearerToken);
    if (!raffle || raffle.status !== 'active') {
      res.status(404).json({ error: 'Rifa indisponível para novos pedidos.' });
      return;
    }

    // Strict production compliance gate: live production charges require approved raffle flags.
    if (mpConfig.environment === 'production' && (!raffle.complianceApproved || !raffle.livePaymentsEnabled)) {
      res.status(403).json({
        error:
          'Cobranças reais em produção permanecem bloqueadas até que a rifa esteja juridicamente habilitada (complianceApproved e livePaymentsEnabled).',
        code: 'COMPLIANCE_LOCKED',
      });
      return;
    }

    // Verify requested numbers are not already sold/reserved before creating the MP charge
    const uniqueNums = Array.from(new Set(parsed.data.numbers)).sort((a, b) => a - b);
    const totalCents = calculateOrderTotalCents(raffle.pricePerNumberCents, uniqueNums);
    const existingDocs = await fsListRaffleNumbers(raffle.id);
    const byNum = new Map<number, PersistedNumberDoc>();
    for (const d of existingDocs) byNum.set(d.number, d);
    const holderHash = hashHolderKey(parsed.data.holderKey);
    const nowMs = Date.now();
    const conflicts: number[] = [];
    for (const n of uniqueNums) {
      if (n < 0 || n >= raffle.totalNumbers) {
        res.status(400).json({ error: `Número inválido: ${n}.` });
        return;
      }
      const entry = byNum.get(n);
      const eff = resolveEffectiveState(entry, nowMs);
      if (eff === 'sold' || (eff === 'reserved' && entry?.holderHash !== holderHash)) {
        conflicts.push(n);
      }
    }
    if (conflicts.length > 0) {
      res.status(409).json({
        error: `Os números ${conflicts.join(', ')} não estão mais disponíveis.`,
        conflictNumbers: conflicts,
      });
      return;
    }

    const nowIso = new Date(nowMs).toISOString();
    const orderId = `PED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const externalReference = `MJ-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const idempotencyKey = `${orderId}-${crypto.randomUUID()}`;
    const expiresAtIso = new Date(nowMs + raffle.reservationMinutes * 60_000).toISOString();

    // Call official Mercado Pago POST /v1/payments (never generates fake QR codes!)
    const mpRes = await createMercadoPagoPixPayment({
      orderId,
      externalReference,
      idempotencyKey,
      amountCents: totalCents,
      description: `MAJESTIC - ${raffle.title} (${uniqueNums.length} cota${uniqueNums.length === 1 ? '' : 's'})`,
      expiresAtIso,
      payerEmail: parsed.data.buyerEmail,
      payerFirstName: parsed.data.buyerName,
      payerCpf: parsed.data.buyerCpf,
    });

    if (!mpRes.ok) {
      const adminToken = await getServerFirestoreAccessToken().catch(() => null);
      if (adminToken) {
        await fsUpdateMpDiagnostics(
          { appendError: { source: 'create_pix_payment', message: mpRes.message } },
          adminToken,
        );
      }
      res.status(mpRes.httpStatus).json({
        error: mpRes.message,
        code: mpRes.code,
        retryable: mpRes.retryable,
      });
      return;
    }

    const mpPayment = mpRes.payment;
    const events: OrderEventRecord[] = [
      {
        type: 'order_created',
        summary: `Pedido criado com ${uniqueNums.length} cota(s) em reserva transacional.`,
        actor: verifiedUser?.email || 'guest-checkout',
        createdAt: nowIso,
      },
      {
        type: 'mp_charge_created',
        summary: `Cobrança PIX Mercado Pago ${mpPayment.mpPaymentId} gerada (${mpConfig.environment}).`,
        actor: 'mercadopago',
        createdAt: nowIso,
      },
    ];

    const txRes = await fsCreateOrderAndBindNumbersTransactional({
      raffle,
      numbers: uniqueNums,
      holderKey: parsed.data.holderKey,
      bearerToken,
      order: {
        id: orderId,
        raffleId: raffle.id,
        raffleTitle: raffle.title,
        buyerUid: verifiedUser?.uid || '',
        buyerName: parsed.data.buyerName,
        buyerEmail: parsed.data.buyerEmail.toLowerCase(),
        buyerPhone: parsed.data.buyerPhone,
        buyerCpfMasked: maskCpf(parsed.data.buyerCpf),
        rawCpf: parsed.data.buyerCpf,
        numbers: uniqueNums,
        unitPriceCents: raffle.pricePerNumberCents,
        totalCents,
        status: 'awaiting_payment',
        paymentProvider: 'mercadopago',
        paymentStatus: mpPayment.status,
        mpPaymentId: mpPayment.mpPaymentId,
        mpExternalReference: externalReference,
        mpEnvironment: mpConfig.environment,
        mpQrCode: mpPayment.qrCode,
        mpQrCodeBase64: mpPayment.qrCodeBase64,
        mpTicketUrl: mpPayment.ticketUrl,
        mpExpiresAt: mpPayment.dateOfExpiration || expiresAtIso,
        mpStatusDetail: mpPayment.statusDetail,
        idempotencyKey,
        isSandbox: mpConfig.environment !== 'production',
        pixCode: mpPayment.qrCode || '',
        externalTxId: externalReference,
        expiresAt: mpPayment.dateOfExpiration || expiresAtIso,
        createdAt: nowIso,
        referralCode: parsed.data.referralCode,
        events,
      },
    });

    if (!txRes.ok) {
      res.status(txRes.status).json({ error: txRes.reason, conflictNumbers: txRes.conflictNumbers });
      return;
    }

    // Never return raw CPF, holderHash, or idempotencyKey internals
    const { holderHash: _h, cpfHash: _c, idempotencyKey: _ik, ...safeOrder } = txRes.order;
    res.status(201).json({ order: { ...safeOrder, buyerCpf: safeOrder.buyerCpfMasked } });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao criar pedido no Firestore.',
    });
  }
}

app.post('/api/orders', rateLimit(15, 60_000, 'orders'), (req, res) => {
  void handleCreateMercadoPagoOrder(req, res);
});

app.post('/api/pix/payments', rateLimit(15, 60_000, 'orders'), (req, res) => {
  void handleCreateMercadoPagoOrder(req, res);
});

app.get('/api/orders', async (req, res) => {
  const bearerToken = extractBearerToken(req.header('authorization'));
  if (!bearerToken) {
    res.json({ orders: [], requiresAuth: true });
    return;
  }
  const verified = await verifyFirebaseIdToken(bearerToken);
  if (!verified) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }
  try {
    const orders = await fsListOrdersForUser(verified.uid, bearerToken);
    const sanitized = orders.map(({ holderHash: _h, cpfHash: _c, idempotencyKey: _ik, ...rest }) => ({
      ...rest,
      buyerCpf: rest.buyerCpfMasked,
    }));
    res.json({ orders: sanitized });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao consultar pedidos no Firestore.',
    });
  }
});

app.get('/api/orders/:orderId', async (req, res) => {
  if (!SAFE_ID_RE.test(req.params.orderId)) {
    res.status(400).json({ error: 'Identificador de pedido inválido.' });
    return;
  }
  const bearerToken = extractBearerToken(req.header('authorization'));
  if (!bearerToken) {
    res.status(401).json({ error: 'Autenticação necessária para consultar este pedido.' });
    return;
  }
  const verified = await verifyFirebaseIdToken(bearerToken);
  if (!verified) {
    res.status(401).json({ error: 'Token inválido.' });
    return;
  }
  const order = await fsGetOrderById(req.params.orderId, bearerToken);
  if (!order) {
    res.status(404).json({ error: 'Pedido não encontrado ou acesso negado.' });
    return;
  }
  const { holderHash: _h, cpfHash: _c, idempotencyKey: _ik, ...safe } = order;
  res.json({ order: { ...safe, buyerCpf: safe.buyerCpfMasked } });
});

// Live status polling endpoint used by CheckoutView (never returns PII).
app.get('/api/orders/:orderId/status', rateLimit(60, 60_000, 'status'), async (req, res) => {
  if (!SAFE_ID_RE.test(req.params.orderId)) {
    res.status(400).json({ error: 'Identificador de pedido inválido.' });
    return;
  }

  const bearerToken = extractBearerToken(req.header('authorization'));
  const rawHolder = String(req.header('x-holder-key') || '').trim().slice(0, 128);
  const callerHash = rawHolder.length >= 8 ? hashHolderKey(rawHolder) : '';
  const adminToken = await getServerFirestoreAccessToken().catch(() => null);

  let order = null;
  if (bearerToken) {
    order = await fsGetOrderById(req.params.orderId, bearerToken).catch(() => null);
  }
  if (!order && adminToken && callerHash) {
    const candidate = await fsGetOrderById(req.params.orderId, adminToken).catch(() => null);
    if (candidate && candidate.holderHash === callerHash) {
      order = candidate;
    }
  }

  if (!order) {
    res.status(404).json({ error: 'Pedido não encontrado ou acesso não autorizado.' });
    return;
  }

  // Opportunistic live refresh from Mercado Pago when still pending and credentials are configured
  const mpCfg = readMercadoPagoConfig();
  if (
    order.status === 'awaiting_payment' &&
    order.mpPaymentId &&
    mpCfg.accessToken &&
    adminToken
  ) {
    const live = await getMercadoPagoPaymentById(order.mpPaymentId, { config: mpCfg });
    if (live.ok) {
      const eventId = `poll_${live.payment.mpPaymentId}_${live.payment.status}`;
      const applied = await fsApplyMercadoPagoPaymentTransactional({
        orderId: order.id,
        payment: live.payment,
        eventId,
        signatureValid: true,
        actor: 'status_poll',
        source: 'status_poll',
        adminToken,
      }).catch(() => null);
      if (applied?.order) {
        order = applied.order;
      }
    }
  }

  const effectivePaymentStatus = resolveEffectiveMpStatus(
    order.paymentStatus || (order.status === 'paid' ? 'approved' : order.status === 'rejected' ? 'rejected' : order.status === 'cancelled' ? 'cancelled' : order.status === 'refunded' ? 'refunded' : order.status === 'expired' ? 'expired' : 'pending'),
    order.mpExpiresAt || order.expiresAt,
    Date.now(),
  );

  res.json({
    orderId: order.id,
    status: order.status,
    paymentStatus: effectivePaymentStatus,
    mpPaymentId: order.mpPaymentId,
    mpEnvironment: order.mpEnvironment,
    mpStatusDetail: order.mpStatusDetail,
    paymentExceptionReason: order.paymentExceptionReason,
    totalCents: order.totalCents,
    expiresAt: order.mpExpiresAt || order.expiresAt,
    paidAt: order.paidAt,
    updatedAt: order.updatedAt,
  });
});

// ---------- Server-Side Verified Admin Endpoints ----------
async function verifyStaffAuth(
  req: Request,
  requiredPermission: string,
): Promise<{ ok: true; bearerToken: string; uid: string; email: string; isOwner: boolean } | { ok: false; status: number; error: string }> {
  const bearerToken = extractBearerToken(req.header('authorization'));
  const verified = await verifyFirebaseIdToken(bearerToken);
  if (!verified || !bearerToken) {
    return { ok: false, status: 401, error: 'Autenticação obrigatória.' };
  }
  const isOwner = isSuperAdminIdentity(verified.email, verified.emailVerified);
  const allowed = isOwner || (await fsCheckModeratorPermission(verified.uid, requiredPermission, bearerToken));
  if (!allowed) {
    return { ok: false, status: 403, error: 'Acesso restrito a administradores ou moderadores autorizados.' };
  }
  return { ok: true, bearerToken, uid: verified.uid, email: verified.email, isOwner };
}

app.get('/api/admin/verify-role', async (req, res) => {
  const bearerToken = extractBearerToken(req.header('authorization'));
  const verified = await verifyFirebaseIdToken(bearerToken);
  if (!verified || !bearerToken) {
    res.status(401).json({ error: 'Não autenticado.' });
    return;
  }
  const isOwner = isSuperAdminIdentity(verified.email, verified.emailVerified);
  const canViewCampaigns = isOwner || (await fsCheckModeratorPermission(verified.uid, 'visualizar_campanhas', bearerToken));
  res.json({
    uid: verified.uid,
    email: verified.email,
    emailVerified: verified.emailVerified,
    isSuperAdmin: isOwner,
    canViewCampaigns,
  });
});

app.get('/api/admin/raffles', async (req, res) => {
  const auth = await verifyStaffAuth(req, 'visualizar_campanhas');
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  try {
    const raffles = await fsListAllRafflesAdmin(auth.bearerToken);
    const nowMs = Date.now();
    const withMetrics = await Promise.all(
      raffles.map(async (r) => {
        try {
          const docs = await fsListRaffleNumbers(r.id);
          return { ...r, metrics: computeMetricsFromDocs(r.totalNumbers, docs, nowMs) };
        } catch {
          return { ...r, metrics: computeMetricsFromDocs(r.totalNumbers, [], nowMs) };
        }
      }),
    );
    res.json({ raffles: withMetrics, source: 'firestore' });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao listar rifas administrativas.',
    });
  }
});

// Reconciliation routine (used both by admin endpoint and optional background timer)
async function runMercadoPagoReconciliation(): Promise<{
  ok: boolean;
  checked: number;
  updated: number;
  exceptions: number;
  errors: number;
  details: { orderId: string; mpPaymentId?: string; result: string }[];
  error?: string;
}> {
  const mpCfg = readMercadoPagoConfig();
  if (!mpCfg.accessToken) {
    return {
      ok: false,
      checked: 0,
      updated: 0,
      exceptions: 0,
      errors: 0,
      details: [],
      error: 'MP_ACCESS_TOKEN não configurado no servidor.',
    };
  }
  const adminToken = await getServerFirestoreAccessToken();
  if (!adminToken) {
    return {
      ok: false,
      checked: 0,
      updated: 0,
      exceptions: 0,
      errors: 0,
      details: [],
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado no servidor.',
    };
  }

  const pendingOrders = await fsListPendingMpOrders(adminToken);
  let updated = 0;
  let exceptions = 0;
  let errors = 0;
  const details: { orderId: string; mpPaymentId?: string; result: string }[] = [];

  for (const order of pendingOrders) {
    if (!order.mpPaymentId) continue;
    const live = await getMercadoPagoPaymentById(order.mpPaymentId, { config: mpCfg });
    if (!live.ok) {
      errors += 1;
      details.push({ orderId: order.id, mpPaymentId: order.mpPaymentId, result: `error:${live.code}` });
      await fsUpdateMpDiagnostics(
        { appendError: { source: 'reconciliation', message: `${order.id}: ${live.message}` } },
        adminToken,
      );
      continue;
    }

    try {
      const eventId = `recon_${live.payment.mpPaymentId}_${live.payment.status}_${Date.now()}`;
      const applied = await fsApplyMercadoPagoPaymentTransactional({
        orderId: order.id,
        payment: live.payment,
        eventId,
        signatureValid: true,
        actor: 'reconciliation_job',
        source: 'reconciliation',
        adminToken,
      });
      if (applied.outcome.accepted && !applied.outcome.duplicate) {
        if (applied.outcome.action === 'flag_exception') exceptions += 1;
        else updated += 1;
      }
      details.push({
        orderId: order.id,
        mpPaymentId: order.mpPaymentId,
        result: applied.outcome.accepted ? `${applied.outcome.action}:${live.payment.status}` : `rejected:${applied.outcome.errorCode}`,
      });
    } catch (err) {
      errors += 1;
      const msg = err instanceof Error ? err.message : 'Erro transacional na conciliação.';
      details.push({ orderId: order.id, mpPaymentId: order.mpPaymentId, result: `error:${msg.slice(0, 80)}` });
      await fsUpdateMpDiagnostics({ appendError: { source: 'reconciliation', message: `${order.id}: ${msg}` } }, adminToken);
    }
  }

  await fsUpdateMpDiagnostics(
    {
      lastReconciliationAt: new Date().toISOString(),
      lastReconciliationChecked: pendingOrders.length,
      lastReconciliationUpdated: updated + exceptions,
      lastReconciliationErrors: errors,
    },
    adminToken,
  );

  return {
    ok: true,
    checked: pendingOrders.length,
    updated,
    exceptions,
    errors,
    details,
  };
}

app.get('/api/admin/mp/diagnostics', async (req, res) => {
  const auth = await verifyStaffAuth(req, 'visualizar_pagamentos');
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const config = getMercadoPagoDiagnosticsConfig();
  const [connectivity, orders, diagnostics, recentWebhooks, exceptions] = await Promise.all([
    checkMercadoPagoConnectivity(),
    fsListOrdersForStaff(auth.bearerToken, 200).catch(() => []),
    fsGetMpDiagnostics(auth.bearerToken).catch(() => null),
    fsListRecentWebhookEvents(auth.bearerToken, 30).catch(() => []),
    fsListPaymentExceptions(auth.bearerToken, 30).catch(() => []),
  ]);

  const paidOrders = orders.filter((o) => o.status === 'paid');
  const pendingOrders = orders.filter((o) => o.status === 'awaiting_payment');
  const exceptionOrders = orders.filter((o) => o.status === 'needs_refund_or_review');
  const refundedOrders = orders.filter((o) => o.status === 'refunded');
  const rejectedOrders = orders.filter((o) => o.status === 'rejected' || o.status === 'cancelled');

  res.json({
    config,
    connectivity,
    serverFirestoreAdmin: getServerFirestoreAdminStatus(),
    pendingOrdersCount: pendingOrders.length,
    financialSummary: {
      totalOrders: orders.length,
      paidCount: paidOrders.length,
      paidTotalCents: paidOrders.reduce((s, o) => s + Number(o.totalCents || 0), 0),
      pendingCount: pendingOrders.length,
      pendingTotalCents: pendingOrders.reduce((s, o) => s + Number(o.totalCents || 0), 0),
      exceptionCount: exceptionOrders.length,
      refundedCount: refundedOrders.length,
      rejectedOrCancelledCount: rejectedOrders.length,
    },
    diagnostics: diagnostics || null,
    recentWebhooks,
    exceptions,
  });
});

app.post('/api/admin/mp/reconcile', async (req, res) => {
  const auth = await verifyStaffAuth(req, 'visualizar_pagamentos');
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  const result = await runMercadoPagoReconciliation();
  res.status(result.ok ? 200 : 503).json(result);
});

// Strict Compliance-Locked Official Endpoint Notice
app.post('/api/pix/charges', (_req, res) => {
  res.redirect(307, '/api/pix/payments');
});

// Official Mercado Pago Webhook Receiver
app.post('/api/pix/webhooks/mercadopago', rateLimit(120, 60_000, 'mp_webhook'), async (req, res) => {
  const mpCfg = readMercadoPagoConfig();
  const receivedAt = new Date().toISOString();
  const xSignature = req.header('x-signature');
  const xRequestId = req.header('x-request-id');

  const parsedInput = parseMercadoPagoWebhookInput({
    query: req.query as Record<string, unknown>,
    body: req.body,
    xRequestId,
  });

  if (!mpCfg.webhookSecret) {
    res.status(503).json({
      error: 'Webhook Mercado Pago aguardando configuração de MP_WEBHOOK_SECRET no servidor.',
      code: 'MP_WEBHOOK_SECRET_MISSING',
    });
    return;
  }

  const signatureValid = verifyMercadoPagoWebhookSignature({
    xSignatureHeader: xSignature,
    xRequestIdHeader: xRequestId,
    dataIdQueryParam: parsedInput.dataIdForSignature,
    webhookSecret: mpCfg.webhookSecret,
  });

  const adminToken = await getServerFirestoreAccessToken().catch(() => null);

  if (!signatureValid) {
    if (adminToken) {
      await fsRecordWebhookEvent(
        {
          id: `wh_invalid_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          eventId: parsedInput.eventId,
          provider: 'mercadopago',
          paymentId: parsedInput.paymentId || 'unknown',
          action: parsedInput.action,
          type: parsedInput.type,
          signatureValid: false,
          result: 'rejected_invalid_signature',
          detail: 'Assinatura HMAC x-signature inválida ou ausente.',
          receivedAt,
        },
        adminToken,
      );
      await fsUpdateMpDiagnostics(
        {
          lastWebhookAt: receivedAt,
          lastWebhookResult: 'rejected_invalid_signature',
          appendError: { source: 'webhook', message: 'Assinatura x-signature inválida recebida.' },
        },
        adminToken,
      );
    }
    res.status(401).json({ error: 'Assinatura x-signature do webhook Mercado Pago inválida.' });
    return;
  }

  if (!parsedInput.paymentId) {
    res.status(400).json({ error: 'Notificação sem identificador de pagamento (data.id).' });
    return;
  }

  if (!mpCfg.accessToken) {
    res.status(503).json({
      error: 'Assinatura validada, mas MP_ACCESS_TOKEN não está configurado para consultar o pagamento.',
      code: 'MP_NOT_CONFIGURED',
    });
    return;
  }

  if (!adminToken) {
    res.status(501).json({
      error:
        'Assinatura x-signature verificada com sucesso. A baixa automática definitiva no Firestore exige FIREBASE_SERVICE_ACCOUNT_JSON configurado no ambiente do servidor (Render).',
      code: 'SERVER_ADMIN_AUTH_MISSING',
    });
    return;
  }

  // Always fetch authoritative payment directly from Mercado Pago API (never trust body amounts/statuses)
  const paymentLookup = await getMercadoPagoPaymentById(parsedInput.paymentId, { config: mpCfg });
  if (!paymentLookup.ok) {
    await fsRecordWebhookEvent(
      {
        id: `wh_lookuperr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        eventId: parsedInput.eventId,
        provider: 'mercadopago',
        paymentId: parsedInput.paymentId,
        action: parsedInput.action,
        type: parsedInput.type,
        signatureValid: true,
        result: 'mp_lookup_failed',
        detail: paymentLookup.message,
        receivedAt,
      },
      adminToken,
    );
    await fsUpdateMpDiagnostics(
      {
        lastWebhookAt: receivedAt,
        lastWebhookResult: 'mp_lookup_failed',
        appendError: { source: 'webhook_lookup', message: paymentLookup.message },
      },
      adminToken,
    );
    res.status(paymentLookup.retryable ? 502 : 200).json({ error: paymentLookup.message });
    return;
  }

  const mpPayment = paymentLookup.payment;
  if (!mpPayment.externalReference) {
    await fsRecordWebhookEvent(
      {
        id: `wh_noref_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        eventId: parsedInput.eventId,
        provider: 'mercadopago',
        paymentId: mpPayment.mpPaymentId,
        action: parsedInput.action,
        type: parsedInput.type,
        signatureValid: true,
        result: 'missing_external_reference',
        detail: 'Pagamento consultado no Mercado Pago sem external_reference.',
        receivedAt,
      },
      adminToken,
    );
    res.status(200).json({ ok: false, reason: 'Pagamento sem external_reference correspondente.' });
    return;
  }

  try {
    const order = await fsFindOrderByExternalReference(mpPayment.externalReference, adminToken);
    if (!order) {
      await fsRecordWebhookEvent(
        {
          id: `wh_noorder_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          eventId: parsedInput.eventId,
          provider: 'mercadopago',
          paymentId: mpPayment.mpPaymentId,
          action: parsedInput.action,
          type: parsedInput.type,
          signatureValid: true,
          result: 'order_not_found',
          detail: `external_reference ${mpPayment.externalReference} não corresponde a nenhum pedido.`,
          receivedAt,
        },
        adminToken,
      );
      res.status(200).json({ ok: false, reason: 'Pedido não encontrado.' });
      return;
    }

    const applied = await fsApplyMercadoPagoPaymentTransactional({
      orderId: order.id,
      payment: mpPayment,
      eventId: parsedInput.eventId,
      signatureValid: true,
      actor: 'mercadopago_webhook',
      source: 'webhook',
      adminToken,
    });

    const resultTag = applied.outcome.accepted
      ? applied.outcome.duplicate
        ? 'duplicate_ignored'
        : applied.outcome.action
      : `rejected_${applied.outcome.errorCode}`;

    await fsRecordWebhookEvent(
      {
        id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        eventId: parsedInput.eventId,
        provider: 'mercadopago',
        paymentId: mpPayment.mpPaymentId,
        orderId: order.id,
        action: parsedInput.action,
        type: parsedInput.type,
        signatureValid: true,
        result: resultTag,
        detail:
          applied.outcome.accepted
            ? applied.outcome.duplicate
              ? 'Evento repetido ignorado (idempotência).'
              : applied.outcome.reason || `Status ${mpPayment.status} aplicado.`
            : applied.outcome.reason,
        receivedAt,
      },
      adminToken,
    );
    await fsUpdateMpDiagnostics(
      {
        lastWebhookAt: receivedAt,
        lastWebhookResult: resultTag,
      },
      adminToken,
    );

    res.status(200).json({
      ok: applied.outcome.accepted,
      result: resultTag,
      orderId: order.id,
      paymentStatus: mpPayment.status,
      exceptionId: applied.exceptionId,
      referralGranted: applied.referralGranted,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao processar webhook.';
    await fsUpdateMpDiagnostics(
      {
        lastWebhookAt: receivedAt,
        lastWebhookResult: 'internal_error',
        appendError: { source: 'webhook_tx', message: msg },
      },
      adminToken,
    );
    res.status(500).json({ error: 'Erro temporário ao persistir evento no Firestore.' });
  }
});

// Reject legacy non-Mercado-Pago webhook paths cleanly
app.post('/api/pix/webhooks/:provider', (_req, res) => {
  res.status(404).json({ error: 'Apenas o webhook oficial do Mercado Pago (/api/pix/webhooks/mercadopago) é suportado.' });
});

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Endpoint não encontrado.' });
});

function resolveDistDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, '../dist'),
    path.resolve(__dirname, './dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveDistDir();
    if (!distDir) {
      console.error('CRITICAL: dist/index.html not found. Run "npm run build" before "npm start".');
      app.get('*', (_req, res) => {
        res.status(503).send('Frontend build not found. Execute npm run build.');
      });
    } else {
      app.use(express.static(distDir, { index: false }));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Optional background reconciliation timer when both MP & Service Account credentials exist
  let reconciliationTimer: NodeJS.Timeout | null = null;
  if (readMercadoPagoConfig().accessToken && isServerFirestoreAdminConfigured()) {
    reconciliationTimer = setInterval(() => {
      void runMercadoPagoReconciliation().catch(() => {});
    }, 120_000);
    reconciliationTimer.unref();
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    const mp = getMercadoPagoPublicStatus();
    console.log(
      `MAJESTIC Rifas server (mode=${isProduction ? 'production' : 'development'}, persistence=firestore, mp=${mp.configured ? mp.environment : 'unconfigured'}) listening on http://0.0.0.0:${PORT}`,
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}. Closing HTTP server gracefully...`);
    if (reconciliationTimer) clearInterval(reconciliationTimer);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start MAJESTIC Rifas server:', err);
  process.exit(1);
});
