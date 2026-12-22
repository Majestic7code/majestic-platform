import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Shield, Ticket, UserCheck, GitBranch, HelpCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatBrlFromCents, formatTicketNumber, type RaffleOrder } from '../domain/raffles';
import {
  getOrCreateHolderKey,
  loadLocalSessionOrders,
  type LocalGuestOrderSummary,
} from '../lib/holderKey';
import {
  fetchUserDashboardData,
  fetchUserRaffleOrders,
  formatFirestoreDate,
  type PersistedRaffleOrderRecord,
} from '../lib/majesticService';
import { InlineStatus, SkeletonRows } from './ui/Primitives';
import {
  UserProfilePanel,
  UserReferralsPanel,
  UserSupportPanel,
  type UserDataBundle,
} from './workspace/UserPanels';

type AccountTab = 'orders' | 'profile' | 'referrals' | 'support';

export function ConsumerAccountView({
  onBackHome,
  onOpenAuth,
  onOpenAdmin,
  onNotify,
}: {
  onBackHome: () => void;
  onOpenAuth: () => void;
  onOpenAdmin: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, profile, role, permissions } = useAuth();
  const holderKey = useMemo(() => getOrCreateHolderKey(), []);
  const isStaff = role === 'superadmin' || (role === 'moderator' && permissions.length > 0);
  const [tab, setTab] = useState<AccountTab>('orders');
  const [loading, setLoading] = useState(true);
  const [sessionOrders, setSessionOrders] = useState<LocalGuestOrderSummary[]>([]);
  const [cloudOrders, setCloudOrders] = useState<PersistedRaffleOrderRecord[]>([]);
  const [userData, setUserData] = useState<UserDataBundle>({
    credits: { uid: '', availableCredits: 0, usedCredits: 0, earnedReferralCredits: 0 },
    ledger: [],
    participations: [],
    referrals: [],
    notifications: [],
    tickets: [],
  });

  const loadAccount = useCallback(async () => {
    setLoading(true);
    try {
      setSessionOrders(loadLocalSessionOrders());
      const headers: Record<string, string> = { 'x-holder-key': holderKey };
      if (firebaseUser) {
        try {
          headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
        } catch {
          // Proceed with Firestore SDK query below
        }
      }
      if (firebaseUser) {
        const [apiRes, u, orders] = await Promise.all([
          fetch('/api/orders', { headers }).catch(() => null),
          fetchUserDashboardData(firebaseUser.uid),
          fetchUserRaffleOrders(firebaseUser.uid),
        ]);
        let apiOrders: PersistedRaffleOrderRecord[] = [];
        if (apiRes && apiRes.ok) {
          const data = (await apiRes.json()) as { orders?: PersistedRaffleOrderRecord[] };
          apiOrders = Array.isArray(data.orders) ? data.orders : [];
        }
        setUserData(u);
        setCloudOrders([...orders, ...apiOrders]);
      }
    } catch {
      onNotify('error', 'Não foi possível atualizar seu histórico agora.');
    } finally {
      setLoading(false);
    }
  }, [holderKey, firebaseUser, onNotify]);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  const combinedOrders = useMemo(() => {
    const byId = new Map<string, PersistedRaffleOrderRecord | LocalGuestOrderSummary>();
    for (const o of sessionOrders) byId.set(o.id, o);
    for (const o of cloudOrders) byId.set(o.id, o);
    return Array.from(byId.values());
  }, [cloudOrders, sessionOrders]);

  const statusTone = (status: RaffleOrder['status']) => {
    if (status === 'paid') return { tone: 'success' as const, label: 'Pago' };
    if (status === 'awaiting_payment') return { tone: 'warning' as const, label: 'Aguardando PIX' };
    if (status === 'needs_refund_or_review') return { tone: 'danger' as const, label: 'Em revisão / estorno' };
    if (status === 'rejected') return { tone: 'danger' as const, label: 'Recusado' };
    if (status === 'refunded') return { tone: 'danger' as const, label: 'Estornado' };
    return { tone: 'danger' as const, label: status === 'expired' ? 'Expirado' : 'Cancelado' };
  };

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-10 py-8 md:py-12 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#E8C96A] mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Voltar para a loja</span>
          </button>
          <h1 className="font-display text-4xl md:text-5xl text-[#F8FAFC]">Meus números</h1>
          <p className="text-xs text-[#94A3B8] mt-1">
            {firebaseUser
              ? `Conectado como ${profile?.displayName || firebaseUser.email}`
              : 'Exibindo pedidos desta sessão. Entre na sua conta para sincronizar e acessar indicações.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!firebaseUser && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
            >
              Entrar / Criar conta
            </button>
          )}
          {isStaff && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-2 px-4 py-2.5 border border-[#D4AF37]/40 text-xs font-semibold text-[#E8C96A] hover:bg-[#D4AF37]/10 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Painel administrativo</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-white/10 gap-1">
        {(
          [
            ['orders', 'Pedidos e números', Ticket],
            ['profile', 'Meu perfil', UserCheck],
            ['referrals', 'Indicações & créditos', GitBranch],
            ['support', 'Suporte', HelpCircle],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === id
                ? 'border-[#D4AF37] text-[#E8C96A]'
                : 'border-transparent text-[#94A3B8] hover:text-white'
            }`}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonRows rows={5} />
      ) : tab === 'orders' ? (
        combinedOrders.length === 0 ? (
          <div className="bg-[#0A101D] border border-white/10 p-12 text-center space-y-4">
            <Ticket className="w-9 h-9 text-[#D4AF37] mx-auto opacity-80" aria-hidden="true" />
            <p className="text-sm text-[#CBD5E1]">Você ainda não possui números reservados ou pedidos.</p>
            <button
              type="button"
              onClick={onBackHome}
              className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
            >
              Explorar rifas disponíveis
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {combinedOrders.map((ord) => {
              const st = statusTone(ord.status);
              return (
                <article
                  key={ord.id}
                  className="bg-[#0A101D] border border-white/10 p-5 md:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
                    <div>
                      <p className="font-mono text-xs text-[#E8C96A]">
                        {ord.id} · {ord.isSandbox ? 'Ambiente de testes' : 'Produção'}
                      </p>
                      <h2 className="font-display text-2xl text-[#F8FAFC] mt-0.5">{ord.raffleTitle}</h2>
                      <p className="text-xs text-[#94A3B8] mt-1">
                        Data: {formatFirestoreDate(ord.createdAt)} · TXID: {ord.externalTxId}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <InlineStatus tone={st.tone} label={st.label} />
                      <p className="font-display text-2xl text-[#E8C96A] tabular-nums">
                        {formatBrlFromCents(ord.totalCents)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ord.numbers.map((n) => (
                      <span
                        key={n}
                        className="px-2.5 py-1 bg-[#D4AF37]/15 border border-[#D4AF37]/35 font-mono text-xs text-[#E8C96A] tabular-nums"
                      >
                        {formatTicketNumber(n, 200)}
                      </span>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : !firebaseUser ? (
        <div className="bg-[#0A101D] border border-white/10 p-10 text-center space-y-4">
          <p className="text-sm text-[#CBD5E1]">
            Faça login para gerenciar seu perfil, link de indicações, créditos e chamados de suporte.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
          >
            Entrar agora
          </button>
        </div>
      ) : (
        <>
          {tab === 'profile' && <UserProfilePanel onNotify={onNotify} />}
          {tab === 'referrals' && <UserReferralsPanel data={userData} />}
          {tab === 'support' && <UserSupportPanel data={userData} onReload={loadAccount} onNotify={onNotify} />}
        </>
      )}
    </div>
  );
}
