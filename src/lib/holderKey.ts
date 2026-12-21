const STORAGE_KEY = 'majestic_holder_key_v1';

export function getOrCreateHolderKey(): string {
  if (typeof window === 'undefined') return 'ssr-holder-placeholder';
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && existing.length >= 12) return existing;
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    const next = `mj_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    window.localStorage.setItem(STORAGE_KEY, next);
    return next;
  } catch {
    return `mj_mem_${Date.now()}`;
  }
}

export interface SharedRaffleWithMetrics {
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
  status: 'active' | 'coming_soon' | 'paused' | 'finished' | 'archived';
  complianceApproved: boolean;
  livePaymentsEnabled: boolean;
  referralEnabled: boolean;
  referralCreditsPerValid: number;
  referralMaxPerUser: number;
  isDemoData: boolean;
  metrics: {
    sold: number;
    reserved: number;
    available: number;
    progressPercent: number;
  };
}

export interface ActiveReservationCart {
  raffleId: string;
  raffleSlug: string;
  raffleTitle: string;
  raffleImageUrl: string;
  totalNumbers: number;
  numbers: number[];
  unitPriceCents: number;
  totalCents: number;
  reservedUntil: string;
}

const CART_KEY = 'majestic_active_reservation_v1';

export function saveActiveReservation(cart: ActiveReservationCart | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!cart) {
      window.localStorage.removeItem(CART_KEY);
    } else {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveReservation(): ActiveReservationCart | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveReservationCart;
    if (!parsed?.raffleId || !Array.isArray(parsed.numbers) || parsed.numbers.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}
