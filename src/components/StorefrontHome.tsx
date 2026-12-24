import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  Ticket,
  Trophy,
} from 'lucide-react';
import { formatBrlFromCents } from '../domain/raffles';
import {
  MAX_RESERVATION_QUOTAS,
  clampDesiredQuantity,
  getAvailableQuickQuantities,
  getCampaignAvailabilityLabel,
  getDefaultQuickQuantity,
  getSecondaryCampaigns,
  selectPrimaryCampaign,
} from '../domain/storefront';
import type { SharedRaffleWithMetrics } from '../lib/holderKey';
import { useAuth } from '../context/AuthContext';
import { SafeImage } from './ui/Primitives';

export function StorefrontHome({
  raffles,
  loading,
  catalogError,
  isStaff,
  onSelectRaffle,
  onOpenAuth,
  onOpenAccount,
  onOpenAdmin,
}: {
  raffles: SharedRaffleWithMetrics[];
  loading: boolean;
  catalogError?: string | null;
  isStaff?: boolean;
  onSelectRaffle: (raffle: SharedRaffleWithMetrics, desiredQuantity?: number) => void;
  onOpenAuth: () => void;
  onOpenAccount: () => void;
  onOpenAdmin?: () => void;
}) {
  const { branding } = useAuth();
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [activeImage, setActiveImage] = useState<string>('');
  const [selectedQty, setSelectedQty] = useState<number>(5);
  const [qtyInput, setQtyInput] = useState<string>('5');

  const primaryRaffle = useMemo(
    () => selectPrimaryCampaign(raffles, selectedHeroId),
    [raffles, selectedHeroId],
  );

  const secondaryCampaigns = useMemo(
    () => getSecondaryCampaigns(raffles, primaryRaffle?.id),
    [raffles, primaryRaffle?.id],
  );

  const secondaryCategories = useMemo(
    () => ['Todas', ...Array.from(new Set(secondaryCampaigns.map((r) => r.category)))],
    [secondaryCampaigns],
  );

  const visibleSecondary = useMemo(
    () =>
      selectedCategory === 'Todas'
        ? secondaryCampaigns
        : secondaryCampaigns.filter((r) => r.category === selectedCategory),
    [secondaryCampaigns, selectedCategory],
  );

  const primaryGallery = useMemo(() => {
    if (!primaryRaffle) return [];
    const list = primaryRaffle.gallery.filter(Boolean);
    if (list.length > 0) return list;
    return primaryRaffle.imageUrl ? [primaryRaffle.imageUrl] : [];
  }, [primaryRaffle]);

  useEffect(() => {
    if (!primaryRaffle) {
      setActiveImage('');
      return;
    }
    setActiveImage(primaryGallery[0] || primaryRaffle.imageUrl);
    const defaultQty = getDefaultQuickQuantity(primaryRaffle.metrics.available);
    setSelectedQty(defaultQty);
    setQtyInput(defaultQty > 0 ? String(defaultQty) : '0');
  }, [primaryRaffle?.id, primaryRaffle?.metrics.available, primaryGallery]);

  useEffect(() => {
    if (!secondaryCategories.includes(selectedCategory)) {
      setSelectedCategory('Todas');
    }
  }, [secondaryCategories, selectedCategory]);

  const maxOrderQty = primaryRaffle
    ? Math.min(MAX_RESERVATION_QUOTAS, Math.max(0, primaryRaffle.metrics.available))
    : 0;

  const quickPresets = useMemo(
    () => (primaryRaffle ? getAvailableQuickQuantities(primaryRaffle.metrics.available) : []),
    [primaryRaffle],
  );

  const canPurchasePrimary = Boolean(
    primaryRaffle && primaryRaffle.status === 'active' && primaryRaffle.metrics.available > 0,
  );

  const availabilityLabel = primaryRaffle
    ? getCampaignAvailabilityLabel(primaryRaffle.status, primaryRaffle.metrics.available)
    : '';

  const totalCents =
    primaryRaffle && canPurchasePrimary ? primaryRaffle.pricePerNumberCents * selectedQty : 0;

  const applyQuantity = (raw: number) => {
    if (!primaryRaffle) return;
    const clamped = clampDesiredQuantity(raw, primaryRaffle.metrics.available);
    setSelectedQty(clamped);
    setQtyInput(clamped > 0 ? String(clamped) : '0');
  };

  const handleQtyInputChange = (value: string) => {
    const digitsOnly = value.replace(/\D/g, '');
    setQtyInput(digitsOnly);
    if (!digitsOnly || !primaryRaffle) return;
    const parsed = Number(digitsOnly);
    const clamped = clampDesiredQuantity(parsed, primaryRaffle.metrics.available);
    setSelectedQty(clamped);
  };

  const handleQtyInputBlur = () => {
    if (!primaryRaffle) return;
    const parsed = Number(qtyInput);
    applyQuantity(Number.isFinite(parsed) && parsed > 0 ? parsed : 1);
  };

  const handleFocusCampaign = (raffle: SharedRaffleWithMetrics) => {
    setSelectedHeroId(raffle.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleProceedToGrid = () => {
    if (!primaryRaffle) return;
    if (canPurchasePrimary) {
      onSelectRaffle(primaryRaffle, selectedQty);
    } else {
      onSelectRaffle(primaryRaffle);
    }
  };

  const statusTextTone = (status: SharedRaffleWithMetrics['status'], available: number) => {
    if (status === 'active' && available > 0) return 'text-[#E8C96A]';
    if (status === 'coming_soon' || status === 'paused') return 'text-amber-300';
    return 'text-[#94A3B8]';
  };

  const renderSecondaryCard = (raffle: SharedRaffleWithMetrics) => {
    const cardAvailable = raffle.status === 'active' && raffle.metrics.available > 0;
    const cardLabel = getCampaignAvailabilityLabel(raffle.status, raffle.metrics.available);
    return (
      <article
        key={raffle.id}
        className="group bg-[#0A101D] border border-white/10 hover:border-[#D4AF37]/45 transition-colors flex flex-col"
      >
        <div className="aspect-[16/10] w-full overflow-hidden bg-[#05070B]">
          <SafeImage
            src={raffle.imageUrl}
            alt={raffle.title}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
            fallbackTitle={raffle.title}
          />
        </div>

        <div className="p-4 md:p-5 flex-1 flex flex-col gap-3.5">
          <div className="flex-1">
            <p className="text-[11px] uppercase tracking-[0.14em] text-[#94A3B8] mb-1">
              <span>{raffle.category}</span>
              <span aria-hidden="true"> · </span>
              <span className={statusTextTone(raffle.status, raffle.metrics.available)}>
                {cardLabel}
              </span>
            </p>
            <h3 className="font-display text-2xl text-[#F8FAFC] leading-snug line-clamp-1">
              {raffle.title}
            </h3>
          </div>

          <div className="space-y-3 border-t border-white/10 pt-3.5">
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="text-[11px] text-[#94A3B8]">Por cota</p>
                <p className="font-display text-2xl text-[#E8C96A] tabular-nums leading-none mt-0.5">
                  {formatBrlFromCents(raffle.pricePerNumberCents)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-[#94A3B8]">Disponíveis</p>
                <p className="font-mono text-xs text-[#F8FAFC] tabular-nums">
                  {raffle.metrics.available} / {raffle.totalNumbers}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="h-1.5 w-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37]"
                  style={{
                    width: `${Math.max(raffle.metrics.progressPercent, raffle.metrics.sold > 0 ? 3 : 0)}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span className="inline-flex items-center gap-1 truncate">
                  <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{raffle.drawDateLabel}</span>
                </span>
                <span className="font-mono text-[#E8C96A] tabular-nums ml-2 shrink-0">
                  {raffle.metrics.progressPercent}%
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleFocusCampaign(raffle)}
              className={`w-full min-h-[44px] text-xs font-semibold tracking-[0.06em] transition-colors cursor-pointer ${
                cardAvailable
                  ? 'bg-[#D4AF37] text-[#05070B] hover:bg-[#E8C96A]'
                  : 'border border-[#D4AF37]/45 text-[#E8C96A] hover:bg-[#D4AF37]/10'
              }`}
            >
              {cardAvailable ? 'PARTICIPAR' : 'VER DETALHES'}
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className={`space-y-10 md:space-y-14 ${canPurchasePrimary ? 'pb-24 lg:pb-14' : 'pb-14'}`}>
      {/* Loading Skeleton for Direct Purchase Campaign */}
      {loading && (
        <section className="max-w-[1440px] mx-auto px-4 md:px-10 pt-5 md:pt-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            <div className="lg:col-span-7 aspect-[16/10] bg-[#0A101D] border border-white/10 animate-pulse" />
            <div className="lg:col-span-5 h-[440px] bg-[#0A101D] border border-white/10 animate-pulse" />
          </div>
        </section>
      )}

      {/* Honest Empty Catalog State */}
      {!loading && !primaryRaffle && (
        <section className="max-w-[1440px] mx-auto px-4 md:px-10 pt-10 md:pt-16">
          <div className="bg-[#0A101D] border border-[#D4AF37]/30 p-8 md:p-14 text-center space-y-5">
            <Ticket className="w-9 h-9 text-[#D4AF37] mx-auto" aria-hidden="true" />
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#E8C96A]">
              {branding.brandName} · Loja oficial
            </p>
            <h1 className="font-display text-3xl md:text-5xl text-[#F8FAFC]">
              Nenhuma campanha aberta no momento
            </h1>
            <p className="text-sm text-[#94A3B8] max-w-xl mx-auto leading-relaxed">
              {catalogError
                ? catalogError
                : 'As campanhas são carregadas diretamente do banco de dados da loja. Assim que uma nova edição for publicada no painel administrativo, ela aparecerá aqui para compra imediata.'}
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {isStaff && onOpenAdmin ? (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="min-h-[44px] px-7 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
                >
                  Abrir painel administrativo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="min-h-[44px] px-7 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
                >
                  Entrar / Minha conta
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAccount}
                className="min-h-[44px] px-6 border border-white/20 text-xs text-[#CBD5E1] hover:border-[#D4AF37] cursor-pointer"
              >
                Meus números
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Primary Direct-Purchase Campaign Split */}
      {!loading && primaryRaffle && (
        <section
          id="campanha-principal"
          className="max-w-[1440px] mx-auto px-4 md:px-10 pt-4 md:pt-7 scroll-mt-20"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
            {/* Left Column: Main Image + Gallery */}
            <div className="lg:col-span-7 space-y-3">
              <div className="aspect-[4/3] sm:aspect-[16/10] w-full bg-[#0A101D] border border-white/10 overflow-hidden">
                <SafeImage
                  src={activeImage || primaryRaffle.imageUrl}
                  alt={primaryRaffle.title}
                  className="w-full h-full object-cover"
                  fallbackTitle={primaryRaffle.title}
                />
              </div>

              {primaryGallery.length > 1 && (
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
                  {primaryGallery.map((img, i) => (
                    <button
                      key={`${img}-${i}`}
                      type="button"
                      onClick={() => setActiveImage(img)}
                      aria-label={`Ver imagem ${i + 1} de ${primaryRaffle.title}`}
                      className={`aspect-[4/3] overflow-hidden border cursor-pointer transition-colors ${
                        activeImage === img
                          ? 'border-[#D4AF37]'
                          : 'border-white/10 opacity-70 hover:opacity-100'
                      }`}
                    >
                      <SafeImage
                        src={img}
                        alt={`${primaryRaffle.title} - foto ${i + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              <p className="text-xs text-[#94A3B8]">
                <span className="uppercase tracking-[0.14em] text-[#CBD5E1]">
                  {primaryRaffle.category}
                </span>
                {primaryRaffle.prizeValueLabel && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{primaryRaffle.prizeValueLabel}</span>
                  </>
                )}
                {primaryRaffle.isDemoData && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="text-amber-300">Item demonstrativo</span>
                  </>
                )}
              </p>
            </div>

            {/* Right Column: Contiguous Direct-Purchase Module */}
            <div className="lg:col-span-5 bg-[#0A101D] border border-white/10 p-5 md:p-6 space-y-5">
              {/* Title + Short Description */}
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-[0.16em] text-[#94A3B8]">
                  <span className={statusTextTone(primaryRaffle.status, primaryRaffle.metrics.available)}>
                    {availabilityLabel}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{primaryRaffle.category}</span>
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F8FAFC] leading-[1.08]">
                  {primaryRaffle.title}
                </h1>
                <p className="text-sm text-[#CBD5E1] leading-snug line-clamp-2">
                  {primaryRaffle.subtitle || primaryRaffle.description}
                </p>
              </div>

              {/* Price Per Quota */}
              <div className="flex items-start justify-between gap-4 border-t border-white/10 pt-4">
                <div className="shrink-0">
                  <p className="text-xs text-[#94A3B8]">Valor por cota</p>
                  <p className="font-display text-4xl font-semibold text-[#E8C96A] tabular-nums leading-none mt-1">
                    {formatBrlFromCents(primaryRaffle.pricePerNumberCents)}
                  </p>
                </div>
                <div className="min-w-0 max-w-[56%] text-right">
                  <p className="text-xs text-[#94A3B8]">Previsão</p>
                  <p className="text-xs text-[#F8FAFC] mt-1 leading-snug text-right">
                    <Calendar
                      className="inline w-3.5 h-3.5 text-[#D4AF37] mr-1.5 -mt-0.5 align-middle"
                      aria-hidden="true"
                    />
                    <span className="align-middle">{primaryRaffle.drawDateLabel}</span>
                  </p>
                </div>
              </div>

              {/* Availability Metrics + Progress Bar */}
              <div className="space-y-3">
                <div className="grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-3 text-center">
                  <div className="px-2">
                    <p className="font-mono text-base sm:text-lg font-semibold text-[#F8FAFC] tabular-nums">
                      {primaryRaffle.metrics.sold}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">Vendidas</p>
                  </div>
                  <div className="px-2">
                    <p className="font-mono text-base sm:text-lg font-semibold text-[#E8C96A] tabular-nums">
                      {primaryRaffle.metrics.available}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">Disponíveis</p>
                  </div>
                  <div className="px-2">
                    <p className="font-mono text-base sm:text-lg font-semibold text-[#CBD5E1] tabular-nums">
                      {primaryRaffle.totalNumbers}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">Total</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                    <span>Progresso das cotas</span>
                    <span className="font-mono text-[#E8C96A] tabular-nums">
                      {primaryRaffle.metrics.progressPercent}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={primaryRaffle.metrics.progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Progresso das cotas vendidas"
                    className="h-2 w-full bg-white/10 overflow-hidden"
                  >
                    <div
                      className="h-full bg-[#D4AF37] transition-all duration-300"
                      style={{
                        width: `${Math.max(
                          primaryRaffle.metrics.progressPercent,
                          primaryRaffle.metrics.sold > 0 ? 3 : 0,
                        )}%`,
                      }}
                    />
                  </div>
                  {primaryRaffle.metrics.reserved > 0 && (
                    <p className="text-[11px] text-[#94A3B8] tabular-nums">
                      {primaryRaffle.metrics.reserved}{' '}
                      {primaryRaffle.metrics.reserved === 1
                        ? 'cota reservada temporariamente'
                        : 'cotas reservadas temporariamente'}
                    </p>
                  )}
                </div>
              </div>

              {/* Quick Quantity Selection OR Honest Status Notice */}
              {canPurchasePrimary ? (
                <div className="space-y-4 pt-1">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#F8FAFC]">
                        Escolha rápida de cotas
                      </span>
                      <span className="text-[11px] text-[#94A3B8] tabular-nums">
                        Máx. {maxOrderQty} por reserva
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {quickPresets.map((qty) => {
                        const active = selectedQty === qty;
                        return (
                          <button
                            key={qty}
                            type="button"
                            onClick={() => applyQuantity(qty)}
                            aria-pressed={active}
                            className={`flex-1 min-w-[56px] min-h-[44px] border font-mono text-sm font-semibold tabular-nums transition-colors duration-75 cursor-pointer ${
                              active
                                ? 'bg-[#D4AF37] border-[#E8C96A] text-[#05070B]'
                                : 'bg-[#05070B] border-white/15 text-[#F8FAFC] hover:border-[#D4AF37] hover:text-[#E8C96A]'
                            }`}
                          >
                            {qty}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Quantity Stepper */}
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="custom-quota-qty" className="text-xs text-[#CBD5E1]">
                      Quantidade personalizada
                    </label>
                    <div className="inline-flex items-center border border-white/15 bg-[#05070B]">
                      <button
                        type="button"
                        onClick={() => applyQuantity(selectedQty - 1)}
                        disabled={selectedQty <= 1}
                        aria-label="Diminuir quantidade"
                        className="w-11 h-11 inline-flex items-center justify-center text-[#F8FAFC] hover:text-[#E8C96A] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Minus className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <input
                        id="custom-quota-qty"
                        type="text"
                        inputMode="numeric"
                        value={qtyInput}
                        onChange={(e) => handleQtyInputChange(e.target.value)}
                        onBlur={handleQtyInputBlur}
                        aria-label="Quantidade de cotas"
                        className="w-14 h-11 bg-transparent text-center font-mono text-sm font-semibold text-[#F8FAFC] tabular-nums focus:outline-none border-x border-white/10"
                      />
                      <button
                        type="button"
                        onClick={() => applyQuantity(selectedQty + 1)}
                        disabled={selectedQty >= maxOrderQty}
                        aria-label="Aumentar quantidade"
                        className="w-11 h-11 inline-flex items-center justify-center text-[#F8FAFC] hover:text-[#E8C96A] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Live Total Row */}
                  <div className="flex items-baseline justify-between gap-3 border-t border-white/10 pt-3.5">
                    <span className="text-xs text-[#CBD5E1] tabular-nums">
                      Total ({selectedQty} {selectedQty === 1 ? 'cota' : 'cotas'})
                    </span>
                    <span className="font-display text-3xl font-semibold text-[#E8C96A] tabular-nums leading-none">
                      {formatBrlFromCents(totalCents)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-[#05070B] border border-white/10 p-4 flex items-start gap-3 text-xs text-[#CBD5E1]">
                  <Clock className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" aria-hidden="true" />
                  <p className="leading-relaxed">
                    {primaryRaffle.status === 'active' && primaryRaffle.metrics.available === 0
                      ? 'Todas as cotas desta campanha já foram vendidas ou estão reservadas no momento.'
                      : primaryRaffle.status === 'coming_soon'
                        ? 'Esta campanha está prevista para abrir em breve. Consulte os detalhes e o regulamento.'
                        : primaryRaffle.status === 'paused'
                          ? 'Esta campanha está temporariamente pausada para novas reservas.'
                          : 'Esta campanha não está mais aberta para novas participações.'}
                  </p>
                </div>
              )}

              {/* Primary CTA */}
              <button
                type="button"
                onClick={handleProceedToGrid}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 bg-[#D4AF37] text-[#05070B] text-xs sm:text-sm font-semibold tracking-[0.06em] hover:bg-[#E8C96A] transition-colors cursor-pointer"
              >
                <span>
                  {canPurchasePrimary ? 'ESCOLHER NÚMEROS' : 'VER DETALHES E GRADE'}
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>

              {canPurchasePrimary && (
                <p className="text-[11px] text-[#94A3B8] text-center leading-relaxed">
                  Você escolhe os números na grade antes de reservar por {primaryRaffle.reservationMinutes} minutos.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Secondary Campaigns */}
      {!loading && secondaryCampaigns.length > 0 && (
        <section
          id="outras-campanhas"
          className="max-w-[1440px] mx-auto px-4 md:px-10 space-y-5 scroll-mt-20"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-4">
            <h2 className="font-display text-3xl md:text-4xl text-[#F8FAFC]">
              Outras campanhas
            </h2>

            {secondaryCategories.length > 2 && (
              <div className="flex flex-wrap gap-2">
                {secondaryCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3.5 py-2 text-xs border transition-colors cursor-pointer whitespace-nowrap min-h-[38px] ${
                      selectedCategory === cat
                        ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#E8C96A]'
                        : 'border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-6">
            {visibleSecondary.map(renderSecondaryCard)}
          </div>
        </section>
      )}

      {/* Collapsible Complementary Info */}
      <section className="max-w-[1440px] mx-auto px-4 md:px-10">
        <div className="border border-white/10 bg-[#0A101D] divide-y divide-white/10">
          <details className="group">
            <summary className="list-none cursor-pointer px-5 py-4 flex items-center justify-between gap-4 text-sm font-medium text-[#F8FAFC] hover:text-[#E8C96A]">
              <span className="inline-flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                Como funciona a compra de cotas
              </span>
              <ChevronDown
                className="w-4 h-4 text-[#94A3B8] transition-transform group-open:rotate-180 shrink-0"
                aria-hidden="true"
              />
            </summary>
            <div className="px-5 pb-5 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-[#94A3B8] leading-relaxed border-t border-white/5 pt-4">
              <div>
                <p className="font-semibold text-[#F8FAFC] mb-1">1. Escolha a quantidade</p>
                <p>Defina quantas cotas deseja e avance diretamente para a grade numérica da campanha.</p>
              </div>
              <div>
                <p className="font-semibold text-[#F8FAFC] mb-1">2. Selecione seus números</p>
                <p>Escolha manualmente ou use a seleção aleatória. Suas cotas ficam reservadas temporariamente no checkout.</p>
              </div>
              <div>
                <p className="font-semibold text-[#F8FAFC] mb-1">3. Acompanhe em Meus números</p>
                <p>Conclua o pagamento pelo meio habilitado e consulte seus pedidos e cotas na sua conta.</p>
              </div>
            </div>
          </details>

          {primaryRaffle && (
            <details className="group">
              <summary className="list-none cursor-pointer px-5 py-4 flex items-center justify-between gap-4 text-sm font-medium text-[#F8FAFC] hover:text-[#E8C96A]">
                <span className="inline-flex items-center gap-2.5">
                  <Ticket className="w-4 h-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                  Regulamento e apuração de {primaryRaffle.title}
                </span>
                <ChevronDown
                  className="w-4 h-4 text-[#94A3B8] transition-transform group-open:rotate-180 shrink-0"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-5 pb-5 space-y-2 text-xs text-[#94A3B8] leading-relaxed border-t border-white/5 pt-4">
                <p>
                  <strong className="text-[#CBD5E1]">Método:</strong> {primaryRaffle.drawMethod}
                </p>
                <p>{primaryRaffle.regulationText}</p>
              </div>
            </details>
          )}

          <details className="group">
            <summary className="list-none cursor-pointer px-5 py-4 flex items-center justify-between gap-4 text-sm font-medium text-[#F8FAFC] hover:text-[#E8C96A]">
              <span className="inline-flex items-center gap-2.5">
                <Trophy className="w-4 h-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                Últimos ganhadores
              </span>
              <ChevronDown
                className="w-4 h-4 text-[#94A3B8] transition-transform group-open:rotate-180 shrink-0"
                aria-hidden="true"
              />
            </summary>
            <div className="px-5 pb-5 text-xs text-[#94A3B8] leading-relaxed border-t border-white/5 pt-4">
              Nenhum sorteio real foi concluído até o momento. Assim que houver apurações oficiais
              auditadas, os ganhadores serão publicados aqui.
            </div>
          </details>
        </div>
      </section>

      {/* Compact Footer */}
      <footer className="max-w-[1440px] mx-auto px-4 md:px-10 pt-8 border-t border-white/10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-[#94A3B8] pb-6">
          <div className="space-y-1.5">
            <p className="font-display text-xl tracking-[0.18em] text-[#F8FAFC]">
              {branding.brandName}
            </p>
            <p className="leading-relaxed max-w-xs">{branding.tagline}</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#F8FAFC]">Atendimento e conta</p>
            <p>Suporte: {branding.supportEmail}</p>
            <div className="flex flex-wrap gap-4 pt-1">
              <button type="button" onClick={onOpenAccount} className="hover:text-[#E8C96A] cursor-pointer">
                Meus números
              </button>
              <button type="button" onClick={onOpenAuth} className="hover:text-[#E8C96A] cursor-pointer">
                Entrar / Cadastrar
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#F8FAFC]">Termos e regulamento</p>
            <p className="leading-relaxed">
              Consulte os termos de uso e o regulamento específico na página de cada campanha antes de finalizar sua reserva.
            </p>
          </div>
        </div>
        <div className="border-t border-white/5 pt-4 text-[11px] text-[#64748B] flex flex-wrap items-center justify-between gap-2">
          <span>© 2026 {branding.brandName}. Todos os direitos reservados.</span>
          {primaryRaffle?.isDemoData && (
            <span>Ambiente demonstrativo · Dados de exemplo identificados</span>
          )}
        </div>
      </footer>

      {/* Mobile Sticky Quick-Purchase Bar (<= 15% combined viewport height with Header) */}
      {!loading && primaryRaffle && canPurchasePrimary && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#05070B]/95 backdrop-blur-md border-t border-[#D4AF37]/35 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[#94A3B8] tabular-nums truncate">
              {selectedQty} {selectedQty === 1 ? 'cota' : 'cotas'}
            </p>
            <p className="font-display text-xl font-semibold text-[#E8C96A] tabular-nums leading-tight">
              {formatBrlFromCents(totalCents)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleProceedToGrid}
            className="min-h-[44px] px-5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold tracking-[0.05em] hover:bg-[#E8C96A] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Escolher números</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
