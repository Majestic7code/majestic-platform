import { z } from 'zod';

export const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const CODE_REGEX = /^[A-Z0-9_-]{4,24}$/;
export const SLUG_REGEX = /^[a-z0-9-]{3,120}$/;

export const CampaignInputSchema = z.object({
  title: z.string().trim().min(3, 'Título mínimo de 3 caracteres.').max(160),
  description: z.string().trim().min(10, 'Descrição mínima de 10 caracteres.').max(2000),
  category: z.string().trim().min(2).max(60),
  modality: z.enum(['internal_free', 'corporate_award', 'institutional_verified']),
  regulationText: z.string().trim().max(5000).optional(),
  startDate: z.string().trim().max(40).optional(),
  endDate: z.string().trim().max(40).optional(),
  maxParticipants: z.number().int().min(1).max(1_000_000),
  isPublic: z.boolean(),
  referralEnabled: z.boolean(),
  referralCreditsPerValid: z.number().int().min(0).max(1000),
  referralMaxPerUser: z.number().int().min(0).max(10_000),
  referralMaxTotal: z.number().int().min(0).max(1_000_000),
  referralValidationRule: z.string().trim().max(300).optional(),
});

export const RegisterProfileSchema = z.object({
  displayName: z.string().trim().min(2, 'Informe seu nome completo.').max(120),
  email: z.string().trim().email('E-mail inválido.').max(180),
  phone: z.string().trim().max(32).optional(),
  acceptedTerms: z.literal(true, { message: 'Você precisa aceitar os termos de uso.' }),
});

export const SupportTicketSchema = z.object({
  subject: z.string().trim().min(3, 'Assunto muito curto.').max(140),
  message: z.string().trim().min(10, 'Descreva sua solicitação com pelo menos 10 caracteres.').max(2000),
});

export const BrandingSettingsSchema = z.object({
  brandName: z.string().trim().min(2).max(60),
  tagline: z.string().trim().max(160),
  primaryGold: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use hexadecimal (#RRGGBB).'),
  primaryNavy: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use hexadecimal (#RRGGBB).'),
  domain: z.string().trim().min(3).max(120),
  supportEmail: z.string().trim().email().max(180),
});

export function sanitizeSafeUrl(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const formulaNeutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${formulaNeutralized.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\n');
}
