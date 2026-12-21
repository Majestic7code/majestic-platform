import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  getPixGatewayStatuses,
  getWebhookSecret,
  parseNormalizedWebhook,
  verifyWebhookSignature,
} from './server/pixGateways.ts';
import { INITIAL_RAFFLES } from './src/lib/raffleCatalog.ts';
import {
  attemptReserveNumbers,
  calculateOrderTotalCents,
  computeRaffleMetrics,
  isValidCpf,
  resolveEffectiveNumberState,
  type NumberReservation,
  type RaffleEntity,
  type RaffleOrder,
} from './src/domain/raffles.ts';
import { buildSandboxPixPayload } from './src/lib/pixPayload.ts';
import { reconcilePixWebhook, type PixOrderRecord, type PixProviderId } from './src/domain/pix.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

// In-memory rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests = 150, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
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

// Server-authoritative raffle & reservation store (demo seed states clearly labeled)
const rafflesMap = new Map<string, RaffleEntity>();
const numberStateMaps = new Map<string, Map<number, NumberReservation>>();
const ordersMap = new Map<string, RaffleOrder>();
const orderHoldersMap = new Map<string, string>();
const pixOrders = new Map<string, PixOrderRecord>();

for (const raffle of INITIAL_RAFFLES) {
  rafflesMap.set(raffle.id, { ...raffle });
  const stateMap = new Map<number, NumberReservation>();
  // Mark a few deterministic demo numbers as sold/reserved so buyers see the full grid legend in action
  if (raffle.id === 'rifa-grand-tourer-2026') {
    for (const n of [0, 3, 7, 12, 19, 24, 33, 45, 58, 72, 88, 99, 114, 127, 141, 155, 168, 184]) {
      stateMap.set(n, { number: n, state: 'sold', reservedBy: 'demo-sold', orderId: 'DEMO-SOLD' });
    }
    for (const n of [15, 42, 77, 130]) {
      stateMap.set(n, {
        number: n,
        state: 'reserved',
        reservedBy: 'demo-hold',
        reservedUntil: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
    }
  } else if (raffle.id === 'rifa-cronografo-rose-gold') {
    for (const n of [1, 4, 11, 18, 22, 29, 36, 44, 51, 63, 70, 82, 91]) {
      stateMap.set(n, { number: n, state: 'sold', reservedBy: 'demo-sold', orderId: 'DEMO-SOLD' });
    }
  } else if (raffle.id === 'rifa-kit-titanio-audio') {
    for (const n of [2, 8, 13, 21, 34, 48, 55, 67, 79, 85, 93]) {
      stateMap.set(n, { number: n, state: 'sold', reservedBy: 'demo-sold', orderId: 'DEMO-SOLD' });
    }
  }
  numberStateMaps.set(raffle.id, stateMap);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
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
  res.json({
    status: 'ok',
    service: 'majestic-rifas',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/config/public', (_req, res) => {
  res.json({
    brandName: 'MAJESTIC',
    mode: 'sandbox_demo',
    livePaymentsAllowed: false,
    complianceNotice:
      'Vendas e cobranças reais permanecem bloqueadas até habilitação jurídica da modalidade e aprovação do provedor PIX.',
    pix: getPixGatewayStatuses(),
  });
});

app.get('/api/raffles', (_req, res) => {
  const nowMs = Date.now();
  const list = Array.from(rafflesMap.values())
    .filter((r) => r.status !== 'archived')
    .map((r) => {
      const map = numberStateMaps.get(r.id) ?? new Map<number, NumberReservation>();
      const metrics = computeRaffleMetrics(r.totalNumbers, map, nowMs);
      return { ...r, metrics };
    });
  res.json({ raffles: list });
});

app.get('/api/raffles/:id/numbers', (req, res) => {
  const raffle = rafflesMap.get(req.params.id);
  if (!raffle) {
    res.status(404).json({ error: 'Rifa não encontrada.' });
    return;
  }
  const holderKey = String(req.header('x-holder-key') || '').slice(0, 128);
  const stateMap = numberStateMaps.get(raffle.id) ?? new Map<number, NumberReservation>();
  const nowMs = Date.now();

  const numbers: { number: number; state: 'available' | 'reserved' | 'sold'; ownedByMe: boolean; reservedUntil?: string }[] = [];
  for (let i = 0; i < raffle.totalNumbers; i += 1) {
    const entry = stateMap.get(i);
    const eff = resolveEffectiveNumberState(entry, nowMs);
    numbers.push({
      number: i,
      state: eff,
      ownedByMe: Boolean(holderKey && eff === 'reserved' && entry?.reservedBy === holderKey),
      reservedUntil: eff === 'reserved' ? entry?.reservedUntil : undefined,
    });
  }

  const metrics = computeRaffleMetrics(raffle.totalNumbers, stateMap, nowMs);
  res.json({
    raffleId: raffle.id,
    totalNumbers: raffle.totalNumbers,
    pricePerNumberCents: raffle.pricePerNumberCents,
    reservationMinutes: raffle.reservationMinutes,
    metrics,
    numbers,
  });
});

const ReserveSchema = z.object({
  numbers: z.array(z.number().int().min(0).max(100_000)).min(1).max(50),
  holderKey: z.string().trim().min(8).max(128),
});

app.post('/api/raffles/:id/reserve', (req, res) => {
  const raffle = rafflesMap.get(req.params.id);
  if (!raffle) {
    res.status(404).json({ error: 'Rifa não encontrada.' });
    return;
  }
  if (raffle.status !== 'active') {
    res.status(409).json({ error: 'Esta rifa não está aberta para reservas no momento.' });
    return;
  }
  const parsed = ReserveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados de reserva inválidos.' });
    return;
  }

  const stateMap = numberStateMaps.get(raffle.id) ?? new Map<number, NumberReservation>();
  const result = attemptReserveNumbers({
    totalNumbers: raffle.totalNumbers,
    stateMap,
    requestedNumbers: parsed.data.numbers,
    holderKey: parsed.data.holderKey,
    reservationMinutes: raffle.reservationMinutes,
    nowMs: Date.now(),
  });

  if (!result.ok) {
    res.status(409).json({
      error: result.reason,
      conflictNumbers: result.conflictNumbers,
    });
    return;
  }

  numberStateMaps.set(raffle.id, stateMap);
  const totalCents = calculateOrderTotalCents(raffle.pricePerNumberCents, result.numbers);

  res.json({
    ok: true,
    raffleId: raffle.id,
    numbers: result.numbers,
    reservedUntil: result.reservedUntil,
    unitPriceCents: raffle.pricePerNumberCents,
    totalCents,
  });
});

const ReleaseSchema = z.object({
  numbers: z.array(z.number().int().min(0)).min(1).max(50),
  holderKey: z.string().trim().min(8).max(128),
});

app.post('/api/raffles/:id/release', (req, res) => {
  const raffle = rafflesMap.get(req.params.id);
  if (!raffle) {
    res.status(404).json({ error: 'Rifa não encontrada.' });
    return;
  }
  const parsed = ReleaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Requisição inválida.' });
    return;
  }
  const stateMap = numberStateMaps.get(raffle.id);
  if (stateMap) {
    for (const n of parsed.data.numbers) {
      const existing = stateMap.get(n);
      if (existing && existing.state === 'reserved' && existing.reservedBy === parsed.data.holderKey) {
        stateMap.delete(n);
      }
    }
  }
  res.json({ ok: true });
});

const CreateOrderSchema = z.object({
  raffleId: z.string().min(1).max(128),
  numbers: z.array(z.number().int().min(0).max(100_000)).min(1).max(50),
  holderKey: z.string().trim().min(8).max(128),
  buyerUid: z.string().trim().max(128).optional(),
  buyerName: z.string().trim().min(3).max(120),
  buyerCpf: z.string().trim().min(11).max(18),
  buyerPhone: z.string().trim().min(8).max(32),
  buyerEmail: z.string().trim().email().max(180),
  acceptedTerms: z.literal(true),
  referralCode: z.string().trim().max(24).optional(),
});

app.post('/api/orders', (req, res) => {
  const parsed = CreateOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Verifique os dados informados no checkout.' });
    return;
  }
  if (!isValidCpf(parsed.data.buyerCpf)) {
    res.status(400).json({ error: 'CPF inválido. Confira os dígitos verificadores.' });
    return;
  }

  const raffle = rafflesMap.get(parsed.data.raffleId);
  if (!raffle || raffle.status !== 'active') {
    res.status(404).json({ error: 'Rifa indisponível para pedidos.' });
    return;
  }

  const stateMap = numberStateMaps.get(raffle.id) ?? new Map<number, NumberReservation>();
  const nowMs = Date.now();
  const reserveRes = attemptReserveNumbers({
    totalNumbers: raffle.totalNumbers,
    stateMap,
    requestedNumbers: parsed.data.numbers,
    holderKey: parsed.data.holderKey,
    reservationMinutes: raffle.reservationMinutes,
    nowMs,
  });

  if (!reserveRes.ok) {
    res.status(409).json({ error: reserveRes.reason, conflictNumbers: reserveRes.conflictNumbers });
    return;
  }

  // Server ALWAYS computes canonical unit price & total (never trusts client amounts)
  const totalCents = calculateOrderTotalCents(raffle.pricePerNumberCents, reserveRes.numbers);
  const orderId = `PED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const externalTxId = `MJ${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const pixCode = buildSandboxPixPayload({
    txId: externalTxId,
    amountCents: totalCents,
    merchantName: 'MAJESTIC SANDBOX',
    merchantCity: 'SAO PAULO',
  });

  const order: RaffleOrder = {
    id: orderId,
    raffleId: raffle.id,
    raffleTitle: raffle.title,
    buyerUid: parsed.data.buyerUid,
    buyerName: parsed.data.buyerName,
    buyerCpf: parsed.data.buyerCpf.replace(/\D/g, ''),
    buyerPhone: parsed.data.buyerPhone,
    buyerEmail: parsed.data.buyerEmail.toLowerCase(),
    numbers: reserveRes.numbers,
    unitPriceCents: raffle.pricePerNumberCents,
    totalCents,
    status: 'awaiting_payment',
    isSandbox: true,
    pixCode,
    externalTxId,
    expiresAt: reserveRes.reservedUntil,
    createdAt: new Date(nowMs).toISOString(),
    referralCode: parsed.data.referralCode,
  };

  for (const n of reserveRes.numbers) {
    stateMap.set(n, {
      number: n,
      state: 'reserved',
      reservedBy: parsed.data.holderKey,
      reservedUntil: reserveRes.reservedUntil,
      orderId,
    });
  }

  ordersMap.set(orderId, order);
  orderHoldersMap.set(orderId, parsed.data.holderKey);
  pixOrders.set(orderId, {
    orderId,
    externalId: externalTxId,
    campaignId: raffle.id,
    expectedAmountCents: totalCents,
    status: 'pending',
    expiresAt: reserveRes.reservedUntil,
    processedEventIds: [],
  });

  res.status(201).json({ order });
});

app.get('/api/orders', (req, res) => {
  const holderKey = String(req.header('x-holder-key') || '').trim();
  if (!holderKey || holderKey.length < 8) {
    res.json({ orders: [] });
    return;
  }
  const orders: RaffleOrder[] = [];
  for (const [orderId, ownerKey] of orderHoldersMap.entries()) {
    if (ownerKey === holderKey) {
      const ord = ordersMap.get(orderId);
      if (ord) orders.push(ord);
    }
  }
  orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ orders });
});

app.get('/api/orders/:orderId', (req, res) => {
  const order = ordersMap.get(req.params.orderId);
  if (!order) {
    res.status(404).json({ error: 'Pedido não encontrado.' });
    return;
  }
  const holderKey = String(req.header('x-holder-key') || '').trim();
  const ownerKey = orderHoldersMap.get(order.id);
  if (!holderKey || !ownerKey || holderKey !== ownerKey) {
    res.status(403).json({ error: 'Acesso não autorizado a este pedido.' });
    return;
  }
  res.json({ order });
});

app.post('/api/pix/charges', (req, res) => {
  const raffleId = String(req.body?.raffleId || '');
  const raffle = rafflesMap.get(raffleId);
  if (!raffle || !raffle.complianceApproved || !raffle.livePaymentsEnabled) {
    res.status(403).json({
      error:
        'Venda e pagamento real permanecem bloqueados até que a modalidade esteja juridicamente habilitada e o gateway PIX aprovado.',
      code: 'COMPLIANCE_LOCKED',
    });
    return;
  }

  const gatewayInfo = getPixGatewayStatuses();
  const active = gatewayInfo.providers.find((p) => p.id === gatewayInfo.activeProvider);
  if (!active || !active.configured) {
    res.status(503).json({
      error: 'Provedor PIX ainda não configurado com credenciais reais no servidor.',
      code: 'GATEWAY_NOT_CONFIGURED',
    });
    return;
  }
  res.status(501).json({ error: 'Aguardando homologação final do gateway.' });
});

app.post('/api/pix/webhooks/:provider', (req: Request & { rawBody?: string }, res) => {
  const rawProvider = String(req.params.provider || '').toLowerCase();
  if (rawProvider !== 'asaas' && rawProvider !== 'efi' && rawProvider !== 'mercadopago') {
    res.status(404).json({ error: 'Provedor PIX não reconhecido.' });
    return;
  }
  const provider = rawProvider as PixProviderId;
  const secret = getWebhookSecret(provider);
  const providedSig = req.header('x-signature') || req.header('asaas-access-token');

  if (!secret) {
    res.status(503).json({ error: `Webhook ${provider} pendente de configuração de segredo no servidor.` });
    return;
  }

  const signatureValid = verifyWebhookSignature(req.rawBody || JSON.stringify(req.body), providedSig, secret);
  if (!signatureValid) {
    res.status(401).json({ error: 'Assinatura do webhook inválida.' });
    return;
  }

  const event = parseNormalizedWebhook(req.body);
  if (!event) {
    res.status(400).json({ error: 'Payload inválido.' });
    return;
  }

  const existing = pixOrders.get(event.orderId) ?? null;
  const result = reconcilePixWebhook(existing, event, signatureValid, new Date().toISOString());
  if (!result.accepted) {
    res.status(422).json({ error: result.reason });
    return;
  }

  if (result.nextOrder && !result.duplicate) {
    pixOrders.set(result.nextOrder.orderId, result.nextOrder);
    const raffleOrder = ordersMap.get(result.nextOrder.orderId);
    if (raffleOrder && result.nextOrder.status === 'confirmed') {
      raffleOrder.status = 'paid';
      const stateMap = numberStateMaps.get(raffleOrder.raffleId);
      if (stateMap) {
        for (const n of raffleOrder.numbers) {
          stateMap.set(n, { number: n, state: 'sold', reservedBy: raffleOrder.buyerEmail, orderId: raffleOrder.id });
        }
      }
    }
  }

  res.json({ ok: true, duplicate: Boolean(result.duplicate), status: result.nextOrder?.status });
});

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Endpoint não encontrado.' });
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MAJESTIC Rifas server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MAJESTIC Rifas server:', err);
  process.exit(1);
});
