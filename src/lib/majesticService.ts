import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { DEFAULT_BRANDING, INITIAL_PUBLIC_CAMPAIGNS, type BrandingConfig } from './seedData';
import type { CampaignEntity, CampaignModality, CampaignStatus } from '../domain/campaigns';
import { buildCampaignSlug } from '../domain/campaigns';
import {
  SUPERADMIN_EMAIL,
  isSuperAdminIdentity,
  type ModeratorPermission,
  type ModeratorPresetId,
  type UserRole,
} from '../domain/permissions';
import { generateReferralCode, makeReferralIdempotencyKey, type ReferralStatus } from '../domain/referrals';
import type { CreditEntryType } from '../domain/credits';
import {
  canDeleteRaffle,
  type OrderEventRecord,
  type RaffleEntity,
  type RaffleOrder,
  type RaffleStatus,
} from '../domain/raffles';

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  photoUrl?: string;
  referralCode: string;
  status: 'active' | 'blocked' | 'suspended';
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface UserPrivateRecord {
  uid: string;
  email: string;
  phone?: string;
  acceptedTermsAt?: Timestamp | string;
  mfaEnabled: boolean;
  updatedAt?: Timestamp | string;
}

export interface ModeratorPermissionRecord {
  uid: string;
  displayName: string;
  email?: string;
  profilePreset: ModeratorPresetId;
  permissions: ModeratorPermission[];
  active: boolean;
  assignedBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface CreditAccountRecord {
  uid: string;
  availableCredits: number;
  usedCredits: number;
  earnedReferralCredits: number;
  updatedAt?: Timestamp | string;
}

export interface CreditLedgerRecord {
  id: string;
  uid: string;
  campaignId?: string;
  delta: number;
  balanceAfter: number;
  entryType: CreditEntryType;
  origin: string;
  idempotencyKey: string;
  description: string;
  createdAt?: Timestamp | string;
}

export interface ReferralRecord {
  id: string;
  campaignId: string;
  referrerUid: string;
  referredUid: string;
  referralCode: string;
  status: ReferralStatus;
  idempotencyKey: string;
  rewardCredits: number;
  reason?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface ParticipationRecord {
  id: string;
  campaignId: string;
  campaignTitle: string;
  uid: string;
  creditsUsed: number;
  status: 'confirmed' | 'cancelled';
  modality: CampaignModality;
  idempotencyKey: string;
  createdAt?: Timestamp | string;
}

export interface NotificationRecord {
  id: string;
  uid: string;
  title: string;
  message: string;
  category: 'account' | 'referral' | 'credit' | 'campaign' | 'admin' | 'security';
  read: boolean;
  createdAt?: Timestamp | string;
}

export interface SupportTicketRecord {
  id: string;
  uid: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  response?: string;
  respondedBy?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorRole: 'superadmin' | 'moderator' | 'user' | 'system';
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  origin: string;
  createdAt?: Timestamp | string;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatFirestoreDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('pt-BR');
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString('pt-BR');
  }
  return '—';
}

export async function fetchBrandingSettings(): Promise<BrandingConfig> {
  try {
    const snap = await getDoc(doc(db, 'system_settings', 'branding'));
    if (!snap.exists()) return DEFAULT_BRANDING;
    const data = snap.data() as Partial<BrandingConfig>;
    return { ...DEFAULT_BRANDING, ...data, id: 'branding' };
  } catch {
    return DEFAULT_BRANDING;
  }
}

export async function saveBrandingSettings(actorUid: string, input: Omit<BrandingConfig, 'id' | 'superadminEmail'>): Promise<void> {
  const path = 'system_settings/branding';
  try {
    await setDoc(doc(db, 'system_settings', 'branding'), {
      id: 'branding',
      brandName: input.brandName.trim(),
      tagline: input.tagline.trim(),
      primaryGold: input.primaryGold,
      primaryNavy: input.primaryNavy,
      domain: input.domain.trim(),
      supportEmail: input.supportEmail.trim(),
      superadminEmail: SUPERADMIN_EMAIL,
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorRole: 'superadmin',
      action: 'update_branding_settings',
      targetType: 'system_settings',
      targetId: 'branding',
      summary: `Identidade visual atualizada para ${input.brandName.trim()} (${input.domain.trim()})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureUserAccountRecords(params: {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  emailVerified: boolean;
  phone?: string;
}): Promise<{
  profile: UserProfileRecord;
  privateInfo: UserPrivateRecord;
  role: UserRole;
  moderatorRecord: ModeratorPermissionRecord | null;
}> {
  const { uid, email, displayName, photoUrl, emailVerified, phone } = params;
  const profileRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  const roleRef = doc(db, 'user_roles', uid);
  const creditRef = doc(db, 'credit_accounts', uid);

  const isOwner = isSuperAdminIdentity(email, emailVerified);
  let profileData: UserProfileRecord;
  let privateData: UserPrivateRecord;
  let resolvedRole: UserRole = isOwner ? 'superadmin' : 'user';

  try {
    const existingProfile = await getDoc(profileRef);
    if (!existingProfile.exists()) {
      const code = generateReferralCode(displayName || email.split('@')[0] || 'MAJ', uid);
      profileData = {
        uid,
        displayName: (displayName || email.split('@')[0] || 'Participante').slice(0, 120),
        photoUrl: photoUrl || '',
        referralCode: code,
        status: 'active',
      };
      await setDoc(profileRef, {
        ...profileData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const codeRef = doc(db, 'referral_codes', code);
      const codeSnap = await getDoc(codeRef);
      if (!codeSnap.exists()) {
        await setDoc(codeRef, {
          code,
          ownerUid: uid,
          ownerLabel: profileData.displayName.slice(0, 60),
          active: true,
          createdAt: serverTimestamp(),
        });
      }
    } else {
      profileData = existingProfile.data() as UserProfileRecord;
    }

    const existingPrivate = await getDoc(privateRef);
    if (!existingPrivate.exists()) {
      privateData = {
        uid,
        email,
        phone: phone || '',
        mfaEnabled: false,
      };
      await setDoc(privateRef, {
        ...privateData,
        acceptedTermsAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      privateData = existingPrivate.data() as UserPrivateRecord;
    }

    const existingRole = await getDoc(roleRef);
    if (!existingRole.exists()) {
      await setDoc(roleRef, {
        uid,
        role: isOwner ? 'superadmin' : 'user',
        assignedBy: uid,
        updatedAt: serverTimestamp(),
      });
      resolvedRole = isOwner ? 'superadmin' : 'user';
    } else {
      const storedRole = (existingRole.data() as { role?: UserRole }).role;
      resolvedRole = isOwner ? 'superadmin' : storedRole || 'user';
    }

    const existingCredits = await getDoc(creditRef);
    if (!existingCredits.exists()) {
      await setDoc(creditRef, {
        uid,
        availableCredits: 0,
        usedCredits: 0,
        earnedReferralCredits: 0,
        updatedAt: serverTimestamp(),
      });
    }

    let moderatorRecord: ModeratorPermissionRecord | null = null;
    if (resolvedRole === 'moderator') {
      const modSnap = await getDoc(doc(db, 'moderator_permissions', uid));
      if (modSnap.exists()) {
        moderatorRecord = modSnap.data() as ModeratorPermissionRecord;
      }
    }

    return { profile: profileData, privateInfo: privateData, role: resolvedRole, moderatorRecord };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function updateOwnProfile(uid: string, displayName: string, phone: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: displayName.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
      phone: phone.trim().slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function fetchPublicCampaigns(): Promise<CampaignEntity[]> {
  try {
    const q = query(
      collection(db, 'campaigns'),
      where('isPublic', '==', true),
      where('status', '==', 'published'),
      limit(20),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return INITIAL_PUBLIC_CAMPAIGNS.filter((c) => c.isPublic && c.status === 'published');
    }
    return snap.docs.map((d) => d.data() as CampaignEntity);
  } catch {
    return INITIAL_PUBLIC_CAMPAIGNS.filter((c) => c.isPublic && c.status === 'published');
  }
}

export async function fetchAllCampaignsForStaff(): Promise<CampaignEntity[]> {
  try {
    const snap = await getDocs(query(collection(db, 'campaigns'), orderBy('createdAt', 'desc'), limit(50)));
    return snap.docs.map((d) => d.data() as CampaignEntity);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'campaigns');
  }
}

export async function seedInitialCampaigns(actorUid: string): Promise<number> {
  try {
    const batch = writeBatch(db);
    let count = 0;
    for (const camp of INITIAL_PUBLIC_CAMPAIGNS) {
      const ref = doc(db, 'campaigns', camp.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...camp,
          responsibleUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }
    }
    if (count > 0) {
      await batch.commit();
      await writeAuditLog({
        actorUid,
        actorRole: 'superadmin',
        action: 'seed_initial_campaigns',
        targetType: 'campaigns',
        targetId: 'batch',
        summary: `${count} campanhas iniciais gravadas no Firestore.`,
      });
    }
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'campaigns');
  }
}

export async function upsertCampaign(
  actorUid: string,
  actorRole: 'superadmin' | 'moderator',
  payload: Omit<CampaignEntity, 'id' | 'slug' | 'currentParticipants' | 'responsibleUid'> & { id?: string },
): Promise<string> {
  const id = payload.id || makeDocId('camp');
  const slug = buildCampaignSlug(payload.title) || id;
  const ref = doc(db, 'campaigns', id);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...payload,
        id,
        slug,
        currentParticipants: 0,
        responsibleUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid,
        actorRole,
        action: 'create_campaign',
        targetType: 'campaign',
        targetId: id,
        summary: `Campanha criada: ${payload.title}`,
      });
    } else {
      await updateDoc(ref, {
        slug,
        title: payload.title,
        description: payload.description,
        category: payload.category,
        modality: payload.modality,
        status: payload.status,
        imageUrl: payload.imageUrl,
        regulationText: payload.regulationText,
        startDate: payload.startDate,
        endDate: payload.endDate,
        maxParticipants: payload.maxParticipants,
        isPublic: payload.isPublic,
        complianceApproved: payload.complianceApproved,
        paymentsEnabled: payload.complianceApproved ? payload.paymentsEnabled : false,
        referralEnabled: payload.referralEnabled,
        referralCreditsPerValid: payload.referralCreditsPerValid,
        referralMaxPerUser: payload.referralMaxPerUser,
        referralMaxTotal: payload.referralMaxTotal,
        referralValidationRule: payload.referralValidationRule,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid,
        actorRole,
        action: 'update_campaign',
        targetType: 'campaign',
        targetId: id,
        summary: `Campanha atualizada: ${payload.title} (status: ${payload.status}, indicações: ${payload.referralEnabled ? 'ativa' : 'inativa'})`,
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `campaigns/${id}`);
  }
}

export async function updateCampaignStatusQuick(
  actorUid: string,
  actorRole: 'superadmin' | 'moderator',
  campaignId: string,
  status: CampaignStatus,
  isPublic?: boolean,
  complianceApproved?: boolean,
): Promise<void> {
  try {
    const patch: Record<string, unknown> = { status, updatedAt: serverTimestamp() };
    if (typeof isPublic === 'boolean') patch.isPublic = isPublic;
    if (typeof complianceApproved === 'boolean') patch.complianceApproved = complianceApproved;
    await updateDoc(doc(db, 'campaigns', campaignId), patch);
    await writeAuditLog({
      actorUid,
      actorRole,
      action: 'change_campaign_status',
      targetType: 'campaign',
      targetId: campaignId,
      summary: `Status alterado para ${status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `campaigns/${campaignId}`);
  }
}

export async function registerParticipation(
  uid: string,
  campaign: CampaignEntity,
  creditsToUse = 0,
): Promise<void> {
  const partId = makeDocId('part');
  const idempotencyKey = `part_${campaign.id}_${uid}`.slice(0, 120);
  try {
    await runTransaction(db, async (tx) => {
      const partRef = doc(db, 'participations', idempotencyKey);
      const existingPart = await tx.get(partRef);
      if (existingPart.exists()) {
        throw new Error('Você já possui participação registrada nesta campanha.');
      }
      const campRef = doc(db, 'campaigns', campaign.id);
      const campSnap = await tx.get(campRef);
      if (!campSnap.exists()) {
        throw new Error('Campanha não encontrada no banco de dados.');
      }
      const campData = campSnap.data() as CampaignEntity;
      if (campData.status !== 'published') {
        throw new Error('Esta campanha não está aberta para novas participações.');
      }
      if (campData.maxParticipants && campData.currentParticipants >= campData.maxParticipants) {
        throw new Error('Limite máximo de participantes atingido.');
      }

      if (creditsToUse > 0) {
        const creditRef = doc(db, 'credit_accounts', uid);
        const creditSnap = await tx.get(creditRef);
        const account = (creditSnap.data() as CreditAccountRecord | undefined) ?? {
          uid,
          availableCredits: 0,
          usedCredits: 0,
          earnedReferralCredits: 0,
        };
        if (account.availableCredits < creditsToUse) {
          throw new Error('Saldo de créditos insuficiente.');
        }
        const balanceAfter = account.availableCredits - creditsToUse;
        tx.update(creditRef, {
          availableCredits: balanceAfter,
          usedCredits: account.usedCredits + creditsToUse,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'credit_ledger', makeDocId('led')), {
          id: partId,
          uid,
          campaignId: campaign.id,
          delta: -creditsToUse,
          balanceAfter,
          entryType: 'participation_debit',
          origin: 'participation',
          idempotencyKey: `debit_${idempotencyKey}`,
          description: `Uso de crédito na campanha ${campaign.title}`,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(partRef, {
        id: idempotencyKey,
        campaignId: campaign.id,
        campaignTitle: campaign.title.slice(0, 160),
        uid,
        creditsUsed: creditsToUse,
        status: 'confirmed',
        modality: campaign.modality,
        idempotencyKey,
        createdAt: serverTimestamp(),
      });

      tx.update(campRef, {
        currentParticipants: (campData.currentParticipants || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, 'participations');
  }
}

export async function lookupReferralCode(code: string): Promise<{ code: string; ownerUid: string; ownerLabel: string; active: boolean } | null> {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (clean.length < 4 || clean.length > 24) return null;
  try {
    const snap = await getDoc(doc(db, 'referral_codes', clean));
    if (!snap.exists()) return null;
    return snap.data() as { code: string; ownerUid: string; ownerLabel: string; active: boolean };
  } catch {
    return null;
  }
}

export async function recordPendingReferral(referredUid: string, campaignId: string, referralCode: string): Promise<void> {
  const clean = referralCode.trim().toUpperCase();
  const codeInfo = await lookupReferralCode(clean);
  if (!codeInfo || !codeInfo.active) {
    throw new Error('Código de indicação inválido ou inativo.');
  }
  if (codeInfo.ownerUid === referredUid) {
    throw new Error('Autoindicação não é permitida.');
  }
  const idempotencyKey = makeReferralIdempotencyKey(campaignId, codeInfo.ownerUid, referredUid);
  const ref = doc(db, 'referrals', idempotencyKey);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      id: idempotencyKey,
      campaignId,
      referrerUid: codeInfo.ownerUid,
      referredUid,
      referralCode: clean,
      status: 'pending',
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Aguardando validação administrativa.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `referrals/${idempotencyKey}`);
  }
}

export async function validateAndGrantReferralReward(actorUid: string, referral: ReferralRecord, credits: number): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const refDoc = doc(db, 'referrals', referral.id);
      const refSnap = await tx.get(refDoc);
      if (!refSnap.exists()) throw new Error('Indicação não encontrada.');
      const current = refSnap.data() as ReferralRecord;
      if (current.status === 'granted') {
        throw new Error('Recompensa já concedida para esta indicação (idempotente).');
      }

      const creditRef = doc(db, 'credit_accounts', current.referrerUid);
      const creditSnap = await tx.get(creditRef);
      const account = (creditSnap.data() as CreditAccountRecord | undefined) ?? {
        uid: current.referrerUid,
        availableCredits: 0,
        usedCredits: 0,
        earnedReferralCredits: 0,
      };
      const nextBalance = account.availableCredits + credits;
      const ledgerId = `rew_${current.id}`.slice(0, 120);
      const ledgerRef = doc(db, 'credit_ledger', ledgerId);
      const ledgerSnap = await tx.get(ledgerRef);
      if (ledgerSnap.exists()) {
        throw new Error('Lançamento de recompensa duplicado bloqueado.');
      }

      tx.update(refDoc, {
        status: 'granted',
        rewardCredits: credits,
        reason: 'Indicação validada e recompensa concedida em ledger.',
        updatedAt: serverTimestamp(),
      });
      tx.set(
        creditRef,
        {
          uid: current.referrerUid,
          availableCredits: nextBalance,
          usedCredits: account.usedCredits,
          earnedReferralCredits: account.earnedReferralCredits + credits,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      tx.set(ledgerRef, {
        id: ledgerId,
        uid: current.referrerUid,
        campaignId: current.campaignId,
        delta: credits,
        balanceAfter: nextBalance,
        entryType: 'referral_reward',
        origin: 'referral_validation',
        idempotencyKey: ledgerId,
        description: `Recompensa por indicação válida (${current.referralCode})`,
        createdAt: serverTimestamp(),
      });
    });

    await writeAuditLog({
      actorUid,
      actorRole: 'superadmin',
      action: 'grant_referral_reward',
      targetType: 'referral',
      targetId: referral.id,
      summary: `Concedidos ${credits} créditos ao indicador ${referral.referrerUid}.`,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `referrals/${referral.id}`);
  }
}

export async function saveModeratorPermissions(
  actorUid: string,
  input: {
    uid: string;
    displayName: string;
    email?: string;
    profilePreset: ModeratorPresetId;
    permissions: ModeratorPermission[];
    active: boolean;
  },
): Promise<void> {
  try {
    const ref = doc(db, 'moderator_permissions', input.uid);
    const snap = await getDoc(ref);
    await setDoc(ref, {
      uid: input.uid,
      displayName: input.displayName.trim(),
      email: (input.email || '').trim(),
      profilePreset: input.profilePreset,
      permissions: Array.from(new Set(input.permissions)).slice(0, 15),
      active: input.active,
      assignedBy: actorUid,
      createdAt: snap.exists() ? snap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'user_roles', input.uid), {
      uid: input.uid,
      role: input.active ? 'moderator' : 'user',
      assignedBy: actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorRole: 'superadmin',
      action: 'configure_moderator',
      targetType: 'moderator_permissions',
      targetId: input.uid,
      summary: `Moderador ${input.displayName} (${input.active ? 'ativo' : 'inativo'}) com ${input.permissions.length} permissões.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `moderator_permissions/${input.uid}`);
  }
}

export async function createSupportTicket(uid: string, subject: string, message: string): Promise<void> {
  const id = makeDocId('tkt');
  try {
    await setDoc(doc(db, 'support_tickets', id), {
      id,
      uid,
      subject: subject.trim(),
      message: message.trim(),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `support_tickets/${id}`);
  }
}

export async function respondSupportTicket(
  actorUid: string,
  actorRole: 'superadmin' | 'moderator',
  ticketId: string,
  response: string,
  status: 'in_progress' | 'resolved' | 'closed',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'support_tickets', ticketId), {
      response: response.trim(),
      respondedBy: actorUid,
      status,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorRole,
      action: 'respond_support_ticket',
      targetType: 'support_ticket',
      targetId: ticketId,
      summary: `Ticket atualizado para ${status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `support_tickets/${ticketId}`);
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function writeAuditLog(input: {
  actorUid: string;
  actorRole: 'superadmin' | 'moderator' | 'user' | 'system';
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const id = makeDocId('aud');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      ...input,
      summary: input.summary.slice(0, 500),
      origin: auth.currentUser ? 'web-authenticated' : 'system',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal fallback only when user lacks audit permission
  }
}

export async function fetchUserDashboardData(uid: string) {
  try {
    const [creditsSnap, ledgerSnap, partSnap, refSnap, notifSnap, ticketSnap] = await Promise.all([
      getDoc(doc(db, 'credit_accounts', uid)),
      getDocs(query(collection(db, 'credit_ledger'), where('uid', '==', uid), limit(50))),
      getDocs(query(collection(db, 'participations'), where('uid', '==', uid), limit(50))),
      getDocs(query(collection(db, 'referrals'), where('referrerUid', '==', uid), limit(50))),
      getDocs(query(collection(db, 'notifications'), where('uid', '==', uid), limit(30))),
      getDocs(query(collection(db, 'support_tickets'), where('uid', '==', uid), limit(30))),
    ]);

    return {
      credits: (creditsSnap.data() as CreditAccountRecord | undefined) ?? {
        uid,
        availableCredits: 0,
        usedCredits: 0,
        earnedReferralCredits: 0,
      },
      ledger: ledgerSnap.docs.map((d) => d.data() as CreditLedgerRecord),
      participations: partSnap.docs.map((d) => d.data() as ParticipationRecord),
      referrals: refSnap.docs.map((d) => d.data() as ReferralRecord),
      notifications: notifSnap.docs.map((d) => d.data() as NotificationRecord),
      tickets: ticketSnap.docs.map((d) => d.data() as SupportTicketRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'user-dashboard');
  }
}

export async function fetchAdminDashboardData(role: UserRole, permissions: ModeratorPermission[]) {
  const can = (perm: ModeratorPermission) => role === 'superadmin' || permissions.includes(perm);
  const result = {
    users: [] as UserProfileRecord[],
    moderators: [] as ModeratorPermissionRecord[],
    campaigns: [] as CampaignEntity[],
    participations: [] as ParticipationRecord[],
    referrals: [] as ReferralRecord[],
    tickets: [] as SupportTicketRecord[],
    auditLogs: [] as AuditLogRecord[],
    ledger: [] as CreditLedgerRecord[],
  };

  try {
    if (can('visualizar_usuarios')) {
      const snap = await getDocs(query(collection(db, 'users'), limit(50)));
      result.users = snap.docs.map((d) => d.data() as UserProfileRecord);
    }
    if (role === 'superadmin') {
      const [modSnap, audSnap] = await Promise.all([
        getDocs(query(collection(db, 'moderator_permissions'), limit(50))),
        getDocs(query(collection(db, 'audit_logs'), limit(80))),
      ]);
      result.moderators = modSnap.docs.map((d) => d.data() as ModeratorPermissionRecord);
      result.auditLogs = audSnap.docs.map((d) => d.data() as AuditLogRecord);
    }
    if (can('visualizar_campanhas')) {
      const snap = await getDocs(query(collection(db, 'campaigns'), limit(50)));
      result.campaigns = snap.docs.map((d) => d.data() as CampaignEntity);
    }
    if (can('visualizar_participacoes')) {
      const [pSnap, rSnap] = await Promise.all([
        getDocs(query(collection(db, 'participations'), limit(60))),
        getDocs(query(collection(db, 'referrals'), limit(60))),
      ]);
      result.participations = pSnap.docs.map((d) => d.data() as ParticipationRecord);
      result.referrals = rSnap.docs.map((d) => d.data() as ReferralRecord);
    }
    if (can('visualizar_relatorios')) {
      const lSnap = await getDocs(query(collection(db, 'credit_ledger'), limit(60)));
      result.ledger = lSnap.docs.map((d) => d.data() as CreditLedgerRecord);
    }
    if (can('responder_suporte')) {
      const tSnap = await getDocs(query(collection(db, 'support_tickets'), limit(50)));
      result.tickets = tSnap.docs.map((d) => d.data() as SupportTicketRecord);
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin-dashboard');
  }
}

export interface PersistedRaffleOrderRecord {
  id: string;
  raffleId: string;
  raffleTitle: string;
  buyerUid?: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  buyerCpfMasked?: string;
  numbers: number[];
  unitPriceCents: number;
  totalCents: number;
  status: RaffleOrder['status'];
  paymentProvider?: 'mercadopago';
  paymentStatus?: RaffleOrder['paymentStatus'];
  mpPaymentId?: string;
  mpExternalReference?: string;
  mpEnvironment?: 'test' | 'production';
  mpQrCode?: string;
  mpQrCodeBase64?: string;
  mpExpiresAt?: string;
  mpStatusDetail?: string;
  paymentExceptionReason?: string;
  isSandbox: boolean;
  pixCode?: string;
  externalTxId: string;
  expiresAt?: string;
  referralCode?: string;
  referralRewardGranted?: boolean;
  events?: OrderEventRecord[];
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
  paidAt?: Timestamp | string;
}

export async function fetchUserRaffleOrders(uid: string): Promise<PersistedRaffleOrderRecord[]> {
  try {
    const q = query(collection(db, 'raffle_orders'), where('buyerUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PersistedRaffleOrderRecord);
  } catch {
    return [];
  }
}

export async function fetchAllRaffleOrdersForStaff(): Promise<PersistedRaffleOrderRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'raffle_orders'), limit(100)));
    return snap.docs
      .map((d) => d.data() as PersistedRaffleOrderRecord)
      .sort((a, b) => formatFirestoreDate(b.createdAt).localeCompare(formatFirestoreDate(a.createdAt)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'raffle_orders');
  }
}

export async function fetchAllRafflesForStaff(): Promise<RaffleEntity[]> {
  try {
    const snap = await getDocs(query(collection(db, 'raffles'), limit(100)));
    return snap.docs.map((d) => d.data() as RaffleEntity);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'raffles');
  }
}

export async function fetchRaffleHistoryCounts(raffleId: string): Promise<{
  orderCount: number;
  soldCount: number;
  activeReservedCount: number;
}> {
  const safeId = raffleId.replace(/[^a-zA-Z0-9_-]/g, '');
  let orderCount = 0;
  let soldCount = 0;
  let activeReservedCount = 0;
  try {
    const ordSnap = await getDocs(
      query(collection(db, 'raffle_orders'), where('raffleId', '==', safeId), limit(50)),
    );
    orderCount = ordSnap.size;
  } catch {
    // Fallback conservative check handled below
  }
  try {
    const numSnap = await getDocs(query(collection(db, 'raffles', safeId, 'numbers'), limit(500)));
    const nowMs = Date.now();
    numSnap.forEach((docSnap) => {
      const data = docSnap.data() as { state?: string; reservedUntil?: Timestamp | string };
      if (data.state === 'sold') {
        soldCount += 1;
      } else if (data.state === 'reserved') {
        const expMs =
          typeof data.reservedUntil === 'object' &&
          data.reservedUntil !== null &&
          'toMillis' in data.reservedUntil
            ? data.reservedUntil.toMillis()
            : data.reservedUntil
              ? new Date(data.reservedUntil).getTime()
              : 0;
        if (expMs > nowMs) activeReservedCount += 1;
      }
    });
  } catch {
    // Ignore if empty
  }
  return { orderCount, soldCount, activeReservedCount };
}

export async function upsertRaffleInFirestore(
  actorUid: string,
  raffle: RaffleEntity,
  actorRole: 'superadmin' | 'moderator' = 'superadmin',
  isNew = false,
): Promise<void> {
  const safeId = raffle.id.replace(/[^a-zA-Z0-9_-]/g, '');
  try {
    const payload: Record<string, unknown> = {
      id: safeId,
      slug: raffle.slug,
      title: raffle.title.slice(0, 160),
      subtitle: raffle.subtitle.slice(0, 240),
      description: raffle.description.slice(0, 2000),
      category: raffle.category.slice(0, 60),
      prizeValueLabel: raffle.prizeValueLabel.slice(0, 80),
      imageUrl: raffle.imageUrl.slice(0, 500),
      gallery: raffle.gallery.slice(0, 12),
      pricePerNumberCents: Math.round(raffle.pricePerNumberCents),
      totalNumbers: Math.round(raffle.totalNumbers),
      drawDateLabel: raffle.drawDateLabel.slice(0, 120),
      drawMethod: raffle.drawMethod.slice(0, 240),
      regulationText: raffle.regulationText.slice(0, 5000),
      reservationMinutes: Math.max(5, Math.min(60, Math.round(raffle.reservationMinutes || 15))),
      featured: Boolean(raffle.featured),
      isPublic: raffle.isPublic !== false,
      status: raffle.status,
      complianceApproved: Boolean(raffle.complianceApproved),
      livePaymentsEnabled: Boolean(raffle.complianceApproved && raffle.livePaymentsEnabled),
      referralEnabled: Boolean(raffle.referralEnabled),
      referralCreditsPerValid: Math.max(0, Math.round(raffle.referralCreditsPerValid || 0)),
      referralMaxPerUser: Math.max(0, Math.round(raffle.referralMaxPerUser || 0)),
      isDemoData: Boolean(raffle.isDemoData),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      payload.createdAt = serverTimestamp();
    }
    await setDoc(doc(db, 'raffles', safeId), payload, { merge: !isNew });
    await writeAuditLog({
      actorUid,
      actorRole,
      action: isNew ? 'create_raffle' : 'update_raffle',
      targetType: 'raffles',
      targetId: safeId,
      summary: `Rifa ${isNew ? 'criada' : 'atualizada'}: ${raffle.title} (status: ${raffle.status}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `raffles/${safeId}`);
  }
}

export async function changeRaffleStatusInFirestore(
  actorUid: string,
  actorRole: 'superadmin' | 'moderator',
  raffle: RaffleEntity,
  nextStatus: RaffleStatus,
  nextIsPublic: boolean,
): Promise<void> {
  const safeId = raffle.id.replace(/[^a-zA-Z0-9_-]/g, '');
  try {
    await updateDoc(doc(db, 'raffles', safeId), {
      status: nextStatus,
      isPublic: nextIsPublic,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorRole,
      action: `raffle_status_${nextStatus}`,
      targetType: 'raffles',
      targetId: safeId,
      summary: `Rifa "${raffle.title}" alterada para ${nextStatus} (visível: ${nextIsPublic ? 'sim' : 'não'}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `raffles/${safeId}`);
  }
}

export async function deleteRaffleSafely(actorUid: string, raffle: RaffleEntity): Promise<void> {
  const stats = await fetchRaffleHistoryCounts(raffle.id);
  const check = canDeleteRaffle(stats);
  if (!check.allowed) {
    throw new Error(check.reason);
  }
  const safeId = raffle.id.replace(/[^a-zA-Z0-9_-]/g, '');
  try {
    await deleteDoc(doc(db, 'raffles', safeId));
    await writeAuditLog({
      actorUid,
      actorRole: 'superadmin',
      action: 'delete_raffle',
      targetType: 'raffles',
      targetId: safeId,
      summary: `Rifa sem histórico excluída permanentemente: ${raffle.title}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `raffles/${safeId}`);
  }
}

export async function fetchUserPrivateInfoAdmin(uid: string): Promise<UserPrivateRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    return snap.exists() ? (snap.data() as UserPrivateRecord) : null;
  } catch {
    return null;
  }
}

export async function setUserStatusAdmin(
  actorUid: string,
  actorRole: 'superadmin' | 'moderator',
  targetUid: string,
  displayName: string,
  nextStatus: 'active' | 'blocked' | 'suspended',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorRole,
      action: nextStatus === 'blocked' ? 'block_user' : 'unblock_user',
      targetType: 'users',
      targetId: targetUid,
      summary: `Status da conta "${displayName}" (${targetUid}) alterado para ${nextStatus}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function fetchUserDetailHistoryAdmin(uid: string): Promise<{
  orders: PersistedRaffleOrderRecord[];
  participations: ParticipationRecord[];
  referrals: ReferralRecord[];
}> {
  const [ordSnap, partSnap, refSnap] = await Promise.all([
    getDocs(query(collection(db, 'raffle_orders'), where('buyerUid', '==', uid), limit(50))).catch(() => null),
    getDocs(query(collection(db, 'participations'), where('uid', '==', uid), limit(50))).catch(() => null),
    getDocs(query(collection(db, 'referrals'), where('referrerUid', '==', uid), limit(50))).catch(() => null),
  ]);
  return {
    orders: ordSnap ? ordSnap.docs.map((d) => d.data() as PersistedRaffleOrderRecord) : [],
    participations: partSnap ? partSnap.docs.map((d) => d.data() as ParticipationRecord) : [],
    referrals: refSnap ? refSnap.docs.map((d) => d.data() as ReferralRecord) : [],
  };
}

export async function fetchModeratorAuditLogs(): Promise<AuditLogRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'audit_logs'), where('targetType', '==', 'moderator_permissions'), limit(60)),
    );
    return snap.docs.map((d) => d.data() as AuditLogRecord);
  } catch {
    return [];
  }
}
