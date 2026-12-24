import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateOrderTotalCents } from '../src/domain/raffles';
import {
  MAX_RESERVATION_QUOTAS,
  clampDesiredQuantity,
  getAvailableQuickQuantities,
  getCampaignAvailabilityLabel,
  getDefaultQuickQuantity,
  getSecondaryCampaigns,
  selectPrimaryCampaign,
  type CampaignLike,
} from '../src/domain/storefront';

function mockCampaign(overrides: Partial<CampaignLike> & { id: string }): CampaignLike {
  return {
    featured: false,
    status: 'active',
    metrics: { available: 100, sold: 20, reserved: 0, progressPercent: 17 },
    ...overrides,
  };
}

test('getAvailableQuickQuantities respects backend max limit of 50', () => {
  const presets = getAvailableQuickQuantities(500);
  assert.deepEqual(presets, [1, 5, 10, 20, 50]);
  assert.ok(presets.every((q) => q <= MAX_RESERVATION_QUOTAS));
});

test('getAvailableQuickQuantities caps presets by real available quotas', () => {
  assert.deepEqual(getAvailableQuickQuantities(12), [1, 5, 10]);
  assert.deepEqual(getAvailableQuickQuantities(7), [1, 5]);
  assert.deepEqual(getAvailableQuickQuantities(1), [1]);
  assert.deepEqual(getAvailableQuickQuantities(0), []);
  assert.deepEqual(getAvailableQuickQuantities(-5), []);
});

test('clampDesiredQuantity enforces min 1, max 50, availability, and handles NaN', () => {
  assert.equal(clampDesiredQuantity(0, 100), 1);
  assert.equal(clampDesiredQuantity(-10, 100), 1);
  assert.equal(clampDesiredQuantity(15, 100), 15);
  assert.equal(clampDesiredQuantity(100, 200), 50);
  assert.equal(clampDesiredQuantity(30, 8), 8);
  assert.equal(clampDesiredQuantity(Number.NaN, 25), 1);
  assert.equal(clampDesiredQuantity(5, 0), 0);
  assert.equal(clampDesiredQuantity(12.9, 100), 12);
});

test('getDefaultQuickQuantity selects 5 when available or falls back gracefully', () => {
  assert.equal(getDefaultQuickQuantity(100), 5);
  assert.equal(getDefaultQuickQuantity(5), 5);
  assert.equal(getDefaultQuickQuantity(3), 1);
  assert.equal(getDefaultQuickQuantity(0), 0);
});

test('selectPrimaryCampaign prioritizes explicit choice, then featured active, then active, then first', () => {
  const paused = mockCampaign({ id: 'a', featured: true, status: 'paused' });
  const active = mockCampaign({ id: 'b', featured: false, status: 'active' });
  const featuredActive = mockCampaign({ id: 'c', featured: true, status: 'active' });

  assert.equal(selectPrimaryCampaign([], null), null);
  assert.equal(selectPrimaryCampaign([paused, active, featuredActive])?.id, 'c');
  assert.equal(selectPrimaryCampaign([paused, active, featuredActive], 'b')?.id, 'b');
  assert.equal(selectPrimaryCampaign([paused, active])?.id, 'b');
  assert.equal(selectPrimaryCampaign([paused])?.id, 'a');
  assert.equal(selectPrimaryCampaign([paused, active], 'missing-id')?.id, 'b');
});

test('getSecondaryCampaigns excludes primary campaign cleanly', () => {
  const list = [
    mockCampaign({ id: '1' }),
    mockCampaign({ id: '2' }),
    mockCampaign({ id: '3' }),
  ];
  assert.deepEqual(
    getSecondaryCampaigns(list, '2').map((r) => r.id),
    ['1', '3'],
  );
  assert.deepEqual(getSecondaryCampaigns([list[0]], '1'), []);
  assert.deepEqual(getSecondaryCampaigns([], null), []);
});

test('calculateOrderTotalCents matches quick quantity multiplication accurately', () => {
  const unitCents = 1590;
  const qty = clampDesiredQuantity(20, 100);
  const numbers = Array.from({ length: qty }, (_, i) => i);
  assert.equal(calculateOrderTotalCents(unitCents, numbers), unitCents * qty);
});

test('getCampaignAvailabilityLabel covers sold-out and non-active states honestly', () => {
  assert.equal(getCampaignAvailabilityLabel('active', 10), 'Disponível');
  assert.equal(getCampaignAvailabilityLabel('active', 0), 'Esgotada');
  assert.equal(getCampaignAvailabilityLabel('coming_soon', 100), 'Em breve');
  assert.equal(getCampaignAvailabilityLabel('paused', 50), 'Pausada');
  assert.equal(getCampaignAvailabilityLabel('finished', 0), 'Encerrada');
  assert.equal(getCampaignAvailabilityLabel('archived', 0), 'Arquivada');
});
