import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateReferralEligibility,
  generateReferralCode,
  hasReferralCycle,
  makeReferralIdempotencyKey,
} from '../src/domain/referrals';
import { appendLedgerEntry, deriveCreditSummary } from '../src/domain/credits';

const BASE_CONFIG = {
  campaignId: 'camp-a',
  referralEnabled: true,
  referralCreditsPerValid: 5,
  referralMaxPerUser: 2,
  referralMaxTotal: 10,
};

test('1. Blocks self-referral and duplicate referral rewards', () => {
  const selfRes = evaluateReferralEligibility({
    config: BASE_CONFIG,
    existingReferrals: [],
    referrerUid: 'u1',
    referredUid: 'u1',
    nowIso: '2026-12-21T00:00:00Z',
  });
  assert.equal(selfRes.eligible, false);

  const key = makeReferralIdempotencyKey('camp-a', 'u1', 'u2');
  const dupRes = evaluateReferralEligibility({
    config: BASE_CONFIG,
    existingReferrals: [
      { campaignId: 'camp-a', referrerUid: 'u1', referredUid: 'u2', status: 'granted', idempotencyKey: key },
    ],
    referrerUid: 'u1',
    referredUid: 'u2',
    nowIso: '2026-12-21T00:00:00Z',
  });
  assert.equal(dupRes.eligible, false);
});

test('2. Detects referral cycles and respects campaign toggle and caps', () => {
  const edges = [
    { campaignId: 'camp-a', referrerUid: 'u1', referredUid: 'u2', status: 'granted' as const, idempotencyKey: 'k1' },
    { campaignId: 'camp-a', referrerUid: 'u2', referredUid: 'u3', status: 'granted' as const, idempotencyKey: 'k2' },
  ];
  assert.equal(hasReferralCycle(edges, 'u3', 'u1'), true);
  assert.equal(hasReferralCycle(edges, 'u3', 'u4'), false);

  const disabled = evaluateReferralEligibility({
    config: { ...BASE_CONFIG, referralEnabled: false },
    existingReferrals: [],
    referrerUid: 'u1',
    referredUid: 'u5',
    nowIso: '2026-12-21T00:00:00Z',
  });
  assert.equal(disabled.eligible, false);

  const capHit = evaluateReferralEligibility({
    config: BASE_CONFIG,
    existingReferrals: [
      { campaignId: 'camp-a', referrerUid: 'u1', referredUid: 'u2', status: 'granted', idempotencyKey: 'k1' },
      { campaignId: 'camp-a', referrerUid: 'u1', referredUid: 'u3', status: 'validated', idempotencyKey: 'k2' },
    ],
    referrerUid: 'u1',
    referredUid: 'u4',
    nowIso: '2026-12-21T00:00:00Z',
  });
  assert.equal(capHit.eligible, false);
});

test('3. Immutable credit ledger forbids negative balance and duplicate idempotency keys', () => {
  const first = appendLedgerEntry([], {
    id: 'l1',
    uid: 'u1',
    campaignId: 'camp-a',
    delta: 10,
    entryType: 'referral_reward',
    origin: 'referral',
    idempotencyKey: 'idem-001',
    description: 'Recompensa validada',
    createdAt: '2026-12-21T00:00:00Z',
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.summary.availableCredits, 10);

  const dup = appendLedgerEntry([first.entry], {
    id: 'l2',
    uid: 'u1',
    campaignId: 'camp-a',
    delta: 10,
    entryType: 'referral_reward',
    origin: 'referral',
    idempotencyKey: 'idem-001',
    description: 'Tentativa duplicada',
    createdAt: '2026-12-21T00:01:00Z',
  });
  assert.equal(dup.ok, false);

  const overdraw = appendLedgerEntry([first.entry], {
    id: 'l3',
    uid: 'u1',
    campaignId: 'camp-a',
    delta: -11,
    entryType: 'participation_debit',
    origin: 'participation',
    idempotencyKey: 'idem-002',
    description: 'Débito acima do saldo',
    createdAt: '2026-12-21T00:02:00Z',
  });
  assert.equal(overdraw.ok, false);

  const validDebit = appendLedgerEntry([first.entry], {
    id: 'l4',
    uid: 'u1',
    campaignId: 'camp-a',
    delta: -4,
    entryType: 'participation_debit',
    origin: 'participation',
    idempotencyKey: 'idem-003',
    description: 'Participação confirmada',
    createdAt: '2026-12-21T00:03:00Z',
  });
  assert.equal(validDebit.ok, true);
  if (!validDebit.ok) return;

  const summary = deriveCreditSummary([first.entry, validDebit.entry]);
  assert.equal(summary.availableCredits, 6);
  assert.equal(summary.usedCredits, 4);
  assert.equal(summary.earnedReferralCredits, 10);
});

test('4. Referral code generation produces compliant uppercase codes', () => {
  const code = generateReferralCode('João Pedro', 'abc9876');
  assert.match(code, /^[A-Z0-9_-]{4,24}$/);
});
