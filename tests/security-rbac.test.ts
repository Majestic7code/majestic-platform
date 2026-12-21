import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
  SUPERADMIN_EMAIL,
  canAssignRole,
  canDeleteUser,
  canGrantPermissions,
  hasPermission,
  isSuperAdminIdentity,
} from '../src/domain/permissions';
import { sanitizeCsvCell, sanitizeSafeUrl } from '../src/domain/security';

test('1. Only verified owner email is recognized as SUPERADMIN', () => {
  assert.equal(isSuperAdminIdentity(SUPERADMIN_EMAIL, true), true);
  assert.equal(isSuperAdminIdentity(SUPERADMIN_EMAIL, false), false);
  assert.equal(isSuperAdminIdentity('other@example.com', true), false);
  assert.equal(isSuperAdminIdentity(null, true), false);
});

test('2. Only one SUPERADMIN can exist and cannot be demoted or deleted', () => {
  const existing = [{ uid: 'owner-1', role: 'superadmin' as const, email: SUPERADMIN_EMAIL }];
  const addSecond = canAssignRole('superadmin', 'user', 'superadmin', existing);
  assert.equal(addSecond.allowed, false);

  const demoteOwner = canAssignRole('superadmin', 'superadmin', 'moderator', existing);
  assert.equal(demoteOwner.allowed, false);

  const modPromote = canAssignRole('moderator', 'user', 'superadmin', existing);
  assert.equal(modPromote.allowed, false);

  const deleteOwner = canDeleteUser('superadmin', 'superadmin');
  assert.equal(deleteOwner.allowed, false);

  const modDeleteUser = canDeleteUser('moderator', 'user');
  assert.equal(modDeleteUser.allowed, false);
});

test('3. Moderator cannot elevate own permissions or assign admin roles', () => {
  const selfGrant = canGrantPermissions(
    'moderator',
    ['visualizar_campanhas'],
    'mod-1',
    'mod-1',
    ['visualizar_campanhas', 'aprovar_documentos'],
  );
  assert.equal(selfGrant.allowed, false);

  const userGrant = canGrantPermissions(
    'user',
    [],
    'user-2',
    'user-1',
    ['visualizar_dashboard'],
  );
  assert.equal(userGrant.allowed, false);

  const ownerGrant = canGrantPermissions(
    'superadmin',
    ALL_PERMISSIONS,
    'mod-1',
    'owner-1',
    ['visualizar_campanhas', 'editar_campanhas', 'visualizar_campanhas'],
  );
  assert.equal(ownerGrant.allowed, true);
  assert.deepEqual(ownerGrant.sanitized, ['visualizar_campanhas', 'editar_campanhas']);
});

test('4. Active moderator check enforces granular permissions', () => {
  assert.equal(hasPermission('moderator', ['visualizar_campanhas'], 'visualizar_campanhas', true), true);
  assert.equal(hasPermission('moderator', ['visualizar_campanhas'], 'visualizar_pagamentos', true), false);
  assert.equal(hasPermission('moderator', ['visualizar_campanhas'], 'visualizar_campanhas', false), false);
  assert.equal(hasPermission('user', ALL_PERMISSIONS, 'visualizar_dashboard', true), false);
  assert.equal(hasPermission('superadmin', [], 'exportar_relatorios', true), true);
});

test('5. XSS URL sanitization and CSV formula neutralization', () => {
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeSafeUrl('https://majestic.app/campanhas/1'), 'https://majestic.app/campanhas/1');
  assert.equal(sanitizeSafeUrl('/indicar/CODE1'), '/indicar/CODE1');

  assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
  assert.equal(sanitizeCsvCell('Normal'), '"Normal"');
});
