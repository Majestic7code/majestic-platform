import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { OrderEventRecord, RaffleEntity, RaffleNumberState, RaffleOrder, RaffleStatus } from '../src/domain/raffles.ts';
import {
  canGrantReferralCreditForOrder,
  mapMpStatusToOrderStatus,
  reconcileMercadoPagoPayment,
  type MpPaymentStatus,
  type MpReconciliationOutcome,
  type MpVerifiedPayment,
} from '../src/domain/pix.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseClientConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
  storageBucket: string;
}

function loadFirebaseConfig(): FirebaseClientConfig {
  const envCfg: Partial<FirebaseClientConfig> = {
    projectId: process.env.FIREBASE_PROJECT_ID?.trim(),
    apiKey: process.env.FIREBASE_API_KEY?.trim(),
    firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID?.trim(),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET?.trim(),
  };

  let fileCfg: Partial<FirebaseClientConfig> = {};
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '../firebase-applet-config.json'),
    path.resolve(__dirname, './firebase-applet-config.json'),
  ];
  for (const cfgPath of candidates) {
    if (fs.existsSync(cfgPath)) {
      const raw = fs.readFileSync(cfgPath, 'utf8');
      fileCfg = JSON.parse(raw) as Partial<FirebaseClientConfig>;
      break;
    }
  }

  const projectId = envCfg.projectId || fileCfg.projectId || '';
  const apiKey = envCfg.apiKey || fileCfg.apiKey || '';
  const firestoreDatabaseId = envCfg.firestoreDatabaseId || fileCfg.firestoreDatabaseId || '(default)';
  const storageBucket = envCfg.storageBucket || fileCfg.storageBucket || '';

  if (!projectId || !apiKey) {
    throw new Error(
      'Configuração Firebase ausente. Defina FIREBASE_PROJECT_ID e FIREBASE_API_KEY ou mantenha firebase-applet-config.json.',
    );
  }
  return { projectId, apiKey, firestoreDatabaseId, storageBucket };
}

const FIREBASE_CONFIG = loadFirebaseConfig();
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/${FIREBASE_CONFIG.firestoreDatabaseId}`;
const DOCS_PREFIX = `projects/${FIREBASE_CONFIG.projectId}/databases/${FIREBASE_CONFIG.firestoreDatabaseId}/documents`;

export function hashHolderKey(holderKey: string): string {
  return crypto.createHash('sha256').update(`majestic_holder:${holderKey}`).digest('hex');
}

export function hashCpf(rawCpf: string): string {
  const digits = rawCpf.replace(/\D/g, '');
  return crypto.createHash('sha256').update(`majestic_cpf:${digits}`).digest('hex');
}

export function getFirebasePublicMeta() {
  return {
    projectId: FIREBASE_CONFIG.projectId,
    firestoreDatabaseId: FIREBASE_CONFIG.firestoreDatabaseId,
    storageBucket: FIREBASE_CONFIG.storageBucket,
  };
}

// ---------- Firestore REST Value Converters ----------
type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

export interface FsDocument {
  name: string;
  fields?: Record<string, FsValue>;
  createTime?: string;
  updateTime?: string;
}

export function fromFsValue(val: FsValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map((v) => fromFsValue(v));
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

export function docToObject<T = Record<string, unknown>>(doc: FsDocument): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFsValue(v);
  }
  return out as T;
}

export function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFsValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function objectToFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  return fields;
}

function buildAuthHeaders(bearerToken?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  return headers;
}

// ---------- Firebase Auth ID Token Verification ----------
export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

export async function verifyFirebaseIdToken(idToken: string | undefined): Promise<VerifiedAuthUser | null> {
  if (!idToken || idToken.length < 20) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: {
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }[];
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.email) return null;
    return {
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      displayName: user.displayName,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(headerValue: string | undefined): string | undefined {
  if (!headerValue) return undefined;
  const match = headerValue.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || undefined;
}

// ---------- Raffle & Number Firestore Operations ----------
export interface PersistedNumberDoc {
  number: number;
  state: RaffleNumberState;
  holderHash: string;
  reservedUntil?: string;
  orderId?: string;
  updatedAt?: string;
}

export interface PersistedRaffleOrderDoc extends Omit<RaffleOrder, 'buyerCpf'> {
  holderHash: string;
  cpfHash?: string;
  buyerCpfMasked: string;
  events: OrderEventRecord[];
}

export async function fsGetDocument(relativePath: string, bearerToken?: string): Promise<FsDocument | null> {
  const res = await fetch(`${FS_BASE}/documents/${relativePath}`, {
    method: 'GET',
    headers: buildAuthHeaders(bearerToken),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore GET ${relativePath} falhou (${res.status}): ${errText}`);
  }
  return (await res.json()) as FsDocument;
}

export async function fsRunQuery(
  structuredQuery: Record<string, unknown>,
  parentPath = '',
  bearerToken?: string,
): Promise<FsDocument[]> {
  const url = parentPath
    ? `${FS_BASE}/documents/${parentPath}:runQuery`
    : `${FS_BASE}/documents:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(bearerToken),
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore runQuery falhou (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as { document?: FsDocument }[];
  return rows.map((r) => r.document).filter((d): d is FsDocument => Boolean(d));
}

export async function fsListPublicRaffles(): Promise<RaffleEntity[]> {
  const docs = await fsRunQuery({
    from: [{ collectionId: 'raffles' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'status' },
        op: 'IN',
        value: {
          arrayValue: {
            values: [
              { stringValue: 'active' },
              { stringValue: 'coming_soon' },
              { stringValue: 'finished' },
            ],
          },
        },
      },
    },
    limit: 100,
  });
  return docs
    .map((d) => docToObject<RaffleEntity>(d))
    .filter((r) => r.isPublic !== false && r.status !== 'archived' && r.status !== 'draft' && r.status !== 'paused');
}

export async function fsGetRaffle(raffleId: string, bearerToken?: string): Promise<RaffleEntity | null> {
  const doc = await fsGetDocument(`raffles/${encodeURIComponent(raffleId)}`, bearerToken);
  return doc ? docToObject<RaffleEntity>(doc) : null;
}

export async function fsListRaffleNumbers(raffleId: string): Promise<PersistedNumberDoc[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'numbers' }],
      limit: 5000,
    },
    `raffles/${encodeURIComponent(raffleId)}`,
  );
  return docs.map((d) => docToObject<PersistedNumberDoc>(d));
}

export function resolveEffectiveState(entry: PersistedNumberDoc | undefined, nowMs: number): RaffleNumberState {
  if (!entry) return 'available';
  if (entry.state === 'sold') return 'sold';
  if (entry.state === 'reserved') {
    if (!entry.reservedUntil) return 'available';
    const exp = new Date(entry.reservedUntil).getTime();
    if (Number.isNaN(exp) || exp <= nowMs) return 'available';
    return 'reserved';
  }
  return 'available';
}

export function computeMetricsFromDocs(totalNumbers: number, docs: PersistedNumberDoc[], nowMs: number) {
  let sold = 0;
  let reserved = 0;
  for (const d of docs) {
    const eff = resolveEffectiveState(d, nowMs);
    if (eff === 'sold') sold += 1;
    else if (eff === 'reserved') reserved += 1;
  }
  const available = Math.max(0, totalNumbers - sold - reserved);
  const progressPercent = totalNumbers > 0 ? Math.min(100, Math.round((sold / totalNumbers) * 100)) : 0;
  return { sold, reserved, available, progressPercent };
}

// ---------- Atomic Firestore REST Transactions ----------
async function beginTransaction(bearerToken?: string): Promise<string> {
  const res = await fetch(`${FS_BASE}/documents:beginTransaction`, {
    method: 'POST',
    headers: buildAuthHeaders(bearerToken),
    body: JSON.stringify({ options: { readWrite: {} } }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Falha ao iniciar transação Firestore (${res.status}): ${txt}`);
  }
  const data = (await res.json()) as { transaction: string };
  return data.transaction;
}

async function rollbackTransaction(transaction: string, bearerToken?: string): Promise<void> {
  await fetch(`${FS_BASE}/documents:rollback`, {
    method: 'POST',
    headers: buildAuthHeaders(bearerToken),
    body: JSON.stringify({ transaction }),
  }).catch(() => {});
}

interface BatchGetResult {
  found?: FsDocument;
  missing?: string;
}

async function batchGetInTx(
  transaction: string,
  relativePaths: string[],
  bearerToken?: string,
): Promise<Map<string, FsDocument | null>> {
  const fullPaths = relativePaths.map((p) => `${DOCS_PREFIX}/${p}`);
  const res = await fetch(`${FS_BASE}/documents:batchGet`, {
    method: 'POST',
    headers: buildAuthHeaders(bearerToken),
    body: JSON.stringify({ documents: fullPaths, transaction }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Falha em batchGet transacional (${res.status}): ${txt}`);
  }
  const rows = (await res.json()) as BatchGetResult[];
  const map = new Map<string, FsDocument | null>();
  for (const r of rows) {
    if (r.found) {
      map.set(r.found.name, r.found);
    } else if (r.missing) {
      map.set(r.missing, null);
    }
  }
  return map;
}

async function commitTransaction(
  transaction: string,
  writes: Record<string, unknown>[],
  bearerToken?: string,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const res = await fetch(`${FS_BASE}/documents:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(bearerToken),
    body: JSON.stringify({ transaction, writes }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { ok: false, status: res.status, message: txt };
  }
  return { ok: true };
}

function makeServerTimestampTransform(docName: string, fieldPaths: string[]) {
  return {
    transform: {
      document: docName,
      fieldTransforms: fieldPaths.map((fp) => ({
        fieldPath: fp,
        setToServerValue: 'REQUEST_TIME',
      })),
    },
  };
}

export async function fsReserveNumbersTransactional(params: {
  raffle: RaffleEntity;
  requestedNumbers: number[];
  holderKey: string;
  orderId?: string;
  bearerToken?: string;
}): Promise<
  | { ok: true; numbers: number[]; reservedUntil: string }
  | { ok: false; status: number; reason: string; conflictNumbers?: number[] }
> {
  const { raffle, holderKey, orderId, bearerToken } = params;
  const unique = Array.from(new Set(params.requestedNumbers)).sort((a, b) => a - b);
  if (unique.length === 0) {
    return { ok: false, status: 400, reason: 'Selecione pelo menos um número.' };
  }
  if (unique.length > 50) {
    return { ok: false, status: 400, reason: 'Limite máximo de 50 números por reserva.' };
  }
  for (const n of unique) {
    if (!Number.isInteger(n) || n < 0 || n >= raffle.totalNumbers) {
      return { ok: false, status: 400, reason: `Número inválido: ${n}.` };
    }
  }

  const holderHash = hashHolderKey(holderKey);
  const nowMs = Date.now();
  const reservedUntilIso = new Date(nowMs + raffle.reservationMinutes * 60_000).toISOString();

  // Retry loop handles transient optimistic contention gracefully
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tx = await beginTransaction(bearerToken);
    try {
      const relPaths = unique.map((n) => `raffles/${raffle.id}/numbers/${n}`);
      const snapMap = await batchGetInTx(tx, relPaths, bearerToken);

      const conflicts: number[] = [];
      const writes: Record<string, unknown>[] = [];

      for (const n of unique) {
        const docName = `${DOCS_PREFIX}/raffles/${raffle.id}/numbers/${n}`;
        const existingDoc = snapMap.get(docName) ?? null;
        if (existingDoc) {
          const parsed = docToObject<PersistedNumberDoc>(existingDoc);
          const eff = resolveEffectiveState(parsed, nowMs);
          if (eff === 'sold') {
            conflicts.push(n);
          } else if (eff === 'reserved' && parsed.holderHash !== holderHash) {
            conflicts.push(n);
          }
        }
      }

      if (conflicts.length > 0) {
        await rollbackTransaction(tx, bearerToken);
        return {
          ok: false,
          status: 409,
          conflictNumbers: conflicts,
          reason: `Os números ${conflicts.join(', ')} não estão mais disponíveis.`,
        };
      }

      for (const n of unique) {
        const docName = `${DOCS_PREFIX}/raffles/${raffle.id}/numbers/${n}`;
        const existingDoc = snapMap.get(docName) ?? null;
        const fieldsObj: Record<string, unknown> = {
          number: n,
          state: 'reserved',
          holderHash,
          reservedUntil: new Date(reservedUntilIso),
        };
        if (orderId) fieldsObj.orderId = orderId;

        const writeOp: Record<string, unknown> = {
          update: {
            name: docName,
            fields: objectToFsFields(fieldsObj),
          },
          currentDocument: existingDoc?.updateTime
            ? { updateTime: existingDoc.updateTime }
            : { exists: false },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        };
        writes.push(writeOp);
      }

      const commitRes = await commitTransaction(tx, writes, bearerToken);
      if (commitRes.ok) {
        return { ok: true, numbers: unique, reservedUntil: reservedUntilIso };
      }
      if (commitRes.status === 409 || commitRes.message.includes('ABORTED') || commitRes.message.includes('FAILED_PRECONDITION')) {
        if (attempt < 2) continue;
        return {
          ok: false,
          status: 409,
          reason: 'Conflito concorrente na reserva. Atualize a grade e tente novamente.',
        };
      }
      if (commitRes.status === 403) {
        return {
          ok: false,
          status: 409,
          reason: 'Um ou mais números selecionados foram reservados por outro comprador ou não estão disponíveis.',
        };
      }
      return { ok: false, status: commitRes.status, reason: `Falha ao persistir reserva: ${commitRes.message}` };
    } catch (err) {
      await rollbackTransaction(tx, bearerToken);
      if (attempt === 2) {
        return {
          ok: false,
          status: 500,
          reason: err instanceof Error ? err.message : 'Erro interno ao reservar números.',
        };
      }
    }
  }

  return { ok: false, status: 409, reason: 'Não foi possível concluir a reserva.' };
}

export async function fsReleaseNumbersTransactional(params: {
  raffleId: string;
  numbers: number[];
  holderKey: string;
  bearerToken?: string;
}): Promise<{ ok: boolean; releasedCount: number; reason?: string }> {
  const { raffleId, holderKey, bearerToken } = params;
  const holderHash = hashHolderKey(holderKey);
  const unique = Array.from(new Set(params.numbers));
  if (unique.length === 0) return { ok: true, releasedCount: 0 };

  const tx = await beginTransaction(bearerToken);
  try {
    const relPaths = unique.map((n) => `raffles/${raffleId}/numbers/${n}`);
    const snapMap = await batchGetInTx(tx, relPaths, bearerToken);
    const writes: Record<string, unknown>[] = [];
    for (const n of unique) {
      const docName = `${DOCS_PREFIX}/raffles/${raffleId}/numbers/${n}`;
      const existingDoc = snapMap.get(docName) ?? null;
      if (!existingDoc) continue;
      const parsed = docToObject<PersistedNumberDoc>(existingDoc);
      if (parsed.state === 'reserved' && parsed.holderHash === holderHash && !parsed.orderId) {
        writes.push({
          delete: docName,
          currentDocument: { updateTime: existingDoc.updateTime },
        });
      }
    }
    if (writes.length === 0) {
      await rollbackTransaction(tx, bearerToken);
      return { ok: true, releasedCount: 0 };
    }
    const res = await commitTransaction(tx, writes, bearerToken);
    if (!res.ok) {
      return {
        ok: false,
        releasedCount: 0,
        reason:
          res.status === 403
            ? 'Por segurança, reservas não expiradas são liberadas automaticamente ao término do prazo (ou pelo administrador).'
            : res.message,
      };
    }
    return { ok: true, releasedCount: writes.length };
  } catch (err) {
    await rollbackTransaction(tx, bearerToken);
    return {
      ok: false,
      releasedCount: 0,
      reason: err instanceof Error ? err.message : 'Erro ao liberar reserva.',
    };
  }
}

export async function fsCreateOrderAndBindNumbersTransactional(params: {
  raffle: RaffleEntity;
  numbers: number[];
  holderKey: string;
  order: Omit<PersistedRaffleOrderDoc, 'holderHash' | 'cpfHash'> & { rawCpf: string };
  bearerToken?: string;
}): Promise<
  | { ok: true; order: PersistedRaffleOrderDoc }
  | { ok: false; status: number; reason: string; conflictNumbers?: number[] }
> {
  const { raffle, holderKey, order, bearerToken } = params;
  const unique = Array.from(new Set(params.numbers)).sort((a, b) => a - b);
  const holderHash = hashHolderKey(holderKey);
  const cpfHash = hashCpf(order.rawCpf);
  const nowMs = Date.now();
  const expiresAtIso = new Date(nowMs + raffle.reservationMinutes * 60_000).toISOString();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tx = await beginTransaction(bearerToken);
    try {
      const relPaths = unique.map((n) => `raffles/${raffle.id}/numbers/${n}`);
      const snapMap = await batchGetInTx(tx, relPaths, bearerToken);

      const conflicts: number[] = [];
      for (const n of unique) {
        const docName = `${DOCS_PREFIX}/raffles/${raffle.id}/numbers/${n}`;
        const existingDoc = snapMap.get(docName) ?? null;
        if (existingDoc) {
          const parsed = docToObject<PersistedNumberDoc>(existingDoc);
          const eff = resolveEffectiveState(parsed, nowMs);
          if (eff === 'sold') conflicts.push(n);
          else if (eff === 'reserved' && parsed.holderHash !== holderHash) conflicts.push(n);
        }
      }

      if (conflicts.length > 0) {
        await rollbackTransaction(tx, bearerToken);
        return {
          ok: false,
          status: 409,
          conflictNumbers: conflicts,
          reason: `Os números ${conflicts.join(', ')} não estão mais disponíveis.`,
        };
      }

      const writes: Record<string, unknown>[] = [];
      for (const n of unique) {
        const docName = `${DOCS_PREFIX}/raffles/${raffle.id}/numbers/${n}`;
        const existingDoc = snapMap.get(docName) ?? null;
        writes.push({
          update: {
            name: docName,
            fields: objectToFsFields({
              number: n,
              state: 'reserved',
              holderHash,
              orderId: order.id,
              reservedUntil: new Date(expiresAtIso),
            }),
          },
          currentDocument: existingDoc?.updateTime
            ? { updateTime: existingDoc.updateTime }
            : { exists: false },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      const orderDocName = `${DOCS_PREFIX}/raffle_orders/${order.id}`;
      const orderPayload: Record<string, unknown> = {
        id: order.id,
        raffleId: raffle.id,
        raffleTitle: raffle.title.slice(0, 160),
        buyerUid: order.buyerUid || '',
        buyerName: order.buyerName.slice(0, 120),
        buyerEmail: order.buyerEmail.toLowerCase().slice(0, 180),
        buyerPhone: order.buyerPhone.slice(0, 32),
        buyerCpfMasked: order.buyerCpfMasked,
        cpfHash,
        holderHash,
        numbers: unique,
        unitPriceCents: raffle.pricePerNumberCents,
        totalCents: raffle.pricePerNumberCents * unique.length,
        status: order.status || 'awaiting_payment',
        isSandbox: order.mpEnvironment !== 'production',
        pixCode: (order.pixCode || '').slice(0, 1024),
        externalTxId: order.externalTxId.slice(0, 64),
        expiresAt: expiresAtIso,
        processedEventIds: [],
        referralRewardGranted: false,
        events: order.events,
      };
      if (order.paymentProvider) orderPayload.paymentProvider = order.paymentProvider;
      if (order.paymentStatus) orderPayload.paymentStatus = order.paymentStatus;
      if (order.mpPaymentId) orderPayload.mpPaymentId = order.mpPaymentId.slice(0, 64);
      if (order.mpExternalReference) orderPayload.mpExternalReference = order.mpExternalReference.slice(0, 64);
      if (order.mpEnvironment) orderPayload.mpEnvironment = order.mpEnvironment;
      if (order.mpQrCode) orderPayload.mpQrCode = order.mpQrCode.slice(0, 1024);
      if (order.mpQrCodeBase64) orderPayload.mpQrCodeBase64 = order.mpQrCodeBase64.slice(0, 65536);
      if (order.mpTicketUrl) orderPayload.mpTicketUrl = order.mpTicketUrl.slice(0, 500);
      if (order.mpExpiresAt) orderPayload.mpExpiresAt = order.mpExpiresAt.slice(0, 40);
      if (order.mpStatusDetail) orderPayload.mpStatusDetail = order.mpStatusDetail.slice(0, 120);
      if (order.idempotencyKey) orderPayload.idempotencyKey = order.idempotencyKey.slice(0, 128);
      if (order.referralCode) orderPayload.referralCode = order.referralCode.slice(0, 24);

      writes.push({
        update: {
          name: orderDocName,
          fields: objectToFsFields(orderPayload),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });

      const commitRes = await commitTransaction(tx, writes, bearerToken);
      if (commitRes.ok) {
        const persisted: PersistedRaffleOrderDoc = {
          ...orderPayload,
          createdAt: new Date(nowMs).toISOString(),
          updatedAt: new Date(nowMs).toISOString(),
        } as PersistedRaffleOrderDoc;
        return { ok: true, order: persisted };
      }
      if (commitRes.status === 409 || commitRes.message.includes('ABORTED') || commitRes.message.includes('FAILED_PRECONDITION')) {
        if (attempt < 2) continue;
        return { ok: false, status: 409, reason: 'Conflito concorrente ao gerar pedido.' };
      }
      return { ok: false, status: commitRes.status, reason: `Falha ao persistir pedido no Firestore: ${commitRes.message}` };
    } catch (err) {
      await rollbackTransaction(tx, bearerToken);
      if (attempt === 2) {
        return { ok: false, status: 500, reason: err instanceof Error ? err.message : 'Erro interno.' };
      }
    }
  }

  return { ok: false, status: 409, reason: 'Não foi possível criar o pedido.' };
}

export async function fsListOrdersForUser(uid: string, bearerToken: string): Promise<PersistedRaffleOrderDoc[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'raffle_orders' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'buyerUid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: 50,
    },
    '',
    bearerToken,
  );
  return docs
    .map((d) => docToObject<PersistedRaffleOrderDoc>(d))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function fsGetOrderById(orderId: string, bearerToken?: string): Promise<PersistedRaffleOrderDoc | null> {
  const doc = await fsGetDocument(`raffle_orders/${encodeURIComponent(orderId)}`, bearerToken);
  return doc ? docToObject<PersistedRaffleOrderDoc>(doc) : null;
}

export async function fsCheckModeratorPermission(
  uid: string,
  requiredPerm: string,
  bearerToken: string,
): Promise<boolean> {
  const doc = await fsGetDocument(`moderator_permissions/${encodeURIComponent(uid)}`, bearerToken);
  if (!doc) return false;
  const data = docToObject<{ active?: boolean; permissions?: string[] }>(doc);
  return Boolean(data.active && Array.isArray(data.permissions) && data.permissions.includes(requiredPerm));
}

export async function fsListAllRafflesAdmin(bearerToken: string): Promise<RaffleEntity[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'raffles' }],
      limit: 200,
    },
    '',
    bearerToken,
  );
  return docs.map((d) => docToObject<RaffleEntity>(d));
}

export async function fsWriteAuditLog(
  bearerToken: string,
  payload: {
    actorUid: string;
    actorRole: 'superadmin' | 'moderator' | 'user' | 'system';
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
    origin: string;
  },
): Promise<void> {
  const id = `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const docName = `${DOCS_PREFIX}/audit_logs/${id}`;
  await fetch(`${FS_BASE}/documents:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(bearerToken),
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: objectToFsFields({ id, ...payload, summary: payload.summary.slice(0, 500) }),
          },
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  }).catch(() => {});
}

// ---------- Authoritative Mercado Pago Server-Side Persistence ----------

export interface WebhookEventDoc {
  id: string;
  eventId: string;
  provider: 'mercadopago';
  paymentId: string;
  orderId?: string;
  action?: string;
  type?: string;
  signatureValid: boolean;
  result: string;
  detail?: string;
  receivedAt: string;
}

export interface PaymentExceptionDoc {
  id: string;
  orderId: string;
  raffleId: string;
  mpPaymentId: string;
  externalReference: string;
  code: 'approved_after_expiration' | 'approved_after_refund';
  amountCents: number;
  conflictNumbers: number[];
  reason: string;
  status: 'open' | 'resolved' | 'refunded';
  createdAt: string;
}

export interface MpDiagnosticsDoc {
  lastWebhookAt?: string;
  lastWebhookResult?: string;
  lastReconciliationAt?: string;
  lastReconciliationChecked?: number;
  lastReconciliationUpdated?: number;
  lastReconciliationErrors?: number;
  recentErrors?: { at: string; source: string; message: string }[];
  updatedAt?: string;
}

export async function fsFindOrderByExternalReference(
  externalReference: string,
  adminToken: string,
): Promise<PersistedRaffleOrderDoc | null> {
  // First try exact match on mpExternalReference
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'raffle_orders' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'mpExternalReference' },
          op: 'EQUAL',
          value: { stringValue: externalReference },
        },
      },
      limit: 1,
    },
    '',
    adminToken,
  );
  if (docs.length > 0) return docToObject<PersistedRaffleOrderDoc>(docs[0]);

  // Fallback to externalTxId or direct document ID
  const docsByTx = await fsRunQuery(
    {
      from: [{ collectionId: 'raffle_orders' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'externalTxId' },
          op: 'EQUAL',
          value: { stringValue: externalReference },
        },
      },
      limit: 1,
    },
    '',
    adminToken,
  );
  if (docsByTx.length > 0) return docToObject<PersistedRaffleOrderDoc>(docsByTx[0]);

  if (/^[a-zA-Z0-9_-]{1,128}$/.test(externalReference)) {
    return fsGetOrderById(externalReference, adminToken);
  }
  return null;
}

export async function fsListPendingMpOrders(adminToken: string): Promise<PersistedRaffleOrderDoc[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'raffle_orders' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: 'paymentProvider' },
                op: 'EQUAL',
                value: { stringValue: 'mercadopago' },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'awaiting_payment' },
              },
            },
          ],
        },
      },
      limit: 100,
    },
    '',
    adminToken,
  );
  return docs.map((d) => docToObject<PersistedRaffleOrderDoc>(d));
}

export async function fsListOrdersForStaff(bearerToken: string, maxRows = 100): Promise<PersistedRaffleOrderDoc[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'raffle_orders' }],
      limit: maxRows,
    },
    '',
    bearerToken,
  );
  return docs
    .map((d) => docToObject<PersistedRaffleOrderDoc>(d))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function fsRecordWebhookEvent(
  event: WebhookEventDoc,
  adminToken: string,
): Promise<void> {
  const safeId = event.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  const docName = `${DOCS_PREFIX}/webhook_events/${safeId}`;
  await fetch(`${FS_BASE}/documents:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(adminToken),
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: objectToFsFields({
              id: safeId,
              eventId: event.eventId.slice(0, 120),
              provider: 'mercadopago',
              paymentId: event.paymentId.slice(0, 64),
              orderId: (event.orderId || '').slice(0, 128),
              action: (event.action || '').slice(0, 80),
              type: (event.type || '').slice(0, 60),
              signatureValid: event.signatureValid,
              result: event.result.slice(0, 60),
              detail: (event.detail || '').slice(0, 400),
              receivedAt: event.receivedAt,
            }),
          },
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  }).catch(() => {});
}

export async function fsListRecentWebhookEvents(bearerToken: string, maxRows = 30): Promise<WebhookEventDoc[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'webhook_events' }],
      limit: maxRows,
    },
    '',
    bearerToken,
  );
  return docs
    .map((d) => docToObject<WebhookEventDoc>(d))
    .sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
}

export async function fsListPaymentExceptions(bearerToken: string, maxRows = 30): Promise<PaymentExceptionDoc[]> {
  const docs = await fsRunQuery(
    {
      from: [{ collectionId: 'payment_exceptions' }],
      limit: maxRows,
    },
    '',
    bearerToken,
  );
  return docs
    .map((d) => docToObject<PaymentExceptionDoc>(d))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function fsGetMpDiagnostics(bearerToken: string): Promise<MpDiagnosticsDoc | null> {
  const doc = await fsGetDocument('mp_diagnostics/status', bearerToken);
  return doc ? docToObject<MpDiagnosticsDoc>(doc) : null;
}

export async function fsUpdateMpDiagnostics(
  patch: Partial<MpDiagnosticsDoc> & { appendError?: { source: string; message: string } },
  adminToken: string,
): Promise<void> {
  try {
    const existing = await fsGetMpDiagnostics(adminToken);
    const nowIso = new Date().toISOString();
    const prevErrors = Array.isArray(existing?.recentErrors) ? existing.recentErrors : [];
    const nextErrors = patch.appendError
      ? [{ at: nowIso, source: patch.appendError.source.slice(0, 60), message: patch.appendError.message.slice(0, 300) }, ...prevErrors].slice(0, 20)
      : prevErrors;

    const merged: Record<string, unknown> = {
      ...(existing || {}),
      recentErrors: nextErrors,
    };
    if (patch.lastWebhookAt !== undefined) merged.lastWebhookAt = patch.lastWebhookAt;
    if (patch.lastWebhookResult !== undefined) merged.lastWebhookResult = patch.lastWebhookResult.slice(0, 120);
    if (patch.lastReconciliationAt !== undefined) merged.lastReconciliationAt = patch.lastReconciliationAt;
    if (patch.lastReconciliationChecked !== undefined) merged.lastReconciliationChecked = patch.lastReconciliationChecked;
    if (patch.lastReconciliationUpdated !== undefined) merged.lastReconciliationUpdated = patch.lastReconciliationUpdated;
    if (patch.lastReconciliationErrors !== undefined) merged.lastReconciliationErrors = patch.lastReconciliationErrors;
    delete merged.updatedAt;

    const docName = `${DOCS_PREFIX}/mp_diagnostics/status`;
    await fetch(`${FS_BASE}/documents:commit`, {
      method: 'POST',
      headers: buildAuthHeaders(adminToken),
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: objectToFsFields(merged),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
    });
  } catch {
    // Non-fatal diagnostics update
  }
}

/**
 * Atomically applies an authoritative Mercado Pago payment (already verified via GET /v1/payments/{id})
 * to Firestore:
 * - Never double-sells numbers if payment arrived after reservation expiry and another buyer acquired them.
 * - Creates auditable `payment_exceptions` record when post-expiration collision occurs.
 * - Grants referral credits strictly after confirmed payment, using immutable `credit_ledger` idempotency.
 */
export async function fsApplyMercadoPagoPaymentTransactional(params: {
  orderId: string;
  payment: MpVerifiedPayment;
  eventId: string;
  signatureValid: boolean;
  actor: string;
  source: 'webhook' | 'reconciliation' | 'status_poll';
  adminToken: string;
}): Promise<{
  outcome: MpReconciliationOutcome;
  order?: PersistedRaffleOrderDoc;
  exceptionId?: string;
  referralGranted?: boolean;
}> {
  const { orderId, payment, eventId, signatureValid, actor, source, adminToken } = params;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!signatureValid) {
    return {
      outcome: {
        accepted: false,
        action: 'reject',
        errorCode: 'invalid_signature',
        reason: 'Assinatura x-signature inválida ou ausente.',
      },
    };
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tx = await beginTransaction(adminToken);
    try {
      const orderRelPath = `raffle_orders/${orderId}`;
      const orderMap = await batchGetInTx(tx, [orderRelPath], adminToken);
      const orderDoc = orderMap.get(`${DOCS_PREFIX}/${orderRelPath}`) ?? null;
      if (!orderDoc) {
        await rollbackTransaction(tx, adminToken);
        return {
          outcome: {
            accepted: false,
            action: 'reject',
            errorCode: 'order_not_found',
            reason: 'Pedido correspondente não encontrado no Firestore.',
          },
        };
      }

      const order = docToObject<PersistedRaffleOrderDoc>(orderDoc);
      const relNumberPaths = order.numbers.map((n) => `raffles/${order.raffleId}/numbers/${n}`);
      const raffleRelPath = `raffles/${order.raffleId}`;
      const extraPaths = [...relNumberPaths, raffleRelPath];
      if (order.referralCode) {
        extraPaths.push(`referral_codes/${order.referralCode}`);
      }
      const relatedMap = await batchGetInTx(tx, extraPaths, adminToken);

      // Detect whether all order numbers are still available/held by this order (anti-double-sell).
      const conflictNumbers: number[] = [];
      for (const n of order.numbers) {
        const docName = `${DOCS_PREFIX}/raffles/${order.raffleId}/numbers/${n}`;
        const nDoc = relatedMap.get(docName) ?? null;
        if (nDoc) {
          const parsedNum = docToObject<PersistedNumberDoc>(nDoc);
          const eff = resolveEffectiveState(parsedNum, nowMs);
          if (eff === 'sold' && parsedNum.orderId !== order.id) {
            conflictNumbers.push(n);
          } else if (eff === 'reserved' && parsedNum.orderId !== order.id && parsedNum.holderHash !== order.holderHash) {
            conflictNumbers.push(n);
          }
        }
      }

      const outcome = reconcileMercadoPagoPayment({
        order: {
          orderId: order.id,
          externalReference: order.mpExternalReference || order.externalTxId || order.id,
          raffleId: order.raffleId,
          expectedAmountCents: order.totalCents,
          status: (order.paymentStatus as MpPaymentStatus) || (order.status === 'paid' ? 'approved' : order.status === 'expired' ? 'expired' : order.status === 'cancelled' ? 'cancelled' : order.status === 'refunded' ? 'refunded' : order.status === 'rejected' ? 'rejected' : 'pending'),
          expiresAt: order.mpExpiresAt || order.expiresAt,
          mpPaymentId: order.mpPaymentId,
          processedEventIds: Array.isArray(order.processedEventIds) ? order.processedEventIds : [],
        },
        payment,
        eventId,
        signatureValid,
        nowIso,
        numbersStillAvailableForOrder: conflictNumbers.length === 0,
      });

      if (!outcome.accepted || outcome.duplicate) {
        await rollbackTransaction(tx, adminToken);
        return { outcome, order };
      }

      const writes: Record<string, unknown>[] = [];
      const existingEvents = Array.isArray(order.events) ? order.events : [];
      let nextStatus = order.status;
      let nextPaymentStatus: MpPaymentStatus = outcome.nextOrder.status;
      let exceptionId: string | undefined;
      let referralGranted = false;

      const updatedFields: Record<string, unknown> = {
        ...order,
        mpPaymentId: payment.mpPaymentId,
        mpStatusDetail: payment.statusDetail || order.mpStatusDetail || '',
        processedEventIds: outcome.nextOrder.processedEventIds.slice(-50),
      };
      delete updatedFields.createdAt;
      delete updatedFields.updatedAt;
      delete updatedFields.paidAt;

      const appendEvent = (ev: OrderEventRecord) => {
        updatedFields.events = [...existingEvents, ev].slice(-50);
      };

      if (outcome.action === 'confirm_paid') {
        nextStatus = 'paid';
        nextPaymentStatus = 'approved';
        updatedFields.status = 'paid';
        updatedFields.paymentStatus = 'approved';
        appendEvent({
          type: 'payment_approved',
          summary: `Pagamento Mercado Pago ${payment.mpPaymentId} aprovado e verificado via ${source}.`,
          actor,
          createdAt: nowIso,
        });

        // Mark all ticket numbers as permanently SOLD bound to this order.
        for (const n of order.numbers) {
          const docName = `${DOCS_PREFIX}/raffles/${order.raffleId}/numbers/${n}`;
          const existingNumDoc = relatedMap.get(docName) ?? null;
          writes.push({
            update: {
              name: docName,
              fields: objectToFsFields({
                number: n,
                state: 'sold',
                holderHash: order.holderHash,
                orderId: order.id,
              }),
            },
            currentDocument: existingNumDoc?.updateTime
              ? { updateTime: existingNumDoc.updateTime }
              : { exists: false },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }

        // Grant referral credits ONLY after confirmed real payment, with strict idempotency.
        if (
          canGrantReferralCreditForOrder({
            paymentStatus: 'approved',
            orderStatus: 'paid',
            referralCode: order.referralCode,
            referralRewardGranted: order.referralRewardGranted,
          }) &&
          order.referralCode
        ) {
          const refCodeDoc = relatedMap.get(`${DOCS_PREFIX}/referral_codes/${order.referralCode}`) ?? null;
          const raffleDoc = relatedMap.get(`${DOCS_PREFIX}/${raffleRelPath}`) ?? null;
          if (refCodeDoc && raffleDoc) {
            const refCodeData = docToObject<{ ownerUid?: string; active?: boolean }>(refCodeDoc);
            const raffleData = docToObject<RaffleEntity>(raffleDoc);
            const rewardCredits = Number(raffleData.referralCreditsPerValid || 0);
            const ownerUid = refCodeData.ownerUid || '';

            if (
              refCodeData.active &&
              raffleData.referralEnabled &&
              rewardCredits > 0 &&
              ownerUid &&
              ownerUid !== order.buyerUid
            ) {
              const ledgerId = `ref_order_${order.id}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
              const ledgerPath = `credit_ledger/${ledgerId}`;
              const accountPath = `credit_accounts/${ownerUid}`;
              const creditMap = await batchGetInTx(tx, [ledgerPath, accountPath], adminToken);
              const existingLedger = creditMap.get(`${DOCS_PREFIX}/${ledgerPath}`) ?? null;
              if (!existingLedger) {
                const existingAccountDoc = creditMap.get(`${DOCS_PREFIX}/${accountPath}`) ?? null;
                const accountData = existingAccountDoc
                  ? docToObject<{ availableCredits?: number; usedCredits?: number; earnedReferralCredits?: number }>(existingAccountDoc)
                  : { availableCredits: 0, usedCredits: 0, earnedReferralCredits: 0 };
                const nextBalance = Number(accountData.availableCredits || 0) + rewardCredits;
                const nextEarned = Number(accountData.earnedReferralCredits || 0) + rewardCredits;

                writes.push({
                  update: {
                    name: `${DOCS_PREFIX}/${accountPath}`,
                    fields: objectToFsFields({
                      uid: ownerUid,
                      availableCredits: nextBalance,
                      usedCredits: Number(accountData.usedCredits || 0),
                      earnedReferralCredits: nextEarned,
                    }),
                  },
                  currentDocument: existingAccountDoc?.updateTime
                    ? { updateTime: existingAccountDoc.updateTime }
                    : { exists: false },
                  updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                });
                writes.push({
                  update: {
                    name: `${DOCS_PREFIX}/${ledgerPath}`,
                    fields: objectToFsFields({
                      id: ledgerId,
                      uid: ownerUid,
                      campaignId: order.raffleId,
                      delta: rewardCredits,
                      balanceAfter: nextBalance,
                      entryType: 'referral_reward',
                      origin: 'mercadopago_webhook',
                      idempotencyKey: ledgerId,
                      description: `Recompensa por indicação confirmada no pedido ${order.id} (MP ${payment.mpPaymentId}).`,
                    }),
                  },
                  currentDocument: { exists: false },
                  updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
                });

                updatedFields.referralRewardGranted = true;
                referralGranted = true;
                updatedFields.events = [
                  ...(updatedFields.events as OrderEventRecord[]),
                  {
                    type: 'referral_reward_granted',
                    summary: `Crédito de indicação (+${rewardCredits}) lançado no ledger imutável.`,
                    actor: 'system',
                    createdAt: nowIso,
                  },
                ].slice(-50);
              }
            }
          }
        }
      } else if (outcome.action === 'flag_exception') {
        nextStatus = 'needs_refund_or_review';
        nextPaymentStatus = 'approved';
        updatedFields.status = 'needs_refund_or_review';
        updatedFields.paymentStatus = 'approved';
        updatedFields.paymentExceptionReason = (outcome.reason || 'Exceção de pagamento pós-expiração.').slice(0, 400);
        exceptionId = `exc_${order.id}_${payment.mpPaymentId}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);

        appendEvent({
          type: 'payment_exception',
          summary: outcome.reason || 'Exceção registrada para revisão/estorno manual.',
          actor,
          createdAt: nowIso,
        });

        writes.push({
          update: {
            name: `${DOCS_PREFIX}/payment_exceptions/${exceptionId}`,
            fields: objectToFsFields({
              id: exceptionId,
              orderId: order.id,
              raffleId: order.raffleId,
              mpPaymentId: payment.mpPaymentId,
              externalReference: payment.externalReference,
              code: outcome.exceptionCode || 'approved_after_expiration',
              amountCents: payment.amountCents,
              conflictNumbers,
              reason: (outcome.reason || 'Conflito pós-expiração').slice(0, 500),
              status: 'open',
              createdAt: nowIso,
            }),
          },
          currentDocument: { exists: false },
        });
      } else {
        nextStatus = mapMpStatusToOrderStatus(payment.status);
        nextPaymentStatus = payment.status;
        updatedFields.status = nextStatus;
        updatedFields.paymentStatus = nextPaymentStatus;
        const evType: OrderEventRecord['type'] =
          payment.status === 'rejected'
            ? 'payment_rejected'
            : payment.status === 'cancelled'
              ? 'payment_cancelled'
              : payment.status === 'refunded'
                ? 'payment_refunded'
                : payment.status === 'expired'
                  ? 'expired'
                  : 'reconciliation_checked';
        appendEvent({
          type: evType,
          summary: `Status Mercado Pago atualizado para "${payment.rawStatus || payment.status}" via ${source}.`,
          actor,
          createdAt: nowIso,
        });
      }

      const orderTransforms: { fieldPath: string; setToServerValue: string }[] = [
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ];
      if (outcome.action === 'confirm_paid') {
        orderTransforms.push({ fieldPath: 'paidAt', setToServerValue: 'REQUEST_TIME' });
      }

      writes.push({
        update: {
          name: `${DOCS_PREFIX}/${orderRelPath}`,
          fields: objectToFsFields(updatedFields),
        },
        currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : undefined,
        updateTransforms: orderTransforms,
      });

      const commitRes = await commitTransaction(tx, writes, adminToken);
      if (commitRes.ok) {
        return {
          outcome,
          order: {
            ...order,
            ...updatedFields,
            status: nextStatus,
            paymentStatus: nextPaymentStatus,
          } as PersistedRaffleOrderDoc,
          exceptionId,
          referralGranted,
        };
      }
      if (commitRes.status === 409 || commitRes.message.includes('ABORTED') || commitRes.message.includes('FAILED_PRECONDITION')) {
        if (attempt < 2) continue;
      }
      throw new Error(`Falha ao persistir confirmação Mercado Pago (${commitRes.status}): ${commitRes.message}`);
    } catch (err) {
      await rollbackTransaction(tx, adminToken);
      if (attempt === 2) throw err;
    }
  }

  throw new Error('Não foi possível confirmar a transação de pagamento após tentativas concorrentes.');
}

export type { RaffleStatus };
export { makeServerTimestampTransform };
