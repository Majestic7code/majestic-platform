import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { History, Plus, Search, Shield, ShieldOff, ShieldCheck } from 'lucide-react';
import {
  ALL_PERMISSIONS,
  MODERATOR_PRESETS,
  PERMISSION_LABELS,
  SUPERADMIN_EMAIL,
  type ModeratorPermission,
  type ModeratorPresetId,
} from '../../domain/permissions';
import { useAuth } from '../../context/AuthContext';
import {
  fetchModeratorAuditLogs,
  fetchUserPrivateInfoAdmin,
  formatFirestoreDate,
  saveModeratorPermissions,
  type AuditLogRecord,
  type ModeratorPermissionRecord,
  type UserProfileRecord,
} from '../../lib/majesticService';
import { InlineStatus, Modal } from '../ui/Primitives';

export function AdminModeratorsCmsPanel({
  users,
  moderators,
  onReload,
  onNotify,
}: {
  users: UserProfileRecord[];
  moderators: ModeratorPermissionRecord[];
  onReload: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, role } = useAuth();
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [uid, setUid] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [preset, setPreset] = useState<ModeratorPresetId>('basic');
  const [selectedPerms, setSelectedPerms] = useState<ModeratorPermission[]>([
    ...MODERATOR_PRESETS[0].permissions,
  ]);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState<ModeratorPermissionRecord | null>(null);

  const loadHistory = useCallback(async () => {
    const logs = await fetchModeratorAuditLogs();
    setAuditLogs(
      logs.sort((a, b) => formatFirestoreDate(b.createdAt).localeCompare(formatFirestoreDate(a.createdAt))),
    );
  }, []);

  useEffect(() => {
    if (role === 'superadmin') loadHistory();
  }, [role, loadHistory]);

  const userCandidates = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return users
      .filter((u) => u.uid !== firebaseUser?.uid)
      .filter((u) => {
        if (!q) return true;
        return u.displayName.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [users, searchTerm, firebaseUser?.uid]);

  if (role !== 'superadmin') {
    return (
      <div className="bg-[#0A101D] border border-rose-400/30 p-8 text-xs text-rose-200">
        Acesso exclusivo do proprietário SUPERADMIN ({SUPERADMIN_EMAIL}).
      </div>
    );
  }

  const openNew = () => {
    setUid('');
    setDisplayName('');
    setEmail('');
    setPreset('basic');
    setSelectedPerms([...MODERATOR_PRESETS[0].permissions]);
    setActive(true);
    setSearchTerm('');
    setEditorOpen(true);
  };

  const openEdit = (mod: ModeratorPermissionRecord) => {
    setUid(mod.uid);
    setDisplayName(mod.displayName);
    setEmail(mod.email || '');
    setPreset(mod.profilePreset);
    setSelectedPerms([...mod.permissions]);
    setActive(mod.active);
    setEditorOpen(true);
  };

  const pickUserAccount = async (u: UserProfileRecord) => {
    setUid(u.uid);
    setDisplayName(u.displayName);
    const priv = await fetchUserPrivateInfoAdmin(u.uid);
    setEmail(priv?.email || '');
  };

  const applyPreset = (id: Exclude<ModeratorPresetId, 'custom'>) => {
    const found = MODERATOR_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPreset(id);
    setSelectedPerms([...found.permissions]);
  };

  const togglePermission = (perm: ModeratorPermission) => {
    setPreset('custom');
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (uid.trim().length < 6) {
      onNotify('error', 'Selecione ou informe um UID de conta existente válido.');
      return;
    }
    if (email.trim().toLowerCase() === SUPERADMIN_EMAIL.toLowerCase()) {
      onNotify('error', 'A conta SUPERADMIN é imutável e não pode ser convertida em moderador.');
      return;
    }
    setSaving(true);
    try {
      await saveModeratorPermissions(firebaseUser.uid, {
        uid: uid.trim(),
        displayName: displayName.trim() || 'Moderador',
        email: email.trim(),
        profilePreset: preset,
        permissions: selectedPerms,
        active,
      });
      onNotify('success', 'Permissões do moderador atualizadas com auditoria.');
      setEditorOpen(false);
      await loadHistory();
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar moderador.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (mod: ModeratorPermissionRecord) => {
    if (!firebaseUser) return;
    setSaving(true);
    try {
      await saveModeratorPermissions(firebaseUser.uid, {
        uid: mod.uid,
        displayName: mod.displayName,
        email: mod.email,
        profilePreset: mod.profilePreset,
        permissions: mod.permissions,
        active: !mod.active,
      });
      onNotify('success', mod.active ? 'Moderador desativado.' : 'Moderador reativado.');
      setConfirmDeactivate(null);
      await loadHistory();
      onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao atualizar moderador.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-xs text-[#94A3B8]">
            Apenas <span className="font-mono text-[#E8C96A]">{SUPERADMIN_EMAIL}</span> gerencia moderadores e suas 15
            permissões granulares.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Promover / Adicionar moderador</span>
        </button>
      </div>

      {moderators.length === 0 ? (
        <div className="bg-[#0A101D] border border-white/10 p-8 text-center text-xs text-[#94A3B8]">
          Nenhum moderador configurado ainda.
        </div>
      ) : (
        <div className="space-y-3">
          {moderators.map((mod) => (
            <article
              key={mod.uid}
              className="bg-[#0A101D] border border-white/10 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <Shield className="w-4 h-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-2xl text-[#F8FAFC]">{mod.displayName}</h3>
                  <InlineStatus
                    tone={mod.active ? 'success' : 'danger'}
                    label={mod.active ? 'Ativo' : 'Desativado'}
                  />
                </div>
                <p className="text-xs font-mono text-[#94A3B8] truncate">
                  {mod.email || 'E-mail privado'} · UID: {mod.uid} · Preset: {mod.profilePreset}
                </p>
                <p className="text-[11px] text-[#CBD5E1] leading-relaxed">
                  {mod.permissions.map((p) => PERMISSION_LABELS[p]).join(', ') || 'Sem permissões'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(mod)}
                  className="px-3.5 py-1.5 border border-white/15 text-xs text-[#F8FAFC] hover:border-[#D4AF37] cursor-pointer"
                >
                  Editar permissões
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeactivate(mod)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 border text-xs cursor-pointer ${
                    mod.active
                      ? 'border-rose-400/35 text-rose-300 hover:bg-rose-500/10'
                      : 'border-[#D4AF37]/40 text-[#E8C96A] hover:bg-[#D4AF37]/10'
                  }`}
                >
                  {mod.active ? (
                    <>
                      <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Desativar</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reativar</span>
                    </>
                  )}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Change History */}
      <section className="space-y-3 border-t border-white/10 pt-6">
        <h2 className="font-display text-2xl text-[#F8FAFC] inline-flex items-center gap-2">
          <History className="w-5 h-5 text-[#D4AF37]" aria-hidden="true" />
          <span>Histórico de alterações de moderadores</span>
        </h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">Nenhuma alteração registrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {auditLogs.map((log, i) => (
              <div
                key={`${log.id || i}`}
                className="bg-[#0A101D] border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <p className="text-[#CBD5E1]">{log.summary}</p>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  {formatFirestoreDate(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Moderator Editor Modal */}
      <Modal
        open={editorOpen}
        title="Configurar moderador e permissões"
        onClose={() => setEditorOpen(false)}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-6">
          <div className="space-y-3 bg-[#05070B] border border-white/10 p-4">
            <label htmlFor="mod-search-user" className="block text-xs font-semibold text-[#F8FAFC]">
              Buscar conta existente
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="mod-search-user"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Digite nome ou UID..."
                className="w-full pl-9 pr-3 py-2 bg-[#0A101D] border border-white/15 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            {userCandidates.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {userCandidates.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => pickUserAccount(u)}
                    className="px-2.5 py-1 border border-white/15 text-[11px] text-[#CBD5E1] hover:border-[#D4AF37] hover:text-[#E8C96A] cursor-pointer"
                  >
                    {u.displayName} ({u.uid.slice(0, 6)}…)
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="mod-uid" className="block text-xs text-[#CBD5E1] mb-1">
                UID da conta *
              </label>
              <input
                id="mod-uid"
                type="text"
                required
                value={uid}
                onChange={(e) => setUid(e.target.value)}
                className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-xs font-mono text-[#F8FAFC]"
              />
            </div>
            <div>
              <label htmlFor="mod-name" className="block text-xs text-[#CBD5E1] mb-1">
                Nome de exibição *
              </label>
              <input
                id="mod-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC]"
              />
            </div>
            <div>
              <label htmlFor="mod-email" className="block text-xs text-[#CBD5E1] mb-1">
                E-mail
              </label>
              <input
                id="mod-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#F8FAFC]">Perfis rápidos (presets)</p>
            <div className="flex flex-wrap gap-2">
              {MODERATOR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`px-3 py-1.5 text-xs border cursor-pointer ${
                    preset === p.id
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#E8C96A]'
                      : 'border-white/15 text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#F8FAFC]">
              Permissões granulares ({selectedPerms.length} / {ALL_PERMISSIONS.length})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {ALL_PERMISSIONS.map((perm) => (
                <label
                  key={perm}
                  className="flex items-center gap-2 p-2 bg-[#05070B] border border-white/10 text-xs text-[#CBD5E1] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedPerms.includes(perm)}
                    onChange={() => togglePermission(perm)}
                    className="accent-[#D4AF37]"
                  />
                  <span>{PERMISSION_LABELS[perm]}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            <span>Moderador ativo (desmarque para revogar temporariamente o papel)</span>
          </label>

          <div className="flex justify-end gap-3 border-t border-white/10 pt-4">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar moderador'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Deactivate / Reactivate */}
      <Modal
        open={Boolean(confirmDeactivate)}
        title={confirmDeactivate?.active ? 'Desativar moderador' : 'Reativar moderador'}
        onClose={() => setConfirmDeactivate(null)}
        maxWidth="max-w-md"
      >
        {confirmDeactivate && (
          <div className="space-y-4">
            <p className="text-sm text-[#CBD5E1]">
              {confirmDeactivate.active
                ? `Revogar imediatamente o acesso administrativo de "${confirmDeactivate.displayName}"?`
                : `Restaurar o acesso administrativo de "${confirmDeactivate.displayName}"?`}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeactivate(null)}
                className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleToggleActive(confirmDeactivate)}
                className="px-5 py-2 bg-[#D4AF37] text-[#05070B] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Confirmar
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
