import { useState, useEffect, type FormEvent } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Download, Plus } from 'lucide-react';
import {
  ALL_PERMISSIONS,
  MODERATOR_PRESETS,
  PERMISSION_LABELS,
  type ModeratorPermission,
  type ModeratorPresetId,
} from '../../domain/permissions';
import {
  CAMPAIGN_STATUS_LABELS,
  type CampaignEntity,
  type CampaignModality,
  type CampaignStatus,
} from '../../domain/campaigns';
import { REFERRAL_STATUS_LABELS } from '../../domain/referrals';
import { buildCsvDocument } from '../../domain/security';
import {
  formatFirestoreDate,
  saveBrandingSettings,
  saveModeratorPermissions,
  seedInitialCampaigns,
  upsertCampaign,
  validateAndGrantReferralReward,
  respondSupportTicket,
  type AuditLogRecord,
  type CreditLedgerRecord,
  type ModeratorPermissionRecord,
  type ParticipationRecord,
  type ReferralRecord,
  type SupportTicketRecord,
  type UserProfileRecord,
} from '../../lib/majesticService';
import { useAuth } from '../../context/AuthContext';
import { InlineStatus, Modal } from '../ui/Primitives';

export interface AdminDataBundle {
  users: UserProfileRecord[];
  moderators: ModeratorPermissionRecord[];
  campaigns: CampaignEntity[];
  participations: ParticipationRecord[];
  referrals: ReferralRecord[];
  tickets: SupportTicketRecord[];
  auditLogs: AuditLogRecord[];
  ledger: CreditLedgerRecord[];
}

function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  const csv = buildCsvDocument(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminOverviewPanel({
  data,
  onReload,
  onNotify,
}: {
  data: AdminDataBundle;
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role } = useAuth();
  const [seeding, setSeeding] = useState(false);

  const statusCounts = Object.keys(CAMPAIGN_STATUS_LABELS).map((status) => ({
    name: CAMPAIGN_STATUS_LABELS[status as CampaignStatus],
    total: data.campaigns.filter((c) => c.status === status).length,
  })).filter((item) => item.total > 0);

  const handleSeed = async () => {
    if (!firebaseUser || role !== 'superadmin') return;
    setSeeding(true);
    try {
      const added = await seedInitialCampaigns(firebaseUser.uid);
      onNotify('success', `${added} campanha(s) inicial(is) gravada(s) no Firestore.`);
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao gravar campanhas iniciais.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-white/10 divide-y lg:divide-y-0 lg:divide-x divide-white/10 bg-[#0A101D]">
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Usuários cadastrados</p>
          <p className="font-display text-3xl text-[#F8FAFC] tabular-nums mt-1">{data.users.length}</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Moderadores ativos</p>
          <p className="font-display text-3xl text-[#F8FAFC] tabular-nums mt-1">
            {data.moderators.filter((m) => m.active).length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Campanhas publicadas</p>
          <p className="font-display text-3xl text-[#E8C96A] tabular-nums mt-1">
            {data.campaigns.filter((c) => c.status === 'published').length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Indicações registradas</p>
          <p className="font-display text-3xl text-[#F8FAFC] tabular-nums mt-1">{data.referrals.length}</p>
        </div>
      </div>

      {role === 'superadmin' && data.campaigns.length === 0 && (
        <div className="bg-[#0A101D] border border-[#D4AF37]/30 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#F8FAFC]">Banco de campanhas vazio</p>
            <p className="text-xs text-[#94A3B8] mt-1">
              Grave o catálogo inicial de 4 campanhas no Firestore para começar a gerenciá-las ao vivo.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSeed}
            disabled={seeding}
            className="px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {seeding ? 'Gravando...' : 'Carregar campanhas iniciais'}
          </button>
        </div>
      )}

      <div className="bg-[#0A101D] border border-white/10 p-6">
        <h3 className="font-display text-2xl text-[#F8FAFC] mb-4">Campanhas por status</h3>
        {statusCounts.length === 0 ? (
          <p className="text-xs text-[#94A3B8] py-8 text-center">
            Cadastre ou carregue campanhas para visualizar a distribuição gráfica.
          </p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusCounts}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#05070B', borderColor: '#D4AF37', fontSize: 12 }}
                />
                <Bar dataKey="total" fill="#D4AF37" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminCampaignsPanel({
  data,
  onReload,
  onNotify,
}: {
  data: AdminDataBundle;
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role } = useAuth();
  const [editing, setEditing] = useState<Partial<CampaignEntity> | null>(null);
  const [saving, setSaving] = useState(false);

  const openNew = () =>
    setEditing({
      title: '',
      description: '',
      category: 'Institucional',
      modality: 'corporate_award',
      status: 'draft',
      imageUrl: '/src/assets/images/campaign_corporate_awards_1797893794346.jpg',
      regulationText: 'Participação gratuita conforme regulamento interno aprovado.',
      startDate: '2026-12-21',
      endDate: '2027-03-31',
      maxParticipants: 500,
      isPublic: false,
      complianceApproved: false,
      paymentsEnabled: false,
      referralEnabled: true,
      referralCreditsPerValid: 5,
      referralMaxPerUser: 20,
      referralMaxTotal: 1000,
      referralValidationRule: 'Cadastro confirmado com e-mail verificado.',
    });

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !editing) return;
    setSaving(true);
    try {
      await upsertCampaign(firebaseUser.uid, role === 'superadmin' ? 'superadmin' : 'moderator', {
        id: editing.id,
        title: editing.title || '',
        description: editing.description || '',
        category: editing.category || 'Institucional',
        modality: (editing.modality || 'corporate_award') as CampaignModality,
        status: (editing.status || 'draft') as CampaignStatus,
        imageUrl: editing.imageUrl || '',
        regulationText: editing.regulationText || '',
        startDate: editing.startDate || '',
        endDate: editing.endDate || '',
        maxParticipants: Number(editing.maxParticipants) || 100,
        isPublic: Boolean(editing.isPublic),
        complianceApproved: Boolean(editing.complianceApproved),
        paymentsEnabled: Boolean(editing.paymentsEnabled && editing.complianceApproved),
        referralEnabled: Boolean(editing.referralEnabled),
        referralCreditsPerValid: Number(editing.referralCreditsPerValid) || 0,
        referralMaxPerUser: Number(editing.referralMaxPerUser) || 0,
        referralMaxTotal: Number(editing.referralMaxTotal) || 0,
        referralValidationRule: editing.referralValidationRule || '',
      });
      onNotify('success', 'Campanha salva com sucesso.');
      setEditing(null);
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar campanha.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-[#94A3B8]">
          Ative ou desative indicações e ajuste créditos de forma independente por campanha.
        </p>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Nova campanha</span>
        </button>
      </div>

      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3 font-medium">Campanha</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Indicação</th>
              <th className="px-5 py-3 font-medium text-right">Créditos/Ind.</th>
              <th className="px-5 py-3 font-medium">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {data.campaigns.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                  Nenhuma campanha persistida no Firestore ainda.
                </td>
              </tr>
            ) : (
              data.campaigns.map((camp) => (
                <tr key={camp.id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3">
                    <p className="text-[#F8FAFC] font-medium">{camp.title}</p>
                    <p className="text-xs text-[#64748B] font-mono">{camp.slug}</p>
                  </td>
                  <td className="px-5 py-3">
                    <InlineStatus
                      tone={camp.status === 'published' ? 'success' : 'warning'}
                      label={CAMPAIGN_STATUS_LABELS[camp.status]}
                    />
                  </td>
                  <td className="px-5 py-3 text-xs text-[#CBD5E1]">
                    {camp.referralEnabled ? 'Ativa' : 'Desativada'}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#E8C96A]">
                    {camp.referralEnabled ? `+${camp.referralCreditsPerValid}` : '—'}
                  </td>
                  <td className="px-5 py-3">
                    <button
                      type="button"
                      onClick={() => setEditing(camp)}
                      className="text-xs text-[#E8C96A] hover:underline cursor-pointer"
                    >
                      Editar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(editing)}
        title={editing?.id ? 'Editar campanha' : 'Nova campanha'}
        onClose={() => setEditing(null)}
        maxWidth="max-w-2xl"
      >
        {editing && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs text-[#CBD5E1] mb-1">Título</label>
                <input
                  required
                  minLength={3}
                  value={editing.title || ''}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-[#CBD5E1] mb-1">Descrição</label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={editing.description || ''}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Status</label>
                <select
                  value={editing.status || 'draft'}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value as CampaignStatus })}
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
                >
                  {Object.entries(CAMPAIGN_STATUS_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Modalidade</label>
                <select
                  value={editing.modality || 'corporate_award'}
                  onChange={(e) => setEditing({ ...editing, modality: e.target.value as CampaignModality })}
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
                >
                  <option value="internal_free">Participação interna gratuita</option>
                  <option value="corporate_award">Premiação corporativa verificada</option>
                  <option value="institutional_verified">Modalidade institucional autorizada</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Créditos por indicação válida</label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={editing.referralCreditsPerValid ?? 0}
                  onChange={(e) =>
                    setEditing({ ...editing, referralCreditsPerValid: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Limite por usuário</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={editing.referralMaxPerUser ?? 0}
                  onChange={(e) =>
                    setEditing({ ...editing, referralMaxPerUser: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-2 text-xs text-[#CBD5E1]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.referralEnabled)}
                  onChange={(e) => setEditing({ ...editing, referralEnabled: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
                <span>Ativar indicações</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.isPublic)}
                  onChange={(e) => setEditing({ ...editing, isPublic: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
                <span>Visível na vitrine pública</span>
              </label>
              {role === 'superadmin' && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.complianceApproved)}
                    onChange={(e) => setEditing({ ...editing, complianceApproved: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>Documentação aprovada</span>
                </label>
              )}
            </div>

            <div className="pt-4 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
              >
                {saving ? 'Salvando...' : 'Salvar campanha'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function AdminModeratorsPanel({
  data,
  onReload,
  onNotify,
}: {
  data: AdminDataBundle;
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser } = useAuth();
  const [uid, setUid] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [preset, setPreset] = useState<ModeratorPresetId>('basic');
  const [selectedPerms, setSelectedPerms] = useState<ModeratorPermission[]>([
    ...MODERATOR_PRESETS[0].permissions,
  ]);
  const [saving, setSaving] = useState(false);

  const applyPreset = (presetId: ModeratorPresetId) => {
    setPreset(presetId);
    const found = MODERATOR_PRESETS.find((p) => p.id === presetId);
    if (found) setSelectedPerms([...found.permissions]);
  };

  const togglePerm = (perm: ModeratorPermission) => {
    setPreset('custom');
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    try {
      await saveModeratorPermissions(firebaseUser.uid, {
        uid: uid.trim(),
        displayName: displayName.trim(),
        email: email.trim(),
        profilePreset: preset,
        permissions: selectedPerms,
        active: true,
      });
      setUid('');
      setDisplayName('');
      setEmail('');
      onNotify('success', 'Moderador configurado e auditado.');
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao configurar moderador.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleSave} className="bg-[#0A101D] border border-white/10 p-6 space-y-5">
        <h3 className="font-display text-2xl text-[#F8FAFC]">Cadastrar ou atualizar moderador</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-[#CBD5E1] mb-1">UID do usuário</label>
            <input
              required
              pattern="^[a-zA-Z0-9_\-]+$"
              value={uid}
              onChange={(e) => setUid(e.target.value)}
              placeholder="uid-do-firebase"
              className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-[#CBD5E1] mb-1">Nome</label>
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Nome do moderador"
              className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#CBD5E1] mb-1">E-mail</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="mod@majestic.app"
              className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {MODERATOR_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`px-3 py-1.5 text-xs border cursor-pointer transition-colors ${
                preset === p.id
                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#E8C96A]'
                  : 'border-white/10 text-[#94A3B8] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
          {ALL_PERMISSIONS.map((perm) => (
            <label key={perm} className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={selectedPerms.includes(perm)}
                onChange={() => togglePerm(perm)}
                className="accent-[#D4AF37]"
              />
              <span>{PERMISSION_LABELS[perm]}</span>
            </label>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
        >
          {saving ? 'Salvando...' : 'Salvar permissões'}
        </button>
      </form>

      <div className="bg-[#0A101D] border border-white/10 divide-y divide-white/10">
        {data.moderators.length === 0 ? (
          <p className="p-6 text-xs text-[#94A3B8]">Nenhum moderador cadastrado.</p>
        ) : (
          data.moderators.map((mod) => (
            <div key={mod.uid} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#F8FAFC]">{mod.displayName}</p>
                <p className="text-xs text-[#94A3B8] font-mono">
                  {mod.uid} · {mod.permissions.length} permissões
                </p>
              </div>
              <div className="flex items-center gap-4">
                <InlineStatus tone={mod.active ? 'success' : 'danger'} label={mod.active ? 'Ativo' : 'Revogado'} />
                <button
                  type="button"
                  onClick={async () => {
                    if (!firebaseUser) return;
                    await saveModeratorPermissions(firebaseUser.uid, {
                      ...mod,
                      active: !mod.active,
                    });
                    onNotify('success', `Moderador ${mod.active ? 'desativado' : 'reativado'}.`);
                    onReload();
                  }}
                  className="text-xs text-[#E8C96A] hover:underline cursor-pointer"
                >
                  {mod.active ? 'Desativar' : 'Reativar'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function AdminUsersPanel({ data }: { data: AdminDataBundle }) {
  const [search, setSearch] = useState('');
  const filtered = data.users.filter(
    (u) =>
      u.displayName.toLowerCase().includes(search.toLowerCase()) ||
      u.referralCode.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="search"
          placeholder="Buscar por nome ou código..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-3.5 py-2 bg-[#0A101D] border border-white/15 text-sm text-[#F8FAFC] w-full sm:w-80 focus:outline-none focus:border-[#D4AF37]"
        />
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'majestic-usuarios.csv',
              ['UID', 'Nome', 'CodigoIndicacao', 'Status'],
              filtered.map((u) => [u.uid, u.displayName, u.referralCode, u.status]),
            )
          }
          className="inline-flex items-center gap-2 px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exportar CSV</span>
        </button>
      </div>
      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3 font-medium">Nome</th>
              <th className="px-5 py-3 font-medium">Código</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Cadastro</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {filtered.map((u) => (
              <tr key={u.uid}>
                <td className="px-5 py-3 text-[#F8FAFC]">{u.displayName}</td>
                <td className="px-5 py-3 font-mono text-xs text-[#E8C96A]">{u.referralCode}</td>
                <td className="px-5 py-3">
                  <InlineStatus tone={u.status === 'active' ? 'success' : 'danger'} label={u.status} />
                </td>
                <td className="px-5 py-3 text-xs text-[#94A3B8] tabular-nums">{formatFirestoreDate(u.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminReferralsPanel({
  data,
  onReload,
  onNotify,
}: {
  data: AdminDataBundle;
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role } = useAuth();
  return (
    <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
          <tr>
            <th className="px-5 py-3 font-medium">Código</th>
            <th className="px-5 py-3 font-medium">Campanha</th>
            <th className="px-5 py-3 font-medium">Status</th>
            <th className="px-5 py-3 font-medium text-right">Créditos</th>
            <th className="px-5 py-3 font-medium">Ação</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {data.referrals.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                Nenhuma indicação registrada.
              </td>
            </tr>
          ) : (
            data.referrals.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-3 font-mono text-xs text-[#E8C96A]">{r.referralCode}</td>
                <td className="px-5 py-3 font-mono text-xs text-[#CBD5E1]">{r.campaignId}</td>
                <td className="px-5 py-3">
                  <InlineStatus tone={r.status === 'granted' ? 'success' : 'warning'} label={REFERRAL_STATUS_LABELS[r.status]} />
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums">{r.rewardCredits}</td>
                <td className="px-5 py-3">
                  {role === 'superadmin' && r.status === 'pending' && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!firebaseUser) return;
                        try {
                          const camp = data.campaigns.find((c) => c.id === r.campaignId);
                          const credits = camp?.referralCreditsPerValid || 5;
                          await validateAndGrantReferralReward(firebaseUser.uid, r, credits);
                          onNotify('success', `Recompensa de ${credits} créditos concedida em ledger.`);
                          onReload();
                        } catch (err) {
                          onNotify('error', err instanceof Error ? err.message : 'Erro ao conceder recompensa.');
                        }
                      }}
                      className="text-xs text-[#E8C96A] hover:underline cursor-pointer"
                    >
                      Validar e conceder
                    </button>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function AdminAuditPanel({ data }: { data: AdminDataBundle }) {
  return (
    <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
          <tr>
            <th className="px-5 py-3 font-medium">Ação</th>
            <th className="px-5 py-3 font-medium">Alvo</th>
            <th className="px-5 py-3 font-medium">Resumo</th>
            <th className="px-5 py-3 font-medium">Papel</th>
            <th className="px-5 py-3 font-medium">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {data.auditLogs.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                Nenhum evento de auditoria registrado ainda.
              </td>
            </tr>
          ) : (
            data.auditLogs.map((log) => (
              <tr key={log.id}>
                <td className="px-5 py-3 font-mono text-xs text-[#E8C96A]">{log.action}</td>
                <td className="px-5 py-3 text-xs text-[#94A3B8]">{log.targetType}</td>
                <td className="px-5 py-3 text-xs text-[#CBD5E1]">{log.summary}</td>
                <td className="px-5 py-3 text-xs text-[#94A3B8]">{log.actorRole}</td>
                <td className="px-5 py-3 text-xs text-[#94A3B8] tabular-nums">{formatFirestoreDate(log.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function AdminSettingsPanel({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, branding, refreshBranding } = useAuth();
  const [brandName, setBrandName] = useState(branding.brandName);
  const [tagline, setTagline] = useState(branding.tagline);
  const [primaryGold, setPrimaryGold] = useState(branding.primaryGold);
  const [primaryNavy, setPrimaryNavy] = useState(branding.primaryNavy);
  const [domain, setDomain] = useState(branding.domain);
  const [supportEmail, setSupportEmail] = useState(branding.supportEmail);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    try {
      await saveBrandingSettings(firebaseUser.uid, {
        brandName,
        tagline,
        primaryGold,
        primaryNavy,
        domain,
        supportEmail,
      });
      await refreshBranding();
      onNotify('success', 'Identidade visual salva e aplicada.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="bg-[#0A101D] border border-white/10 p-6 space-y-4 max-w-2xl">
      <h3 className="font-display text-2xl text-[#F8FAFC]">Configurações White-Label</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-[#CBD5E1] mb-1">Nome da marca</label>
          <input
            required
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
          />
        </div>
        <div>
          <label className="block text-xs text-[#CBD5E1] mb-1">Domínio</label>
          <input
            required
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
          />
        </div>
        <div>
          <label className="block text-xs text-[#CBD5E1] mb-1">Cor dourada (hex)</label>
          <input
            required
            pattern="^#[0-9a-fA-F]{6}$"
            value={primaryGold}
            onChange={(e) => setPrimaryGold(e.target.value)}
            className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] font-mono"
          />
        </div>
        <div>
          <label className="block text-xs text-[#CBD5E1] mb-1">Cor azul-marinho (hex)</label>
          <input
            required
            pattern="^#[0-9a-fA-F]{6}$"
            value={primaryNavy}
            onChange={(e) => setPrimaryNavy(e.target.value)}
            className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] font-mono"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-[#CBD5E1] mb-1">E-mail de suporte</label>
          <input
            type="email"
            required
            value={supportEmail}
            onChange={(e) => setSupportEmail(e.target.value)}
            className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-[#CBD5E1] mb-1">Descrição institucional</label>
          <textarea
            rows={2}
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC]"
          />
        </div>
      </div>
      <button
        type="submit"
        disabled={saving}
        className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
      >
        {saving ? 'Salvando...' : 'Salvar configurações'}
      </button>
    </form>
  );
}

export function AdminSupportPanel({
  data,
  onReload,
  onNotify,
}: {
  data: AdminDataBundle;
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role } = useAuth();
  const [replyText, setReplyText] = useState<Record<string, string>>({});

  return (
    <div className="bg-[#0A101D] border border-white/10 divide-y divide-white/10">
      {data.tickets.length === 0 ? (
        <p className="p-6 text-xs text-[#94A3B8]">Nenhum chamado de suporte registrado.</p>
      ) : (
        data.tickets.map((t) => (
          <div key={t.id} className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm font-semibold text-[#F8FAFC]">{t.subject}</p>
              <InlineStatus tone={t.status === 'resolved' ? 'success' : 'warning'} label={t.status} />
            </div>
            <p className="text-xs text-[#CBD5E1]">{t.message}</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Escrever resposta oficial..."
                value={replyText[t.id] || ''}
                onChange={(e) => setReplyText({ ...replyText, [t.id]: e.target.value })}
                className="flex-1 px-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC]"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!firebaseUser || !replyText[t.id]?.trim()) return;
                  await respondSupportTicket(
                    firebaseUser.uid,
                    role === 'superadmin' ? 'superadmin' : 'moderator',
                    t.id,
                    replyText[t.id],
                    'resolved',
                  );
                  onNotify('success', 'Chamado respondido e encerrado.');
                  onReload();
                }}
                className="px-4 py-2 bg-[#D4AF37] text-[#05070B] text-xs font-semibold cursor-pointer"
              >
                Responder e resolver
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function AdminPixPanel() {
  const [pix, setPix] = useState<{
    activeProvider: string;
    providers: { id: string; name: string; configured: boolean; missingVars: string[]; notes: string }[];
  } | null>(null);

  useEffect(() => {
    fetch('/api/config/public')
      .then((r) => r.json())
      .then((d) => setPix(d.pix))
      .catch(() => setPix(null));
  }, []);

  return (
    <div className="space-y-4">
      <div className="bg-[#0A101D] border border-[#D4AF37]/30 p-5 text-xs text-[#CBD5E1]">
        Nenhuma credencial financeira é armazenada no navegador. Quando faltam variáveis de ambiente no
        servidor, os adaptadores permanecem em estado pendente de configuração.
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(pix?.providers || []).map((p) => (
          <div key={p.id} className="bg-[#0A101D] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">{p.name}</h3>
              <InlineStatus tone={p.configured ? 'success' : 'warning'} label={p.configured ? 'Ativo' : 'Pendente'} />
            </div>
            <p className="text-xs text-[#94A3B8]">{p.notes}</p>
            {p.missingVars.length > 0 && (
              <p className="text-[11px] font-mono text-[#64748B]">
                Pendente: {p.missingVars.join(', ')}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminRafflesOrdersPanel({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role } = useAuth();
  const [raffles, setRaffles] = useState<
    {
      id: string;
      slug: string;
      title: string;
      pricePerNumberCents: number;
      totalNumbers: number;
      status: string;
      metrics: { sold: number; reserved: number; available: number; progressPercent: number };
    }[]
  >([]);
  const [orders, setOrders] = useState<
    {
      id: string;
      raffleTitle: string;
      buyerName: string;
      buyerEmail: string;
      numbers: number[];
      totalCents: number;
      status: string;
      isSandbox: boolean;
      createdAt?: unknown;
    }[]
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/raffles');
        if (res.ok) {
          const data = (await res.json()) as { raffles?: typeof raffles };
          if (active) setRaffles(data.raffles || []);
        }
        if (firebaseUser) {
          const { fetchAllRaffleOrdersForStaff } = await import('../../lib/majesticService');
          const fetched = await fetchAllRaffleOrdersForStaff();
          if (active) setOrders(fetched);
        }
      } catch {
        onNotify('error', 'Erro ao carregar catálogo de rifas.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [firebaseUser, onNotify]);

  const handleSyncCatalog = async () => {
    if (!firebaseUser || role !== 'superadmin') return;
    try {
      const { INITIAL_RAFFLES } = await import('../../lib/raffleCatalog');
      const { upsertRaffleInFirestore } = await import('../../lib/majesticService');
      for (const r of INITIAL_RAFFLES) {
        await upsertRaffleInFirestore(firebaseUser.uid, r);
      }
      onNotify('success', 'Catálogo de rifas sincronizado no Firestore.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao sincronizar rifas.');
    }
  };

  if (loading) {
    return <p className="text-xs text-[#94A3B8]">Carregando rifas e pedidos...</p>;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-[#94A3B8]">
          Acompanhe o estoque de números e pedidos gerados na loja online.
        </p>
        {role === 'superadmin' && (
          <button
            type="button"
            onClick={handleSyncCatalog}
            className="px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
          >
            Sincronizar rifas no Firestore
          </button>
        )}
      </div>

      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3 font-medium">Rifa</th>
              <th className="px-5 py-3 font-medium text-right">Cota</th>
              <th className="px-5 py-3 font-medium text-right">Vendidas</th>
              <th className="px-5 py-3 font-medium text-right">Reservadas</th>
              <th className="px-5 py-3 font-medium text-right">Disponíveis</th>
              <th className="px-5 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {raffles.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-3">
                  <p className="text-[#F8FAFC] font-medium">{r.title}</p>
                  <p className="text-[11px] font-mono text-[#64748B]">{r.slug}</p>
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums text-[#E8C96A]">
                  R$ {(r.pricePerNumberCents / 100).toFixed(2).replace('.', ',')}
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums">{r.metrics.sold}</td>
                <td className="px-5 py-3 text-right font-mono tabular-nums text-amber-300">{r.metrics.reserved}</td>
                <td className="px-5 py-3 text-right font-mono tabular-nums">{r.metrics.available}</td>
                <td className="px-5 py-3">
                  <InlineStatus
                    tone={r.status === 'active' ? 'success' : 'warning'}
                    label={r.status === 'active' ? 'Ativa' : 'Em breve'}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-2xl text-[#F8FAFC]">Pedidos recentes (Firestore)</h3>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 text-xs text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3 font-medium">Pedido</th>
              <th className="px-5 py-3 font-medium">Rifa</th>
              <th className="px-5 py-3 font-medium">Cliente</th>
              <th className="px-5 py-3 font-medium text-right">Qtd</th>
              <th className="px-5 py-3 font-medium text-right">Total</th>
              <th className="px-5 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                  Nenhum pedido persistido no Firestore ainda.
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id}>
                  <td className="px-5 py-3 font-mono text-xs text-[#E8C96A]">{o.id}</td>
                  <td className="px-5 py-3 text-xs text-[#F8FAFC]">{o.raffleTitle}</td>
                  <td className="px-5 py-3 text-xs text-[#CBD5E1]">{o.buyerName}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{o.numbers.length}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#E8C96A]">
                    R$ {(o.totalCents / 100).toFixed(2).replace('.', ',')}
                  </td>
                  <td className="px-5 py-3">
                    <InlineStatus
                      tone={o.status === 'paid' ? 'success' : 'warning'}
                      label={o.status === 'paid' ? 'Pago' : 'Aguardando'}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
