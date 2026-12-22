import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  brlDecimalToCents,
  buildMercadoPagoManifest,
  canGrantReferralCreditForOrder,
  mapMercadoPagoStatus,
  parseMercadoPagoXSignature,
  reconcileMercadoPagoPayment,
  resolveEffectiveMpStatus,
  type MpOrderRecord,
} from '../src/domain/pix';
import {
  checkMercadoPagoConnectivity,
  createMercadoPagoPixPayment,
  getMercadoPagoDiagnosticsConfig,
  getMercadoPagoPaymentById,
  getMercadoPagoPublicStatus,
  parseMercadoPagoWebhookInput,
  searchMercadoPagoPaymentsByReference,
  verifyMercadoPagoWebhookSignature,
  type MercadoPagoConfig,
} from '../server/mercadoPago';

const TEST_CONFIG: MercadoPagoConfig = {
  accessToken: 'TEST-unit-mock-token-not-real',
  publicKey: 'TEST-unit-public-key',
  webhookSecret: 'unit-test-webhook-secret-key',
  environment: 'test',
  notificationUrl: 'https://majestic-platform.onrender.com/api/pix/webhooks/mercadopago',
};

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const SAMPLE_QR_CODE =
  '00020126580014br.gov.bcb.pix0136test-key-mercadopago520400005303986540519.905802BR6304ABCD';

function signManifest(params: { dataId?: string; requestId?: string; ts: string; secret: string }) {
  const manifest = buildMercadoPagoManifest(params);
  const v1 = crypto.createHmac('sha256', params.secret).update(manifest).digest('hex');
  return { manifest, header: `ts=${params.ts},v1=${v1}`, v1 };
}

test('MP-1. Creates PIX payment via POST /v1/payments with X-Idempotency-Key and returns QR + Copia e Cola', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = (init?.headers || {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        id: 12345678901,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        transaction_amount: 19.9,
        currency_id: 'BRL',
        external_reference: 'MJ-REF-001',
        date_of_expiration: '2026-12-22T20:00:00.000Z',
        point_of_interaction: {
          type: 'PIX',
          transaction_data: {
            qr_code: SAMPLE_QR_CODE,
            qr_code_base64: VALID_PNG_BASE64,
            ticket_url: 'https://www.mercadopago.com.br/payments/12345678901/ticket',
          },
        },
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const res = await createMercadoPagoPixPayment(
    {
      orderId: 'PED-A1B2C3D4',
      externalReference: 'MJ-REF-001',
      idempotencyKey: 'idem-key-12345',
      amountCents: 1990,
      description: 'MAJESTIC - Rifa Teste (1 cota)',
      expiresAtIso: '2026-12-22T20:00:00.000Z',
      payerEmail: 'comprador@exemplo.com',
      payerFirstName: 'Mariana Souza',
      payerCpf: '529.982.247-25',
    },
    { config: TEST_CONFIG, fetchImpl: mockFetch },
  );

  assert.equal(res.ok, true);
  assert.equal(capturedUrl, 'https://api.mercadopago.com/v1/payments');
  assert.equal(capturedHeaders['X-Idempotency-Key'], 'idem-key-12345');
  assert.equal(capturedHeaders.Authorization, `Bearer ${TEST_CONFIG.accessToken}`);
  assert.equal(capturedBody.payment_method_id, 'pix');
  assert.equal(capturedBody.transaction_amount, 19.9);
  assert.equal(capturedBody.external_reference, 'MJ-REF-001');
  if (res.ok) {
    assert.equal(res.payment.mpPaymentId, '12345678901');
    assert.equal(res.payment.qrCode, SAMPLE_QR_CODE);
    assert.equal(res.payment.qrCodeBase64, VALID_PNG_BASE64);
    assert.equal(res.payment.amountCents, 1990);
    assert.equal(res.payment.status, 'pending');
  }
});

test('MP-2. Refuses to generate fake QR codes when MP_ACCESS_TOKEN is missing', async () => {
  const emptyCfg: MercadoPagoConfig = { ...TEST_CONFIG, accessToken: '' };
  const res = await createMercadoPagoPixPayment(
    {
      orderId: 'PED-1',
      externalReference: 'MJ-1',
      idempotencyKey: 'idem-1',
      amountCents: 1000,
      description: 'Rifa',
      expiresAtIso: '2026-12-22T20:00:00.000Z',
      payerEmail: 'a@b.com',
      payerFirstName: 'Ana',
      payerCpf: '52998224725',
    },
    { config: emptyCfg },
  );
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.code, 'MP_NOT_CONFIGURED');
    assert.equal(res.httpStatus, 503);
  }
});

test('MP-3. Handles temporary API failure and missing QR response safely', async () => {
  const failFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ message: 'Internal error' }), { status: 503 });
  const failRes = await createMercadoPagoPixPayment(
    {
      orderId: 'PED-2',
      externalReference: 'MJ-2',
      idempotencyKey: 'idem-2',
      amountCents: 1000,
      description: 'Rifa',
      expiresAtIso: '2026-12-22T20:00:00.000Z',
      payerEmail: 'a@b.com',
      payerFirstName: 'Ana',
      payerCpf: '52998224725',
    },
    { config: TEST_CONFIG, fetchImpl: failFetch },
  );
  assert.equal(failRes.ok, false);
  if (!failRes.ok) {
    assert.equal(failRes.retryable, true);
    assert.equal(failRes.httpStatus, 502);
  }

  const missingQrFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        id: 777,
        status: 'pending',
        transaction_amount: 10,
        currency_id: 'BRL',
        external_reference: 'MJ-2',
      }),
      { status: 201 },
    );
  const missingQrRes = await createMercadoPagoPixPayment(
    {
      orderId: 'PED-2',
      externalReference: 'MJ-2',
      idempotencyKey: 'idem-2',
      amountCents: 1000,
      description: 'Rifa',
      expiresAtIso: '2026-12-22T20:00:00.000Z',
      payerEmail: 'a@b.com',
      payerFirstName: 'Ana',
      payerCpf: '52998224725',
    },
    { config: TEST_CONFIG, fetchImpl: missingQrFetch },
  );
  assert.equal(missingQrRes.ok, false);
  if (!missingQrRes.ok) assert.equal(missingQrRes.code, 'MP_MISSING_QR');
});

test('MP-4. Webhook x-signature validation follows official manifest and lowercase data.id rule', () => {
  const ts = '1742505638683';
  const requestId = 'req-abc-123';
  const dataId = 'PAY01JQABC';
  const signed = signManifest({ dataId, requestId, ts, secret: TEST_CONFIG.webhookSecret });

  assert.equal(signed.manifest, 'id:pay01jqabc;request-id:req-abc-123;ts:1742505638683;');
  assert.deepEqual(parseMercadoPagoXSignature(signed.header), { ts, v1: signed.v1 });

  assert.equal(
    verifyMercadoPagoWebhookSignature({
      xSignatureHeader: signed.header,
      xRequestIdHeader: requestId,
      dataIdQueryParam: dataId,
      webhookSecret: TEST_CONFIG.webhookSecret,
    }),
    true,
  );

  // Wrong secret or tampered header must fail
  assert.equal(
    verifyMercadoPagoWebhookSignature({
      xSignatureHeader: signed.header,
      xRequestIdHeader: requestId,
      dataIdQueryParam: dataId,
      webhookSecret: 'wrong-secret',
    }),
    false,
  );
  assert.equal(
    verifyMercadoPagoWebhookSignature({
      xSignatureHeader: `ts=${ts},v1=${'0'.repeat(64)}`,
      xRequestIdHeader: requestId,
      dataIdQueryParam: dataId,
      webhookSecret: TEST_CONFIG.webhookSecret,
    }),
    false,
  );
  assert.equal(
    verifyMercadoPagoWebhookSignature({
      xSignatureHeader: undefined,
      xRequestIdHeader: requestId,
      dataIdQueryParam: dataId,
      webhookSecret: TEST_CONFIG.webhookSecret,
    }),
    false,
  );

  const parsedInput = parseMercadoPagoWebhookInput({
    query: { 'data.id': '123456789' },
    body: { id: 987, action: 'payment.updated', type: 'payment', data: { id: '123456789' } },
    xRequestId: requestId,
  });
  assert.equal(parsedInput.dataIdForSignature, '123456789');
  assert.equal(parsedInput.paymentId, '123456789');
  assert.equal(parsedInput.eventId, 'mp_987_payment.updated');
});

test('MP-5. Direct GET /v1/payments/{id} verification and search reconciliation', async () => {
  const mockFetch: typeof fetch = async (url) => {
    if (String(url).includes('/v1/payments/search')) {
      return new Response(
        JSON.stringify({
          paging: { total: 1, limit: 10, offset: 0 },
          results: [
            {
              id: 555001,
              status: 'approved',
              external_reference: 'MJ-RECON-1',
              transaction_amount: 45.5,
              currency_id: 'BRL',
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        id: 555001,
        status: 'approved',
        external_reference: 'MJ-RECON-1',
        transaction_amount: 45.5,
        currency_id: 'BRL',
      }),
      { status: 200 },
    );
  };

  const single = await getMercadoPagoPaymentById('555001', { config: TEST_CONFIG, fetchImpl: mockFetch });
  assert.equal(single.ok, true);
  if (single.ok) {
    assert.equal(single.payment.status, 'approved');
    assert.equal(single.payment.amountCents, 4550);
  }

  const search = await searchMercadoPagoPaymentsByReference('MJ-RECON-1', {
    config: TEST_CONFIG,
    fetchImpl: mockFetch,
  });
  assert.equal(search.ok, true);
  if (search.ok) {
    assert.equal(search.payments.length, 1);
    assert.equal(search.payments[0].mpPaymentId, '555001');
  }
});

test('MP-6. Reconciliation handles approved, rejected, cancelled, refunded, expired, mismatch, missing order, and post-expiration collision', () => {
  const baseOrder: MpOrderRecord = {
    orderId: 'PED-100',
    externalReference: 'MJ-100',
    raffleId: 'rifa-abc',
    expectedAmountCents: 3000,
    status: 'pending',
    expiresAt: '2026-12-22T12:00:00.000Z',
    processedEventIds: [],
  };

  // Nonexistent order
  const missing = reconcileMercadoPagoPayment({
    order: null,
    payment: {
      mpPaymentId: '1',
      externalReference: 'MJ-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 3000,
      currencyId: 'BRL',
    },
    eventId: 'ev-m',
    signatureValid: true,
    nowIso: '2026-12-22T11:00:00.000Z',
  });
  assert.equal(missing.accepted, false);
  if (!missing.accepted) assert.equal(missing.errorCode, 'order_not_found');

  // External reference mismatch
  const badRef = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '1',
      externalReference: 'MJ-WRONG',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 3000,
      currencyId: 'BRL',
    },
    eventId: 'ev-r',
    signatureValid: true,
    nowIso: '2026-12-22T11:00:00.000Z',
  });
  assert.equal(badRef.accepted, false);
  if (!badRef.accepted) assert.equal(badRef.errorCode, 'external_reference_mismatch');

  // Currency mismatch
  const badCurr = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '1',
      externalReference: 'MJ-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 3000,
      currencyId: 'USD',
    },
    eventId: 'ev-c',
    signatureValid: true,
    nowIso: '2026-12-22T11:00:00.000Z',
  });
  assert.equal(badCurr.accepted, false);
  if (!badCurr.accepted) assert.equal(badCurr.errorCode, 'currency_mismatch');

  // Rejected payment
  const rejected = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '1',
      externalReference: 'MJ-100',
      status: 'rejected',
      rawStatus: 'rejected',
      amountCents: 3000,
      currencyId: 'BRL',
    },
    eventId: 'ev-rej',
    signatureValid: true,
    nowIso: '2026-12-22T11:00:00.000Z',
  });
  assert.equal(rejected.accepted, true);
  assert.equal(rejected.action, 'update_status');
  if (rejected.accepted) assert.equal(rejected.nextOrder.status, 'rejected');

  // Post-expiration approved WITH collision -> MUST flag exception, NEVER double-sell
  const postExpConflict = reconcileMercadoPagoPayment({
    order: baseOrder,
    payment: {
      mpPaymentId: '1',
      externalReference: 'MJ-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 3000,
      currencyId: 'BRL',
    },
    eventId: 'ev-post',
    signatureValid: true,
    nowIso: '2026-12-22T13:00:00.000Z',
    numbersStillAvailableForOrder: false,
  });
  assert.equal(postExpConflict.accepted, true);
  assert.equal(postExpConflict.action, 'flag_exception');
  if (postExpConflict.accepted && postExpConflict.action === 'flag_exception') {
    assert.equal(postExpConflict.exceptionCode, 'approved_after_expiration');
  }

  // Refunded order cannot regress to approved
  const refundedOrder: MpOrderRecord = { ...baseOrder, status: 'refunded' };
  const regress = reconcileMercadoPagoPayment({
    order: refundedOrder,
    payment: {
      mpPaymentId: '1',
      externalReference: 'MJ-100',
      status: 'approved',
      rawStatus: 'approved',
      amountCents: 3000,
      currencyId: 'BRL',
    },
    eventId: 'ev-reg',
    signatureValid: true,
    nowIso: '2026-12-22T11:30:00.000Z',
  });
  assert.equal(regress.accepted, true);
  assert.equal(regress.action, 'flag_exception');

  // Expiration helper
  assert.equal(resolveEffectiveMpStatus('pending', '2026-12-22T12:00:00Z', Date.parse('2026-12-22T12:05:00Z')), 'expired');
  assert.equal(resolveEffectiveMpStatus('pending', '2026-12-22T12:00:00Z', Date.parse('2026-12-22T11:55:00Z')), 'pending');
  assert.equal(resolveEffectiveMpStatus('approved', '2026-12-22T12:00:00Z', Date.parse('2026-12-22T12:05:00Z')), 'approved');

  // Unknown MP status never maps to approved
  assert.equal(mapMercadoPagoStatus('something_weird'), 'pending');
  assert.equal(mapMercadoPagoStatus('charged_back'), 'refunded');
  assert.equal(brlDecimalToCents(19.9), 1990);
});

test('MP-7. Referral credits granted strictly after confirmed payment and never duplicated', () => {
  assert.equal(
    canGrantReferralCreditForOrder({
      paymentStatus: 'pending',
      orderStatus: 'awaiting_payment',
      referralCode: 'AMIGO10',
      referralRewardGranted: false,
    }),
    false,
  );
  assert.equal(
    canGrantReferralCreditForOrder({
      paymentStatus: 'approved',
      orderStatus: 'paid',
      referralCode: 'AMIGO10',
      referralRewardGranted: true,
    }),
    false,
  );
  assert.equal(
    canGrantReferralCreditForOrder({
      paymentStatus: 'approved',
      orderStatus: 'paid',
      referralCode: 'AMIGO10',
      referralRewardGranted: false,
    }),
    true,
  );
});

test('MP-8. Diagnostics and public status never expose MP_ACCESS_TOKEN or MP_WEBHOOK_SECRET', async () => {
  const env = {
    MP_ACCESS_TOKEN: 'TEST-super-secret-token-value',
    MP_PUBLIC_KEY: 'TEST-public-key',
    MP_WEBHOOK_SECRET: 'super-secret-webhook-key',
    MP_ENVIRONMENT: 'test',
    MP_NOTIFICATION_URL: 'https://majestic-platform.onrender.com/api/pix/webhooks/mercadopago',
  };
  const pubJson = JSON.stringify(getMercadoPagoPublicStatus(env));
  const diagJson = JSON.stringify(getMercadoPagoDiagnosticsConfig(env));
  assert.equal(pubJson.includes('TEST-super-secret-token-value'), false);
  assert.equal(pubJson.includes('super-secret-webhook-key'), false);
  assert.equal(diagJson.includes('TEST-super-secret-token-value'), false);
  assert.equal(diagJson.includes('super-secret-webhook-key'), false);

  const ping = await checkMercadoPagoConnectivity({
    config: TEST_CONFIG,
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: 987654321, site_id: 'MLB' }), { status: 200 }),
  });
  assert.equal(ping.reachable, true);
  assert.equal(ping.authenticated, true);
  assert.equal(ping.accountIdMasked, '***4321');
  assert.equal(JSON.stringify(ping).includes(TEST_CONFIG.accessToken), false);
});
