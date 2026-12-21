export type UserRole = 'user' | 'moderator' | 'superadmin';

export const SUPERADMIN_EMAIL = 'majestic7code@gmail.com';

export const ALL_PERMISSIONS = [
  'visualizar_dashboard',
  'visualizar_usuarios',
  'editar_usuarios',
  'bloquear_usuarios',
  'visualizar_campanhas',
  'criar_campanhas',
  'editar_campanhas',
  'moderar_campanhas',
  'visualizar_participacoes',
  'visualizar_documentos',
  'aprovar_documentos',
  'visualizar_pagamentos',
  'visualizar_relatorios',
  'exportar_relatorios',
  'responder_suporte',
] as const;

export type ModeratorPermission = (typeof ALL_PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<ModeratorPermission, string> = {
  visualizar_dashboard: 'Visualizar painel geral',
  visualizar_usuarios: 'Visualizar usuários',
  editar_usuarios: 'Editar usuários',
  bloquear_usuarios: 'Bloquear usuários',
  visualizar_campanhas: 'Visualizar campanhas',
  criar_campanhas: 'Criar campanhas',
  editar_campanhas: 'Editar campanhas',
  moderar_campanhas: 'Moderar campanhas',
  visualizar_participacoes: 'Visualizar participações',
  visualizar_documentos: 'Visualizar documentos',
  aprovar_documentos: 'Aprovar documentos',
  visualizar_pagamentos: 'Visualizar pagamentos',
  visualizar_relatorios: 'Visualizar relatórios',
  exportar_relatorios: 'Exportar relatórios',
  responder_suporte: 'Responder suporte',
};

export type ModeratorPresetId =
  | 'basic'
  | 'campaigns'
  | 'users'
  | 'support'
  | 'financial_readonly'
  | 'custom';

export interface ModeratorPreset {
  id: Exclude<ModeratorPresetId, 'custom'>;
  label: string;
  description: string;
  permissions: readonly ModeratorPermission[];
}

export const MODERATOR_PRESETS: readonly ModeratorPreset[] = [
  {
    id: 'basic',
    label: 'Moderador básico',
    description: 'Consulta inicial ao painel, campanhas publicadas e atendimentos.',
    permissions: ['visualizar_dashboard', 'visualizar_campanhas', 'responder_suporte'],
  },
  {
    id: 'campaigns',
    label: 'Moderador de campanhas',
    description: 'Gestão editorial, moderação e conferência documental de campanhas.',
    permissions: [
      'visualizar_dashboard',
      'visualizar_campanhas',
      'criar_campanhas',
      'editar_campanhas',
      'moderar_campanhas',
      'visualizar_documentos',
      'visualizar_participacoes',
    ],
  },
  {
    id: 'users',
    label: 'Moderador de usuários',
    description: 'Acompanhamento de cadastros, suporte e bloqueios preventivos.',
    permissions: [
      'visualizar_dashboard',
      'visualizar_usuarios',
      'editar_usuarios',
      'bloquear_usuarios',
      'visualizar_participacoes',
      'responder_suporte',
    ],
  },
  {
    id: 'support',
    label: 'Moderador de suporte',
    description: 'Atendimento a tickets e consulta básica de participações.',
    permissions: ['visualizar_dashboard', 'visualizar_participacoes', 'responder_suporte'],
  },
  {
    id: 'financial_readonly',
    label: 'Financeiro somente leitura',
    description: 'Auditoria visual de pagamentos, relatórios e exportações CSV.',
    permissions: [
      'visualizar_dashboard',
      'visualizar_pagamentos',
      'visualizar_relatorios',
      'exportar_relatorios',
    ],
  },
];

export interface RoleRecord {
  uid: string;
  role: UserRole;
  email?: string;
}

export function isSuperAdminIdentity(email: string | null | undefined, emailVerified: boolean): boolean {
  if (!emailVerified || !email) return false;
  return email.trim().toLowerCase() === SUPERADMIN_EMAIL.toLowerCase();
}

export function canAssignRole(
  actorRole: UserRole,
  targetCurrentRole: UserRole,
  nextRole: UserRole,
  existingRoles: readonly RoleRecord[],
): { allowed: boolean; reason?: string } {
  if (actorRole !== 'superadmin') {
    return { allowed: false, reason: 'Apenas o SUPERADMIN pode gerenciar papéis administrativos.' };
  }
  if (targetCurrentRole === 'superadmin' && nextRole !== 'superadmin') {
    return { allowed: false, reason: 'A conta SUPERADMIN é imutável e não pode ser rebaixada.' };
  }
  if (nextRole === 'superadmin') {
    const existingSuperAdmins = existingRoles.filter((r) => r.role === 'superadmin');
    if (existingSuperAdmins.length > 0 && targetCurrentRole !== 'superadmin') {
      return { allowed: false, reason: 'O sistema permite exclusivamente um único SUPERADMIN.' };
    }
  }
  return { allowed: true };
}

export function canGrantPermissions(
  actorRole: UserRole,
  actorPermissions: readonly ModeratorPermission[],
  targetUid: string,
  actorUid: string,
  requestedPermissions: readonly string[],
): { allowed: boolean; sanitized: ModeratorPermission[]; reason?: string } {
  if (actorRole !== 'superadmin') {
    return {
      allowed: false,
      sanitized: [],
      reason:
        targetUid === actorUid
          ? 'Moderadores não podem alterar as próprias permissões.'
          : 'Apenas o SUPERADMIN pode conceder permissões.',
    };
  }

  const allowedSet = new Set<string>(ALL_PERMISSIONS);
  const actorSet = new Set<string>(actorPermissions);
  const sanitized: ModeratorPermission[] = [];

  for (const perm of requestedPermissions) {
    if (!allowedSet.has(perm)) {
      return { allowed: false, sanitized: [], reason: `Permissão inválida: ${perm}` };
    }
    if (actorRole !== 'superadmin' && !actorSet.has(perm)) {
      return { allowed: false, sanitized: [], reason: `Permissão excede limite do ator: ${perm}` };
    }
    if (!sanitized.includes(perm as ModeratorPermission)) {
      sanitized.push(perm as ModeratorPermission);
    }
  }

  return { allowed: true, sanitized };
}

export function hasPermission(
  role: UserRole,
  permissions: readonly ModeratorPermission[],
  required: ModeratorPermission,
  moderatorActive = true,
): boolean {
  if (role === 'superadmin') return true;
  if (role !== 'moderator' || !moderatorActive) return false;
  return permissions.includes(required);
}

export function canDeleteUser(actorRole: UserRole, targetRole: UserRole): { allowed: boolean; reason?: string } {
  if (targetRole === 'superadmin') {
    return { allowed: false, reason: 'A conta proprietária SUPERADMIN não pode ser removida.' };
  }
  if (actorRole !== 'superadmin') {
    return { allowed: false, reason: 'Somente o SUPERADMIN pode revogar ou remover acessos.' };
  }
  return { allowed: true };
}
