import { useState } from 'react';
import { Menu, X, User, Ticket } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export type AppView = 'home' | 'raffle' | 'checkout' | 'account' | 'referral' | 'admin';

export function Header({
  activeView,
  reservedCount,
  onNavigateHome,
  onJumpSection,
  onOpenAccount,
  onOpenCheckout,
  onOpenAuth,
}: {
  activeView: AppView;
  reservedCount: number;
  onNavigateHome: () => void;
  onJumpSection: (sectionId: string) => void;
  onOpenAccount: () => void;
  onOpenCheckout: () => void;
  onOpenAuth: () => void;
}) {
  const { firebaseUser, profile, branding } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (action: () => void) => {
    setMobileOpen(false);
    action();
  };

  const navClass = (isActive: boolean) =>
    `text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer py-1 transition-colors ${
      isActive ? 'text-[#E8C96A]' : 'text-[#CBD5E1] hover:text-[#E8C96A]'
    }`;

  return (
    <header className="sticky top-0 z-40 w-full bg-[#05070B]/95 backdrop-blur-md border-b border-white/10">
      <div className="max-w-[1440px] mx-auto px-5 md:px-10 h-16 md:h-20 flex items-center justify-between gap-6">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleLink(onNavigateHome);
          }}
          className="font-display text-2xl md:text-[27px] font-semibold tracking-[0.2em] text-[#F8FAFC] hover:text-[#E8C96A] transition-colors whitespace-nowrap shrink-0"
        >
          {branding.brandName}
        </a>

        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-8"
        >
          <button
            type="button"
            onClick={() => handleLink(onNavigateHome)}
            className={navClass(activeView === 'home')}
          >
            Início
          </button>
          <button
            type="button"
            onClick={() => handleLink(() => onJumpSection('rifas'))}
            className={navClass(activeView === 'raffle')}
          >
            Rifas
          </button>
          <button
            type="button"
            onClick={() => handleLink(() => onJumpSection('como-funciona'))}
            className={navClass(false)}
          >
            Como funciona
          </button>
          <button
            type="button"
            onClick={() => handleLink(onOpenAccount)}
            className={navClass(activeView === 'account')}
          >
            Meus números
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {reservedCount > 0 && activeView !== 'checkout' && (
            <button
              type="button"
              onClick={() => handleLink(onOpenCheckout)}
              className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 border border-[#D4AF37]/45 text-xs font-semibold text-[#E8C96A] hover:bg-[#D4AF37]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Ticket className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">Checkout ({reservedCount})</span>
            </button>
          )}

          {firebaseUser ? (
            <button
              type="button"
              onClick={() => handleLink(onOpenAccount)}
              className="inline-flex items-center gap-2 px-4 md:px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs md:text-sm font-semibold hover:bg-[#E8C96A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <User className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="max-w-[120px] truncate">
                {profile?.displayName?.split(' ')[0] || 'Minha conta'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleLink(onOpenAuth)}
              className="px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs md:text-sm font-semibold hover:bg-[#E8C96A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Entrar
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 text-[#F8FAFC] hover:text-[#E8C96A] cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Menu móvel"
          className="md:hidden bg-[#0A101D] border-t border-white/10 px-5 py-4 flex flex-col gap-2"
        >
          <button
            type="button"
            onClick={() => handleLink(onNavigateHome)}
            className="text-left py-2.5 text-sm font-medium text-[#E2E8F0] hover:text-[#E8C96A] border-b border-white/5 cursor-pointer"
          >
            Início
          </button>
          <button
            type="button"
            onClick={() => handleLink(() => onJumpSection('rifas'))}
            className="text-left py-2.5 text-sm font-medium text-[#E2E8F0] hover:text-[#E8C96A] border-b border-white/5 cursor-pointer"
          >
            Rifas
          </button>
          <button
            type="button"
            onClick={() => handleLink(() => onJumpSection('como-funciona'))}
            className="text-left py-2.5 text-sm font-medium text-[#E2E8F0] hover:text-[#E8C96A] border-b border-white/5 cursor-pointer"
          >
            Como funciona
          </button>
          <button
            type="button"
            onClick={() => handleLink(onOpenAccount)}
            className="text-left py-2.5 text-sm font-medium text-[#E2E8F0] hover:text-[#E8C96A] border-b border-white/5 cursor-pointer"
          >
            Meus números
          </button>
          {reservedCount > 0 && (
            <button
              type="button"
              onClick={() => handleLink(onOpenCheckout)}
              className="mt-2 py-2.5 px-4 border border-[#D4AF37]/50 text-sm font-semibold text-[#E8C96A] text-center cursor-pointer"
            >
              Finalizar reserva ({reservedCount} {reservedCount === 1 ? 'número' : 'números'})
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
