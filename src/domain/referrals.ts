export type ReferralStatus = 'pending' | 'validated' | 'granted' | 'cancelled' | 'reversed';

export const REFERRAL_STATUS_LABELS: Record<ReferralStatus, string> = {
  pending: 'Pendente',
  validated: 'Validada',
  granted: 'Concedida',
  cancelled: 'Cancelada',
  reversed: 'Estornada',
};

export interface ReferralEdge {
  campaignId: string;
  referrerUid: string;
  referredUid: string;
  status: ReferralStatus;
  idempotencyKey: string;
}

export interface CampaignReferralConfig {
  campaignId: string;
  referralEnabled: boolean;
  referralCreditsPerValid: number;
  referralMaxPerUser: number;
  referralMaxTotal: number;
  validUntil?: string;
}

export function makeReferralIdempotencyKey(campaignId: string, referrerUid: string, referredUid: string): string {
  return `ref_${campaignId}_${referrerUid}_${referredUid}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
}

export function hasReferralCycle(
  existingEdges: readonly Pick<ReferralEdge, 'referrerUid' | 'referredUid'>[],
  newReferrerUid: string,
  newReferredUid: string,
): boolean {
  if (newReferrerUid === newReferredUid) return true;
  const graph = new Map<string, string[]>();
  for (const edge of existingEdges) {
    const list = graph.get(edge.referrerUid) ?? [];
    list.push(edge.referredUid);
    graph.set(edge.referrerUid, list);
  }
  const visited = new Set<string>();
  const stack = [newReferredUid];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === newReferrerUid) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const nexts = graph.get(current) ?? [];
    for (const next of nexts) stack.push(next);
  }
  return false;
}

export function evaluateReferralEligibility(params: {
  config: CampaignReferralConfig;
  existingReferrals: readonly ReferralEdge[];
  referrerUid: string;
  referredUid: string;
  nowIso: string;
}): { eligible: boolean; idempotencyKey: string; rewardCredits: number; reason?: string } {
  const { config, existingReferrals, referrerUid, referredUid, nowIso } = params;
  const idempotencyKey = makeReferralIdempotencyKey(config.campaignId, referrerUid, referredUid);

  if (!config.referralEnabled) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Programa de indicações desativado para esta campanha.',
    };
  }
  if (config.validUntil && new Date(nowIso).getTime() > new Date(config.validUntil).getTime()) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Período de validade do programa de indicações encerrado.',
    };
  }
  if (!referrerUid || !referredUid || referrerUid === referredUid) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Autoindicação não é permitida.',
    };
  }
  const duplicate = existingReferrals.some(
    (r) =>
      r.idempotencyKey === idempotencyKey ||
      (r.campaignId === config.campaignId && r.referredUid === referredUid && r.status !== 'cancelled'),
  );
  if (duplicate) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Indicação duplicada ou usuário já atribuído nesta campanha.',
    };
  }
  if (hasReferralCycle(existingReferrals.filter((r) => r.campaignId === config.campaignId), referrerUid, referredUid)) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Ciclo de indicação detectado e bloqueado por antifraude.',
    };
  }
  const activeForReferrer = existingReferrals.filter(
    (r) =>
      r.campaignId === config.campaignId &&
      r.referrerUid === referrerUid &&
      (r.status === 'validated' || r.status === 'granted'),
  ).length;
  if (activeForReferrer >= config.referralMaxPerUser) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Limite máximo de indicações por usuário atingido nesta campanha.',
    };
  }
  const totalGranted = existingReferrals.filter(
    (r) => r.campaignId === config.campaignId && (r.status === 'validated' || r.status === 'granted'),
  ).length;
  if (totalGranted >= config.referralMaxTotal) {
    return {
      eligible: false,
      idempotencyKey,
      rewardCredits: 0,
      reason: 'Limite global de recompensas desta campanha atingido.',
    };
  }
  return {
    eligible: true,
    idempotencyKey,
    rewardCredits: Math.max(0, Math.floor(config.referralCreditsPerValid)),
  };
}

export function generateReferralCode(seedName: string, uidSuffix: string): string {
  const cleanName = seedName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
    .padEnd(4, 'M');
  const cleanSuffix = uidSuffix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-4).padStart(4, '7');
  return `${cleanName}${cleanSuffix}`;
}
