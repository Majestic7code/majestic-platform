export type RaffleStatus = 'draft' | 'active' | 'coming_soon' | 'paused' | 'finished' | 'archived';

export const RAFFLE_STATUS_LABELS: Record<RaffleStatus, string> = {
  draft: 'Rascunho',
  active: 'Publicada',
  coming_soon: 'Em breve',
  paused: 'Pausada',
  finished: 'Finalizada',
  archived: 'Arquivada',
};

export type RaffleNumberState = 'available' | 'reserved' | 'sold';

export interface RaffleEntity {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  prizeValueLabel: string;
  imageUrl: string;
  gallery: string[];
  pricePerNumberCents: number;
  totalNumbers: number;
  drawDateLabel: string;
  drawMethod: string;
  regulationText: string;
  reservationMinutes: number;
  featured: boolean;
  isPublic?: boolean;
  status: RaffleStatus;
  complianceApproved: boolean;
  livePaymentsEnabled: boolean;
  referralEnabled: boolean;
  referralCreditsPerValid: number;
  referralMaxPerUser: number;
  isDemoData: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface NumberReservation {
  number: number;
  state: RaffleNumberState;
  reservedBy?: string;
  reservedUntil?: string;
  orderId?: string;
}

export interface RaffleOrderItem {
  number: number;
  unitPriceCents: number;
}

export interface OrderEventRecord {
  type:
    | 'order_created'
    | 'mp_charge_created'
    | 'mp_webhook_received'
    | 'payment_approved'
    | 'payment_rejected'
    | 'payment_cancelled'
    | 'payment_refunded'
    | 'payment_exception'
    | 'reconciliation_checked'
    | 'referral_reward_granted'
    | 'expired'
    | 'cancelled'
    | 'note';
  summary: string;
  actor: string;
  createdAt: string;
}

export type RaffleOrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'expired'
  | 'cancelled'
  | 'refunded'
  | 'rejected'
  | 'needs_refund_or_review';

export interface RaffleOrder {
  id: string;
  raffleId: string;
  raffleTitle: string;
  buyerUid?: string;
  buyerName: string;
  buyerCpf: string;
  buyerCpfMasked?: string;
  buyerPhone: string;
  buyerEmail: string;
  numbers: number[];
  unitPriceCents: number;
  totalCents: number;
  status: RaffleOrderStatus;
  paymentProvider?: 'mercadopago';
  paymentStatus?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded' | 'expired';
  mpPaymentId?: string;
  mpExternalReference?: string;
  mpEnvironment?: 'test' | 'production';
  mpQrCode?: string;
  mpQrCodeBase64?: string;
  mpTicketUrl?: string;
  mpExpiresAt?: string;
  mpStatusDetail?: string;
  idempotencyKey?: string;
  paymentExceptionReason?: string;
  processedEventIds?: string[];
  referralRewardGranted?: boolean;
  isSandbox: boolean;
  pixCode: string;
  externalTxId: string;
  expiresAt: string;
  createdAt: string;
  updatedAt?: string;
  paidAt?: string;
  referralCode?: string;
  events?: OrderEventRecord[];
}

export function maskCpf(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length !== 11) return '***.***.***-**';
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

export function buildRaffleSlug(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateImageFileMeta(file: { type: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
    return { ok: false, error: 'Formato inválido. Envie apenas imagens JPG, PNG ou WebP.' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Arquivo de imagem vazio.' };
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return { ok: false, error: 'Imagem muito grande. Tamanho máximo permitido: 5 MB.' };
  }
  return { ok: true };
}

export function canDeleteRaffle(stats: {
  orderCount: number;
  soldCount: number;
  activeReservedCount: number;
}): { allowed: true } | { allowed: false; reason: string } {
  if (stats.orderCount > 0) {
    return {
      allowed: false,
      reason: `Não é possível excluir: esta rifa possui ${stats.orderCount} pedido(s) registrado(s). Use Arquivar para preservar o histórico.`,
    };
  }
  if (stats.soldCount > 0 || stats.activeReservedCount > 0) {
    return {
      allowed: false,
      reason: `Não é possível excluir: existem ${stats.soldCount} cota(s) vendida(s) e ${stats.activeReservedCount} reserva(s) ativa(s). Use Arquivar.`,
    };
  }
  return { allowed: true };
}

export function formatBrlFromCents(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
}

export function formatTicketNumber(num: number, totalNumbers: number): string {
  const digits = Math.max(2, String(Math.max(0, totalNumbers - 1)).length);
  return String(num).padStart(digits, '0');
}

export function isValidCpf(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

export function formatCpf(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function calculateOrderTotalCents(unitPriceCents: number, numbers: readonly number[]): number {
  if (!Number.isInteger(unitPriceCents) || unitPriceCents <= 0) {
    throw new Error('Preço unitário inválido.');
  }
  const unique = new Set(numbers);
  return unitPriceCents * unique.size;
}

export function resolveEffectiveNumberState(
  entry: NumberReservation | undefined,
  nowMs: number,
): RaffleNumberState {
  if (!entry) return 'available';
  if (entry.state === 'sold') return 'sold';
  if (entry.state === 'reserved') {
    if (!entry.reservedUntil) return 'available';
    const expiresMs = new Date(entry.reservedUntil).getTime();
    if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
      return 'available';
    }
    return 'reserved';
  }
  return 'available';
}

export function pickRandomAvailableNumbers(
  totalNumbers: number,
  stateMap: ReadonlyMap<number, NumberReservation>,
  excludeNumbers: readonly number[],
  quantity: number,
  nowMs: number,
  rng: () => number = Math.random,
): number[] {
  const excluded = new Set(excludeNumbers);
  const pool: number[] = [];
  for (let i = 0; i < totalNumbers; i += 1) {
    if (excluded.has(i)) continue;
    const eff = resolveEffectiveNumberState(stateMap.get(i), nowMs);
    if (eff === 'available') pool.push(i);
  }
  const targetCount = Math.min(Math.max(0, Math.floor(quantity)), pool.length);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, targetCount).sort((a, b) => a - b);
}

export function attemptReserveNumbers(params: {
  totalNumbers: number;
  stateMap: Map<number, NumberReservation>;
  requestedNumbers: readonly number[];
  holderKey: string;
  reservationMinutes: number;
  nowMs: number;
}): { ok: true; reservedUntil: string; numbers: number[] } | { ok: false; conflictNumbers: number[]; reason: string } {
  const { totalNumbers, stateMap, requestedNumbers, holderKey, reservationMinutes, nowMs } = params;
  const unique = Array.from(new Set(requestedNumbers)).sort((a, b) => a - b);

  if (unique.length === 0) {
    return { ok: false, conflictNumbers: [], reason: 'Selecione pelo menos um número.' };
  }
  if (unique.length > 50) {
    return { ok: false, conflictNumbers: [], reason: 'Limite máximo de 50 números por reserva.' };
  }

  const conflicts: number[] = [];
  for (const n of unique) {
    if (!Number.isInteger(n) || n < 0 || n >= totalNumbers) {
      return { ok: false, conflictNumbers: [n], reason: `Número inválido: ${n}.` };
    }
    const existing = stateMap.get(n);
    const eff = resolveEffectiveNumberState(existing, nowMs);
    if (eff === 'sold') {
      conflicts.push(n);
    } else if (eff === 'reserved' && existing?.reservedBy !== holderKey) {
      conflicts.push(n);
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      conflictNumbers: conflicts,
      reason: `Os números ${conflicts.map((n) => formatTicketNumber(n, totalNumbers)).join(', ')} não estão mais disponíveis.`,
    };
  }

  const reservedUntil = new Date(nowMs + reservationMinutes * 60_000).toISOString();
  for (const n of unique) {
    stateMap.set(n, {
      number: n,
      state: 'reserved',
      reservedBy: holderKey,
      reservedUntil,
    });
  }

  return { ok: true, reservedUntil, numbers: unique };
}

export function computeRaffleMetrics(
  totalNumbers: number,
  stateMap: ReadonlyMap<number, NumberReservation>,
  nowMs: number,
): { sold: number; reserved: number; available: number; progressPercent: number } {
  let sold = 0;
  let reserved = 0;
  for (const entry of stateMap.values()) {
    const eff = resolveEffectiveNumberState(entry, nowMs);
    if (eff === 'sold') sold += 1;
    else if (eff === 'reserved') reserved += 1;
  }
  const available = Math.max(0, totalNumbers - sold - reserved);
  const progressPercent = totalNumbers > 0 ? Math.min(100, Math.round((sold / totalNumbers) * 100)) : 0;
  return { sold, reserved, available, progressPercent };
}
