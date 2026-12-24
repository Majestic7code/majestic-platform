import { useEffect, useMemo, useState, useCallback } from 'react';
import { Search, Shuffle, Trash2, ArrowRight, Clock, AlertTriangle } from 'lucide-react';
import {
  calculateOrderTotalCents,
  formatBrlFromCents,
  formatTicketNumber,
  pickRandomAvailableNumbers,
  type NumberReservation,
} from '../domain/raffles';
import {
  getOrCreateHolderKey,
  type ActiveReservationCart,
  type SharedRaffleWithMetrics,
} from '../lib/holderKey';
import { useAuth } from '../context/AuthContext';

interface ServerNumberCell {
  number: number;
  state: 'available' | 'reserved' | 'sold';
  ownedByMe: boolean;
  reservedUntil?: string;
}

interface NumbersPayload {
  raffleId: string;
  totalNumbers: number;
  pricePerNumberCents: number;
  reservationMinutes: number;
  metrics: { sold: number; reserved: number; available: number; progressPercent: number };
  numbers: ServerNumberCell[];
}

export function NumberSelectorGrid({
  raffle,
  initialDesiredQuantity,
  onReserved,
  onNotify,
}: {
  raffle: SharedRaffleWithMetrics;
  initialDesiredQuantity?: number;
  onReserved: (cart: ActiveReservationCart) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const targetQty =
    typeof initialDesiredQuantity === 'number' && Number.isFinite(initialDesiredQuantity) && initialDesiredQuantity > 0
      ? Math.max(1, Math.min(50, Math.floor(initialDesiredQuantity)))
      : 0;
  const { firebaseUser } = useAuth();
  const holderKey = useMemo(() => getOrCreateHolderKey(), []);
  const [cells, setCells] = useState<ServerNumberCell[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'available' | 'reserved' | 'sold'>('all');
  const [customQty, setCustomQty] = useState(targetQty > 0 ? targetQty : 3);
  const [reserving, setReserving] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);

  useEffect(() => {
    if (targetQty > 0) {
      setCustomQty(targetQty);
    }
  }, [targetQty]);

  const loadNumbers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/raffles/${encodeURIComponent(raffle.id)}/numbers`, {
        headers: { 'x-holder-key': holderKey },
      });
      if (!res.ok) throw new Error('Falha ao carregar disponibilidade dos números.');
      const data = (await res.json()) as NumbersPayload;
      setCells(data.numbers);
      const mine = data.numbers.filter((c) => c.ownedByMe).map((c) => c.number);
      if (mine.length > 0) {
        setSelected((prev) => Array.from(new Set([...prev, ...mine])).sort((a, b) => a - b));
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar grade.');
    } finally {
      setLoading(false);
    }
  }, [raffle.id, holderKey, onNotify]);

  useEffect(() => {
    setSelected([]);
    setConflictError(null);
    loadNumbers();
  }, [loadNumbers]);

  const toggleNumber = (cell: ServerNumberCell) => {
    setConflictError(null);
    if (cell.state === 'sold') return;
    if (cell.state === 'reserved' && !cell.ownedByMe) return;
    setSelected((prev) => {
      if (prev.includes(cell.number)) {
        return prev.filter((n) => n !== cell.number);
      }
      if (prev.length >= 50) {
        onNotify('error', 'Limite máximo de 50 números por reserva.');
        return prev;
      }
      return [...prev, cell.number].sort((a, b) => a - b);
    });
  };

  const handleRandomPick = (quantity: number) => {
    setConflictError(null);
    const stateMap = new Map<number, NumberReservation>();
    for (const c of cells) {
      if (c.state === 'sold') {
        stateMap.set(c.number, { number: c.number, state: 'sold' });
      } else if (c.state === 'reserved' && !c.ownedByMe) {
        stateMap.set(c.number, {
          number: c.number,
          state: 'reserved',
          reservedBy: 'other',
          reservedUntil: c.reservedUntil || new Date(Date.now() + 600_000).toISOString(),
        });
      }
    }
    const remainingLimit = Math.max(0, 50 - selected.length);
    if (remainingLimit === 0) {
      onNotify('error', 'Você já atingiu o limite de 50 números nesta reserva.');
      return;
    }
    const picked = pickRandomAvailableNumbers(
      raffle.totalNumbers,
      stateMap,
      selected,
      Math.min(quantity, remainingLimit),
      Date.now(),
    );
    if (picked.length === 0) {
      onNotify('error', 'Não há números disponíveis suficientes para sortear.');
      return;
    }
    setSelected((prev) => [...prev, ...picked].sort((a, b) => a - b));
  };

  const handleReserve = async () => {
    if (selected.length === 0) {
      onNotify('error', 'Escolha pelo menos um número para continuar.');
      return;
    }
    setReserving(true);
    setConflictError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (firebaseUser) {
        try {
          headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
        } catch {
          // Keep holderKey fallback
        }
      }
      const res = await fetch(`/api/raffles/${encodeURIComponent(raffle.id)}/reserve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ numbers: selected, holderKey }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        conflictNumbers?: number[];
        numbers?: number[];
        reservedUntil?: string;
        unitPriceCents?: number;
        totalCents?: number;
      };
      if (!res.ok || !body.ok || !body.numbers || !body.reservedUntil) {
        const message = body.error || 'Não foi possível reservar os números selecionados.';
        setConflictError(message);
        await loadNumbers();
        return;
      }
      onReserved({
        raffleId: raffle.id,
        raffleSlug: raffle.slug,
        raffleTitle: raffle.title,
        raffleImageUrl: raffle.imageUrl,
        totalNumbers: raffle.totalNumbers,
        numbers: body.numbers,
        unitPriceCents: body.unitPriceCents ?? raffle.pricePerNumberCents,
        totalCents: body.totalCents ?? calculateOrderTotalCents(raffle.pricePerNumberCents, body.numbers),
        reservedUntil: body.reservedUntil,
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro de conexão ao reservar números.');
    } finally {
      setReserving(false);
    }
  };

  const filteredCells = useMemo(() => {
    const q = searchQuery.trim().replace(/\D/g, '');
    return cells.filter((cell) => {
      if (filterMode === 'available' && cell.state !== 'available') return false;
      if (filterMode === 'reserved' && cell.state !== 'reserved') return false;
      if (filterMode === 'sold' && cell.state !== 'sold') return false;
      if (q) {
        const formatted = formatTicketNumber(cell.number, raffle.totalNumbers);
        return formatted.includes(q) || String(cell.number).includes(q);
      }
      return true;
    });
  }, [cells, filterMode, searchQuery, raffle.totalNumbers]);

  const counts = useMemo(() => {
    let available = 0;
    let reserved = 0;
    let sold = 0;
    for (const c of cells) {
      if (c.state === 'sold') sold += 1;
      else if (c.state === 'reserved') reserved += 1;
      else available += 1;
    }
    return { available, reserved, sold };
  }, [cells]);

  const subtotalCents = calculateOrderTotalCents(raffle.pricePerNumberCents, selected);
  const canPurchase = raffle.status === 'active';

  return (
    <section id="grade-numeros" className="bg-[#0A101D] border border-white/10">
      <div className="p-5 md:p-7 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <h2 className="font-display text-3xl text-[#F8FAFC]">Escolha seus números</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Reserva temporária garantida por {raffle.reservationMinutes} minutos após clicar em avançar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#CBD5E1]">
          <span className="inline-flex items-center gap-2">
            <span className="w-3.5 h-3.5 bg-[#0F172A] border border-white/20 inline-block" aria-hidden="true" />
            <span>Disponível ({counts.available})</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3.5 h-3.5 bg-[#D4AF37] border border-[#E8C96A] inline-block" aria-hidden="true" />
            <span>Selecionado ({selected.length})</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3.5 h-3.5 bg-amber-500/25 border border-amber-400/60 inline-block" aria-hidden="true" />
            <span>Reservado ({counts.reserved})</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3.5 h-3.5 bg-white/5 border border-white/10 opacity-45 inline-block" aria-hidden="true" />
            <span>Vendido ({counts.sold})</span>
          </span>
        </div>
      </div>

      {!canPurchase && (
        <div className="px-5 md:px-7 py-4 bg-amber-500/10 border-b border-amber-400/25 flex items-center gap-3 text-xs text-amber-200">
          <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Esta rifa ainda está em preparação e não está aberta para reservas no momento.</span>
        </div>
      )}

      {canPurchase && targetQty > 0 && (
        <div className="px-5 md:px-7 py-3.5 bg-[#D4AF37]/10 border-b border-[#D4AF37]/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <p className="text-[#F8FAFC] tabular-nums">
            Quantidade escolhida:{' '}
            <strong className="text-[#E8C96A]">
              {targetQty} {targetQty === 1 ? 'cota' : 'cotas'}
            </strong>
            <span className="text-[#CBD5E1]">
              {' '}
              ({selected.length}/{targetQty} selecionados — nada é reservado até você avançar).
            </span>
          </p>
          {selected.length < targetQty && (
            <button
              type="button"
              disabled={loading}
              onClick={() => handleRandomPick(targetQty - selected.length)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#05070B] font-semibold hover:bg-[#E8C96A] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                Sortear {targetQty - selected.length}{' '}
                {targetQty - selected.length === 1 ? 'aleatório' : 'aleatórios'}
              </span>
            </button>
          )}
        </div>
      )}

      {conflictError && (
        <div
          role="alert"
          className="px-5 md:px-7 py-4 bg-rose-500/10 border-b border-rose-400/35 flex items-center gap-3 text-xs text-rose-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{conflictError}</span>
        </div>
      )}

      <div className="p-5 md:p-7 border-b border-white/10 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              inputMode="numeric"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar número..."
              aria-label="Buscar número"
              className="pl-9 pr-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] w-48 focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div className="flex border border-white/10 divide-x divide-white/10 text-xs">
            {(
              [
                ['all', 'Todos'],
                ['available', 'Livres'],
                ['reserved', 'Reservados'],
                ['sold', 'Vendidos'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`px-3 py-2 cursor-pointer transition-colors whitespace-nowrap ${
                  filterMode === key
                    ? 'bg-[#D4AF37]/15 text-[#E8C96A]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#94A3B8] mr-1 inline-flex items-center gap-1.5">
            <Shuffle className="w-3.5 h-3.5 text-[#D4AF37]" aria-hidden="true" />
            Aleatórios:
          </span>
          {[1, 5, 10].map((qty) => (
            <button
              key={qty}
              type="button"
              disabled={!canPurchase || loading}
              onClick={() => handleRandomPick(qty)}
              className="px-3 py-1.5 border border-[#D4AF37]/35 text-xs font-semibold text-[#E8C96A] hover:bg-[#D4AF37]/15 transition-colors cursor-pointer disabled:opacity-40"
            >
              +{qty}
            </button>
          ))}
          <div className="inline-flex items-center border border-white/15 bg-[#05070B]">
            <input
              type="number"
              min={1}
              max={50}
              value={customQty}
              aria-label="Quantidade aleatória personalizada"
              onChange={(e) => setCustomQty(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className="w-14 px-2 py-1.5 bg-transparent text-xs text-center text-[#F8FAFC] tabular-nums focus:outline-none"
            />
            <button
              type="button"
              disabled={!canPurchase || loading}
              onClick={() => handleRandomPick(customQty)}
              className="px-2.5 py-1.5 border-l border-white/15 text-xs text-[#CBD5E1] hover:text-[#E8C96A] cursor-pointer disabled:opacity-40"
            >
              Sortear
            </button>
          </div>

          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => setSelected([])}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#94A3B8] hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Limpar
            </button>
          )}
        </div>
      </div>

      <div className="p-5 md:p-7">
        {loading ? (
          <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
            {Array.from({ length: 40 }).map((_, idx) => (
              <div key={idx} className="h-11 bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : filteredCells.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#94A3B8]">
            Nenhum número encontrado com o filtro atual.
          </p>
        ) : (
          <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2 max-h-[420px] overflow-y-auto pr-1">
            {filteredCells.map((cell) => {
              const isSelected = selected.includes(cell.number);
              const isSold = cell.state === 'sold';
              const isReservedOther = cell.state === 'reserved' && !cell.ownedByMe;
              const disabled = !canPurchase || isSold || isReservedOther;
              const label = formatTicketNumber(cell.number, raffle.totalNumbers);

              let cellStyle =
                'bg-[#0F172A] border-white/15 text-[#E2E8F0] hover:border-[#D4AF37] hover:text-[#E8C96A]';
              if (isSelected) {
                cellStyle = 'bg-[#D4AF37] border-[#E8C96A] text-[#05070B] font-bold';
              } else if (isSold) {
                cellStyle = 'bg-white/[0.03] border-white/5 text-[#475569] line-through cursor-not-allowed';
              } else if (isReservedOther) {
                cellStyle = 'bg-amber-500/15 border-amber-400/50 text-amber-200 cursor-not-allowed';
              } else if (cell.ownedByMe) {
                cellStyle = 'bg-[#D4AF37]/25 border-[#D4AF37] text-[#E8C96A] font-semibold';
              }

              return (
                <button
                  key={cell.number}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleNumber(cell)}
                  aria-pressed={isSelected}
                  aria-label={`Número ${label} — ${
                    isSold
                      ? 'Vendido'
                      : isReservedOther
                        ? 'Reservado temporariamente'
                        : isSelected
                          ? 'Selecionado'
                          : 'Disponível'
                  }`}
                  className={`h-11 border font-mono text-xs sm:text-sm tabular-nums transition-colors ${
                    disabled ? '' : 'cursor-pointer'
                  } ${cellStyle}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Purchase Summary Bar */}
      <div className="sticky bottom-0 z-20 bg-[#05070B]/95 backdrop-blur-md border-t border-[#D4AF37]/30 px-5 md:px-7 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-sm text-[#CBD5E1]">
              <strong className="text-[#F8FAFC] tabular-nums">{selected.length}</strong>{' '}
              {selected.length === 1 ? 'número selecionado' : 'números selecionados'}
            </p>
            <p className="font-display text-2xl text-[#E8C96A] tabular-nums">
              {formatBrlFromCents(subtotalCents)}
            </p>
          </div>
          {selected.length > 0 && (
            <p className="text-[11px] font-mono text-[#94A3B8] truncate mt-0.5 max-w-xl">
              {selected.map((n) => formatTicketNumber(n, raffle.totalNumbers)).join(', ')}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={!canPurchase || selected.length === 0 || reserving}
          onClick={handleReserve}
          className="inline-flex items-center justify-center gap-2 px-7 py-3 bg-[#D4AF37] text-[#05070B] text-xs sm:text-sm font-semibold tracking-[0.04em] hover:bg-[#E8C96A] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <span>{reserving ? 'Reservando...' : 'RESERVAR E IR PARA CHECKOUT'}</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
