import { useState, type FormEvent } from 'react';
import { Copy, Check, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  createSupportTicket,
  formatFirestoreDate,
  markNotificationRead,
  updateOwnProfile,
  type CreditAccountRecord,
  type CreditLedgerRecord,
  type NotificationRecord,
  type ParticipationRecord,
  type ReferralRecord,
  type SupportTicketRecord,
} from '../../lib/majesticService';
import { CAMPAIGN_MODALITY_LABELS } from '../../domain/campaigns';
import { REFERRAL_STATUS_LABELS } from '../../domain/referrals';
import { InlineStatus } from '../ui/Primitives';

export interface UserDataBundle {
  credits: CreditAccountRecord;
  ledger: CreditLedgerRecord[];
  participations: ParticipationRecord[];
  referrals: ReferralRecord[];
  notifications: NotificationRecord[];
  tickets: SupportTicketRecord[];
}

export function UserOverviewPanel({
  data,
  onCopyReferral,
}: {
  data: UserDataBundle;
  onCopyReferral: () => void;
}) {
  const { profile, role } = useAuth();
  const [copied, setCopied] = useState(false);
  const referralLink = `${window.location.origin}/indicar/${profile?.referralCode || 'CODIGO'}`;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-white/10 divide-y sm:divide-y-0 sm:divide-x divide-white/10 bg-[#0A101D]">
        <div className="p-6">
          <p className="text-xs text-[#94A3B8]">Créditos disponíveis</p>
          <p className="font-display text-3xl text-[#E8C96A] tabular-nums mt-1">
            {data.credits.availableCredits}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-[#94A3B8]">Créditos utilizados</p>
          <p className="font-display text-3xl text-[#F8FAFC] tabular-nums mt-1">
            {data.credits.usedCredits}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-[#94A3B8]">Participações</p>
          <p className="font-display text-3xl text-[#F8FAFC] tabular-nums mt-1">
            {data.participations.length}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-[#94A3B8]">Indicações válidas</p>
          <p className="font-display text-3xl text-[#F8FAFC] tabular-nums mt-1">
            {data.referrals.filter((r) => r.status === 'granted' || r.status === 'validated').length}
          </p>
        </div>
      </div>

      <div className="bg-[#0A101D] border border-white/10 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-[#94A3B8] mb-1">Seu link exclusivo de indicação</p>
          <p className="font-mono text-sm text-[#E8C96A] truncate">{referralLink}</p>
          <p className="text-xs text-[#64748B] mt-1">
            Papel da conta: <span className="text-[#CBD5E1] capitalize">{role}</span> · Créditos não monetários
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onCopyReferral();
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'Copiado' : 'Copiar link'}</span>
        </button>
      </div>
    </div>
  );
}

export function UserProfilePanel({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, profile, privateInfo, refreshProfile, signOut } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    try {
      await updateOwnProfile(firebaseUser.uid, displayName, phone);
      await refreshProfile();
      onNotify('success', 'Perfil atualizado com sucesso.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar perfil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <form onSubmit={handleSave} className="bg-[#0A101D] border border-white/10 p-6 space-y-4">
        <h3 className="font-display text-2xl text-[#F8FAFC] mb-2">Meus dados cadastrais</h3>
        <div>
          <label htmlFor="profile-name" className="block text-xs text-[#CBD5E1] mb-1.5">Nome completo</label>
          <input
            id="profile-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
        <div>
          <label className="block text-xs text-[#CBD5E1] mb-1.5">E-mail (protegido)</label>
          <input
            type="email"
            disabled
            value={privateInfo?.email || firebaseUser?.email || ''}
            className="w-full px-3.5 py-2.5 bg-[#05070B]/60 border border-white/10 text-sm text-[#94A3B8] cursor-not-allowed"
          />
        </div>
        <div>
          <label htmlFor="profile-phone" className="block text-xs text-[#CBD5E1] mb-1.5">Telefone</label>
          <input
            id="profile-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Salvando...' : 'Salvar alterações'}
          </button>
          <button
            type="button"
            onClick={() => signOut()}
            className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/15 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Encerrar sessão</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function UserParticipationsPanel({ data }: { data: UserDataBundle }) {
  if (data.participations.length === 0) {
    return (
      <div className="bg-[#0A101D] border border-white/10 p-10 text-center">
        <p className="text-sm text-[#CBD5E1]">Você ainda não possui participações registradas.</p>
        <p className="text-xs text-[#94A3B8] mt-1">Explore as campanhas publicadas para participar.</p>
      </div>
    );
  }
  return (
    <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
          <tr>
            <th className="px-5 py-3 font-medium">Campanha</th>
            <th className="px-5 py-3 font-medium">Modalidade</th>
            <th className="px-5 py-3 font-medium text-right">Créditos</th>
            <th className="px-5 py-3 font-medium">Status</th>
            <th className="px-5 py-3 font-medium">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {data.participations.map((p) => (
            <tr key={p.id} className="hover:bg-white/[0.02]">
              <td className="px-5 py-3 text-[#F8FAFC]">{p.campaignTitle}</td>
              <td className="px-5 py-3 text-xs text-[#94A3B8]">{CAMPAIGN_MODALITY_LABELS[p.modality]}</td>
              <td className="px-5 py-3 text-right font-mono tabular-nums text-[#E8C96A]">{p.creditsUsed}</td>
              <td className="px-5 py-3">
                <InlineStatus tone={p.status === 'confirmed' ? 'success' : 'danger'} label={p.status === 'confirmed' ? 'Confirmada' : 'Cancelada'} />
              </td>
              <td className="px-5 py-3 text-xs text-[#94A3B8] tabular-nums">{formatFirestoreDate(p.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UserReferralsPanel({ data }: { data: UserDataBundle }) {
  return (
    <div className="space-y-6">
      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3 font-medium">Campanha</th>
              <th className="px-5 py-3 font-medium">Código</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium text-right">Recompensa</th>
              <th className="px-5 py-3 font-medium">Data</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {data.referrals.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                  Nenhuma indicação registrada até o momento. Compartilhe seu link exclusivo.
                </td>
              </tr>
            ) : (
              data.referrals.map((ref) => (
                <tr key={ref.id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3 font-mono text-xs text-[#CBD5E1]">{ref.campaignId}</td>
                  <td className="px-5 py-3 font-mono text-xs text-[#E8C96A]">{ref.referralCode}</td>
                  <td className="px-5 py-3">
                    <InlineStatus
                      tone={ref.status === 'granted' ? 'success' : ref.status === 'reversed' ? 'danger' : 'warning'}
                      label={REFERRAL_STATUS_LABELS[ref.status]}
                    />
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#E8C96A]">
                    +{ref.rewardCredits}
                  </td>
                  <td className="px-5 py-3 text-xs text-[#94A3B8] tabular-nums">{formatFirestoreDate(ref.createdAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function UserLedgerPanel({ data }: { data: UserDataBundle }) {
  return (
    <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
          <tr>
            <th className="px-5 py-3 font-medium">Descrição</th>
            <th className="px-5 py-3 font-medium">Origem</th>
            <th className="px-5 py-3 font-medium text-right">Movimento</th>
            <th className="px-5 py-3 font-medium text-right">Saldo após</th>
            <th className="px-5 py-3 font-medium">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {data.ledger.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                Nenhuma movimentação registrada no ledger.
              </td>
            </tr>
          ) : (
            data.ledger.map((item) => (
              <tr key={item.id} className="hover:bg-white/[0.02]">
                <td className="px-5 py-3 text-[#F8FAFC]">{item.description}</td>
                <td className="px-5 py-3 text-xs text-[#94A3B8]">{item.origin}</td>
                <td className={`px-5 py-3 text-right font-mono tabular-nums ${item.delta >= 0 ? 'text-[#E8C96A]' : 'text-rose-300'}`}>
                  {item.delta >= 0 ? `+${item.delta}` : item.delta}
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums text-[#F8FAFC]">{item.balanceAfter}</td>
                <td className="px-5 py-3 text-xs text-[#94A3B8] tabular-nums">{formatFirestoreDate(item.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function UserNotificationsPanel({
  data,
  onReload,
}: {
  data: UserDataBundle;
  onReload: () => void;
}) {
  if (data.notifications.length === 0) {
    return (
      <div className="bg-[#0A101D] border border-white/10 p-10 text-center text-xs text-[#94A3B8]">
        Sem notificações pendentes.
      </div>
    );
  }
  return (
    <div className="divide-y divide-white/10 bg-[#0A101D] border border-white/10">
      {data.notifications.map((n) => (
        <div key={n.id} className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#F8FAFC]">{n.title}</p>
            <p className="text-xs text-[#94A3B8] mt-1">{n.message}</p>
            <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">{formatFirestoreDate(n.createdAt)}</p>
          </div>
          {!n.read && (
            <button
              type="button"
              onClick={async () => {
                await markNotificationRead(n.id);
                onReload();
              }}
              className="text-xs text-[#E8C96A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Marcar como lida
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function UserSupportPanel({
  data,
  onReload,
  onNotify,
}: {
  data: UserDataBundle;
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser } = useAuth();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSending(true);
    try {
      await createSupportTicket(firebaseUser.uid, subject, message);
      setSubject('');
      setMessage('');
      onNotify('success', 'Solicitação enviada à equipe de suporte.');
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao enviar solicitação.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="bg-[#0A101D] border border-white/10 p-6 space-y-4 max-w-2xl">
        <h3 className="font-display text-2xl text-[#F8FAFC]">Abrir chamado de suporte</h3>
        <div>
          <label htmlFor="tkt-subject" className="block text-xs text-[#CBD5E1] mb-1.5">Assunto</label>
          <input
            id="tkt-subject"
            type="text"
            required
            minLength={3}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
        <div>
          <label htmlFor="tkt-msg" className="block text-xs text-[#CBD5E1] mb-1.5">Mensagem</label>
          <textarea
            id="tkt-msg"
            rows={4}
            required
            minLength={10}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
        <button
          type="submit"
          disabled={sending}
          className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-60"
        >
          {sending ? 'Enviando...' : 'Enviar chamado'}
        </button>
      </form>

      <div className="bg-[#0A101D] border border-white/10 divide-y divide-white/10">
        {data.tickets.length === 0 ? (
          <p className="p-6 text-xs text-[#94A3B8]">Nenhum chamado aberto por você.</p>
        ) : (
          data.tickets.map((t) => (
            <div key={t.id} className="p-5 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-semibold text-[#F8FAFC]">{t.subject}</p>
                <InlineStatus tone={t.status === 'resolved' ? 'success' : 'warning'} label={t.status} />
              </div>
              <p className="text-xs text-[#CBD5E1]">{t.message}</p>
              {t.response && (
                <div className="pt-2 mt-2 border-t border-white/10 text-xs text-[#E8C96A]">
                  Resposta: {t.response}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
