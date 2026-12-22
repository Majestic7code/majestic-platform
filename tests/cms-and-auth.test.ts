import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMAGE_SIZE_BYTES,
  attemptReserveNumbers,
  buildRaffleSlug,
  canDeleteRaffle,
  maskCpf,
  validateImageFileMeta,
  type NumberReservation,
} from '../src/domain/raffles.ts';
import {
  SUPERADMIN_EMAIL,
  canAssignRole,
  canDeleteUser,
  canGrantPermissions,
  hasPermission,
  isSuperAdminIdentity,
} from '../src/domain/permissions.ts';

describe('CMS Raffle Domain Rules', () => {
  it('blocks deletion when orders, sold tickets, or active reservations exist', () => {
    assert.equal(
      canDeleteRaffle({ orderCount: 1, soldCount: 0, activeReservedCount: 0 }).allowed,
      false,
    );
    assert.equal(
      canDeleteRaffle({ orderCount: 0, soldCount: 2, activeReservedCount: 0 }).allowed,
      false,
    );
    assert.equal(
      canDeleteRaffle({ orderCount: 0, soldCount: 0, activeReservedCount: 3 }).allowed,
      false,
    );
    assert.equal(
      canDeleteRaffle({ orderCount: 0, soldCount: 0, activeReservedCount: 0 }).allowed,
      true,
    );
  });

  it('validates allowed image MIME types and max file size (5 MB)', () => {
    assert.equal(validateImageFileMeta({ type: 'image/jpeg', size: 1024 }).ok, true);
    assert.equal(validateImageFileMeta({ type: 'image/png', size: MAX_IMAGE_SIZE_BYTES }).ok, true);
    assert.equal(validateImageFileMeta({ type: 'image/webp', size: 2048 }).ok, true);

    const svgRes = validateImageFileMeta({ type: 'image/svg+xml', size: 512 });
    assert.equal(svgRes.ok, false);

    const emptyRes = validateImageFileMeta({ type: 'image/png', size: 0 });
    assert.equal(emptyRes.ok, false);

    const bigRes = validateImageFileMeta({ type: 'image/jpeg', size: MAX_IMAGE_SIZE_BYTES + 1 });
    assert.equal(bigRes.ok, false);
  });

  it('builds clean normalized URL slugs from accented Portuguese titles', () => {
    assert.equal(
      buildRaffleSlug('Edição Especial — Relógio Cronógrafo & Cerâmica 2026!'),
      'edicao-especial-relogio-cronografo-ceramica-2026',
    );
    assert.equal(buildRaffleSlug('   '), '');
    assert.ok(buildRaffleSlug('a'.repeat(120)).length <= 80);
  });

  it('masks valid CPFs and safely hides invalid values', () => {
    assert.equal(maskCpf('12345678901'), '***.456.789-**');
    assert.equal(maskCpf('123.456.789-01'), '***.456.789-**');
    assert.equal(maskCpf('123'), '***.***.***-**');
  });

  it('prevents concurrent reservation of the same ticket by two different holders', () => {
    const stateMap = new Map<number, NumberReservation>();
    const now = Date.parse('2026-12-21T16:00:00Z');

    const first = attemptReserveNumbers({
      totalNumbers: 100,
      stateMap,
      requestedNumbers: [7, 14],
      holderKey: 'holder-a',
      reservationMinutes: 15,
      nowMs: now,
    });
    assert.equal(first.ok, true);

    const second = attemptReserveNumbers({
      totalNumbers: 100,
      stateMap,
      requestedNumbers: [14, 21],
      holderKey: 'holder-b',
      reservationMinutes: 15,
      nowMs: now + 1000,
    });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.deepEqual(second.conflictNumbers, [14]);
    }

    // After expiration, holder-b can reserve #14 cleanly
    const afterExpiry = attemptReserveNumbers({
      totalNumbers: 100,
      stateMap,
      requestedNumbers: [14],
      holderKey: 'holder-b',
      reservationMinutes: 15,
      nowMs: now + 16 * 60_000,
    });
    assert.equal(afterExpiry.ok, true);
  });
});

describe('CMS Authorization & SUPERADMIN Protection', () => {
  it('recognizes only verified owner email as immutable SUPERADMIN', () => {
    assert.equal(isSuperAdminIdentity(SUPERADMIN_EMAIL, true), true);
    assert.equal(isSuperAdminIdentity(SUPERADMIN_EMAIL, false), false);
    assert.equal(isSuperAdminIdentity('other@example.com', true), false);
    assert.equal(isSuperAdminIdentity(null, true), false);
  });

  it('prevents moderators from escalating roles or granting permissions', () => {
    assert.equal(
      canAssignRole('moderator', 'user', 'moderator', []).allowed,
      false,
    );
    assert.equal(
      canAssignRole('superadmin', 'superadmin', 'user', [{ uid: 'owner', role: 'superadmin' }]).allowed,
      false,
    );
    assert.equal(
      canAssignRole('superadmin', 'user', 'superadmin', [{ uid: 'owner', role: 'superadmin' }]).allowed,
      false,
    );
    assert.equal(
      canGrantPermissions('moderator', ['visualizar_campanhas'], 'mod-1', 'mod-1', ['editar_campanhas']).allowed,
      false,
    );
    assert.equal(
      canDeleteUser('superadmin', 'superadmin').allowed,
      false,
    );
  });

  it('denies inactive moderators any permission even when listed', () => {
    assert.equal(hasPermission('moderator', ['editar_campanhas'], 'editar_campanhas', true), true);
    assert.equal(hasPermission('moderator', ['editar_campanhas'], 'editar_campanhas', false), false);
    assert.equal(hasPermission('user', ['editar_campanhas'], 'editar_campanhas', true), false);
  });
});
