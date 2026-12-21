export type CampaignStatus =
  | 'draft'
  | 'in_review'
  | 'awaiting_docs'
  | 'approved'
  | 'published'
  | 'suspended'
  | 'closed'
  | 'archived';

export type CampaignModality = 'internal_free' | 'corporate_award' | 'institutional_verified';

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: 'Rascunho',
  in_review: 'Em análise',
  awaiting_docs: 'Aguardando documentação',
  approved: 'Aprovada',
  published: 'Publicada',
  suspended: 'Suspensa',
  closed: 'Encerrada',
  archived: 'Arquivada',
};

export const CAMPAIGN_MODALITY_LABELS: Record<CampaignModality, string> = {
  internal_free: 'Participação interna gratuita',
  corporate_award: 'Premiação corporativa verificada',
  institutional_verified: 'Modalidade institucional autorizada',
};

export interface CampaignEntity {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  modality: CampaignModality;
  status: CampaignStatus;
  imageUrl: string;
  regulationText: string;
  startDate: string;
  endDate: string;
  maxParticipants: number;
  currentParticipants: number;
  isPublic: boolean;
  complianceApproved: boolean;
  paymentsEnabled: boolean;
  referralEnabled: boolean;
  referralCreditsPerValid: number;
  referralMaxPerUser: number;
  referralMaxTotal: number;
  referralValidationRule: string;
  responsibleUid: string;
}

const ALLOWED_TRANSITIONS: Record<CampaignStatus, readonly CampaignStatus[]> = {
  draft: ['in_review', 'awaiting_docs', 'archived'],
  in_review: ['awaiting_docs', 'approved', 'draft', 'archived'],
  awaiting_docs: ['in_review', 'approved', 'archived'],
  approved: ['published', 'suspended', 'archived'],
  published: ['suspended', 'closed', 'archived'],
  suspended: ['in_review', 'published', 'closed', 'archived'],
  closed: ['archived'],
  archived: [],
};

export function canTransitionCampaignStatus(
  from: CampaignStatus,
  to: CampaignStatus,
  complianceApproved: boolean,
): { allowed: boolean; reason?: string } {
  if (from === to) return { allowed: true };
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    return {
      allowed: false,
      reason: `Transição inválida de "${CAMPAIGN_STATUS_LABELS[from]}" para "${CAMPAIGN_STATUS_LABELS[to]}".`,
    };
  }
  if ((to === 'approved' || to === 'published') && !complianceApproved) {
    return {
      allowed: false,
      reason: 'Documentação e enquadramento regulatório precisam ser aprovados antes da publicação.',
    };
  }
  return { allowed: true };
}

export function canAcceptFinancialOperation(campaign: Pick<CampaignEntity, 'status' | 'complianceApproved' | 'paymentsEnabled' | 'modality'>): {
  allowed: boolean;
  reason?: string;
} {
  if (campaign.status !== 'published') {
    return { allowed: false, reason: 'Campanha não está publicada para operações financeiras.' };
  }
  if (!campaign.complianceApproved) {
    return { allowed: false, reason: 'Campanha bloqueada: documentação regulatória pendente.' };
  }
  if (!campaign.paymentsEnabled) {
    return { allowed: false, reason: 'Cobranças financeiras desabilitadas para esta modalidade.' };
  }
  if (campaign.modality === 'internal_free') {
    return { allowed: false, reason: 'Campanhas internas gratuitas não aceitam cobrança financeira.' };
  }
  return { allowed: true };
}

export function buildCampaignSlug(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}
