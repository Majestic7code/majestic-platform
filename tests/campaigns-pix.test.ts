import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCampaignSlug,
  canAcceptFinancialOperation,
  canTransitionCampaignStatus,
} from '../src/domain/campaigns';
import { reconcilePixWebhook, timingSafeEqualHex, type PixOrderRecord } from '../src/domain/pix';

test('1. Campaigns without compliance approval cannot be published or accept payments', () => {
  const publishUnapproved = canTransitionCampaignStatus('approved', 'published', false);
  assert.equal(publishUnapproved.allowed, false);

  const publishApproved = canTransitionCampaignStatus('approved', 'published', true);
  assert.equal(publishApproved.allowed, true);

  const blockedFinancial = canAcceptFinancialOperation({
    status: 'published',
    complianceApproved: false,
    paymentsEnabled: true,
    modality: 'corporate_award',
  });
  assert.equal(blockedFinancial.allowed, false);

  const freeModality = canAcceptFinancialOperation({
    status: 'published',
    complianceApproved: true,
    paymentsEnabled: true,
    modality: 'internal_free',
  });
  assert.equal(freeModality.allowed, false);

  const allowed = canAcceptFinancialOperation({
    status: 'published',
    complianceApproved: true,
    paymentsEnabled: true,
    modality: 'institutional_verified',
  });
  assert.equal(allowed.allowed, true);
});

test('2. Slug builder normalizes accents and symbols cleanly', () => {
  assert.equal(buildCampaignSlug('Premiação Corporativa 2026!'), 'premiacao-corporativa-2026');
});

test('3. PIX webhook rejects invalid signature, mismatched value, duplicates, and expired orders', () => {
  const baseOrder: PixOrderRecord = {
    orderId: 'ord-1',
    externalId: 'ext-100',
    campaignId: 'camp-1',
    expectedAmountCents: 5000,
    status: 'pending',
    expiresAt: '2026-12-22T00:00:00Z',
    processedEventIds: [],
  };

  const invalidSig = reconcilePixWebhook(
    baseOrder,
    { eventId: 'ev-1', orderId: 'ord-1', externalId: 'ext-100', amountCents: 5000, status: 'confirmed', occurredAt: '2026-12-21T12:00:00Z' },
    false,
    '2026-12-21T12:00:00Z',
  );
  assert.equal(invalidSig.accepted, false);

  const wrongAmount = reconcilePixWebhook(
    baseOrder,
    { eventId: 'ev-2', orderId: 'ord-1', externalId: 'ext-100', amountCents: 4999, status: 'confirmed', occurredAt: '2026-12-21T12:00:00Z' },
    true,
    '2026-12-21T12:00:00Z',
  );
  assert.equal(wrongAmount.accepted, false);

  const expired = reconcilePixWebhook(
    baseOrder,
    { eventId: 'ev-3', orderId: 'ord-1', externalId: 'ext-100', amountCents: 5000, status: 'confirmed', occurredAt: '2026-12-23T12:00:00Z' },
    true,
    '2026-12-23T12:00:00Z',
  );
  assert.equal(expired.accepted, false);

  const valid = reconcilePixWebhook(
    baseOrder,
    { eventId: 'ev-4', orderId: 'ord-1', externalId: 'ext-100', amountCents: 5000, status: 'confirmed', occurredAt: '2026-12-21T12:00:00Z' },
    true,
    '2026-12-21T12:00:00Z',
  );
  assert.equal(valid.accepted, true);
  assert.equal(valid.duplicate, false);

  const duplicate = reconcilePixWebhook(
    valid.nextOrder!,
    { eventId: 'ev-4', orderId: 'ord-1', externalId: 'ext-100', amountCents: 5000, status: 'confirmed', occurredAt: '2026-12-21T12:05:00Z' },
    true,
    '2026-12-21T12:05:00Z',
  );
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.duplicate, true);

  assert.equal(timingSafeEqualHex('abcd1234', 'abcd1234'), true);
  assert.equal(timingSafeEqualHex('abcd1234', 'abcd1235'), false);
});
