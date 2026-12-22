import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Webhook,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatBrlFromCents } from '../../domain/raffles';
import { formatFirestoreDate } from '../../lib/majesticService';
import { InlineStatus, SkeletonRows } from '../ui/Primitives';

interface DiagnosticsResponse {
  config: {
    provider: 'mercadopago';
    environment: 'test' | 'production';
    accessTokenConfigured: boolean;
    publicKeyConfigured: boolean;
    webhookSecretConfigured: boolean;
    notificationUrl: string | null;
    missingVars: string[];
    receiverReference: {
      legalName: string;
      cnpj: string;
      institution: string;
      agency: string;
    };
  };
  connectivity: {
    reachable: boolean;
    authenticated: boolean;
    siteId?: string;
    accountIdMasked?: string;
    checkedAt: string;
    error?: string;
  };
  serverFirestoreAdmin: {
    configured: boolean;
    lastError: string | null;
  };
  pendingOrdersCount: number;
  financialSummary: {
    totalOrders: number;
    paidCount: number;
    paidTotalCents: number;
    pendingCount: number;
    pendingTotalCents: number;
    exceptionCount: number;
    refundedCount: number;
    rejectedOrCancelledCount: number;
  };
  diagnostics: {
    lastWebhookAt?: string;
    lastWebhookResult?: string;
    lastReconciliationAt?: string;
    lastReconciliationChecked?: number;
    lastReconciliationUpdated?: number;
    lastReconciliationErrors?: number;
    recentErrors?: { at: string; source: string; message: string }[];
  } | null;
  recentWebhooks: {
    id: string;
    eventId: string;
    paymentId: string;
    orderId?: string;
    action?: string;
    signatureValid: boolean;
    result: string;
    detail?: string;
    receivedAt: string;
  }[];
  exceptions: {
    id: string;
    orderId: string;
    mpPaymentId: string;
    code: string;
    amountCents: number;
    conflictNumbers: number[];
    reason: string;
    status: string;
    createdAt: string;
  }[];
}

export function AdminMercadoPagoDiagnosticsPanel({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser } = useAuth();
  const [data, setData] = useState<DiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDiagnostics = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/admin/mp/diagnostics', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json()) as DiagnosticsResponse & { error?: string };
      if (!res.ok) {
        throw new Error(body.error || 'Falha ao consultar diagnóstico do Mercado Pago.');
      }
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar diagnóstico.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const handleReconcile = async () => {
    if (!firebaseUser) return;
    setReconciling(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/admin/mp/reconcile', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        checked?: number;
        updated?: number;
        exceptions?: number;
        errors?: number;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        throw new Error(body.error || 'Não foi possível executar a conciliação.');
      }
      onNotify(
        'success',
        `Conciliação concluída: ${body.checked} verificado(s), ${body.updated} atualizado(s), ${body.exceptions} exceção(ões).`,
      );
      await loadDiagnostics();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro na conciliação Mercado Pago.');
    } finally {
      setReconciling(false);
    }
  };

  if (loading) {
    return <SkeletonRows rows={6} />;
  }

  if (error || !data) {
    return (
      <div className="bg-rose-500/10 border border-rose-400/35 p-6 text-xs text-rose-100 space-y-3">
        <p>{error || 'Diagnóstico indisponível no momento.'}</p>
        <button
          type="button"
          onClick={() => void loadDiagnostics()}
          className="px-4 py-2 border border-rose-300/40 text-xs hover:bg-white/10 cursor-pointer"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  const { config, connectivity, serverFirestoreAdmin, financialSummary, diagnostics } = data;

  return (
    <div className="space-y-6">
      {/* Compliance & Account Reference Banner */}
      <div className="bg-amber-500/10 border border-amber-400/35 p-5 flex items-start gap-3 text-xs text-amber-100">
        <ShieldAlert className="w-5 h-5 text-amber-300 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1.5 leading-relaxed">
          <p className="font-semibold text-amber-200">
            Conformidade Comercial e Conta Recebedora de Referência
          </p>
          <p>
            Conta prevista: <strong>{config.receiverReference.legalName}</strong> · CNPJ{' '}
            <span className="font-mono">{config.receiverReference.cnpj}</span> ·{' '}
            {config.receiverReference.institution} (Agência {config.receiverReference.agency}).
          </p>
          <p className="opacity-90">
            Os Termos de Uso do Mercado Pago restringem o uso de suas ferramentas para rifas/sorteios sem
            autorização legal expressa. Nenhuma credencial secreta é exibida ou enviada ao navegador.
          </p>
        </div>
      </div>

      {/* Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <InlineStatus
            tone={config.environment === 'production' ? 'success' : 'warning'}
            label={config.environment === 'production' ? 'Ambiente: PRODUÇÃO' : 'Ambiente: TESTE'}
          />
          <InlineStatus
            tone={connectivity.authenticated ? 'success' : 'danger'}
            label={
              connectivity.authenticated
                ? `API conectada (${connectivity.siteId || 'MLB'} · ${connectivity.accountIdMasked || 'OK'})`
                : 'API não autenticada'
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDiagnostics()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/15 text-xs text-[#CBD5E1] hover:border-[#D4AF37] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Atualizar diagnóstico</span>
          </button>
          <button
            type="button"
            onClick={() => void handleReconcile()}
            disabled={reconciling || !config.accessTokenConfigured || !serverFirestoreAdmin.configured}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Webhook className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{reconciling ? 'Conciliando...' : 'Executar conciliação agora'}</span>
          </button>
        </div>
      </div>

      {/* Financial KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-white/10 divide-y lg:divide-y-0 lg:divide-x divide-white/10 bg-[#0A101D]">
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Confirmados (Pagos)</p>
          <p className="font-display text-2xl text-emerald-300 tabular-nums mt-1">
            {formatBrlFromCents(financialSummary.paidTotalCents)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">{financialSummary.paidCount} pedido(s)</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Pendentes PIX</p>
          <p className="font-display text-2xl text-[#E8C96A] tabular-nums mt-1">
            {formatBrlFromCents(financialSummary.pendingTotalCents)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">{data.pendingOrdersCount} aguardando</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Exceções / Revisão</p>
          <p className="font-display text-2xl text-amber-300 tabular-nums mt-1">
            {financialSummary.exceptionCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Pós-expiração / conflito</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#94A3B8]">Recusados / Estornados</p>
          <p className="font-display text-2xl text-rose-300 tabular-nums mt-1">
            {financialSummary.rejectedOrCancelledCount + financialSummary.refundedCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {financialSummary.refundedCount} estorno(s)
          </p>
        </div>
      </div>

      {/* Credentials Checklist (Boolean Only — Zero Secrets!) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#0A101D] border border-white/10 p-5 space-y-3">
          <h3 className="text-xs uppercase tracking-[0.16em] text-[#E8C96A]">
            Status das Variáveis de Ambiente (Servidor)
          </h3>
          <ul className="space-y-2 text-xs">
            {[
              ['MP_ACCESS_TOKEN', config.accessTokenConfigured],
              ['MP_PUBLIC_KEY', config.publicKeyConfigured],
              ['MP_WEBHOOK_SECRET', config.webhookSecretConfigured],
              ['MP_NOTIFICATION_URL', Boolean(config.notificationUrl)],
              ['FIREBASE_SERVICE_ACCOUNT_JSON', serverFirestoreAdmin.configured],
            ].map(([label, ok]) => (
              <li key={String(label)} className="flex items-center justify-between gap-2">
                <span className="font-mono text-[#CBD5E1]">{label}</span>
                {ok ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Configurada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    Pendente
                  </span>
                )}
              </li>
            ))}
          </ul>
          {connectivity.error && (
            <p className="text-[11px] text-rose-300 pt-2 border-t border-white/10">
              Conectividade API: {connectivity.error}
            </p>
          )}
          {serverFirestoreAdmin.lastError && (
            <p className="text-[11px] text-rose-300">
              Conta de serviço Firebase: {serverFirestoreAdmin.lastError}
            </p>
          )}
        </div>

        <div className="bg-[#0A101D] border border-white/10 p-5 space-y-3 text-xs">
          <h3 className="text-xs uppercase tracking-[0.16em] text-[#E8C96A]">
            Webhook & Conciliação
          </h3>
          <div className="space-y-2 text-[#CBD5E1]">
            <div>
              <p className="text-[#94A3B8]">URL do Webhook configurada</p>
              <p className="font-mono text-[11px] break-all mt-0.5 text-[#F8FAFC]">
                {config.notificationUrl || 'Não configurada (defina MP_NOTIFICATION_URL ou APP_URL HTTPS)'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10">
              <div>
                <p className="text-[#94A3B8]">Último webhook</p>
                <p className="mt-0.5 tabular-nums">
                  {diagnostics?.lastWebhookAt ? formatFirestoreDate(diagnostics.lastWebhookAt) : 'Nenhum ainda'}
                </p>
                {diagnostics?.lastWebhookResult && (
                  <p className="text-[10px] font-mono text-[#E8C96A]">{diagnostics.lastWebhookResult}</p>
                )}
              </div>
              <div>
                <p className="text-[#94A3B8]">Última conciliação</p>
                <p className="mt-0.5 tabular-nums">
                  {diagnostics?.lastReconciliationAt
                    ? formatFirestoreDate(diagnostics.lastReconciliationAt)
                    : 'Nenhuma ainda'}
                </p>
                {typeof diagnostics?.lastReconciliationChecked === 'number' && (
                  <p className="text-[10px] font-mono text-[#94A3B8]">
                    {diagnostics.lastReconciliationChecked} checados · {diagnostics.lastReconciliationUpdated || 0} atualiz.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Exceptions (Post-Expiration Conflicts) */}
      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <div className="px-5 py-4 border-b border-white/10 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-300" aria-hidden="true" />
          <h3 className="font-display text-xl text-[#F8FAFC]">
            Exceções de pagamento (pós-expiração / estorno)
          </h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3">Pedido</th>
              <th className="px-5 py-3">MP ID</th>
              <th className="px-5 py-3">Motivo</th>
              <th className="px-5 py-3 text-right">Valor</th>
              <th className="px-5 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {data.exceptions.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-6 text-center text-[#94A3B8]">
                  Nenhuma exceção registrada.
                </td>
              </tr>
            ) : (
              data.exceptions.map((exc) => (
                <tr key={exc.id}>
                  <td className="px-5 py-3 font-mono text-[#E8C96A]">{exc.orderId}</td>
                  <td className="px-5 py-3 font-mono text-[#CBD5E1]">{exc.mpPaymentId}</td>
                  <td className="px-5 py-3 text-[#CBD5E1] max-w-md">{exc.reason}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#E8C96A]">
                    {formatBrlFromCents(exc.amountCents)}
                  </td>
                  <td className="px-5 py-3">
                    <InlineStatus tone={exc.status === 'open' ? 'warning' : 'success'} label={exc.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Webhook History */}
      <div className="bg-[#0A101D] border border-white/10 overflow-x-auto">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-xl text-[#F8FAFC]">Histórico de Webhooks Mercado Pago</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-[#94A3B8]">
            <tr>
              <th className="px-5 py-3">Recebido em</th>
              <th className="px-5 py-3">MP Payment ID</th>
              <th className="px-5 py-3">Pedido</th>
              <th className="px-5 py-3">Assinatura</th>
              <th className="px-5 py-3">Resultado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {data.recentWebhooks.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-6 text-center text-[#94A3B8]">
                  Nenhum webhook recebido até o momento.
                </td>
              </tr>
            ) : (
              data.recentWebhooks.map((wh) => (
                <tr key={wh.id}>
                  <td className="px-5 py-3 tabular-nums text-[#94A3B8]">
                    {formatFirestoreDate(wh.receivedAt)}
                  </td>
                  <td className="px-5 py-3 font-mono text-[#F8FAFC]">{wh.paymentId}</td>
                  <td className="px-5 py-3 font-mono text-[#E8C96A]">{wh.orderId || '—'}</td>
                  <td className="px-5 py-3">
                    <InlineStatus
                      tone={wh.signatureValid ? 'success' : 'danger'}
                      label={wh.signatureValid ? 'Válida' : 'Inválida'}
                    />
                  </td>
                  <td className="px-5 py-3 text-[#CBD5E1]">
                    <span className="font-mono text-[11px]">{wh.result}</span>
                    {wh.detail && <p className="text-[10px] text-[#94A3B8] mt-0.5">{wh.detail}</p>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Recent Integration Errors */}
      {diagnostics?.recentErrors && diagnostics.recentErrors.length > 0 && (
        <div className="bg-[#0A101D] border border-rose-400/25 p-5 space-y-3">
          <h3 className="text-xs uppercase tracking-[0.16em] text-rose-300">
            Últimos erros de integração
          </h3>
          <div className="space-y-2 text-xs">
            {diagnostics.recentErrors.map((e, i) => (
              <div key={i} className="p-3 bg-[#05070B] border border-white/10">
                <div className="flex justify-between gap-2 text-[10px] font-mono text-[#94A3B8]">
                  <span>{e.source}</span>
                  <span>{formatFirestoreDate(e.at)}</span>
                </div>
                <p className="text-rose-200 mt-1">{e.message}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
