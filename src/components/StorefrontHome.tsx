import { useState } from 'react';
import { ArrowRight, Calendar, ShieldCheck, Ticket, Trophy } from 'lucide-react';
import { formatBrlFromCents } from '../domain/raffles';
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
  onSelectRaffle: (raffle: SharedRaffleWithMetrics) => void;
  onOpenAuth: () => void;
  onOpenAccount: () => void;
  onOpenAdmin?: () => void;
}) {
  const { branding } = useAuth();
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');

  const heroRaffle = raffles.find((r) => r.featured && r.status === 'active') || raffles[0];
  const featuredRaffles = raffles.filter((r) => r.featured);

  const categories = ['Todas', ...Array.from(new Set(raffles.map((r) => r.category)))];
  const visibleRaffles =
    selectedCategory === 'Todas'
      ? raffles
      : raffles.filter((r) => r.category === selectedCategory);

  const renderCard = (raffle: SharedRaffleWithMetrics) => (
    <article
      key={raffle.id}
      className="group bg-[#0A101D] border border-white/10 hover:border-[#D4AF37]/45 transition-colors flex flex-col"
    >
      <div className="aspect-[4/3] w-full overflow-hidden bg-[#05070B] relative">
        <SafeImage
          src={raffle.imageUrl}
          alt={raffle.title}
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
          fallbackTitle={raffle.title}
        />
      </div>

      <div className="p-5 flex-1 flex flex-col gap-4">
        <div className="flex-1">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#E8C96A] mb-1">
            {raffle.category}
          </p>
          <h3 className="font-display text-2xl text-[#F8FAFC] leading-snug">{raffle.title}</h3>
          <p className="text-xs text-[#94A3B8] mt-1.5 line-clamp-2">{raffle.subtitle}</p>
        </div>

        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="text-[11px] text-[#94A3B8]">Por número</p>
              <p className="font-display text-2xl text-[#E8C96A] tabular-nums">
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

          <div className="space-y-1">
            <div className="h-1.5 w-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#D4AF37]"
                style={{ width: `${Math.max(raffle.metrics.progressPercent, raffle.metrics.sold > 0 ? 3 : 0)}%` }}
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
            onClick={() => onSelectRaffle(raffle)}
            className="w-full py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold tracking-[0.06em] hover:bg-[#E8C96A] transition-colors cursor-pointer"
          >
            {raffle.status === 'active' ? 'ESCOLHER NÚMEROS' : 'VER DETALHES'}
          </button>
        </div>
      </div>
    </article>
  );

  return (
    <div className="space-y-20 md:space-y-24 pb-20">
      {/* Flagship Hero Banner */}
      {heroRaffle && (
        <section className="relative w-full min-h-[76vh] flex items-end overflow-hidden bg-[#05070B] border-b border-white/10">
          <div className="absolute inset-0">
            <SafeImage
              src={heroRaffle.imageUrl}
              alt={heroRaffle.title}
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#05070B] via-[#05070B]/65 to-[#05070B]/25" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#05070B]/92 via-[#05070B]/45 to-transparent" />
          </div>

          <div className="relative z-10 w-full max-w-[1440px] mx-auto px-5 md:px-10 py-14 md:py-20">
            <div className="max-w-2xl space-y-5">
              <p className="text-[11px] uppercase tracking-[0.26em] text-[#E8C96A]">
                Rifa em destaque · {heroRaffle.category}
              </p>
              <h1 className="font-display text-5xl sm:text-6xl md:text-7xl font-semibold text-[#F8FAFC] leading-[1.03]">
                {heroRaffle.title}
              </h1>
              <p className="text-sm md:text-base text-[#CBD5E1] max-w-xl leading-relaxed">
                {heroRaffle.subtitle}. Cotas a partir de{' '}
                <strong className="text-[#E8C96A] tabular-nums">
                  {formatBrlFromCents(heroRaffle.pricePerNumberCents)}
                </strong>{' '}
                com escolha direta na grade numérica e reserva temporária automática.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => onSelectRaffle(heroRaffle)}
                  className="inline-flex items-center gap-2.5 px-8 py-4 bg-[#D4AF37] text-[#05070B] text-xs sm:text-sm font-semibold tracking-[0.08em] hover:bg-[#E8C96A] transition-colors cursor-pointer"
                >
                  <span>PARTICIPAR AGORA</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <a
                  href="#rifas"
                  className="px-6 py-4 border border-white/25 text-xs sm:text-sm font-medium text-[#F8FAFC] hover:border-[#D4AF37] hover:text-[#E8C96A] transition-colors"
                >
                  Ver todas as rifas
                </a>
              </div>
              {heroRaffle.isDemoData && (
                <p className="text-[11px] text-[#94A3B8] pt-1">
                  Item demonstrativo em ambiente de testes — cobranças reais bloqueadas até aprovação jurídica.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Honest Empty Catalog State */}
      {!loading && raffles.length === 0 && (
        <section className="max-w-[1440px] mx-auto px-5 md:px-10 pt-16">
          <div className="bg-[#0A101D] border border-[#D4AF37]/30 p-10 md:p-16 text-center space-y-5">
            <Ticket className="w-10 h-10 text-[#D4AF37] mx-auto" aria-hidden="true" />
            <p className="text-[11px] uppercase tracking-[0.22em] text-[#E8C96A]">
              {branding.brandName} · Catálogo oficial
            </p>
            <h1 className="font-display text-4xl md:text-5xl text-[#F8FAFC]">
              Nenhuma rifa publicada no momento
            </h1>
            <p className="text-sm text-[#94A3B8] max-w-xl mx-auto leading-relaxed">
              {catalogError
                ? catalogError
                : 'O catálogo desta loja é carregado diretamente do banco de dados persistente. Novas edições aparecerão aqui assim que forem publicadas no painel administrativo.'}
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {isStaff && onOpenAdmin ? (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="px-7 py-3 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
                >
                  Abrir painel administrativo (CMS)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="px-7 py-3 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
                >
                  Entrar / Acessar conta
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAccount}
                className="px-6 py-3 border border-white/20 text-xs text-[#CBD5E1] hover:border-[#D4AF37] cursor-pointer"
              >
                Meus números
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Rifas em Destaque */}
      {(loading || featuredRaffles.length > 0) && (
        <section className="max-w-[1440px] mx-auto px-5 md:px-10 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#E8C96A]">Curadoria</p>
              <h2 className="font-display text-4xl md:text-5xl text-[#F8FAFC] mt-1">
                Rifas em destaque
              </h2>
            </div>
            <p className="text-xs text-[#94A3B8] max-w-sm">
              Selecione um prêmio para abrir a grade de números, consultar o regulamento e reservar suas cotas.
            </p>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[420px] bg-[#0A101D] border border-white/10 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {featuredRaffles.map(renderCard)}
            </div>
          )}
        </section>
      )}

      {/* Todas as Rifas */}
      {(loading || raffles.length > 0) && (
        <section id="rifas" className="max-w-[1440px] mx-auto px-5 md:px-10 space-y-8 scroll-mt-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 border-b border-white/10 pb-5">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#E8C96A]">Loja completa</p>
              <h2 className="font-display text-4xl md:text-5xl text-[#F8FAFC] mt-1">
                Todas as rifas
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 text-xs border transition-colors cursor-pointer whitespace-nowrap ${
                    selectedCategory === cat
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#E8C96A]'
                      : 'border-white/10 text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {visibleRaffles.map(renderCard)}
          </div>
        </section>
      )}

      {/* Como Funciona */}
      <section
        id="como-funciona"
        className="max-w-[1440px] mx-auto px-5 md:px-10 scroll-mt-24"
      >
        <div className="bg-[#0A101D] border border-white/10 p-8 md:p-12 space-y-10">
          <div className="max-w-xl">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#E8C96A]">Simples e direto</p>
            <h2 className="font-display text-4xl md:text-5xl text-[#F8FAFC] mt-1">
              Como funciona
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 divide-y md:divide-y-0 md:divide-x divide-white/10">
            <div className="pt-6 md:pt-0 md:pr-8 space-y-3">
              <Ticket className="w-6 h-6 text-[#D4AF37]" aria-hidden="true" />
              <p className="font-mono text-xs text-[#94A3B8]">01</p>
              <h3 className="font-display text-2xl text-[#F8FAFC]">Escolha seus números</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                Abra qualquer rifa, navegue pela grade interativa ou sorteie números aleatórios com total atualizado na hora.
              </p>
            </div>
            <div className="pt-6 md:pt-0 md:px-8 space-y-3">
              <ShieldCheck className="w-6 h-6 text-[#D4AF37]" aria-hidden="true" />
              <p className="font-mono text-xs text-[#94A3B8]">02</p>
              <h3 className="font-display text-2xl text-[#F8FAFC]">Reserva protegida</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                Ao avançar para o checkout, suas cotas ficam reservadas exclusivamente para você por 15 minutos, evitando duplicidade.
              </p>
            </div>
            <div className="pt-6 md:pt-0 md:pl-8 space-y-3">
              <Trophy className="w-6 h-6 text-[#D4AF37]" aria-hidden="true" />
              <p className="font-mono text-xs text-[#94A3B8]">03</p>
              <h3 className="font-display text-2xl text-[#F8FAFC]">Acompanhe em Meus números</h3>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                Conclua o pagamento pelo meio habilitado e consulte seus pedidos, comprovantes e números adquiridos na sua área.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Últimos Ganhadores — Honest Empty State */}
      <section className="max-w-[1440px] mx-auto px-5 md:px-10">
        <div className="border border-white/10 bg-[#05070B] p-8 md:p-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl space-y-2">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#E8C96A]">Transparência</p>
            <h2 className="font-display text-3xl md:text-4xl text-[#F8FAFC]">Últimos ganhadores</h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Nenhum sorteio real foi concluído até o momento. Assim que houver apurações oficiais
              auditadas, os ganhadores e comprovantes serão exibidos publicamente aqui.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAccount}
            className="px-6 py-3 border border-[#D4AF37]/40 text-xs font-semibold text-[#E8C96A] hover:bg-[#D4AF37]/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Consultar meus números
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="max-w-[1440px] mx-auto px-5 md:px-10 pt-10 border-t border-white/10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-xs text-[#94A3B8] pb-8">
          <div className="space-y-2">
            <p className="font-display text-2xl tracking-[0.18em] text-[#F8FAFC]">
              {branding.brandName}
            </p>
            <p className="leading-relaxed max-w-xs">{branding.tagline}</p>
          </div>
          <div className="space-y-2">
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
          <div className="space-y-2">
            <p className="font-semibold text-[#F8FAFC]">Informações da operação</p>
            <p className="leading-relaxed">
              Termos de uso, política de privacidade e regulamento específico disponíveis em cada rifa.
              Vendas reais habilitadas somente após autorização legal e homologação do gateway PIX.
            </p>
          </div>
        </div>
        <div className="border-t border-white/5 pt-5 text-[11px] text-[#64748B] flex flex-wrap items-center justify-between gap-2">
          <span>© 2026 {branding.brandName}. Todos os direitos reservados.</span>
          <span>Ambiente demonstrativo · Dados de exemplo identificados</span>
        </div>
      </footer>
    </div>
  );
}
