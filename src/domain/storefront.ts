import type { RaffleStatus } from './raffles';

/** Backend reservation limit enforced by ReserveSchema and attemptReserveNumbers. */
export const MAX_RESERVATION_QUOTAS = 50;

/** Canonical quick-select presets aligned with the real backend limit (max 50). */
export const QUICK_QUANTITY_PRESETS: readonly number[] = [1, 5, 10, 20, 50];

export interface CampaignLike {
  id: string;
  featured: boolean;
  status: RaffleStatus;
  metrics: {
    available: number;
    sold: number;
    reserved: number;
    progressPercent: number;
  };
}

/**
 * Returns valid quick-select quantity buttons bounded by real availability
 * and the maximum number of quotas permitted per reservation.
 */
export function getAvailableQuickQuantities(
  available: number,
  maxPerOrder: number = MAX_RESERVATION_QUOTAS,
): number[] {
  const safeAvailable = Number.isFinite(available) ? Math.max(0, Math.floor(available)) : 0;
  const safeMax = Number.isFinite(maxPerOrder)
    ? Math.max(0, Math.min(MAX_RESERVATION_QUOTAS, Math.floor(maxPerOrder)))
    : MAX_RESERVATION_QUOTAS;
  const cap = Math.min(safeAvailable, safeMax);

  if (cap <= 0) return [];

  const filtered = QUICK_QUANTITY_PRESETS.filter((qty) => qty <= cap);
  if (filtered.length === 0) return [cap];
  return filtered;
}

/**
 * Clamps a user-entered quantity into the valid purchase interval [1, min(available, maxPerOrder)].
 * Returns 0 when no quotas are available.
 */
export function clampDesiredQuantity(
  raw: number,
  available: number,
  maxPerOrder: number = MAX_RESERVATION_QUOTAS,
): number {
  const safeAvailable = Number.isFinite(available) ? Math.max(0, Math.floor(available)) : 0;
  const safeMax = Number.isFinite(maxPerOrder)
    ? Math.max(0, Math.min(MAX_RESERVATION_QUOTAS, Math.floor(maxPerOrder)))
    : MAX_RESERVATION_QUOTAS;
  const cap = Math.min(safeAvailable, safeMax);

  if (cap <= 0) return 0;
  if (!Number.isFinite(raw)) return Math.min(1, cap);
  const rounded = Math.floor(raw);
  if (rounded < 1) return 1;
  if (rounded > cap) return cap;
  return rounded;
}

/**
 * Returns the default quick-select quantity for a campaign without exceeding availability.
 */
export function getDefaultQuickQuantity(
  available: number,
  maxPerOrder: number = MAX_RESERVATION_QUOTAS,
): number {
  const options = getAvailableQuickQuantities(available, maxPerOrder);
  if (options.length === 0) return 0;
  if (options.includes(5)) return 5;
  return options[0];
}

/**
 * Chooses the primary hero campaign:
 * 1. Explicit user selection (if present in the catalog)
 * 2. First featured active campaign
 * 3. First active campaign
 * 4. First campaign in the list (so closed/coming_soon states remain inspectable)
 */
export function selectPrimaryCampaign<T extends CampaignLike>(
  raffles: readonly T[],
  selectedId?: string | null,
): T | null {
  if (raffles.length === 0) return null;
  if (selectedId) {
    const match = raffles.find((r) => r.id === selectedId);
    if (match) return match;
  }
  return (
    raffles.find((r) => r.featured && r.status === 'active') ||
    raffles.find((r) => r.status === 'active') ||
    raffles[0]
  );
}

/**
 * Returns all campaigns other than the active primary hero campaign.
 */
export function getSecondaryCampaigns<T extends CampaignLike>(
  raffles: readonly T[],
  primaryId?: string | null,
): T[] {
  if (!primaryId) return [...raffles];
  return raffles.filter((r) => r.id !== primaryId);
}

/**
 * Human-readable purchase availability state in pt-BR.
 */
export function getCampaignAvailabilityLabel(status: RaffleStatus, available: number): string {
  if (status === 'coming_soon') return 'Em breve';
  if (status === 'paused') return 'Pausada';
  if (status === 'finished') return 'Encerrada';
  if (status === 'archived') return 'Arquivada';
  if (status === 'draft') return 'Rascunho';
  if (available <= 0) return 'Esgotada';
  return 'Disponível';
}
