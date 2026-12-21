import type { CampaignEntity } from '../domain/campaigns';

export const HERO_IMAGE_URL = '/src/assets/images/hero_majestic_vault_1797893794265.jpg';

export interface BrandingConfig {
  id: string;
  brandName: string;
  tagline: string;
  primaryGold: string;
  primaryNavy: string;
  domain: string;
  supportEmail: string;
  superadminEmail: string;
}

export const DEFAULT_BRANDING: BrandingConfig = {
  id: 'branding',
  brandName: 'MAJESTIC',
  tagline: 'Rifas online exclusivas com escolha direta na grade numérica e total transparência.',
  primaryGold: '#D4AF37',
  primaryNavy: '#0A101D',
  domain: 'majestic.app',
  supportEmail: 'suporte@majestic.app',
  superadminEmail: 'majestic7code@gmail.com',
};

export const INITIAL_PUBLIC_CAMPAIGNS: CampaignEntity[] = [
  {
    id: 'camp-excelencia-corporativa-2026',
    slug: 'excelencia-corporativa-2026',
    title: 'Premiação Excelência Corporativa 2026',
    description:
      'Reconhecimento institucional anual destinado a equipes e parceiros com desempenho verificado. Participação gratuita mediante regulamento homologado e registro auditável.',
    category: 'Reconhecimento',
    modality: 'corporate_award',
    status: 'published',
    imageUrl: '/src/assets/images/campaign_corporate_awards_1797893794346.jpg',
    regulationText:
      'Modalidade interna e corporativa sem cobrança financeira para participação. Todas as indicações validadas geram créditos não monetários, intransferíveis e auditáveis em ledger imutável.',
    startDate: '2026-11-01',
    endDate: '2027-02-28',
    maxParticipants: 500,
    currentParticipants: 142,
    isPublic: true,
    complianceApproved: true,
    paymentsEnabled: false,
    referralEnabled: true,
    referralCreditsPerValid: 5,
    referralMaxPerUser: 20,
    referralMaxTotal: 2500,
    referralValidationRule: 'Cadastro confirmado com e-mail verificado e aceite integral do regulamento.',
    responsibleUid: 'superadmin-bootstrap',
  },
  {
    id: 'camp-estacao-executiva-tech',
    slug: 'estacao-executiva-tech',
    title: 'Programa Estação Executiva & Produtividade',
    description:
      'Campanha interna de engajamento voltada à modernização de ambientes de trabalho. Inscrições controladas por cota de participação com acompanhamento individual.',
    category: 'Produtividade',
    modality: 'internal_free',
    status: 'published',
    imageUrl: '/src/assets/images/campaign_tech_ecosystem_1797893794596.jpg',
    regulationText:
      'Participação gratuita exclusiva para membros registrados. O programa de indicações encontra-se desativado nesta edição conforme diretriz administrativa.',
    startDate: '2026-11-15',
    endDate: '2027-01-31',
    maxParticipants: 300,
    currentParticipants: 89,
    isPublic: true,
    complianceApproved: true,
    paymentsEnabled: false,
    referralEnabled: false,
    referralCreditsPerValid: 0,
    referralMaxPerUser: 0,
    referralMaxTotal: 0,
    referralValidationRule: 'Indicação desativada para esta campanha.',
    responsibleUid: 'superadmin-bootstrap',
  },
  {
    id: 'camp-experiencia-gastronomica',
    slug: 'experiencia-gastronomica-privada',
    title: 'Encontro Anual de Alta Gastronomia',
    description:
      'Experiência presencial reservada aos destaques institucionais do semestre. Permite acúmulo de créditos gratuitos por indicações válidas dentro do limite por usuário.',
    category: 'Experiências',
    modality: 'institutional_verified',
    status: 'published',
    imageUrl: '/src/assets/images/campaign_experience_gastronomy_1797893795832.jpg',
    regulationText:
      'Evento institucional com documentação aprovada. Cada indicação válida concede 10 créditos de participação não sacáveis, com limite máximo de 10 indicações válidas por participante.',
    startDate: '2026-12-01',
    endDate: '2027-03-15',
    maxParticipants: 180,
    currentParticipants: 64,
    isPublic: true,
    complianceApproved: true,
    paymentsEnabled: false,
    referralEnabled: true,
    referralCreditsPerValid: 10,
    referralMaxPerUser: 10,
    referralMaxTotal: 1200,
    referralValidationRule: 'Participante indicado precisa validar a conta e concluir primeira inscrição.',
    responsibleUid: 'superadmin-bootstrap',
  },
  {
    id: 'camp-mobilidade-executiva',
    slug: 'mobilidade-executiva-2027',
    title: 'Ciclo Mobilidade & Liderança 2027',
    description:
      'Iniciativa em fase de preparação documental para reconhecimento de lideranças regionais. Nenhuma operação financeira é aceita até conclusão da aprovação regulatória.',
    category: 'Liderança',
    modality: 'corporate_award',
    status: 'awaiting_docs',
    imageUrl: '/src/assets/images/campaign_executive_mobility_1797893795189.jpg',
    regulationText:
      'Campanha bloqueada no servidor enquanto os anexos regulatórios e o parecer jurídico não recebem aprovação formal.',
    startDate: '2027-01-10',
    endDate: '2027-06-30',
    maxParticipants: 400,
    currentParticipants: 0,
    isPublic: false,
    complianceApproved: false,
    paymentsEnabled: false,
    referralEnabled: true,
    referralCreditsPerValid: 5,
    referralMaxPerUser: 15,
    referralMaxTotal: 2000,
    referralValidationRule: 'Validação condicionada à publicação oficial da campanha.',
    responsibleUid: 'superadmin-bootstrap',
  },
];
