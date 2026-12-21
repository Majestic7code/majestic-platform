export type CreditEntryType =
  | 'referral_reward'
  | 'participation_debit'
  | 'admin_adjustment'
  | 'reversal';

export interface LedgerEntry {
  id: string;
  uid: string;
  campaignId?: string;
  delta: number;
  balanceAfter: number;
  entryType: CreditEntryType;
  origin: string;
  idempotencyKey: string;
  description: string;
  createdAt: string;
}

export interface CreditBalanceSummary {
  availableCredits: number;
  usedCredits: number;
  earnedReferralCredits: number;
  entryCount: number;
}

export function deriveCreditSummary(entries: readonly LedgerEntry[]): CreditBalanceSummary {
  let availableCredits = 0;
  let usedCredits = 0;
  let earnedReferralCredits = 0;

  for (const entry of entries) {
    availableCredits += entry.delta;
    if (entry.entryType === 'participation_debit' && entry.delta < 0) {
      usedCredits += Math.abs(entry.delta);
    }
    if (entry.entryType === 'referral_reward' && entry.delta > 0) {
      earnedReferralCredits += entry.delta;
    }
  }

  return {
    availableCredits,
    usedCredits,
    earnedReferralCredits,
    entryCount: entries.length,
  };
}

export function appendLedgerEntry(
  existingEntries: readonly LedgerEntry[],
  candidate: Omit<LedgerEntry, 'balanceAfter'>,
): { ok: true; entry: LedgerEntry; summary: CreditBalanceSummary } | { ok: false; reason: string } {
  if (!Number.isInteger(candidate.delta) || candidate.delta === 0) {
    return { ok: false, reason: 'A movimentação deve ser um número inteiro diferente de zero.' };
  }
  const userEntries = existingEntries.filter((e) => e.uid === candidate.uid);
  if (userEntries.some((e) => e.idempotencyKey === candidate.idempotencyKey)) {
    return { ok: false, reason: 'Operação duplicada bloqueada por chave de idempotência.' };
  }
  const current = deriveCreditSummary(userEntries);
  const nextBalance = current.availableCredits + candidate.delta;
  if (nextBalance < 0) {
    return { ok: false, reason: 'Saldo insuficiente. Operações de crédito não permitem saldo negativo.' };
  }

  const entry: LedgerEntry = {
    ...candidate,
    balanceAfter: nextBalance,
  };
  const updated = [...userEntries, entry];
  return {
    ok: true,
    entry,
    summary: deriveCreditSummary(updated),
  };
}
