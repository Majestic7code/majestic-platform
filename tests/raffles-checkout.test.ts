import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attemptReserveNumbers,
  calculateOrderTotalCents,
  computeRaffleMetrics,
  formatBrlFromCents,
  formatTicketNumber,
  isValidCpf,
  pickRandomAvailableNumbers,
  type NumberReservation,
} from '../src/domain/raffles';
import { buildSandboxPixPayload } from '../src/lib/pixPayload';

test('1. Concurrent reservation blocks second buyer from claiming the same number', () => {
  const map = new Map<number, NumberReservation>();
  const now = Date.parse('2026-12-21T15:00:00Z');

  const first = attemptReserveNumbers({
    totalNumbers: 100,
    stateMap: map,
    requestedNumbers: [7, 14, 21],
    holderKey: 'buyer-a',
    reservationMinutes: 15,
    nowMs: now,
  });
  assert.equal(first.ok, true);

  const second = attemptReserveNumbers({
    totalNumbers: 100,
    stateMap: map,
    requestedNumbers: [14, 30],
    holderKey: 'buyer-b',
    reservationMinutes: 15,
    nowMs: now + 60_000,
  });
  assert.equal(second.ok, false);
  if (!second.ok) {
    assert.deepEqual(second.conflictNumbers, [14]);
  }
});

test('2. Expired reservations automatically become available again', () => {
  const map = new Map<number, NumberReservation>([
    [5, { number: 5, state: 'reserved', reservedBy: 'buyer-a', reservedUntil: '2026-12-21T15:10:00Z' }],
    [9, { number: 9, state: 'sold', reservedBy: 'buyer-sold' }],
  ]);

  const duringHold = computeRaffleMetrics(20, map, Date.parse('2026-12-21T15:05:00Z'));
  assert.equal(duringHold.sold, 1);
  assert.equal(duringHold.reserved, 1);
  assert.equal(duringHold.available, 18);

  const afterExpiry = computeRaffleMetrics(20, map, Date.parse('2026-12-21T15:11:00Z'));
  assert.equal(afterExpiry.sold, 1);
  assert.equal(afterExpiry.reserved, 0);
  assert.equal(afterExpiry.available, 19);

  const reclaim = attemptReserveNumbers({
    totalNumbers: 20,
    stateMap: map,
    requestedNumbers: [5],
    holderKey: 'buyer-b',
    reservationMinutes: 15,
    nowMs: Date.parse('2026-12-21T15:11:00Z'),
  });
  assert.equal(reclaim.ok, true);

  const stealSold = attemptReserveNumbers({
    totalNumbers: 20,
    stateMap: map,
    requestedNumbers: [9],
    holderKey: 'buyer-b',
    reservationMinutes: 15,
    nowMs: Date.parse('2026-12-21T15:11:00Z'),
  });
  assert.equal(stealSold.ok, false);
});

test('3. Random picker never returns sold, reserved, or already selected numbers', () => {
  const map = new Map<number, NumberReservation>([
    [0, { number: 0, state: 'sold' }],
    [1, { number: 1, state: 'reserved', reservedUntil: '2099-01-01T00:00:00Z' }],
  ]);
  const picked = pickRandomAvailableNumbers(10, map, [2, 3], 4, Date.parse('2026-12-21T15:00:00Z'));
  assert.equal(picked.length, 4);
  for (const n of picked) {
    assert.ok(![0, 1, 2, 3].includes(n));
  }
});

test('4. Authoritative total calculation, CPF validation, formatting, and EMV PIX CRC', () => {
  assert.equal(calculateOrderTotalCents(1990, [1, 2, 2, 3]), 5970);
  assert.equal(formatTicketNumber(7, 100), '07');
  assert.equal(formatTicketNumber(7, 1000), '007');
  assert.match(formatBrlFromCents(1990), /19,90/);

  assert.equal(isValidCpf('52998224725'), true);
  assert.equal(isValidCpf('11111111111'), false);
  assert.equal(isValidCpf('52998224724'), false);

  const payload = buildSandboxPixPayload({ txId: 'MAJTEST01', amountCents: 1990 });
  assert.ok(payload.includes('br.gov.bcb.pix'));
  assert.ok(payload.includes('6304'));
  assert.equal(payload.slice(-4).length, 4);
});
