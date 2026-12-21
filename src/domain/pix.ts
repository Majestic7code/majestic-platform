export type PixProviderId = 'none' | 'asaas' | 'efi' | 'mercadopago';

export type PaymentStatus = 'pending' | 'confirmed' | 'expired' | 'refunded' | 'cancelled';

export interface PixWebhookEvent {
  eventId: string;
  orderId: string;
  externalId: string;
  amountCents: number;
  status: PaymentStatus;
  occurredAt: string;
}

export interface PixOrderRecord {
  orderId: string;
  externalId: string;
  campaignId: string;
  expectedAmountCents: number;
  status: PaymentStatus;
  expiresAt: string;
  processedEventIds: string[];
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function reconcilePixWebhook(
  order: PixOrderRecord | null,
  event: PixWebhookEvent,
  signatureValid: boolean,
  nowIso: string,
): { accepted: boolean; duplicate?: boolean; nextOrder?: PixOrderRecord; reason?: string } {
  if (!signatureValid) {
    return { accepted: false, reason: 'Assinatura do webhook inválida ou ausente.' };
  }
  if (!order) {
    return { accepted: false, reason: 'Identificador de pedido inexistente.' };
  }
  if (order.externalId !== event.externalId) {
    return { accepted: false, reason: 'Identificador externo divergente.' };
  }
  if (order.processedEventIds.includes(event.eventId)) {
    return { accepted: true, duplicate: true, nextOrder: order };
  }
  if (order.expectedAmountCents !== event.amountCents) {
    return { accepted: false, reason: 'Valor do pagamento divergente do pedido registrado.' };
  }
  if (event.status === 'confirmed' && new Date(nowIso).getTime() > new Date(order.expiresAt).getTime()) {
    return { accepted: false, reason: 'Pagamento expirado. Requer conciliação manual ou estorno.' };
  }
  if (order.status === 'refunded' && event.status === 'confirmed') {
    return { accepted: false, reason: 'Pedido já estornado não pode retornar ao estado confirmado.' };
  }

  return {
    accepted: true,
    duplicate: false,
    nextOrder: {
      ...order,
      status: event.status,
      processedEventIds: [...order.processedEventIds, event.eventId],
    },
  };
}
