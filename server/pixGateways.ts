import crypto from 'crypto';
import type { PixProviderId, PixWebhookEvent } from '../src/domain/pix.ts';
import { timingSafeEqualHex } from '../src/domain/pix.ts';

export interface GatewayStatus {
  id: PixProviderId;
  name: string;
  configured: boolean;
  sandbox: boolean;
  missingVars: string[];
  notes: string;
}

export function getPixGatewayStatuses(): {
  activeProvider: PixProviderId;
  providers: GatewayStatus[];
} {
  const rawActive = (process.env.PIX_ACTIVE_PROVIDER || 'none').toLowerCase();
  const activeProvider: PixProviderId =
    rawActive === 'asaas' || rawActive === 'efi' || rawActive === 'mercadopago' ? rawActive : 'none';

  const asaasMissing = [
    !process.env.ASAAS_API_KEY && 'ASAAS_API_KEY',
    !process.env.ASAAS_WEBHOOK_TOKEN && 'ASAAS_WEBHOOK_TOKEN',
  ].filter(Boolean) as string[];

  const efiMissing = [
    !process.env.EFI_CLIENT_ID && 'EFI_CLIENT_ID',
    !process.env.EFI_CLIENT_SECRET && 'EFI_CLIENT_SECRET',
    !process.env.EFI_WEBHOOK_SECRET && 'EFI_WEBHOOK_SECRET',
    !process.env.EFI_PIX_KEY && 'EFI_PIX_KEY',
  ].filter(Boolean) as string[];

  const mpMissing = [
    !process.env.MERCADOPAGO_ACCESS_TOKEN && 'MERCADOPAGO_ACCESS_TOKEN',
    !process.env.MERCADOPAGO_WEBHOOK_SECRET && 'MERCADOPAGO_WEBHOOK_SECRET',
  ].filter(Boolean) as string[];

  return {
    activeProvider,
    providers: [
      {
        id: 'asaas',
        name: 'Asaas',
        configured: asaasMissing.length === 0,
        sandbox: (process.env.ASAAS_BASE_URL || '').includes('sandbox'),
        missingVars: asaasMissing,
        notes: 'Suporte a cobrança PIX, split e webhooks autenticados via token. Requer validação da atividade junto ao provedor.',
      },
      {
        id: 'efi',
        name: 'Efí Bank',
        configured: efiMissing.length === 0,
        sandbox: process.env.EFI_SANDBOX !== 'false',
        missingVars: efiMissing,
        notes: 'API PIX Bacen com certificado mTLS. Requer homologação de CNPJ/CPF e chaves de produção.',
      },
      {
        id: 'mercadopago',
        name: 'Mercado Pago',
        configured: mpMissing.length === 0,
        sandbox: (process.env.MERCADOPAGO_ACCESS_TOKEN || '').startsWith('TEST-'),
        missingVars: mpMissing,
        notes: 'Checkout PIX com assinatura HMAC x-signature para validação de notificações.',
      },
    ],
  };
}

export function getWebhookSecret(provider: PixProviderId): string | null {
  if (provider === 'asaas') return process.env.ASAAS_WEBHOOK_TOKEN || null;
  if (provider === 'efi') return process.env.EFI_WEBHOOK_SECRET || null;
  if (provider === 'mercadopago') return process.env.MERCADOPAGO_WEBHOOK_SECRET || null;
  return null;
}

export function verifyWebhookSignature(rawBody: string, providedHex: string | undefined, secret: string | null): boolean {
  if (!secret || !providedHex) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return timingSafeEqualHex(providedHex.trim().toLowerCase(), expected.toLowerCase());
}

export function parseNormalizedWebhook(body: unknown): PixWebhookEvent | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const eventId = typeof record.eventId === 'string' ? record.eventId.trim() : '';
  const orderId = typeof record.orderId === 'string' ? record.orderId.trim() : '';
  const externalId = typeof record.externalId === 'string' ? record.externalId.trim() : '';
  const amountCents = typeof record.amountCents === 'number' ? record.amountCents : NaN;
  const status = typeof record.status === 'string' ? record.status : '';
  const occurredAt = typeof record.occurredAt === 'string' ? record.occurredAt : new Date().toISOString();

  if (
    !eventId ||
    !orderId ||
    !externalId ||
    !Number.isInteger(amountCents) ||
    amountCents <= 0 ||
    !['pending', 'confirmed', 'expired', 'refunded', 'cancelled'].includes(status)
  ) {
    return null;
  }

  return {
    eventId,
    orderId,
    externalId,
    amountCents,
    status: status as PixWebhookEvent['status'],
    occurredAt,
  };
}
