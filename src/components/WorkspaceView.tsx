import { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  Users,
  Shield,
  Layers,
  GitBranch,
  Wallet,
  Bell,
  HelpCircle,
  FileText,
  Settings,
  CreditCard,
  UserCheck,
  ArrowLeft,
  Ticket,
  ShoppingBag,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PERMISSION_LABELS, hasPermission } from '../domain/permissions';
import {
  fetchAdminDashboardData,
  fetchUserDashboardData,
} from '../lib/majesticService';
import { SkeletonRows } from './ui/Primitives';
import {
  UserLedgerPanel,
  UserNotificationsPanel,
  UserOverviewPanel,
  UserParticipationsPanel,
  UserProfilePanel,
  UserReferralsPanel,
  UserSupportPanel,
  type UserDataBundle,
} from './workspace/UserPanels';
import {
  AdminAuditPanel,
  AdminCampaignsPanel,
  AdminOverviewPanel,
  AdminReferralsPanel,
  AdminSettingsPanel,
  AdminSupportPanel,
  type AdminDataBundle,
} from './workspace/AdminPanels';
import { AdminMercadoPagoDiagnosticsPanel } from './workspace/AdminMercadoPagoDiagnosticsPanel';
import { AdminRafflesCmsPanel } from './workspace/AdminRafflesCmsPanel';
import { AdminOrdersCmsPanel } from './workspace/AdminOrdersCmsPanel';
import { AdminUsersCmsPanel } from './workspace/AdminUsersCmsPanel';
import { AdminModeratorsCmsPanel } from './workspace/AdminModeratorsCmsPanel';

type TabId =
  | 'my_overview'
  | 'my_profile'
  | 'my_participations'
  | 'my_referrals'
  | 'my_ledger'
  | 'my_notifications'
  | 'my_support'
  | 'adm_overview'
  | 'adm_raffles'
  | 'adm_orders'
  | 'adm_users'
  | 'adm_moderators'
  | 'adm_campaigns'
  | 'adm_referrals'
  | 'adm_pix'
  | 'adm_support'
  | 'adm_audit'
  | 'adm_settings';

export function WorkspaceView({
  onBackHome,
  onNotify,
  onRafflesChanged,
}: {
  onBackHome: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onRafflesChanged?: () => void;
}) {
  const { firebaseUser, profile, role, permissions } = useAuth();
  const isStaff = role === 'superadmin' || (role === 'moderator' && permissions.length > 0);
  const [tab, setTab] = useState<TabId>(isStaff ? 'adm_raffles' : 'my_overview');
  const [loading, setLoading] = useState(true);
  const [userData, setUserData] = useState<UserDataBundle>({
    credits: { uid: '', availableCredits: 0, usedCredits: 0, earnedReferralCredits: 0 },
    ledger: [],
    participations: [],
    referrals: [],
    notifications: [],
    tickets: [],
  });
  const [adminData, setAdminData] = useState<AdminDataBundle>({
    users: [],
    moderators: [],
    campaigns: [],
    participations: [],
    referrals: [],
    tickets: [],
    auditLogs: [],
    ledger: [],
  });

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const u = await fetchUserDashboardData(firebaseUser.uid);
      setUserData(u);
      if (isStaff) {
        const a = await fetchAdminDashboardData(role, permissions);
        setAdminData(a);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao carregar painel.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, isStaff, role, permissions, onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const userNav: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'my_overview', label: 'Minha conta', icon: LayoutDashboard },
    { id: 'my_profile', label: 'Meu perfil', icon: UserCheck },
    { id: 'my_participations', label: 'Participações', icon: Layers },
    { id: 'my_referrals', label: 'Minhas indicações', icon: GitBranch },
    { id: 'my_ledger', label: 'Extrato de créditos', icon: Wallet },
    { id: 'my_notifications', label: 'Notificações', icon: Bell },
    { id: 'my_support', label: 'Suporte', icon: HelpCircle },
  ];

  const adminNavItems: { id: TabId; label: string; icon: typeof LayoutDashboard; show: boolean }[] = [
    { id: 'adm_overview', label: 'Visão geral', icon: LayoutDashboard, show: isStaff },
    { id: 'adm_raffles', label: 'Rifas (CMS)', icon: Ticket, show: hasPermission(role, permissions, 'visualizar_campanhas') || isStaff },
    { id: 'adm_orders', label: 'Pedidos da loja', icon: ShoppingBag, show: hasPermission(role, permissions, 'visualizar_pagamentos') || role === 'superadmin' },
    { id: 'adm_users', label: 'Usuários', icon: Users, show: hasPermission(role, permissions, 'visualizar_usuarios') },
    { id: 'adm_moderators', label: 'Moderadores', icon: Shield, show: role === 'superadmin' },
    { id: 'adm_campaigns', label: 'Campanhas', icon: Layers, show: hasPermission(role, permissions, 'visualizar_campanhas') },
    { id: 'adm_referrals', label: 'Indicações & Recompensas', icon: GitBranch, show: hasPermission(role, permissions, 'visualizar_participacoes') },
    { id: 'adm_pix', label: 'Mercado Pago / PIX', icon: CreditCard, show: hasPermission(role, permissions, 'visualizar_pagamentos') },
    { id: 'adm_support', label: 'Suporte', icon: HelpCircle, show: hasPermission(role, permissions, 'responder_suporte') },
    { id: 'adm_audit', label: 'Auditoria', icon: FileText, show: role === 'superadmin' },
    { id: 'adm_settings', label: 'Configurações', icon: Settings, show: role === 'superadmin' },
  ];
  const adminNav = adminNavItems.filter((item) => item.show);

  const handleCopyRef = async () => {
    const link = `${window.location.origin}/indicar/${profile?.referralCode || 'CODIGO'}`;
    try {
      await navigator.clipboard.writeText(link);
      onNotify('success', 'Link exclusivo copiado.');
    } catch {
      onNotify('error', 'Não foi possível copiar o link.');
    }
  };

  const titleMap: Record<TabId, string> = {
    my_overview: 'Minha conta',
    my_profile: 'Meu perfil',
    my_participations: 'Minhas participações',
    my_referrals: 'Minhas indicações',
    my_ledger: 'Extrato de créditos',
    my_notifications: 'Notificações',
    my_support: 'Suporte',
    adm_overview: role === 'superadmin' ? 'Painel do Superadmin' : 'Painel do Moderador',
    adm_raffles: 'Gerenciamento de rifas',
    adm_orders: 'Pedidos e reservas',
    adm_users: 'Gestão de usuários',
    adm_moderators: 'Moderadores e permissões',
    adm_campaigns: 'Gestão de campanhas',
    adm_referrals: 'Indicações e recompensas',
    adm_pix: 'Diagnóstico Mercado Pago / PIX',
    adm_support: 'Atendimento de suporte',
    adm_audit: 'Auditoria imutável',
    adm_settings: 'Configurações gerais',
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-10 py-8 flex flex-col lg:flex-row gap-8">
      <aside className="w-full lg:w-64 shrink-0 space-y-6">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#E8C96A] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar à vitrine</span>
        </button>

        {adminNav.length > 0 && (
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-[#E8C96A] mb-2 px-2">
              {role === 'superadmin' ? 'Administração' : 'Moderação'}
            </p>
            <nav className="space-y-1">
              {adminNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-left transition-colors cursor-pointer whitespace-nowrap ${
                      tab === item.id
                        ? 'bg-[#D4AF37] text-[#05070B]'
                        : 'text-[#CBD5E1] hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#94A3B8] mb-2 px-2">
            Área pessoal
          </p>
          <nav className="space-y-1">
            {userNav.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-left transition-colors cursor-pointer whitespace-nowrap ${
                    tab === item.id
                      ? 'bg-[#D4AF37] text-[#05070B]'
                      : 'text-[#CBD5E1] hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {role === 'moderator' && (
          <div className="bg-[#0A101D] border border-white/10 p-4 text-xs text-[#94A3B8]">
            <p className="font-semibold text-[#F8FAFC] mb-1.5">Permissões ativas</p>
            <p>{permissions.map((p) => PERMISSION_LABELS[p]).join(', ') || 'Nenhuma'}</p>
          </div>
        )}
      </aside>

      <main className="flex-1 min-w-0">
        <div className="mb-6 pb-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-3xl md:text-4xl text-[#F8FAFC]">{titleMap[tab]}</h1>
          <span className="text-xs text-[#94A3B8] font-mono">
            {profile?.displayName || firebaseUser?.email} · {role.toUpperCase()}
          </span>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : (
          <>
            {tab === 'my_overview' && <UserOverviewPanel data={userData} onCopyReferral={handleCopyRef} />}
            {tab === 'my_profile' && <UserProfilePanel onNotify={onNotify} />}
            {tab === 'my_participations' && <UserParticipationsPanel data={userData} />}
            {tab === 'my_referrals' && <UserReferralsPanel data={userData} />}
            {tab === 'my_ledger' && <UserLedgerPanel data={userData} />}
            {tab === 'my_notifications' && <UserNotificationsPanel data={userData} onReload={loadData} />}
            {tab === 'my_support' && <UserSupportPanel data={userData} onReload={loadData} onNotify={onNotify} />}
            {tab === 'adm_overview' && isStaff && <AdminOverviewPanel data={adminData} onReload={loadData} onNotify={onNotify} />}
            {tab === 'adm_raffles' && isStaff && (
              <AdminRafflesCmsPanel
                onNotify={onNotify}
                onRafflesChanged={onRafflesChanged}
                onOpenOrders={
                  hasPermission(role, permissions, 'visualizar_pagamentos') || role === 'superadmin'
                    ? () => setTab('adm_orders')
                    : undefined
                }
              />
            )}
            {tab === 'adm_orders' && (hasPermission(role, permissions, 'visualizar_pagamentos') || role === 'superadmin') && (
              <AdminOrdersCmsPanel onNotify={onNotify} />
            )}
            {tab === 'adm_users' && hasPermission(role, permissions, 'visualizar_usuarios') && (
              <AdminUsersCmsPanel users={adminData.users} onReload={loadData} onNotify={onNotify} />
            )}
            {tab === 'adm_moderators' && role === 'superadmin' && (
              <AdminModeratorsCmsPanel
                users={adminData.users}
                moderators={adminData.moderators}
                onReload={loadData}
                onNotify={onNotify}
              />
            )}
            {tab === 'adm_campaigns' && hasPermission(role, permissions, 'visualizar_campanhas') && <AdminCampaignsPanel data={adminData} onReload={loadData} onNotify={onNotify} />}
            {tab === 'adm_referrals' && hasPermission(role, permissions, 'visualizar_participacoes') && <AdminReferralsPanel data={adminData} onReload={loadData} onNotify={onNotify} />}
            {tab === 'adm_pix' && hasPermission(role, permissions, 'visualizar_pagamentos') && (
              <AdminMercadoPagoDiagnosticsPanel onNotify={onNotify} />
            )}
            {tab === 'adm_support' && hasPermission(role, permissions, 'responder_suporte') && <AdminSupportPanel data={adminData} onReload={loadData} onNotify={onNotify} />}
            {tab === 'adm_audit' && role === 'superadmin' && <AdminAuditPanel data={adminData} />}
            {tab === 'adm_settings' && role === 'superadmin' && <AdminSettingsPanel onNotify={onNotify} />}
          </>
        )}
      </main>
    </div>
  );
}
