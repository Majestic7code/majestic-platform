export type PixProviderId = 'mercadopago';

export type MpEnvironment = 'test' | 'production';

/**
 * Normalized Mercado Pago PIX payment lifecycle statuses.
 * Unknown statuses from the API must NEVER map to 'approved'.
 */
export type MpPaymentStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'refunded'
  | 'expired';

export interface MpWebhookEvent {
  eventId: string;
  paymentId: string;
  action?: string;
  type?: string;
  requestId?: string;
  receivedAt: string;
}

export interface MpVerifiedPayment {
  mpPaymentId: string;
  externalReference: string;
  status: MpPaymentStatus;
  rawStatus: string;
  statusDetail?: string;
  amountCents: number;
  currencyId: string;
  dateApproved?: string;
  dateOfExpiration?: string;
  qrCode?: string;
  qrCodeBase64?: string;
  ticketUrl?: string;
  liveMode?: boolean;
}

export interface MpOrderRecord {
  orderId: string;
  externalReference: string;
  raffleId: string;
  expectedAmountCents: number;
  status: MpPaymentStatus;
  expiresAt: string;
  mpPaymentId?: string;
  processedEventIds: string[];
}

export type MpReconciliationOutcome =
  | {
      accepted: true;
      duplicate: true;
      action: 'noop';
      nextOrder: MpOrderRecord;
    }
  | {
      accepted: true;
      duplicate: false;
      action: 'confirm_paid' | 'update_status' | 'flag_exception';
      nextOrder: MpOrderRecord;
      exceptionCode?: 'approved_after_expiration' | 'approved_after_refund';
      reason?: string;
    }
  | {
      accepted: false;
      action: 'reject';
      reason: string;
      errorCode:
        | 'invalid_signature'
        | 'order_not_found'
        | 'external_reference_mismatch'
        | 'payment_id_mismatch'
        | 'amount_mismatch'
        | 'currency_mismatch';
    };

/**
 * Strictly maps raw Mercado Pago payment status strings to internal normalized statuses.
 * Any unrecognized value stays 'pending' and can NEVER trigger payment approval.
 */
export function mapMercadoPagoStatus(rawStatus: string | undefined | null): MpPaymentStatus {
  const normalized = String(rawStatus || '').trim().toLowerCase();
  switch (normalized) {
    case 'approved':
      return 'approved';
    case 'rejected':
      return 'rejected';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'refunded':
    case 'charged_back':
      return 'refunded';
    case 'expired':
      return 'expired';
    case 'pending':
    case 'in_process':
    case 'in_mediation':
    case 'authorized':
    default:
      return 'pending';
  }
}

export function mapMpStatusToOrderStatus(
  mpStatus: MpPaymentStatus,
): 'awaiting_payment' | 'paid' | 'expired' | 'cancelled' | 'refunded' | 'rejected' {
  switch (mpStatus) {
    case 'approved':
      return 'paid';
    case 'expired':
      return 'expired';
    case 'cancelled':
      return 'cancelled';
    case 'refunded':
      return 'refunded';
    case 'rejected':
      return 'rejected';
    case 'pending':
    default:
      return 'awaiting_payment';
  }
}

/**
 * Converts Mercado Pago BRL decimal transaction_amount to integer cents accurately.
 */
export function brlDecimalToCents(amount: unknown): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return NaN;
  }
  return Math.round(amount * 100);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Builds the official Mercado Pago webhook signature manifest:
 * `id:{data.id_lowercase};request-id:{x-request-id};ts:{ts};`
 * Omits any absent key:value; pair per official documentation.
 */
export function buildMercadoPagoManifest(params: {
  dataId?: string | null;
  requestId?: string | null;
  ts?: string | null;
}): string {
  let manifest = '';
  const dataId = params.dataId ? String(params.dataId).trim().toLowerCase() : '';
  const requestId = params.requestId ? String(params.requestId).trim() : '';
  const ts = params.ts ? String(params.ts).trim() : '';
  if (dataId) manifest += `id:${dataId};`;
  if (requestId) manifest += `request-id:${requestId};`;
  if (ts) manifest += `ts:${ts};`;
  return manifest;
}

/**
 * Parses Mercado Pago `x-signature` header format: `ts=1742505638683,v1=abcdef...`.
 */
export function parseMercadoPagoXSignature(
  headerValue: string | undefined | null,
): { ts: string; v1: string } | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  let ts = '';
  let v1 = '';
  for (const part of headerValue.split(',')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim().toLowerCase();
    const val = part.slice(eqIndex + 1).trim();
    if (key === 'ts') ts = val;
    if (key === 'v1') v1 = val.toLowerCase();
  }
  if (!ts || !v1 || !/^[a-f0-9]{64}$/.test(v1)) return null;
  return { ts, v1 };
}

/**
 * Pure reconciliation decision engine applied AFTER fetching the authoritative payment
 * directly from Mercado Pago `GET /v1/payments/{id}`.
 */
export function reconcileMercadoPagoPayment(params: {
  order: MpOrderRecord | null;
  payment: MpVerifiedPayment;
  eventId: string;
  signatureValid: boolean;
  nowIso: string;
  /** True when the transaction confirmed that numbers are still held/sold for this order (no collision). */
  numbersStillAvailableForOrder?: boolean;
}): MpReconciliationOutcome {
  const { order, payment, eventId, signatureValid, nowIso, numbersStillAvailableForOrder = true } = params;

  if (!signatureValid) {
    return {
      accepted: false,
      action: 'reject',
      errorCode: 'invalid_signature',
      reason: 'Assinatura x-signature do webhook Mercado Pago inválida ou ausente.',
    };
  }
  if (!order) {
    return {
      accepted: false,
      action: 'reject',
      errorCode: 'order_not_found',
      reason: 'Pedido correspondente não encontrado.',
    };
  }
  if (order.externalReference !== payment.externalReference) {
    return {
      accepted: false,
      action: 'reject',
      errorCode: 'external_reference_mismatch',
      reason: 'external_reference retornado pelo Mercado Pago diverge do pedido registrado.',
    };
  }
  if (order.mpPaymentId && order.mpPaymentId !== payment.mpPaymentId) {
    return {
      accepted: false,
      action: 'reject',
      errorCode: 'payment_id_mismatch',
      reason: 'ID de pagamento Mercado Pago diverge do pagamento vinculado ao pedido.',
    };
  }
  if (String(payment.currencyId || '').toUpperCase() !== 'BRL') {
    return {
      accepted: false,
      action: 'reject',
      errorCode: 'currency_mismatch',
      reason: `Moeda inválida recebida do Mercado Pago: ${payment.currencyId || 'ausente'}. Esperado BRL.`,
    };
  }
  if (!Number.isInteger(payment.amountCents) || order.expectedAmountCents !== payment.amountCents) {
    return {
      accepted: false,
      action: 'reject',
      errorCode: 'amount_mismatch',
      reason: 'Valor pago no Mercado Pago diverge do valor esperado do pedido.',
    };
  }

  // Idempotency: repeated webhook/reconciliation event with same eventId is a safe no-op.
  if (order.processedEventIds.includes(eventId)) {
    return {
      accepted: true,
      duplicate: true,
      action: 'noop',
      nextOrder: order,
    };
  }

  const nextProcessed = [...order.processedEventIds, eventId];

  // Refunded order must never revert to approved.
  if (order.status === 'refunded' && payment.status === 'approved') {
    return {
      accepted: true,
      duplicate: false,
      action: 'flag_exception',
      exceptionCode: 'approved_after_refund',
      reason: 'Pagamento aprovado recebido para pedido já estornado. Revisão manual necessária.',
      nextOrder: {
        ...order,
        processedEventIds: nextProcessed,
      },
    };
  }

  // Already approved — never duplicate side effects.
  if (order.status === 'approved' && payment.status === 'approved') {
    return {
      accepted: true,
      duplicate: true,
      action: 'noop',
      nextOrder: {
        ...order,
        processedEventIds: nextProcessed,
      },
    };
  }

  // Check if payment was approved after order reservation expiration.
  const expiresMs = new Date(order.expiresAt).getTime();
  const nowMs = new Date(nowIso).getTime();
  const approvedAfterExpiry =
    payment.status === 'approved' && !Number.isNaN(expiresMs) && nowMs > expiresMs;

  if (approvedAfterExpiry && !numbersStillAvailableForOrder) {
    return {
      accepted: true,
      duplicate: false,
      action: 'flag_exception',
      exceptionCode: 'approved_after_expiration',
      reason:
        'Pagamento aprovado após expiração da reserva e um ou mais números já foram adquiridos por outro comprador. Não houve dupla venda; pedido marcado para revisão e estorno.',
      nextOrder: {
        ...order,
        mpPaymentId: payment.mpPaymentId,
        processedEventIds: nextProcessed,
      },
    };
  }

  // Even when approved within expiry (or numbers still free), double-check expiration flag if already marked expired.
  if (payment.status === 'approved' && order.status === 'expired' && !numbersStillAvailableForOrder) {
    return {
      accepted: true,
      duplicate: false,
      action: 'flag_exception',
      exceptionCode: 'approved_after_expiration',
      reason:
        'Pedido já constava como expirado e os números não estão mais disponíveis. Exige estorno ou revisão administrativa.',
      nextOrder: {
        ...order,
        mpPaymentId: payment.mpPaymentId,
        processedEventIds: nextProcessed,
      },
    };
  }

  return {
    accepted: true,
    duplicate: false,
    action: payment.status === 'approved' ? 'confirm_paid' : 'update_status',
    nextOrder: {
      ...order,
      status: payment.status,
      mpPaymentId: payment.mpPaymentId,
      processedEventIds: nextProcessed,
    },
  };
}

/**
 * Evaluates effective expiration for a still-pending payment.
 */
export function resolveEffectiveMpStatus(
  status: MpPaymentStatus,
  expiresAtIso: string | undefined,
  nowMs: number,
): MpPaymentStatus {
  if (status !== 'pending') return status;
  if (!expiresAtIso) return 'pending';
  const expMs = new Date(expiresAtIso).getTime();
  if (!Number.isNaN(expMs) && nowMs > expMs) return 'expired';
  return 'pending';
}

/**
 * Determines whether a referral reward may be granted for an order.
 * Strictly requires confirmed real payment and non-duplicate idempotency key.
 */
export function canGrantReferralCreditForOrder(params: {
  paymentStatus: MpPaymentStatus;
  orderStatus: string;
  referralCode?: string;
  referralRewardGranted?: boolean;
  isLiveEnvironment?: boolean;
}): boolean {
  if (!params.referralCode || !params.referralCode.trim()) return false;
  if (params.referralRewardGranted) return false;
  if (params.paymentStatus !== 'approved') return false;
  if (params.orderStatus !== 'paid') return false;
  return true;
}

/**
 * Identifies receiver company metadata strictly as read-only non-secret reference.
 */
export const MP_RECEIVER_REFERENCE = {
  legalName: 'METALBRAS METALURGICA LTDA',
  cnpj: '52.858.764/0001-16',
  institution: 'Mercado Pago',
  agency: '0001',
} as const;
