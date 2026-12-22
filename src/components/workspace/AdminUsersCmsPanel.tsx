import { useEffect, useMemo, useState } from 'react';
import { Ban, CheckCircle2, Eye, Search, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { hasPermission } from '../../domain/permissions';
import { formatBrlFromCents } from '../../domain/raffles';
import {
  fetchUserDetailHistoryAdmin,
  fetchUserPrivateInfoAdmin,
  formatFirestoreDate,
  setUserStatusAdmin,
  type ParticipationRecord,
  type PersistedRaffleOrderRecord,
  type ReferralRecord,
  type UserPrivateRecord,
  type UserProfileRecord,
} from '../../lib/majesticService';
import { InlineStatus, Modal, SkeletonRows } from '../ui/Primitives';

interface UserHistoryBundle {
  orders: PersistedRaffleOrderRecord[];
  participations: ParticipationRecord[];
  referrals: ReferralRecord[];
}

export function AdminUsersCmsPanel({
  users,
  onReload,
  onNotify,
}: {
  users: UserProfileRecord[];
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role, permissions } = useAuth();
  const canBlock = hasPermission(role, permissions, 'bloquear_usuarios');
  const actorRole: 'superadmin' | 'moderator' = role === 'superadmin' ? 'superadmin' : 'moderator';

  const [privateMap, setPrivateMap] = useState<Record<string, UserPrivateRecord | null>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [selectedUser, setSelectedUser] = useState<UserProfileRecord | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState<UserHistoryBundle>({
    orders: [],
    participations: [],
    referrals: [],
  });
  const [confirmToggle, setConfirmToggle] = useState<UserProfileRecord | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const loadPriv = async () => {
      const entries = await Promise.all(
        users.map(async (u) => [u.uid, await fetchUserPrivateInfoAdmin(u.uid)] as const),
      );
      if (active) {
        setPrivateMap(Object.fromEntries(entries));
      }
    };
    if (users.length > 0) loadPriv();
    return () => {
      active = false;
    };
  }, [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && u.status !== 'active') return false;
      if (statusFilter === 'blocked' && u.status === 'active') return false;
      if (!q) return true;
      const priv = privateMap[u.uid];
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        u.referralCode.toLowerCase().includes(q) ||
        (priv?.email || '').toLowerCase().includes(q) ||
        (priv?.phone || '').toLowerCase().includes(q)
      );
    });
  }, [users, privateMap, search, statusFilter]);

  const openDetails = async (user: UserProfileRecord) => {
    setSelectedUser(user);
    setHistoryLoading(true);
    try {
      const res = await fetchUserDetailHistoryAdmin(user.uid);
      setHistory(res);
    } catch {
      onNotify('error', 'Erro ao carregar histórico do usuário.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!firebaseUser || !confirmToggle) return;
    const nextStatus = confirmToggle.status === 'active' ? 'blocked' : 'active';
    setBusy(true);
    try {
      await setUserStatusAdmin(
        firebaseUser.uid,
        actorRole,
        confirmToggle.uid,
        confirmToggle.displayName,
        nextStatus,
      );
      onNotify(
        'success',
        nextStatus === 'blocked'
          ? `Conta "${confirmToggle.displayName}" bloqueada e registrada em auditoria.`
          : `Conta "${confirmToggle.displayName}" reativada com sucesso.`,
      );
      setConfirmToggle(null);
      if (selectedUser?.uid === confirmToggle.uid) {
        setSelectedUser({ ...selectedUser, status: nextStatus });
      }
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar status da conta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome, e-mail, telefone ou UID..."
              aria-label="Buscar usuário"
              className="pl-9 pr-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC] w-72 focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'blocked')}
            aria-label="Filtrar status da conta"
            className="px-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          >
            <option value="all">Todas as contas</option>
            <option value="active">Ativas</option>
            <option value="blocked">Bloqueadas / Suspensas</option>
          </select>
        </div>
        <p className="text-xs text-[#94A3B8] tabular-nums">
          {filtered.length} de {users.length} usuário(s)
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#0A101D] border border-white/10 p-10 text-center text-xs text-[#94A3B8]">
          Nenhum usuário encontrado com os critérios informados.
        </div>
      ) : (
        <div className="overflow-x-auto border border-white/10 bg-[#0A101D]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#05070B] border-b border-white/10 text-[#94A3B8] uppercase tracking-[0.12em] text-[11px]">
              <tr>
                <th className="py-3 px-4">Usuário</th>
                <th className="py-3 px-4">E-mail / Telefone</th>
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Cadastro</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filtered.map((u) => {
                const priv = privateMap[u.uid];
                const isActive = u.status === 'active';
                return (
                  <tr key={u.uid} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-4">
                      <p className="text-sm font-medium text-[#F8FAFC]">{u.displayName}</p>
                      <p className="font-mono text-[10px] text-[#64748B] truncate max-w-[180px]">{u.uid}</p>
                    </td>
                    <td className="py-3.5 px-4 text-[#CBD5E1]">
                      <p>{priv?.email || 'Restrito'}</p>
                      {priv?.phone && <p className="text-[11px] text-[#94A3B8]">{priv.phone}</p>}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[#E8C96A]">{u.referralCode}</td>
                    <td className="py-3.5 px-4">
                      <InlineStatus
                        tone={isActive ? 'success' : 'danger'}
                        label={isActive ? 'Ativo' : 'Bloqueado'}
                      />
                    </td>
                    <td className="py-3.5 px-4 text-[#94A3B8] whitespace-nowrap">
                      {formatFirestoreDate(u.createdAt)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openDetails(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-white/15 text-[11px] text-[#F8FAFC] hover:border-[#D4AF37] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Perfil</span>
                        </button>
                        {canBlock && (
                          <button
                            type="button"
                            onClick={() => setConfirmToggle(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 border text-[11px] cursor-pointer ${
                              isActive
                                ? 'border-rose-400/35 text-rose-300 hover:bg-rose-500/10'
                                : 'border-[#D4AF37]/40 text-[#E8C96A] hover:bg-[#D4AF37]/10'
                            }`}
                          >
                            {isActive ? (
                              <>
                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Bloquear</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Desbloquear</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Profile Detail Modal */}
      <Modal
        open={Boolean(selectedUser)}
        title={selectedUser ? `Perfil: ${selectedUser.displayName}` : 'Perfil do usuário'}
        onClose={() => setSelectedUser(null)}
        maxWidth="max-w-3xl"
      >
        {selectedUser && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-white/10 pb-4 text-xs">
              <div>
                <p className="text-[#94A3B8]">UID</p>
                <p className="font-mono text-[#F8FAFC] break-all">{selectedUser.uid}</p>
              </div>
              <div>
                <p className="text-[#94A3B8]">E-mail privado</p>
                <p className="text-[#F8FAFC]">{privateMap[selectedUser.uid]?.email || 'Não disponível'}</p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Telefone</p>
                <p className="text-[#F8FAFC]">{privateMap[selectedUser.uid]?.phone || 'Não informado'}</p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Data de cadastro</p>
                <p className="text-[#F8FAFC]">{formatFirestoreDate(selectedUser.createdAt)}</p>
              </div>
            </div>

            {historyLoading ? (
              <SkeletonRows rows={4} />
            ) : (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#E8C96A] mb-2">
                    Pedidos de rifas ({history.orders.length})
                  </h3>
                  {history.orders.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">Nenhum pedido vinculado a esta conta.</p>
                  ) : (
                    <div className="space-y-2">
                      {history.orders.map((o) => (
                        <div
                          key={o.id}
                          className="p-3 bg-[#05070B] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="text-[#F8FAFC] font-medium">{o.raffleTitle}</p>
                            <p className="text-[11px] font-mono text-[#94A3B8]">
                              {o.id} · {o.numbers.length} número(s) · {formatFirestoreDate(o.createdAt)}
                            </p>
                          </div>
                          <span className="font-mono text-[#E8C96A] tabular-nums">
                            {formatBrlFromCents(o.totalCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#E8C96A] mb-2">
                    Participações ({history.participations.length})
                  </h3>
                  {history.participations.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">Sem participações em campanhas.</p>
                  ) : (
                    <div className="space-y-2">
                      {history.participations.map((p) => (
                        <div
                          key={p.id}
                          className="p-3 bg-[#05070B] border border-white/10 flex justify-between text-xs"
                        >
                          <span className="text-[#F8FAFC]">{p.campaignTitle}</span>
                          <span className="text-[#94A3B8]">{formatFirestoreDate(p.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#E8C96A] mb-2">
                    Indicações realizadas ({history.referrals.length})
                  </h3>
                  {history.referrals.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">Nenhuma indicação registrada.</p>
                  ) : (
                    <div className="space-y-2">
                      {history.referrals.map((r) => (
                        <div
                          key={r.id}
                          className="p-3 bg-[#05070B] border border-white/10 flex justify-between text-xs"
                        >
                          <span className="font-mono text-[#CBD5E1]">{r.referralCode}</span>
                          <span className="text-[#94A3B8]">{r.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-4 text-[11px] text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-[#D4AF37]" aria-hidden="true" />
                <span>Contas com histórico não são excluídas permanentemente (use Bloquear).</span>
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Block / Unblock Modal */}
      <Modal
        open={Boolean(confirmToggle)}
        title={confirmToggle?.status === 'active' ? 'Bloquear conta de usuário' : 'Reativar conta de usuário'}
        onClose={() => setConfirmToggle(null)}
        maxWidth="max-w-lg"
      >
        {confirmToggle && (
          <div className="space-y-5">
            <p className="text-sm text-[#CBD5E1] leading-relaxed">
              {confirmToggle.status === 'active'
                ? `Confirmar bloqueio de "${confirmToggle.displayName}"? A ação será gravada no log de auditoria imutável.`
                : `Confirmar desbloqueio e reativação da conta "${confirmToggle.displayName}"?`}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmToggle(null)}
                className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmToggle}
                className={`px-5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  confirmToggle.status === 'active'
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-[#D4AF37] text-[#05070B] hover:bg-[#E8C96A]'
                }`}
              >
                {busy ? 'Processando...' : confirmToggle.status === 'active' ? 'Confirmar bloqueio' : 'Reativar conta'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
