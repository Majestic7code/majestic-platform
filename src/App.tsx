import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type AppView } from './components/Header';
import { StorefrontHome } from './components/StorefrontHome';
import { RaffleDetailView } from './components/RaffleDetailView';
import { CheckoutView } from './components/CheckoutView';
import { ConsumerAccountView } from './components/ConsumerAccountView';
import { ReferralLandingView } from './components/ReferralLandingView';
import { WorkspaceView } from './components/WorkspaceView';
import { AuthModal } from './components/AuthModal';
import { ToastNotice } from './components/ui/Primitives';
import {
  loadActiveReservation,
  saveActiveReservation,
  type ActiveReservationCart,
  type SharedRaffleWithMetrics,
} from './lib/holderKey';
import type { RaffleOrder } from './domain/raffles';

function MajesticShell() {
  const { firebaseUser, role, permissions } = useAuth();
  const isStaff = role === 'superadmin' || (role === 'moderator' && permissions.length > 0);
  const [view, setView] = useState<AppView>('home');
  const [raffles, setRaffles] = useState<SharedRaffleWithMetrics[]>([]);
  const [loadingRaffles, setLoadingRaffles] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedRaffleSlug, setSelectedRaffleSlug] = useState<string>('');
  const [desiredQuantity, setDesiredQuantity] = useState<number | undefined>(undefined);
  const [cart, setCart] = useState<ActiveReservationCart | null>(() => loadActiveReservation());
  const [pendingOrder, setPendingOrder] = useState<RaffleOrder | null>(null);
  const [referralCode, setReferralCode] = useState<string>('');
  const [authOpen, setAuthOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setNotice({ type, message });
    window.setTimeout(() => setNotice(null), 5000);
  }, []);

  const loadRaffles = useCallback(async () => {
    setCatalogError(null);
    try {
      const res = await fetch('/api/raffles');
      if (!res.ok) {
        throw new Error('Não foi possível consultar o catálogo no servidor.');
      }
      const data = (await res.json()) as { raffles?: SharedRaffleWithMetrics[] };
      setRaffles(Array.isArray(data.raffles) ? data.raffles : []);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Erro ao carregar catálogo.');
    } finally {
      setLoadingRaffles(false);
    }
  }, []);

  const syncRouteFromLocation = useCallback(() => {
    const path = window.location.pathname;
    if (path.startsWith('/rifa/')) {
      const slug = path.replace('/rifa/', '').split('/')[0];
      if (slug) {
        setSelectedRaffleSlug(slug);
        setView('raffle');
        return;
      }
    }
    if (path === '/checkout') {
      setView('checkout');
      return;
    }
    if (path === '/meus-numeros' || path === '/painel') {
      setView('account');
      return;
    }
    if (path === '/admin') {
      setView('admin');
      return;
    }
    if (path.startsWith('/indicar/')) {
      const code = path.replace('/indicar/', '').split('/')[0];
      if (code) {
        setReferralCode(code.toUpperCase());
        setView('referral');
        return;
      }
    }
    setDesiredQuantity(undefined);
    setView('home');
  }, []);

  useEffect(() => {
    loadRaffles();
    syncRouteFromLocation();
    window.addEventListener('popstate', syncRouteFromLocation);
    return () => window.removeEventListener('popstate', syncRouteFromLocation);
  }, [loadRaffles, syncRouteFromLocation]);

  const navigateHome = () => {
    window.history.pushState({}, '', '/');
    setView('home');
    setDesiredQuantity(undefined);
    setPendingOrder(null);
    loadRaffles();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openRaffle = (raffle: SharedRaffleWithMetrics, initialQty?: number) => {
    window.history.pushState({}, '', `/rifa/${raffle.slug}`);
    setSelectedRaffleSlug(raffle.slug);
    setDesiredQuantity(
      typeof initialQty === 'number' && Number.isFinite(initialQty) && initialQty > 0
        ? Math.floor(initialQty)
        : undefined,
    );
    setPendingOrder(null);
    setView('raffle');
  };

  const handleReserved = (nextCart: ActiveReservationCart) => {
    setCart(nextCart);
    saveActiveReservation(nextCart);
    setPendingOrder(null);
    window.history.pushState({}, '', '/checkout');
    setView('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    notify('success', `${nextCart.numbers.length} número(s) reservado(s) por 15 minutos.`);
  };

  const handleOrderCreated = (order: RaffleOrder) => {
    setPendingOrder(order);
    setCart(null);
    saveActiveReservation(null);
    loadRaffles();
  };

  const openAccount = () => {
    window.history.pushState({}, '', '/meus-numeros');
    setView('account');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCheckout = () => {
    window.history.pushState({}, '', '/checkout');
    setView('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openAdmin = () => {
    if (!firebaseUser) {
      setAuthOpen(true);
      return;
    }
    if (!isStaff) {
      notify('error', 'Área restrita a administradores e moderadores autorizados.');
      return;
    }
    window.history.pushState({}, '', '/admin');
    setView('admin');
  };

  const jumpSection = (sectionId: string) => {
    if (view !== 'home') {
      window.history.pushState({}, '', '/');
      setView('home');
      window.setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 100);
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const activeRaffle =
    raffles.find((r) => r.slug === selectedRaffleSlug) ||
    raffles.find((r) => r.featured) ||
    raffles[0];

  return (
    <div className="min-h-screen bg-[#05070B] text-[#F8FAFC] flex flex-col">
      <Header
        activeView={view}
        reservedCount={cart?.numbers.length || 0}
        hasMultipleCampaigns={raffles.length > 1}
        onNavigateHome={navigateHome}
        onJumpSection={jumpSection}
        onOpenAccount={openAccount}
        onOpenCheckout={openCheckout}
        onOpenAuth={() => setAuthOpen(true)}
      />

      <main className="flex-1">
        {view === 'home' && (
          <StorefrontHome
            raffles={raffles}
            loading={loadingRaffles}
            catalogError={catalogError}
            isStaff={isStaff}
            onSelectRaffle={openRaffle}
            onOpenAuth={() => setAuthOpen(true)}
            onOpenAccount={openAccount}
            onOpenAdmin={openAdmin}
          />
        )}

        {view === 'raffle' && activeRaffle && (
          <RaffleDetailView
            raffle={activeRaffle}
            initialDesiredQuantity={desiredQuantity}
            onBack={navigateHome}
            onReserved={handleReserved}
            onNotify={notify}
          />
        )}

        {view === 'checkout' && (
          <CheckoutView
            cart={cart}
            pendingOrder={pendingOrder}
            pendingReferralCode={referralCode || null}
            onOrderCreated={handleOrderCreated}
            onBack={() => {
              if (cart?.raffleSlug) {
                const match = raffles.find((r) => r.slug === cart.raffleSlug);
                if (match) {
                  openRaffle(match);
                  return;
                }
              }
              navigateHome();
            }}
            onOpenAccount={openAccount}
            onNotify={notify}
          />
        )}

        {view === 'account' && (
          <ConsumerAccountView
            onBackHome={navigateHome}
            onOpenAuth={() => setAuthOpen(true)}
            onOpenAdmin={openAdmin}
            onNotify={notify}
          />
        )}

        {view === 'referral' && (
          <ReferralLandingView
            code={referralCode}
            onBackHome={navigateHome}
            onOpenAuth={() => setAuthOpen(true)}
          />
        )}

        {view === 'admin' && (
          firebaseUser && isStaff ? (
            <WorkspaceView
              onBackHome={navigateHome}
              onNotify={notify}
              onRafflesChanged={loadRaffles}
            />
          ) : (
            <div className="max-w-xl mx-auto px-5 py-20 text-center space-y-4">
              <h1 className="font-display text-3xl text-[#F8FAFC]">Área restrita</h1>
              <p className="text-sm text-[#94A3B8]">
                O painel administrativo é exclusivo para o superadministrador e moderadores autorizados.
              </p>
              <div className="flex justify-center gap-3 pt-2">
                {!firebaseUser && (
                  <button
                    type="button"
                    onClick={() => setAuthOpen(true)}
                    className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold cursor-pointer"
                  >
                    Entrar
                  </button>
                )}
                <button
                  type="button"
                  onClick={navigateHome}
                  className="px-6 py-2.5 border border-white/15 text-xs text-[#CBD5E1] cursor-pointer"
                >
                  Voltar à loja
                </button>
              </div>
            </div>
          )
        )}
      </main>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={() => {
          notify('success', 'Sessão iniciada com segurança.');
          if (view === 'referral') openAccount();
        }}
        pendingReferralCode={referralCode || null}
      />

      <ToastNotice notice={notice} onDismiss={() => setNotice(null)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MajesticShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
