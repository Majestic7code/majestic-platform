import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import {
  RAFFLE_STATUS_LABELS,
  buildRaffleSlug,
  canDeleteRaffle,
  formatBrlFromCents,
  type RaffleEntity,
  type RaffleStatus,
} from '../../domain/raffles';
import { hasPermission } from '../../domain/permissions';
import { useAuth } from '../../context/AuthContext';
import {
  changeRaffleStatusInFirestore,
  deleteRaffleSafely,
  fetchAllRafflesForStaff,
  fetchRaffleHistoryCounts,
  upsertRaffleInFirestore,
} from '../../lib/majesticService';
import { INITIAL_RAFFLES } from '../../lib/raffleCatalog';
import { InlineStatus, Modal, SafeImage, SkeletonRows } from '../ui/Primitives';
import { ImageUploadField } from './ImageUploadField';

function createEmptyRaffle(): RaffleEntity {
  const randomSuffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `rifa-${Date.now()}-${randomSuffix}`,
    slug: '',
    title: '',
    subtitle: '',
    description: '',
    category: 'Automóveis',
    prizeValueLabel: '',
    imageUrl: '',
    gallery: [],
    pricePerNumberCents: 1000,
    totalNumbers: 100,
    drawDateLabel: 'A definir após encerramento das cotas',
    drawMethod: 'Extração auditável conforme regulamento publicado',
    regulationText: '',
    reservationMinutes: 15,
    featured: false,
    isPublic: false,
    status: 'draft',
    complianceApproved: false,
    livePaymentsEnabled: false,
    referralEnabled: false,
    referralCreditsPerValid: 0,
    referralMaxPerUser: 0,
    isDemoData: false,
  };
}

function statusTone(status: RaffleStatus): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'coming_soon' || status === 'paused') return 'warning';
  if (status === 'archived') return 'danger';
  return 'neutral';
}

interface ConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

export function AdminRafflesCmsPanel({
  onNotify,
  onRafflesChanged,
  onOpenOrders,
}: {
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onRafflesChanged?: () => void;
  onOpenOrders?: () => void;
}) {
  const { firebaseUser, role, permissions } = useAuth();
  const canCreate = hasPermission(role, permissions, 'criar_campanhas');
  const canEdit = hasPermission(role, permissions, 'editar_campanhas');
  const canModerate = hasPermission(role, permissions, 'moderar_campanhas');
  const isSuperAdmin = role === 'superadmin';
  const actorRole: 'superadmin' | 'moderator' = isSuperAdmin ? 'superadmin' : 'moderator';

  const [raffles, setRaffles] = useState<RaffleEntity[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | RaffleStatus>('all');
  const [editing, setEditing] = useState<RaffleEntity | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [priceReaisInput, setPriceReaisInput] = useState('10,00');
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadRaffles = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchAllRafflesForStaff();
      setRaffles(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao carregar rifas do Firestore.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadRaffles();
  }, [loadRaffles]);

  const filteredRaffles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return raffles.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [raffles, search, statusFilter]);

  const openCreate = () => {
    const blank = createEmptyRaffle();
    setEditing(blank);
    setPriceReaisInput((blank.pricePerNumberCents / 100).toFixed(2).replace('.', ','));
    setIsNew(true);
  };

  const openEdit = (raffle: RaffleEntity) => {
    setEditing({
      ...raffle,
      gallery: Array.isArray(raffle.gallery) ? [...raffle.gallery] : [],
      isPublic: raffle.isPublic !== false,
    });
    setPriceReaisInput((raffle.pricePerNumberCents / 100).toFixed(2).replace('.', ','));
    setIsNew(false);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !editing) return;
    const trimmedTitle = editing.title.trim();
    if (trimmedTitle.length < 3) {
      onNotify('error', 'Informe um nome com pelo menos 3 caracteres.');
      return;
    }
    const parsedReais = Number(priceReaisInput.replace(/\./g, '').replace(',', '.'));
    const cents = Math.round(parsedReais * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      onNotify('error', 'Informe um preço válido por número (ex.: 19,90).');
      return;
    }
    const totalNumbers = Math.round(Number(editing.totalNumbers));
    if (!Number.isInteger(totalNumbers) || totalNumbers < 10 || totalNumbers > 10000) {
      onNotify('error', 'A quantidade total de números deve ficar entre 10 e 10.000.');
      return;
    }
    const slug = buildRaffleSlug(editing.slug.trim() || trimmedTitle);
    if (!slug) {
      onNotify('error', 'Não foi possível gerar um slug válido.');
      return;
    }

    const normalized: RaffleEntity = {
      ...editing,
      title: trimmedTitle,
      slug,
      pricePerNumberCents: cents,
      totalNumbers,
      reservationMinutes: Math.max(5, Math.min(60, Math.round(Number(editing.reservationMinutes) || 15))),
      gallery:
        editing.imageUrl && !editing.gallery.includes(editing.imageUrl)
          ? [editing.imageUrl, ...editing.gallery]
          : editing.gallery,
      isPublic: editing.status === 'active' || editing.status === 'coming_soon' ? editing.isPublic !== false : false,
    };

    setSaving(true);
    try {
      await upsertRaffleInFirestore(firebaseUser.uid, normalized, actorRole, isNew);
      onNotify('success', isNew ? 'Rifa criada e salva no Firestore.' : 'Alterações da rifa salvas no Firestore.');
      setEditing(null);
      await loadRaffles();
      onRafflesChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar rifa.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (raffle: RaffleEntity, nextStatus: RaffleStatus, nextIsPublic: boolean) => {
    if (!firebaseUser) return;
    setBusyId(raffle.id);
    try {
      await changeRaffleStatusInFirestore(firebaseUser.uid, actorRole, raffle, nextStatus, nextIsPublic);
      onNotify('success', `Rifa "${raffle.title}" alterada para ${RAFFLE_STATUS_LABELS[nextStatus]}.`);
      await loadRaffles();
      onRafflesChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao alterar status da rifa.');
    } finally {
      setBusyId(null);
    }
  };

  const requestDelete = async (raffle: RaffleEntity) => {
    if (!isSuperAdmin) {
      onNotify('error', 'Apenas o superadministrador pode excluir rifas.');
      return;
    }
    setBusyId(raffle.id);
    try {
      const stats = await fetchRaffleHistoryCounts(raffle.id);
      const check = canDeleteRaffle(stats);
      if (!check.allowed) {
        onNotify('error', check.reason);
        return;
      }
      setConfirmAction({
        title: 'Excluir rifa permanentemente',
        description: `A rifa "${raffle.title}" não possui pedidos, cotas vendidas ou reservas ativas. Deseja excluí-la definitivamente do Firestore?`,
        confirmLabel: 'Excluir definitivamente',
        danger: true,
        onConfirm: async () => {
          if (!firebaseUser) return;
          await deleteRaffleSafely(firebaseUser.uid, raffle);
          onNotify('success', `Rifa "${raffle.title}" excluída com sucesso.`);
          await loadRaffles();
          onRafflesChanged?.();
        },
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Não foi possível verificar histórico da rifa.');
    } finally {
      setBusyId(null);
    }
  };

  const handleImportInitialCatalog = async () => {
    if (!firebaseUser || !isSuperAdmin) return;
    setImporting(true);
    try {
      for (const sample of INITIAL_RAFFLES) {
        await upsertRaffleInFirestore(
          firebaseUser.uid,
          { ...sample, isPublic: true },
          'superadmin',
          true,
        );
      }
      onNotify('success', `${INITIAL_RAFFLES.length} rifas iniciais gravadas no Firestore como fonte única.`);
      await loadRaffles();
      onRafflesChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao importar catálogo inicial.');
    } finally {
      setImporting(false);
    }
  };

  const executeConfirm = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      await confirmAction.onConfirm();
      setConfirmAction(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Operação falhou.');
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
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
              placeholder="Buscar por nome, slug ou categoria..."
              aria-label="Buscar rifa"
              className="pl-9 pr-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC] w-64 focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | RaffleStatus)}
            aria-label="Filtrar por status"
            className="px-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          >
            <option value="all">Todos os status</option>
            {(Object.keys(RAFFLE_STATUS_LABELS) as RaffleStatus[]).map((st) => (
              <option key={st} value={st}>
                {RAFFLE_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadRaffles}
            aria-label="Recarregar rifas"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-white/15 text-xs text-[#CBD5E1] hover:border-[#D4AF37] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {onOpenOrders && (
            <button
              type="button"
              onClick={onOpenOrders}
              className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
            >
              Ver pedidos da loja
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Nova Rifa</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty Firestore Catalog CTA */}
      {!loading && raffles.length === 0 && (
        <div className="bg-[#0A101D] border border-[#D4AF37]/35 p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-xl">
            <h2 className="font-display text-2xl text-[#F8FAFC]">
              Nenhuma rifa cadastrada no Firestore ainda
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              A loja pública agora lê exclusivamente a coleção <code className="text-[#E8C96A]">/raffles</code> do
              Firestore — não existem mais catálogos paralelos em memória. Crie sua primeira rifa ou importe os 6
              exemplos iniciais com um clique.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            {isSuperAdmin && (
              <button
                type="button"
                disabled={importing}
                onClick={handleImportInitialCatalog}
                className="px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {importing ? 'Importando...' : 'Importar 6 rifas de exemplo'}
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                onClick={openCreate}
                className="px-5 py-2.5 border border-[#D4AF37]/40 text-xs text-[#E8C96A] hover:bg-[#D4AF37]/10 cursor-pointer whitespace-nowrap"
              >
                Criar do zero
              </button>
            )}
          </div>
        </div>
      )}

      {/* Raffles List */}
      {loading ? (
        <SkeletonRows rows={5} />
      ) : filteredRaffles.length === 0 && raffles.length > 0 ? (
        <p className="text-xs text-[#94A3B8] py-10 text-center border border-white/10 bg-[#0A101D]">
          Nenhuma rifa corresponde aos filtros aplicados.
        </p>
      ) : filteredRaffles.length > 0 ? (
        <div className="space-y-3">
          {filteredRaffles.map((r) => {
            const isBusy = busyId === r.id;
            return (
              <article
                key={r.id}
                className="bg-[#0A101D] border border-white/10 p-4 md:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-5"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div className="w-24 h-20 shrink-0 bg-[#05070B] border border-white/10 overflow-hidden">
                    <SafeImage src={r.imageUrl} alt={r.title} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="font-display text-2xl text-[#F8FAFC] truncate">{r.title}</h3>
                      {r.featured && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#E8C96A]">
                          <Star className="w-3.5 h-3.5 fill-[#D4AF37]" aria-hidden="true" />
                          <span>Destaque</span>
                        </span>
                      )}
                      {r.isDemoData && (
                        <span className="text-[11px] text-amber-300 border border-amber-400/30 px-1.5 py-0.5">
                          Exemplo
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#94A3B8] font-mono truncate">
                      /{r.slug} · {r.category} · {formatBrlFromCents(r.pricePerNumberCents)} / cota ·{' '}
                      {r.totalNumbers} números
                    </p>
                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <InlineStatus tone={statusTone(r.status)} label={RAFFLE_STATUS_LABELS[r.status]} />
                      <span className="text-[11px] text-[#94A3B8] inline-flex items-center gap-1">
                        {r.isPublic !== false && (r.status === 'active' || r.status === 'coming_soon' || r.status === 'finished') ? (
                          <>
                            <Eye className="w-3.5 h-3.5 text-[#E8C96A]" aria-hidden="true" />
                            <span>Visível na loja</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                            <span>Oculta da loja</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canEdit && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEdit(r)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 text-xs text-[#F8FAFC] hover:border-[#D4AF37] cursor-pointer disabled:opacity-50"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                  )}

                  {canModerate && r.status !== 'active' && r.status !== 'archived' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStatusChange(r, 'active', true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Publicar</span>
                    </button>
                  )}

                  {canModerate && r.status === 'active' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(r, 'paused', false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-amber-400/40 text-xs text-amber-200 hover:bg-amber-500/10 cursor-pointer disabled:opacity-50"
                      >
                        <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Pausar</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(r, 'draft', false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 text-xs text-[#CBD5E1] hover:bg-white/5 cursor-pointer disabled:opacity-50"
                      >
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Despublicar</span>
                      </button>
                    </>
                  )}

                  {canModerate && r.status === 'paused' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStatusChange(r, 'active', true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37]/40 text-xs text-[#E8C96A] hover:bg-[#D4AF37]/10 cursor-pointer disabled:opacity-50"
                    >
                      <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reativar</span>
                    </button>
                  )}

                  {canModerate && r.status !== 'archived' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmAction({
                          title: 'Arquivar rifa',
                          description: `Arquivar "${r.title}" ocultará esta rifa da loja pública, preservando todo o histórico de pedidos e números no Firestore.`,
                          confirmLabel: 'Confirmar arquivamento',
                          onConfirm: async () => {
                            await handleStatusChange(r, 'archived', false);
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 text-xs text-[#94A3B8] hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Arquivar</span>
                    </button>
                  )}

                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => requestDelete(r)}
                      aria-label={`Excluir ${r.title}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-rose-400/35 text-xs text-rose-300 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Create / Edit Modal */}
      <Modal
        open={Boolean(editing)}
        title={isNew ? 'Nova Rifa' : `Editar rifa: ${editing?.title || ''}`}
        onClose={() => setEditing(null)}
        maxWidth="max-w-4xl"
      >
        {editing && (
          <form onSubmit={handleSave} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="raffle-title" className="block text-xs text-[#CBD5E1] mb-1">
                  Nome da rifa *
                </label>
                <input
                  id="raffle-title"
                  type="text"
                  required
                  value={editing.title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setEditing((prev) =>
                      prev
                        ? {
                            ...prev,
                            title: nextTitle,
                            slug: isNew ? buildRaffleSlug(nextTitle) : prev.slug,
                          }
                        : null,
                    );
                  }}
                  placeholder="Ex.: Grand Tourer Black Edition 2026"
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-slug" className="block text-xs text-[#CBD5E1] mb-1">
                  Slug (URL amigável) *
                </label>
                <input
                  id="raffle-slug"
                  type="text"
                  required
                  value={editing.slug}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, slug: e.target.value } : null))
                  }
                  placeholder="grand-tourer-black-edition-2026"
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm font-mono text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="raffle-subtitle" className="block text-xs text-[#CBD5E1] mb-1">
                  Subtítulo
                </label>
                <input
                  id="raffle-subtitle"
                  type="text"
                  value={editing.subtitle}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, subtitle: e.target.value } : null))
                  }
                  placeholder="Resumo curto exibido no card e banner principal"
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="raffle-description" className="block text-xs text-[#CBD5E1] mb-1">
                  Descrição completa
                </label>
                <textarea
                  id="raffle-description"
                  rows={3}
                  value={editing.description}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, description: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-category" className="block text-xs text-[#CBD5E1] mb-1">
                  Categoria
                </label>
                <input
                  id="raffle-category"
                  type="text"
                  value={editing.category}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, category: e.target.value } : null))
                  }
                  placeholder="Automóveis, Relojoaria, Tecnologia..."
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-badge" className="block text-xs text-[#CBD5E1] mb-1">
                  Selo / Valor do prêmio
                </label>
                <input
                  id="raffle-badge"
                  type="text"
                  value={editing.prizeValueLabel}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, prizeValueLabel: e.target.value } : null))
                  }
                  placeholder="Ex.: Edição exclusiva"
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <ImageUploadField
              raffleId={editing.id}
              coverUrl={editing.imageUrl}
              galleryUrls={editing.gallery}
              onChangeCover={(url) => setEditing((prev) => (prev ? { ...prev, imageUrl: url } : null))}
              onChangeGallery={(urls) => setEditing((prev) => (prev ? { ...prev, gallery: urls } : null))}
              onNotify={onNotify}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label htmlFor="raffle-price" className="block text-xs text-[#CBD5E1] mb-1">
                  Preço por número (R$) *
                </label>
                <input
                  id="raffle-price"
                  type="text"
                  required
                  value={priceReaisInput}
                  onChange={(e) => setPriceReaisInput(e.target.value)}
                  placeholder="19,90"
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm font-mono text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-total" className="block text-xs text-[#CBD5E1] mb-1">
                  Quantidade de números *
                </label>
                <input
                  id="raffle-total"
                  type="number"
                  min={10}
                  max={10000}
                  required
                  value={editing.totalNumbers}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, totalNumbers: Number(e.target.value) } : null,
                    )
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm font-mono text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-reserve-min" className="block text-xs text-[#CBD5E1] mb-1">
                  Tempo de reserva (min)
                </label>
                <input
                  id="raffle-reserve-min"
                  type="number"
                  min={5}
                  max={60}
                  value={editing.reservationMinutes}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, reservationMinutes: Number(e.target.value) } : null,
                    )
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm font-mono text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-status" className="block text-xs text-[#CBD5E1] mb-1">
                  Status
                </label>
                <select
                  id="raffle-status"
                  value={editing.status}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, status: e.target.value as RaffleStatus } : null,
                    )
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                >
                  {(Object.keys(RAFFLE_STATUS_LABELS) as RaffleStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {RAFFLE_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="raffle-draw-date" className="block text-xs text-[#CBD5E1] mb-1">
                  Data prevista do sorteio
                </label>
                <input
                  id="raffle-draw-date"
                  type="text"
                  value={editing.drawDateLabel}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, drawDateLabel: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label htmlFor="raffle-draw-method" className="block text-xs text-[#CBD5E1] mb-1">
                  Método de extração
                </label>
                <input
                  id="raffle-draw-method"
                  type="text"
                  value={editing.drawMethod}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, drawMethod: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="raffle-regulation" className="block text-xs text-[#CBD5E1] mb-1">
                  Regulamento
                </label>
                <textarea
                  id="raffle-regulation"
                  rows={3}
                  value={editing.regulationText}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, regulationText: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            {/* Visibility & Referral Settings */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-white/10 pt-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#F8FAFC]">Visibilidade na loja</p>
                <label className="flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.featured)}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, featured: e.target.checked } : null))
                    }
                    className="accent-[#D4AF37]"
                  />
                  <span>Destacar na página inicial (banner e curadoria)</span>
                </label>
                <label className="flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.isPublic !== false}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, isPublic: e.target.checked } : null))
                    }
                    className="accent-[#D4AF37]"
                  />
                  <span>Visível publicamente quando publicada / em breve</span>
                </label>
                <label className="flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.isDemoData)}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, isDemoData: e.target.checked } : null))
                    }
                    className="accent-[#D4AF37]"
                  />
                  <span>Marcar como item demonstrativo (exemplo)</span>
                </label>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#F8FAFC]">Configurações de indicação</p>
                <label className="flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.referralEnabled)}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, referralEnabled: e.target.checked } : null,
                      )
                    }
                    className="accent-[#D4AF37]"
                  />
                  <span>Ativar bonificação por indicação nesta rifa</span>
                </label>
                {editing.referralEnabled && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <label htmlFor="ref-credits" className="block text-[11px] text-[#94A3B8] mb-1">
                        Créditos por indicação válida
                      </label>
                      <input
                        id="ref-credits"
                        type="number"
                        min={0}
                        value={editing.referralCreditsPerValid}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev
                              ? { ...prev, referralCreditsPerValid: Number(e.target.value) }
                              : null,
                          )
                        }
                        className="w-full px-3 py-1.5 bg-[#05070B] border border-white/15 text-xs font-mono text-[#F8FAFC]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ref-max" className="block text-[11px] text-[#94A3B8] mb-1">
                        Limite por usuário
                      </label>
                      <input
                        id="ref-max"
                        type="number"
                        min={0}
                        value={editing.referralMaxPerUser}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, referralMaxPerUser: Number(e.target.value) } : null,
                          )
                        }
                        className="w-full px-3 py-1.5 bg-[#05070B] border border-white/15 text-xs font-mono text-[#F8FAFC]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-white/10 pt-5">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-5 py-2.5 border border-white/15 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Salvando no Firestore...' : 'Salvar alterações'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        onClose={() => setConfirmAction(null)}
        maxWidth="max-w-lg"
      >
        {confirmAction && (
          <div className="space-y-5">
            <p className="text-sm text-[#CBD5E1] leading-relaxed">{confirmAction.description}</p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={executeConfirm}
                className={`px-5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  confirmAction.danger
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-[#D4AF37] text-[#05070B] hover:bg-[#E8C96A]'
                }`}
              >
                {confirmBusy ? 'Processando...' : confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
