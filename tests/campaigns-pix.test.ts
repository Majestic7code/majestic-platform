import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCampaignSlug,
  canAcceptFinancialOperation,
  canTransitionCampaignStatus,
} from '../src/domain/campaigns';
import {
  mapMercadoPagoStatus,
  reconcileMercadoPagoPayment,
  timingSafeEqualHex,
  type MpOrderRecord,
} from '../src/domain/pix';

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

test('3. Mercado Pago reconciliation enforces signature, amount, idempotency, and post-expiration safety', () => {
  const baseOrder: MpOrderRecord = {
    orderId: 'ord-1',
    externalReference: 'MJ-EXT-100',
    raffleId: 'rifa-1',
    expectedAmountCents: 5000,
    status: 'pending',
    expiresAt: '2026-12-22T00:00:00Z',
    processedEventIds: [],
  };

  assert.equal(mapMercadoPagoStatus('unknown_status'), 'pending');

  const invalidSig = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '999001',
      externalReference: 'MJ-EXT-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 5000,
      currencyId: 'BRL',
    },
    eventId: 'ev-1',
    signatureValid: false,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(invalidSig.accepted, false);

  const wrongAmount = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '999001',
      externalReference: 'MJ-EXT-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 4999,
      currencyId: 'BRL',
    },
    eventId: 'ev-2',
    signatureValid: true,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(wrongAmount.accepted, false);

  const expiredConflict = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '999001',
      externalReference: 'MJ-EXT-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 5000,
      currencyId: 'BRL',
    },
    eventId: 'ev-3',
    signatureValid: true,
    nowIso: '2026-12-23T12:00:00Z',
    numbersStillAvailableForOrder: false,
  });
  assert.equal(expiredConflict.accepted, true);
  assert.equal(expiredConflict.action, 'flag_exception');

  const valid = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '999001',
      externalReference: 'MJ-EXT-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 5000,
      currencyId: 'BRL',
    },
    eventId: 'ev-4',
    signatureValid: true,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(valid.accepted, true);
  assert.equal(valid.action, 'confirm_paid');
  assert.equal(valid.duplicate, false);

  const duplicate = reconcileMercadoPagoPayment({
    order: valid.nextOrder,
    payment: {
      mpPaymentId: '999001',
      externalReference: 'MJ-EXT-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 5000,
      currencyId: 'BRL',
    },
    eventId: 'ev-4',
    signatureValid: true,
    nowIso: '2026-12-21T12:05:00Z',
  });
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.action, 'noop');

  assert.equal(timingSafeEqualHex('abcd1234', 'abcd1234'), true);
  assert.equal(timingSafeEqualHex('abcd1234', 'abcd1235'), false);
});
