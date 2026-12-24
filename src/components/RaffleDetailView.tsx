import { useState, useEffect } from 'react';
import { ArrowLeft, Calendar, ShieldCheck, Info } from 'lucide-react';
import { formatBrlFromCents } from '../domain/raffles';
import type { ActiveReservationCart, SharedRaffleWithMetrics } from '../lib/holderKey';
import { NumberSelectorGrid } from './NumberSelectorGrid';
import { SafeImage } from './ui/Primitives';

export function RaffleDetailView({
  raffle,
  initialDesiredQuantity,
  onBack,
  onReserved,
  onNotify,
}: {
  raffle: SharedRaffleWithMetrics;
  initialDesiredQuantity?: number;
  onBack: () => void;
  onReserved: (cart: ActiveReservationCart) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const gallery = raffle.gallery.length > 0 ? raffle.gallery : [raffle.imageUrl];
  const [activeImage, setActiveImage] = useState(gallery[0]);

  useEffect(() => {
    setActiveImage(gallery[0]);
    if (initialDesiredQuantity && initialDesiredQuantity > 0) {
      window.setTimeout(() => {
        const el = document.getElementById('grade-numeros');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raffle.id, initialDesiredQuantity]);

  const scrollToGrid = () => {
    const el = document.getElementById('grade-numeros');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-10 py-8 md:py-12 space-y-10">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-medium text-[#94A3B8] hover:text-[#E8C96A] transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Voltar para todas as rifas</span>
      </button>

      {/* Top Split: Gallery + Prize Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="aspect-[16/10] w-full bg-[#0A101D] border border-white/10 overflow-hidden">
            <SafeImage
              src={activeImage}
              alt={raffle.title}
              className="w-full h-full object-cover"
              fallbackTitle={raffle.title}
            />
          </div>
          {gallery.length > 1 && (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
              {gallery.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => setActiveImage(img)}
                  aria-label={`Ver foto ${i + 1} de ${raffle.title}`}
                  className={`aspect-[4/3] overflow-hidden border cursor-pointer transition-colors ${
                    activeImage === img ? 'border-[#D4AF37]' : 'border-white/10 opacity-70 hover:opacity-100'
                  }`}
                >
                  <SafeImage src={img} alt={`${raffle.title} - foto ${i + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#E8C96A] mb-2">
              {raffle.category} · {raffle.prizeValueLabel}
            </p>
            <h1 className="font-display text-4xl md:text-5xl text-[#F8FAFC] leading-[1.08]">
              {raffle.title}
            </h1>
            <p className="text-sm text-[#CBD5E1] mt-3 leading-relaxed">{raffle.description}</p>
          </div>

          <div className="border-y border-white/10 py-5 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs text-[#94A3B8]">Valor por número</p>
              <p className="font-display text-4xl text-[#E8C96A] tabular-nums mt-0.5">
                {formatBrlFromCents(raffle.pricePerNumberCents)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#94A3B8]">Disponíveis</p>
              <p className="font-mono text-lg text-[#F8FAFC] tabular-nums">
                {raffle.metrics.available} <span className="text-[#64748B]">/ {raffle.totalNumbers}</span>
              </p>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Progresso das cotas</span>
              <span className="font-mono text-[#E8C96A] tabular-nums">{raffle.metrics.progressPercent}%</span>
            </div>
            <div className="h-2 w-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#D4AF37] transition-all duration-300"
                style={{ width: `${Math.max(raffle.metrics.progressPercent, raffle.metrics.sold > 0 ? 2 : 0)}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={scrollToGrid}
            className="w-full py-3.5 bg-[#D4AF37] text-[#05070B] text-sm font-semibold tracking-[0.06em] hover:bg-[#E8C96A] transition-colors cursor-pointer"
          >
            {raffle.status === 'active' ? 'SELECIONAR NÚMEROS AGORA' : 'VER GRADE DE NÚMEROS'}
          </button>

          <div className="space-y-3 pt-2 text-xs text-[#CBD5E1]">
            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[#F8FAFC]">Previsão do sorteio</p>
                <p className="text-[#94A3B8]">{raffle.drawDateLabel}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[#F8FAFC]">Método e transparência</p>
                <p className="text-[#94A3B8]">{raffle.drawMethod}</p>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t border-white/10 pt-3">
              <Info className="w-4 h-4 text-[#94A3B8] mt-0.5 shrink-0" aria-hidden="true" />
              <p className="text-[#94A3B8] leading-relaxed">{raffle.regulationText}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Embedded Interactive Number Grid */}
      <NumberSelectorGrid
        raffle={raffle}
        initialDesiredQuantity={initialDesiredQuantity}
        onReserved={onReserved}
        onNotify={onNotify}
      />
    </div>
  );
}
